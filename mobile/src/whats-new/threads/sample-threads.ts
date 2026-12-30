import type { AgentListRow } from '../../agents/agent-list-rows'

type Sample = {
  workspace: string
  chat: string
  agent: 'claude' | 'codex'
  state: 'waiting' | 'working' | 'done' | 'idle'
  minutesAgo: number
  pullRequest?: { number: number; state: 'open' | 'merged' }
}

const MINUTE = 60_000
/** The announcement loads as it is about to show, so its times read as now. */
export const drawnAt = Date.now()

/** A made-up thread in the shape the Threads list draws. */
function sampleThread(sample: Sample): AgentListRow {
  const at = drawnAt - sample.minutesAgo * MINUTE
  const { state } = sample
  return {
    key: sample.workspace,
    hostId: 'sample',
    title: sample.chat,
    forked: false,
    dotState: state,
    timeAt: at,
    placedAt: at,
    stale: false,
    offline: false,
    unread: state === 'done',
    place: 'open',
    clearable: false,
    depth: 0,
    workers: [],
    entry: {
      worktreeId: sample.workspace,
      workspaceName: sample.workspace,
      repo: 'acme-web',
      branch: 'main',
      pullRequest: sample.pullRequest,
      agent: {
        paneKey: sample.workspace,
        parentPaneKey: null,
        state: state === 'idle' ? 'done' : state,
        agentType: sample.agent,
        prompt: sample.chat,
        taskTitle: null,
        displayName: null,
        lastAssistantMessage: null,
        toolName: null,
        toolInput: null,
        interrupted: false,
        stateStartedAt: at,
        updatedAt: at
      }
    }
  }
}

export const NEEDS_YOU = [
  sampleThread({
    workspace: 'Safari checkout fix',
    chat: 'Keep focus on the card field',
    agent: 'claude',
    state: 'waiting',
    minutesAgo: 4
  }),
  sampleThread({
    workspace: 'Invoice PDF export',
    chat: 'Pick a page size for exports',
    agent: 'codex',
    state: 'waiting',
    minutesAgo: 11
  })
]

/** The one that gets swiped, finished, and offered again. */
export const FINISHED = sampleThread({
  workspace: 'Search ranking',
  chat: 'Boost exact title matches',
  agent: 'claude',
  state: 'done',
  minutesAgo: 18,
  pullRequest: { number: 482, state: 'open' }
})

export const RECENT = [
  sampleThread({
    workspace: 'Billing webhooks',
    chat: 'Retry failed Stripe events',
    agent: 'codex',
    state: 'working',
    minutesAgo: 9
  }),
  FINISHED,
  sampleThread({
    workspace: 'Onboarding screens',
    chat: 'Rewrite the first three steps',
    agent: 'claude',
    state: 'working',
    minutesAgo: 26
  }),
  sampleThread({
    workspace: 'Flaky login test',
    chat: 'Wait for the session cookie',
    agent: 'codex',
    state: 'done',
    minutesAgo: 42,
    pullRequest: { number: 479, state: 'merged' }
  }),
  sampleThread({
    workspace: 'Dark mode tokens',
    chat: 'Check contrast on muted text',
    agent: 'claude',
    state: 'idle',
    minutesAgo: 190
  })
]
