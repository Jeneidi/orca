import { setTimeout as delay } from 'node:timers/promises'
import { runProcess } from '@orca/process-host'
import { macDaemonJobLabel } from './macos-daemon-job-label'

const JOB_QUERY_TIMEOUT_MS = 3_000
/** Half a takeover's budget: a launchctl that needs 4 s each time still answers both its questions. */
const BUDGETED_QUERY_TIMEOUT_MS = 5_000
const JOB_REMOVAL_TIMEOUT_MS = 3_000
const JOB_REMOVAL_POLL_MS = 50
const JOB_RETIREMENT_POLL_MS = 250
const NEVER_RUN_RELEASE_WAIT_MS = 2_000
const JOB_KICKSTART_TIMEOUT_MS = 5_000

export type MacDaemonJobState = 'running' | 'stopped' | 'missing' | 'unverifiable'
/** `unanswered`: launchctl ran out of time, so nothing is known about the job. */
export type MacDaemonStartupJobState = MacDaemonJobState | 'starting' | 'unanswered'

export function parseMacDaemonJobState(
  stdout: string,
  options?: { treatNeverStartedAsStarting?: boolean }
): MacDaemonStartupJobState {
  // Nested resource-pressure states do not describe the job’s process.
  const state = /^\tstate = (.+)$/m.exec(stdout)?.[1]
  if (state === 'running') {
    return 'running'
  }
  if (state === 'not running') {
    if (
      options?.treatNeverStartedAsStarting &&
      /^\truns = 0$/m.test(stdout) &&
      /^\tlast exit code = \(never exited\)$/m.test(stdout)
    ) {
      return 'starting'
    }
    return 'stopped'
  }
  return 'unverifiable'
}

