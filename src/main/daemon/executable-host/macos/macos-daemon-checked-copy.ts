import { lstat, open, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment } from '#shared/app-lifecycle/app-environment'
import { isPlainRecord } from '#shared/validation/plain-record'
import {
  appBundleForMainExecutable,
  describeMacDaemonCopy,
  isCopyComplete,
  macDaemonCopyBundlePath,
  MAC_DAEMON_COPY_PREFIX,
  MAC_TERMINAL_HOST_BUNDLE
} from './macos-daemon-bundle'

/** Not the JIT helper's `ready-for`: that one marks a Bun copy. */
const CHECKED_FILE = 'checked-copy'

export const macDaemonHelperIn = (appBundle: string): string =>
  join(appBundle, 'Contents', 'Helpers', MAC_TERMINAL_HOST_BUNDLE)

async function describeFiles(bundle: string, paths: string[]): Promise<string> {
  const lines = await Promise.all(
    paths.map(async (path) => {
      const { ino, mode, size, mtimeMs } = await lstat(join(bundle, path))
      return `${path} ${ino} ${mode} ${size} ${mtimeMs}`
    })
  )
  return lines.join('\n')
}

/** Any file changed, added or removed since shows against this, without codesign: a folder's mtime tells the last two. */
export async function describeMacBundleFiles(bundle: string): Promise<string> {
  return describeFiles(bundle, ['', ...(await readdir(bundle, { recursive: true })).sort()])
}

/** Asks for every remembered path at once: each wait in a row costs a turn of a main process busy starting. */
async function isUnchanged(bundle: string, files: string): Promise<boolean> {
  const paths = files.split('\n').map((line) => line.replace(/( [\d.]+){4}$/, ''))
  return (await describeFiles(bundle, paths).catch(() => null)) === files
}

type CheckedCopyRecord = { version: string; source: string; sourceFiles: string; files: string }

/** Call only once the copy's full signature check passed; `sourceFiles` is from before it was copied. */
export async function recordCheckedMacDaemonCopy(
  directory: string,
  source: string,
  sourceFiles: string
): Promise<void> {
  // A power cut must not leave an empty program that counts as checked.
  const file = await open(describeMacDaemonCopy(directory, 'node').execPath, 'r')
  await file.sync().finally(() => file.close())
  const record: CheckedCopyRecord = {
    version: getAppEnvironment().getVersion(),
    source,
    sourceFiles,
    files: await describeMacBundleFiles(macDaemonCopyBundlePath(directory))
  }
  await writeFile(join(directory, CHECKED_FILE), JSON.stringify(record), { mode: 0o600 })
}

async function readRecord(directory: string): Promise<CheckedCopyRecord | null> {
  try {
    const record: unknown = JSON.parse(await readFile(join(directory, CHECKED_FILE), 'utf8'))
    return isPlainRecord(record) &&
      typeof record.version === 'string' &&
      typeof record.source === 'string' &&
      typeof record.sourceFiles === 'string' &&
      typeof record.files === 'string'
      ? {
          version: record.version,
          source: record.source,
          sourceFiles: record.sourceFiles,
          files: record.files
        }
      : null
  } catch {
    return null
  }
}

/** `unknown`: copied by an Orca that kept no record. */
export async function macDaemonCopyCheckState(
  directory: string
): Promise<'unchanged' | 'changed' | 'unknown'> {
  const record = await readRecord(directory)
  if (!record) {
    return 'unknown'
  }
  return (await isUnchanged(macDaemonCopyBundlePath(directory), record.files))
    ? 'unchanged'
    : 'changed'
}

/** The running app's helper copy that passed its signature check, neither changed since; costs only file stats. */
export async function findCheckedMacDaemonCopy(root: string): Promise<string | null> {
  try {
    const [app, names] = await Promise.all([
      realpath(appBundleForMainExecutable(process.execPath)),
      readdir(root)
    ])
    const source = macDaemonHelperIn(app)
    const version = getAppEnvironment().getVersion()
    const usable = await Promise.all(
      names
        .filter((name) => name.startsWith(MAC_DAEMON_COPY_PREFIX) && !name.includes('.staging-'))
        .map(async (name) => {
          const directory = join(root, name)
          const record = await readRecord(directory)
          if (record?.version !== version || record.source !== source) {
            return null
          }
          const same = await Promise.all([
            isCopyComplete(describeMacDaemonCopy(directory, 'node')),
            isUnchanged(source, record.sourceFiles),
            isUnchanged(macDaemonCopyBundlePath(directory), record.files)
          ])
          return same.every(Boolean) ? directory : null
        })
    )
    return usable.find((directory) => directory !== null) ?? null
  } catch {
    // Nothing to reuse: the caller checks the signature itself.
    return null
  }
}
