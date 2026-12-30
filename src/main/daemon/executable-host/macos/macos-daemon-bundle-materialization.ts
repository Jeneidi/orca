import { access, mkdir, mkdtemp, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { cloneMacTree } from '../../../filesystem/macos-tree-clone'
import { rm } from '../../../filesystem/asar-transparent-fs'
import { ensurePrivateDirAsync } from '../../endpoint/publication/daemon-private-file-modes'
import { isDeadOwner } from './macos-bundle-publish-lock'
import * as macBundle from './macos-daemon-bundle'
import { retireUnusedMacDaemonCopy } from './macos-daemon-bundle-retirement'
import {
  describeMacBundleFiles,
  findCheckedMacDaemonCopy,
  macDaemonCopyCheckState,
  macDaemonHelperIn,
  recordCheckedMacDaemonCopy
} from './macos-daemon-checked-copy'

type MaterializeOptions = {
  /** Also check a copy that an older Orca made and left no record for. */
  requireRecord?: boolean
  /** Limit of each codesign run, for work nobody waits on. */
  codesignTimeoutMs?: number
}

async function describeCopy(
  directory: string,
  source: string,
  entryFileName: macBundle.DaemonEntryFileName
): Promise<macBundle.MacDaemonBundle> {
  const entry =
    entryFileName !== 'daemon-entry.js'
      ? await access(join(source, 'Contents', 'Resources', 'daemon', 'out', 'main', entryFileName))
          .then(() => entryFileName)
          .catch(() => 'daemon-entry.js' as const)
      : entryFileName
  return macBundle.describeMacDaemonCopy(directory, 'node', entry)
}

/** False once a damaged copy is out of the way; one that a live process runs from stays and fails the launch. */
async function isPublishedCopyUsable(
  copy: macBundle.MacDaemonBundle,
  appBundle: string,
  sourceFiles: string,
  signal: AbortSignal,
  { requireRecord, codesignTimeoutMs }: MaterializeOptions
): Promise<boolean> {
  const state = await macDaemonCopyCheckState(copy.directory)
  if (state === 'unknown' && !requireRecord) {
    return true
  }
  const bundle = macBundle.macDaemonCopyBundlePath(copy.directory)
  try {
    if (state !== 'unchanged') {
      await macBundle.verifyMacDaemonCopy(bundle, appBundle, signal, {
        timeoutMs: codesignTimeoutMs
      })
    }
    await recordCheckedMacDaemonCopy(copy.directory, macDaemonHelperIn(appBundle), sourceFiles)
    return true
  } catch (error) {
    if (!(error instanceof macBundle.MacDaemonSignatureError)) {
      throw error
    }
    macBundle.releaseMacDaemonCopy(copy.directory)
    await retireUnusedMacDaemonCopy(copy.directory)
    if (await macBundle.isCopyComplete(copy)) {
      throw error
    }
    macBundle.claimMacDaemonCopy(copy.directory)
    return false
  }
}

/** A copy checked earlier and unchanged since, for the caller to claim; without one the signature must be checked. */
export async function reuseCheckedMacDaemonCopy(
  root: string,
  entryFileName: macBundle.DaemonEntryFileName = 'daemon-entry.js'
): Promise<macBundle.MacDaemonBundle | null> {
  const checked = await findCheckedMacDaemonCopy(root)
  if (!checked) {
    return null
  }
  const bundle = macBundle.macDaemonCopyBundlePath(checked)
  return { ...(await describeCopy(checked, bundle, entryFileName)), reused: true }
}

export async function materializeMacDaemonBundle(
  root: string,
  signal: AbortSignal,
  entryFileName: macBundle.DaemonEntryFileName = 'daemon-entry.js',
  options: MaterializeOptions = {}
): Promise<macBundle.MacDaemonBundle> {
  const { codesignTimeoutMs } = options
  const checked = await reuseCheckedMacDaemonCopy(root, entryFileName)
  if (checked) {
    macBundle.claimMacDaemonCopy(checked.directory)
    return checked
  }
  const appBundle = await macBundle.resolveRunningMacAppBundle(
    codesignTimeoutMs === undefined ? undefined : { timeoutMs: codesignTimeoutMs, signal }
  )
  const source = macDaemonHelperIn(appBundle)
  const sourceFiles = await describeMacBundleFiles(source)
  const cdHash = await macBundle.readMacBundleCdHash(source, signal, codesignTimeoutMs)
  const name = `${macBundle.MAC_DAEMON_COPY_PREFIX}${cdHash}`
  const copy = await describeCopy(join(root, name), source, entryFileName)
  macBundle.claimMacDaemonCopy(copy.directory)
  // Only reuse a published copy when its executable and what it needs beside it are actually present.
  if (
    (await macBundle.isCopyComplete(copy)) &&
    (await isPublishedCopyUsable(copy, appBundle, sourceFiles, signal, options))
  ) {
    return { ...copy, reused: true }
  }
  await ensurePrivateDirAsync(root)
  // The PID keeps our collector from deleting an in-progress staging copy.
  const staging = await mkdtemp(join(root, `${name}.staging-${process.pid}-`))
  try {
    const stagedBundle = macBundle.macDaemonCopyBundlePath(staging)
    await mkdir(dirname(stagedBundle))
    await cloneMacTree(source, stagedBundle, signal)
    await macBundle.verifyMacDaemonCopy(stagedBundle, appBundle, signal, {
      timeoutMs: codesignTimeoutMs
    })
    // An update can replace the app meanwhile: its helper is validly signed too, but isn't this CDHash.
    if ((await describeMacBundleFiles(source)) !== sourceFiles) {
      throw new Error('The app was replaced while its macOS terminal host was copied')
    }
    await recordCheckedMacDaemonCopy(staging, source, sourceFiles)
    await macBundle.publishMacDaemonCopy(root, staging, copy, signal)
    return copy
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}

/** Nothing ever runs from a staging copy, so one whose maker died can go. */
export async function removeAbandonedMacStagingCopies(root: string): Promise<void> {
  const names = await readdir(root).catch((): string[] => [])
  for (const name of names) {
    const maker = name.split('.staging-')[1]?.replace('-', '.')
    if (maker && isDeadOwner(maker)) {
      await rm(join(root, name), { recursive: true, force: true }).catch(() => {})
    }
  }
}