async function queryMacDaemonJobState(
  service: string,
  treatNeverStartedAsStarting: boolean,
  timeoutMs = JOB_QUERY_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<MacDaemonStartupJobState> {
  try {
    const result = await runProcess({
      program: '/bin/launchctl',
      args: ['print', service],
      timeoutMs,
      maxOutputBytes: 128 * 1024,
      signal
    })
    if (result.timedOut) {
      return 'unanswered'
    }
    if (result.outputTruncated) {
      return 'unverifiable'
    }
    if (
      result.code === 113 &&
      result.stderr.includes('Could not find service') &&
      !/Operation not permitted|Permission denied/i.test(result.stderr)
    ) {
      return 'missing'
    }
    if (result.code !== 0) {
      return 'unverifiable'
    }
    return parseMacDaemonJobState(result.stdout, { treatNeverStartedAsStarting })
  } catch {
    return 'unverifiable'
  }
}

export async function readMacDaemonJobState(service: string): Promise<MacDaemonJobState> {
  const state = await queryMacDaemonJobState(service, false)
  return state === 'starting' ? 'stopped' : state === 'unanswered' ? 'unverifiable' : state
}

/** During initial startup wait, treat a never-run RunAtLoad job as starting rather than exited early. */
export function readMacDaemonStartupJobState(
  service: string,
  timeoutMs?: number,
  signal?: AbortSignal
): Promise<MacDaemonStartupJobState> {
  return queryMacDaemonJobState(service, true, timeoutMs, signal)
}

/** What one takeover may wait for a busy launchctl, all its queries together. */
export type LaunchctlBudget = { leftMs: number; untilMs: number; signal?: AbortSignal }

export const isLaunchctlBudgetSpent = (budget: LaunchctlBudget | undefined): boolean =>
  budget !== undefined && Math.min(budget.leftMs, budget.untilMs - Date.now()) <= 0

/** Without a budget one query with the usual limit; with one, an unanswered query is asked again until the budget is spent. */
async function askWithin<Answer>(
  ask: (timeoutMs?: number) => Promise<Answer | 'unanswered'>,
  budget: LaunchctlBudget | undefined
): Promise<Answer | 'unanswered'> {
  if (!budget) {
    return ask()
  }
  let answer: Answer | 'unanswered' = 'unanswered'
  let limitMs = BUDGETED_QUERY_TIMEOUT_MS
  while (answer === 'unanswered' && !isLaunchctlBudgetSpent(budget) && !budget.signal?.aborted) {
    const startedAt = Date.now()
    answer = await ask(Math.min(limitMs, budget.leftMs, budget.untilMs - startedAt))
    const tookMs = Date.now() - startedAt
    budget.leftMs -= tookMs
    console.warn(
      `[daemon] launchctl print took ${tookMs} ms${answer === 'unanswered' ? ', no answer' : ''}`
    )
    limitMs = budget.leftMs
  }
  return answer
}

export async function stopMacDaemonJob(service: string): Promise<void> {
  await runProcess({
    program: '/bin/launchctl',
    args: ['bootout', service],
    timeoutMs: 10_000,
    maxOutputBytes: 8192
  })
  // bootout can return before launchd releases the label for bootstrap.
  const goneByMs = Date.now() + JOB_REMOVAL_TIMEOUT_MS
  while ((await readMacDaemonJobState(service)) !== 'missing') {
    if (Date.now() >= goneByMs) {
      throw new Error('Could not stop the macOS terminal service')
    }
    await delay(JOB_REMOVAL_POLL_MS)
  }
}

/** Start a registered job that launchd never ran; without -k this cannot restart a running one. */
export async function kickstartMacDaemonJob(service: string, deadlineMs: number): Promise<void> {
  try {
    const { code, timedOut, stderr } = await runProcess({
      program: '/bin/launchctl',
      args: ['kickstart', service],
      timeoutMs: Math.max(1, Math.min(JOB_KICKSTART_TIMEOUT_MS, deadlineMs - Date.now())),
      maxOutputBytes: 8192
    })
    if (code !== 0 || timedOut) {
      throw new Error(`launchctl kickstart code=${code} timedOut=${timedOut}: ${stderr.trim()}`)
    }
  } catch (error) {
    console.warn('[daemon] Could not kickstart the macOS terminal service', error)
  }
}

/** Release only missing, stopped or persistently never-run jobs so no process can still start under this label. */
export async function releaseMacDaemonJob(
  service: string,
  waitUntilMs = Date.now(),
  isCanceled?: () => boolean,
  neverRunWaitMs = NEVER_RUN_RELEASE_WAIT_MS,
  budget?: LaunchctlBudget
): Promise<boolean> {
  // Another launch may have just bootstrapped a never-run job, so give it time to spawn.
  const neverRunUntilMs = Math.max(waitUntilMs, Date.now() + neverRunWaitMs)
  const waitEndMs = (state: MacDaemonStartupJobState): number =>
    state === 'starting' ? neverRunUntilMs : state === 'running' ? waitUntilMs : 0
  const ask = (): Promise<MacDaemonStartupJobState> =>
    askWithin<MacDaemonStartupJobState>(
      (timeoutMs) => readMacDaemonStartupJobState(service, timeoutMs, budget?.signal),
      budget
    )
  let state = await ask()
  // Endpoint retirement can precede process exit; never boot out a running or unreadable job.
  while (Date.now() < waitEndMs(state)) {
    await delay(Math.max(1, Math.min(JOB_RETIREMENT_POLL_MS, waitEndMs(state) - Date.now())))
    state = await ask()
  }
  // Keep this read and the bootout adjacent: a never-run job can still spawn at any time.
  if (isCanceled?.() || (state !== 'stopped' && state !== 'starting')) {
    return state === 'missing'
  }
  return stopMacDaemonJob(service).then(
    () => true,
    () => false
  )
}

/** Alternate between primary and `-ho` launchd slots; `null` if neither slot is free. */
export async function pickStagedMacDaemonLabelSuffix(
  userDataPath: string,
  protocolVersion: number,
  primarySuffix?: string,
  budget?: LaunchctlBudget
): Promise<{ suffix: string | undefined } | 'unanswered' | null> {
  const standbySuffix = `${primarySuffix ?? 'primary'}-ho`
  if (process.platform !== 'darwin' || typeof process.getuid !== 'function') {
    return { suffix: standbySuffix }
  }
  const domain = `gui/${process.getuid()}`
  const primaryService = `${domain}/${macDaemonJobLabel(userDataPath, protocolVersion, primarySuffix)}`
  const standbyService = `${domain}/${macDaemonJobLabel(userDataPath, protocolVersion, standbySuffix)}`
  return askWithin<{ suffix: string | undefined } | null>(async (timeoutMs) => {
    const [primaryState, standbyState] = await Promise.all([
      readMacDaemonStartupJobState(primaryService, timeoutMs, budget?.signal),
      readMacDaemonStartupJobState(standbyService, timeoutMs, budget?.signal)
    ])
    if (primaryState === 'missing' || primaryState === 'stopped') {
      return { suffix: primarySuffix }
    }
    if (standbyState === 'missing' || standbyState === 'stopped') {
      return { suffix: standbySuffix }
    }
    // The launch releases a never-run slot only after it stays never-run.
    if (primaryState === 'starting') {
      return { suffix: primarySuffix }
    }
    if (standbyState === 'starting') {
      return { suffix: standbySuffix }
    }
    return primaryState === 'unanswered' || standbyState === 'unanswered' ? 'unanswered' : null
  }, budget)
}
