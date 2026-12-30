/* oxlint-disable no-unused-vars, prefer-template, curly, unicorn/prefer-array-flat-map -- throwaway check scripts, never merged */
import fs from 'node:fs'
import {
  RUN,
  run,
  log,
  check,
  control,
  server,
  until,
  waitServer,
  sleep,
  addRepo,
  readUsage,
  settings,
  launch,
  send,
  type,
  idle,
  acctOf,
  active,
  sessions,
  reveal,
  shot,
  ev,
  p,
  tail,
  accounts,
  pane,
  expand,
  text,
  usageMenu,
  back,
  select,
  size,
  noOldName,
  esc,
  rpc,
  clear,
  paneHandle,
  providerSwitch
} from './lib.mjs'
const F = RUN + '/ids.json',
  save = (x) => fs.writeFileSync(F, JSON.stringify({ ...load(), ...x })),
  load = () => (fs.existsSync(F) ? JSON.parse(fs.readFileSync(F)) : {})
const limit = (prov, ...ids) =>
  control((c) => {
    for (const k of ['A', 'B', 'C']) {
      const a = c[prov].accounts[k]
      a.limited = ids.includes(k)
      a.pct5h = ids.includes(k) ? 100 : 9
      a.resetAtSec = Math.floor(Date.now() / 1000) + 5400
    }
  })
const conts = (from, prov, acct) =>
  server()
    .slice(from)
    .filter((e) => e.event === 'input' && e.provider === prov && e.account === acct && !e.aux)
const ID = {
  claude: { A: 'qa-claude-a', B: 'qa-claude-b', C: 'qa-claude-c' },
  codex: { A: 'fake-acct-a', B: 'fake-acct-b', C: 'fake-acct-c' }
}
// On this Windows runner a Codex terminal stays at its limit on main as well, so only its chat is judged there.
const both = (prov) => !(process.platform === 'win32' && prov === 'codex')
const hit = async (prov, word) => {
  const s = load(),
    m = server().length
  await send(s[prov].sid, `Chat ${word}`)
  if (both(prov)) await type(await paneHandle(s[prov + 'T']), `Terminal ${word}`)
  for (const w of both(prov) ? ['Chat', 'Terminal'] : ['Chat'])
    await waitServer(
      (e) => e.status === 429 && e.provider === prov && e.lastUser.includes(`${w} ${word}`),
      m,
      45000,
      `${prov} ${w} limit`
    )
  return m
}
const moved = async (prov, to, m) => {
  const need = both(prov) ? 2 : 1
  await until(() => conts(m, prov, to).length >= need, 60000, `${prov} on ${to}`)
  await sleep(6000)
  const n = conts(m, prov, to)
  check(
    `${prov}: ${need === 2 ? 'chat and terminal each' : 'chat'} went on once on ${to}`,
    n.length === need &&
      acctOf(load()[prov].sid) === ID[prov][to] &&
      (await active(prov)) === ID[prov][to],
    n.map((e) => e.lastUser.slice(0, 60))
  )
}
const stayed = async (prov, at, m, why) => {
  const other = ['A', 'B', 'C'].filter((x) => x !== at).flatMap((x) => conts(m, prov, x))
  check(
    `${prov}: ${why}`,
    !other.length &&
      acctOf(load()[prov].sid) === ID[prov][at] &&
      (await active(prov)) === ID[prov][at],
    { sentElsewhere: other.length, account: acctOf(load()[prov].sid), active: await active(prov) }
  )
}
const terminalFacts = async (a) => {
  const t = load()[a + 'T']
  const h = await paneHandle(t)
  const l = await rpc('terminal.list', {})
  const row = (l.terminals ?? l.items ?? []).find((x) => x.handle === h)
  log(a, 'terminal', { asked: t.handle, now: h }, row ?? 'no row')
  log(
    a,
    'screen',
    (await tail(h))
      .split('\n')
      .filter((x) => x.trim())
      .slice(-14)
  )
}
const TODAY = process.env.TODAY === '1'
const expect = (name, ok, facts) => (TODAY ? log('TODAY', ok, name, facts) : check(name, ok, facts))
const choice = async () => {
  const x = await settings()
  return { main: x.automaticAccountSwitching, by: x.automaticAccountSwitchingByProvider ?? {} }
}
const only = async (prov) => {
  const c = await choice()
  const other = prov === 'codex' ? 'claude' : 'codex'
  return c.main === true && c.by[prov] === false && c.by[other] !== false
}
await run({
  async start() {
    await settings({
      agentDefaultSurface: 'chat',
      nativeChatProviders: { claude: true, codex: true, antigravity: false }
    })
    await addRepo()
    await readUsage()
    const m = server().length
    const r = {}
    for (const a of ['claude', 'codex']) {
      r[a] = await launch(a, 'chat', `Hello ${a} chat`, a === 'claude' ? 'focused' : 'background')
      r[a + 'T'] = await launch(a, 'terminal', `Hello ${a} terminal`)
    }
    save(r)
    for (const a of ['claude', 'codex'])
      for (const w of ['chat', 'terminal'])
        await waitServer(
          (e) =>
            e.event === 'input' &&
            e.provider === a &&
            e.account === 'A' &&
            e.lastUser.includes(`Hello ${a} ${w}`),
          m,
          45000,
          `${a} ${w} first turn`
        )
    await idle(r.claude.sid)
    await idle(r.codex.sid)
    await sleep(2500)
    check('real Claude and Codex answered in chat and terminal on account A', true)
  },
  // Switching is on and no account has room: the chat stops, and its card offers the choice.
  async chatOff() {
    limit('codex', 'A', 'B', 'C')
    await readUsage()
    const s = load()
    const m = server().length
    await send(s.codex.sid, 'Chat all spent')
    await waitServer(
      (e) => e.status === 429 && e.provider === 'codex' && e.lastUser.includes('Chat all spent'),
      m,
      45000,
      'codex limit'
    )
    await reveal(s.codex.sid, 'Hello codex chat')
    const toggle = p.locator('[data-native-chat-usage-card] [role=switch]').first()
    await toggle.waitFor({ timeout: 30000 })
    check('codex card: Auto-switch is on', (await toggle.getAttribute('aria-checked')) === 'true')
    await shot('codex-card-on')
    await toggle.click()
    await until(async () => (await toggle.getAttribute('aria-checked')) === 'false', 15000, 'off')
    await sleep(1000)
    await shot('codex-card-off')
    expect('turned off in the Codex chat: only Codex is off', await only('codex'), await choice())
    limit('claude', 'A')
    const mc = await hit('claude', 'one')
    if (TODAY) {
      await sleep(20000)
      log(
        'TODAY claude sent on B',
        conts(mc, 'claude', 'B').length,
        'active',
        await active('claude')
      )
    } else await moved('claude', 'B', mc)
    limit('codex', 'A', 'C')
    await readUsage()
    await sleep(12000)
    await stayed('codex', 'A', m, 'off in its chat, stays on A although B has room')
    if (!TODAY) {
      await reveal(s.codex.sid, 'Hello codex chat')
      const m2 = server().length
      await toggle.click()
      await until(() => conts(m2, 'codex', 'B').length > 0, 60000, 'codex on B')
      const c = await choice()
      check(
        'turned on again in the Codex chat: both on, the chat goes on once on B',
        c.main === true &&
          c.by.codex !== false &&
          c.by.claude !== false &&
          conts(m2, 'codex', 'B').filter((e) => e.lastUser.startsWith('Continue where')).length ===
            1,
        c
      )
      await shot('codex-on-again')
    }
  },
  // Claude's card has the clock with its menu instead.
  async clock() {
    if (TODAY) {
      await accounts()
      const main = p.locator('#accounts-automatic-switch [role=switch]').first()
      if ((await main.getAttribute('aria-checked')) !== 'true') await main.click()
      await sleep(1500)
    }
    limit('claude', 'A', 'B', 'C')
    await readUsage()
    const s = load()
    const m = server().length
    await send(s.claude.sid, 'Chat all spent')
    await waitServer(
      (e) => e.status === 429 && e.provider === 'claude' && e.lastUser.includes('Chat all spent'),
      m,
      45000,
      'claude limit'
    )
    await reveal(s.claude.sid, 'Hello claude chat')
    const clock = p.locator('[data-native-chat-usage-card] button:has(svg.lucide-clock)').first()
    const resume = p.locator('[role=menuitemradio]').filter({ hasText: 'Resume when usage resets' })
    // The chat may first try the last account; its card stays once that is spent too.
    await until(
      async () => {
        if (await clock.isVisible().catch(() => false))
          await clock.click({ timeout: 1500 }).catch(() => {})
        await sleep(700)
        return resume.isVisible().catch(() => false)
      },
      90000,
      'clock menu'
    )
    await shot('claude-clock')
    await resume.click()
    await sleep(2500)
    expect(
      'Resume when usage resets in the Claude clock: only Claude is off',
      await only('claude'),
      await choice()
    )
    if (TODAY) return
    limit('codex', 'B')
    const mx = server().length
    await readUsage()
    await send(s.codex.sid, 'Chat two')
    await until(
      () => conts(mx, 'codex', 'A').length + conts(mx, 'codex', 'C').length > 0,
      60000,
      'codex moved'
    )
    check(
      'codex still switches at its next limit',
      (await active('codex')) !== ID.codex.B,
      await active('codex')
    )
    await accounts()
    const t = await text('#accounts-automatic-switch')
    await shot('page-off-for-claude')
    check(
      'page says Off for Claude, and nothing about Codex',
      /Off for Claude/.test(t) && !/Codex/.test(t),
      t
    )
  },
  // In the WSL view the choice belongs to the Windows accounts, so it isn't offered there.
  async wslView() {
    if (process.platform !== 'win32') return
    // An intro window can open late and cover Settings.
    await until(
      async () => {
        await p.keyboard.press('Escape')
        await sleep(500)
        await accounts().catch(() => {})
        return (await p.locator('#accounts-codex').count()) > 0
      },
      60000,
      'accounts page'
    )
    const view = async (name) => {
      const b = p
        .getByRole('radio', { name })
        .or(p.getByRole('tab', { name }))
        .or(p.getByRole('button', { name, exact: true }))
        .first()
      await b.click()
      await sleep(3000)
    }
    const NAMES = {
      codex: 'Codex',
      claude: 'Claude',
      antigravity: 'Antigravity',
      opencode: 'OpenCode'
    }
    const look = async (where) => {
      const out = {}
      for (const [id, name] of Object.entries(NAMES)) {
        const b = p
          .locator(`#accounts-${id} [data-provider-actions] button[aria-label="${name} settings"]`)
          .first()
        if (!(await b.count())) {
          out[id] = 'no settings button'
          continue
        }
        // Rows without a login are folded away under More providers.
        await b.evaluate((e) => e.click())
        await sleep(700)
        out[id] = /Switch accounts automatically/.test(await text('[role=dialog]'))
          ? 'switch'
          : 'no switch'
        if (id === 'codex' || id === 'opencode') await shot(`dialog-${id}-${where}`)
        if (id === 'opencode' && where === 'wsl' && out[id] === 'switch') {
          const s = p.locator('[role=dialog] [role=switch]').first()
          await s.click()
          await sleep(1200)
          const off = await choice()
          await s.click()
          await sleep(1200)
          const on = await choice()
          out.works = off.by.opencode === false && on.by.opencode !== false && on.main === true
        }
        await esc()
      }
      return out
    }
    const windows = await look('windows')
    await view('WSL')
    const wsl = await look('wsl')
    check(
      'Windows view: the switch is in the settings of Codex, Claude and OpenCode',
      ['codex', 'claude', 'opencode'].every((k) => windows[k] === 'switch'),
      windows
    )
    check(
      'WSL view: no switch for Codex, Claude and Antigravity',
      ['codex', 'claude', 'antigravity'].every((k) => wsl[k] !== 'switch'),
      wsl
    )
    check(
      'WSL view: OpenCode settings open, and their switch works',
      wsl.opencode === 'switch' && wsl.works === true,
      wsl
    )
    await view('Windows')
  },
  async german() {
    await settings({ uiLanguage: 'de' })
    await p.reload()
    await p.waitForFunction(() => window.api?.runtime?.call, null, { timeout: 20000 })
    await sleep(3000)
    await size(1280)
    await clear()
    await until(
      async () => {
        await p.keyboard.press('Escape')
        await sleep(600)
        const nav = p
          .locator('button,[role=tab]')
          .filter({ hasText: /^Konten bei KI-Anbietern$/ })
          .first()
        if (!(await nav.isVisible().catch(() => false))) {
          await ev(() => document.querySelector('button[aria-label="Einstellungen"]')?.click())
          await sleep(1300)
        }
        await nav.click({ timeout: 1500 }).catch(() => {})
        await sleep(800)
        return (await p.locator('#accounts-codex').count()) > 0
      },
      60000,
      'German accounts page'
    )
    await sleep(800)
    await readUsage()
    for (const a of ['codex', 'claude']) await expand(a, false)
    await size(500)
    await p.mouse.move(2, 2)
    await shot('german-500')
    const r = await ev(() =>
      ['codex', 'claude'].map((a) => {
        const h = document.querySelector(`#accounts-${a} [data-slot=collapsible-trigger]`)
        return {
          text: h.innerText.replace(/\n+/g, ' | '),
          bars: [...h.querySelectorAll('.h-1')]
            .filter((e) => e.offsetWidth)
            .map((e) => e.offsetWidth),
          over: h.scrollWidth > h.clientWidth + 1
        }
      })
    )
    expect(
      'German at 500 px: bars 72 px wide, as in English',
      r.every(
        (x) =>
          x.bars.length === 2 &&
          x.bars.every((b) => b === 72) &&
          !x.over &&
          /verbraucht/.test(x.text)
      ),
      r
    )
  }
})
