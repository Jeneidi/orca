// LAB ONLY. TAKEOVER.md, "Faults": node edge.mjs <round> <kill|quit|twice|changed|seedbad|update|full ...>
import { spawn } from 'node:child_process'
import * as fs from 'node:fs'
import { join } from 'node:path'
import * as L from './lib.mjs'
const { say, sleep, j, need, until, alive, Orca } = L,
  { OUT } = process.env
const [round, ...kinds] = process.argv.slice(2)
const READY = /host copy is checked and ready for a takeover/,
  FIX_FAILED = /Could not prepare the macOS terminal host copy[^\n]*/,
  REFUSED = /terminal host fallback reason=[^\n]*/
const rootOf = (ud) => join(ud, 'daemon-host/macos')
const names = (ud) => {
  try {
    return fs.readdirSync(rootOf(ud)).filter((n) => n.startsWith('terminal-host-'))
  } catch {
    return []
  }
}
const staging = (ud) => names(ud).filter((n) => n.includes('.staging-'))
const published = (ud) => names(ud).filter((n) => !n.includes('.staging-') && !n.includes('.lock'))
const bundle = (ud, n) => join(rootOf(ud), n, 'app.noindex/Orca Agents.app')
const cdhash = (b) =>
  /^CDHash=([0-9a-f]+)$/m.exec(L.sh('/usr/bin/codesign', ['-dvvv', b]).stderr)?.[1]
const verifies = (b) => L.sh('/usr/bin/codesign', ['--verify', '--strict', b]).status === 0
const hashOf = (v) => cdhash(join(L.LAB, 'dl', v, 'Orca.app/Contents/Helpers/Orca Agents.app'))
const services = (ud) =>
  L.procs().filter((p) => /daemon-entry/.test(p.cmd ?? '') && (p.cmd ?? '').includes(ud))
const spoil = (b) =>
  fs.appendFileSync(join(b, 'Contents/Resources/daemon/out/main/daemon-entry.js'), '\n// changed\n')
const took = (log) => /Live handover completed/.test(log)

/** `today-<fault>` runs the same steps from one published version to the next. */
async function session(name) {
  // `main-<fault>`: the main under the fix, which copies as today's code does.
  const isToday = /^(today|main)-/.test(name),
    kind = name.replace(/^(today|main)-/, '').replace(/^quit-cut.*/, 'quit')
  const [OLD, TAKE, TAKE2] = name.startsWith('main-')
    ? [process.env.OLD, process.env.MAINUP]
    : isToday
      ? kind === 'update'
        ? [process.env.PREV, process.env.OLD, process.env.LATEST]
        : [process.env.OLD, process.env.LATEST]
      : [process.env.OLD, process.env.TAKE, process.env.TAKE2]
  // Today's code makes no copy in the background, so its refusal is the outcome.
  const FAILED = isToday ? REFUSED : FIX_FAILED
  const id = `${round}-e-${name}`,
    r = {
      id,
      kind: name,
      versions: [OLD, TAKE, TAKE2],
      round: +round,
      os: `${process.platform}-${process.arch}`,
      steps: [],
      notes: {}
    },
    n = r.notes
  const at = join(L.LAB, 'p', id)
  let image
  if (kind === 'full') {
    image = join(L.LAB, `${id}.dmg`)
    fs.mkdirSync(at, { recursive: true })
    need(
      L.sh('/usr/bin/hdiutil', [
        'create',
        '-size',
        '1500m',
        '-fs',
        'APFS',
        '-volname',
        'small',
        image
      ]).status === 0,
      'image'
    )
    const m = L.sh('/usr/bin/sudo', [
      '/usr/bin/hdiutil',
      'attach',
      image,
      '-nobrowse',
      '-owners',
      'on',
      '-mountpoint',
      at
    ])
    need(m.status === 0, `attach ${m.stderr}`)
    need(
      L.sh('/usr/bin/sudo', ['/usr/sbin/chown', `${process.getuid()}:${process.getgid()}`, at])
        .status === 0,
      'owner of the small disk'
    )
    n.mount = L.sh('/sbin/mount', [])
      .stdout.split('\n')
      .find((x) => x.includes(at))
  }
  const o = new Orca(L.newProfile(id)),
    ud = o.ud
  const step = async (name, f) => {
    const t = Date.now()
    try {
      const v = await Promise.race([
        f(),
        sleep(600000).then(() => need(false, 'no end after 10 minutes'))
      ])
      r.steps.push({ name, ok: true, ms: Date.now() - t })
      say('PASS', id, name, j(v ?? '', 900))
    } catch (e) {
      r.steps.push({ name, ok: false, error: String(e.message ?? e).slice(0, 1200) })
      say('FAIL', id, name, String(e.stack ?? e).slice(0, 1500))
      throw e
    }
  }
  const handle = async () =>
    (
      await until(
        'the terminal',
        async () => (await o.rpc('terminal.list', {})).terminals[0],
        30000
      )
    ).handle
  const ask = async () => {
    const f = join(o.x, 'a.pid')
    fs.rmSync(f, { force: true })
    await o.rpc('terminal.send', {
      terminal: await handle(),
      text: `echo "$$ $LABVAR" > "${f}"`,
      enter: true
    })
    return until(
      'the shell answers',
      () => fs.existsSync(f) && fs.readFileSync(f, 'utf8').trim(),
      60000
    )
  }
  /** What the app would restore its windows from. */
  const windowList = () => {
    const f = join(ud, 'profiles/local-default/window-list.json')
    try {
      return {
        windows: JSON.parse(fs.readFileSync(f, 'utf8')).windows.length,
        at: fs.statSync(f).mtimeMs
      }
    } catch (e) {
      return { error: e.code ?? e.message }
    }
  }
  n.windows = []
  let shell
  const same = async () => {
    const now = await ask()
    need(now === shell, `the shell was ${shell}, is ${now}`)
  }
  let mark = 0
  const log = () => o.log.slice(mark)
  const open = async () => {
    mark = o.log.length
    await o.open()
  }
  const quit = async () => {
    const q = await o.quit()
    need(!q.forced, `the app did not quit ${j(q)}`)
    return q.ms
  }
  const target = kind === 'update' ? TAKE2 : TAKE
  try {
    await step('old version with a terminal at work', async () => {
      L.install(OLD)
      await o.open()
      await sleep(3000)
      await o.rpc(
        'terminal.create',
        { worktree: `id:${o.wt}`, title: 'a', focus: true, presentation: 'focused' },
        60000
      )
      await sleep(1500)
      await o.rpc('terminal.send', { terminal: await handle(), text: 'LABVAR=v-a', enter: true })
      shell = await ask()
      need(/^\d+ v-a$/.test(shell), shell)
      need(services(ud).length === 1, j(services(ud)))
      n.service = services(ud)[0].pid
      // A service started by the app itself is not what a takeover meets on a user's Mac.
      n.byLaunchd = published(ud).some((x) => services(ud)[0].cmd.includes(x))
      n.firstRefusal = REFUSED.exec(o.log)?.[0].slice(0, 200)
      await quit()
      n.windows.push(windowList())
      need(
        kind !== 'full' || n.byLaunchd,
        `RIG: macOS runs no service from the small disk ${n.firstRefusal}`
      )
      L.install(TAKE)
      return { shell, had: names(ud), byLaunchd: n.byLaunchd, windows: n.windows }
    })
    await step(`fault: ${kind}`, async () => {
      if (kind === 'kill') {
        const opening = open().catch((e) => (n.openError = e.message))
        const [name] = await until(
          'a staging copy',
          () => staging(ud).length && staging(ud),
          180000,
          10
        )
        const pid = +name.split('.staging-')[1].split('-')[0]
        L.kill(pid)
        await sleep(1500)
        n.hit = staging(ud).length > 0
        await opening
        o.app?.close().catch(() => {})
        need(!alive(pid) && alive(n.service), 'the app is still there or the service is gone')
        need(
          !published(ud).includes(`terminal-host-${hashOf(TAKE)}`) || !n.hit,
          'a half-made copy was published'
        )
        return { killed: pid, left: names(ud) }
      }
      if (kind === 'quit') {
        await open()
        await until(
          'a staging copy',
          () => staging(ud).length || READY.test(log()) || took(log()),
          180000,
          10
        )
        n.hit = staging(ud).length > 0
        n.tookBeforeQuit = took(log())
        const ms = (n.quitMs = await quit())
        n.tookWhileQuitting = !n.tookBeforeQuit && took(log())
        n.interrupted =
          n.hit &&
          n.byLaunchd &&
          !took(log()) &&
          !published(ud).includes(`terminal-host-${hashOf(TAKE)}`)
        const mine = L.procs().filter((p) => /codesign/.test(p.cmd) && p.cmd.includes(ud))
        return {
          hit: n.hit,
          interrupted: n.interrupted,
          byLaunchd: n.byLaunchd,
          tookBeforeQuit: n.tookBeforeQuit,
          tookWhileQuitting: n.tookWhileQuitting,
          quitMs: ms,
          left: names(ud),
          codesign: mine
        }
      }
      if (kind === 'twice') {
        const opening = open()
        opening.catch(() => {})
        // The first start holds Orca's single-instance lock, so the second is the one that must give way.
        await until(
          'RIG: the first start holds the lock',
          () => fs.lstatSync(join(ud, 'SingletonLock'), { throwIfNoEntry: false }),
          60000,
          5
        )
        const second = spawn(
          L.EXE,
          ['--password-store=basic', '--use-mock-keychain', '-ApplePersistenceIgnoreState', 'YES'],
          { env: o.env, stdio: ['ignore', 'pipe', 'pipe'] }
        )
        let said = ''
        second.stdout.on('data', (d) => (said += d))
        second.stderr.on('data', (d) => (said += d))
        await opening.catch((e) => {
          second.kill('SIGKILL')
          need(
            !/single-instance/.test(e.message),
            'RIG: the first start lost the lock to the second'
          )
          throw e
        })
        await until(
          'the copy or a takeover',
          () => READY.test(log() + said) || took(log() + said) || (isToday && REFUSED.test(log())),
          240000
        )
        n.hit = true
        // The second start must give way by itself, with Orca's exit code for a held lock.
        const ended = () => second.exitCode !== null || second.signalCode !== null
        await until('the second start ends by itself', ended, 30000).catch(() => {})
        n.second = { code: second.exitCode, signal: second.signalCode }
        n.secondSaid = said.slice(-600)
        if (!ended()) {
          second.kill('SIGKILL')
        }
        need(
          n.second.code === 3 && /single-instance/.test(said),
          `the second start did not give way: ${j(n.second)} ${n.secondSaid}`
        )
        await same()
        await quit()
        return { second: n.second, left: names(ud) }
      }
      if (kind === 'changed') {
        await open()
        await until('the copy', () => READY.test(log()) || took(log()), 240000)
        need(!took(log()), 'taken over at once, so no unused copy to change')
        await quit()
        const b = bundle(ud, `terminal-host-${hashOf(TAKE)}`)
        spoil(b)
        need(!verifies(b), 'the changed copy still verifies')
        n.hit = true
        await open()
        await sleep(15000)
        need(!took(log()) && alive(n.service), 'took over on a changed copy')
        await until('a good copy', () => READY.test(log()), 240000)
        need(verifies(b), 'the changed copy was kept')
        await same()
        await quit()
        return
      }
      if (kind === 'seedbad') {
        // As an Orca without records may have left it.
        const dir = join(rootOf(ud), `terminal-host-${hashOf(TAKE)}`, 'app.noindex')
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
        const b = join(dir, 'Orca Agents.app')
        need(
          L.sh('/bin/cp', ['-Rc', join(L.APP, 'Contents/Helpers/Orca Agents.app'), b]).status === 0,
          'copy'
        )
        spoil(b)
        need(!verifies(b), 'the changed copy still verifies')
        n.hit = true
        await open()
        await until(
          'its outcome',
          () => READY.test(log()) || took(log()) || (isToday && REFUSED.test(log())),
          240000
        )
        n.good = verifies(b)
        n.ranChanged = !n.good && services(ud).some((p) => p.cmd.includes(hashOf(TAKE)))
        need(n.good, `the changed copy was kept, a service runs from it: ${n.ranChanged}`)
        await same()
        await quit()
        return
      }
      if (kind === 'update') {
        const opening = open()
        // Seen before the replacement; afterwards it may be cleaned up already.
        n.seen = await until('a staging copy', () => staging(ud).length && staging(ud), 180000, 5)
        n.hit = true
        L.install(TAKE2)
        await opening.catch((e) => (n.openError = e.message))
        await until(
          'its outcome',
          () => READY.test(log()) || FAILED.test(log()) || took(log()),
          330000
        ).catch((e) => (n.noOutcome = e.message))
        n.said = FAILED.exec(log())?.[0].slice(0, 300) ?? (took(log()) ? 'took over' : 'ready')
        const q = await o.quit()
        need(alive(+shell.split(' ')[0]), 'the shell is gone')
        return { hit: n.hit, said: n.said, quit: q }
      }
      if (kind === 'full') {
        const free = () => +L.sh('/bin/df', ['-m', ud]).stdout.split('\n')[1].split(/\s+/)[3]
        const before = free()
        need(before > 100, `free ${before} MB`)
        L.sh('/bin/dd', [
          'if=/dev/urandom',
          `of=${join(ud, 'filler')}`,
          'bs=1048576',
          `count=${before - 60}`
        ])
        n.free = [before, free()]
        await open()
        await until('the failure', () => FAILED.test(log()), 330000)
        n.hit = true
        n.said = log().slice(log().search(FAILED), log().search(FAILED) + 500)
        n.listNotSaved = (log().match(/Failed to persist open windows/g) ?? []).length
        n.windows.push(windowList())
        need(alive(n.service) && !took(log()), 'the old service is gone')
        need(
          !published(ud).includes(`terminal-host-${hashOf(TAKE)}`) && !staging(ud).length,
          `left ${names(ud)}`
        )
        await same()
        await quit()
        n.windows.push(windowList())
        fs.rmSync(join(ud, 'filler'))
        return { free: n.free, said: n.said }
      }
    })
    await step('taken over within two more opens', async () => {
      if (kind === 'update') {
        L.install(TAKE2)
      }
      n.opens = []
      n.tookInFault = took(o.log)
      for (let i = 1; i <= 2; i++) {
        await open()
        need(o.version === target, `version ${o.version}`)
        await until(
          'its decision',
          () =>
            took(log()) ||
            READY.test(log()) ||
            (isToday && REFUSED.test(log())) ||
            o.daemons()[0]?.app === target,
          240000
        )
        await sleep(4000)
        await same()
        const d = o.daemons()
        n.opens.push({ took: took(log()), daemons: d })
        need(d.length === 1 && services(ud).length === 1, j([d, services(ud)]))
        await quit()
        n.windows.push(windowList())
        if (d[0].app === target) {
          // Proof of a takeover, whenever it happened: its log line and another service process.
          need(took(o.log), 'the new version runs, but no takeover was logged')
          need(
            d[0].pid !== n.service && !alive(n.service),
            `the old service ${n.service} still runs`
          )
          return { tookInFault: n.tookInFault, opens: n.opens }
        }
      }
      throw new Error(`still the old service ${j(n.opens)}`)
    })
    await step('only good copies are left', async () => {
      const left = published(ud).map((x) => ({
        x,
        right: x === `terminal-host-${cdhash(bundle(ud, x))}`,
        verifies: verifies(bundle(ud, x))
      }))
      need(left.length > 0 && left.every((x) => x.right && x.verifies), j(left))
      need(!staging(ud).length, `staging left ${staging(ud)}`)
      const [s] = services(ud)
      need(
        s.cmd.includes(`terminal-host-${hashOf(target)}`),
        `the service runs from ${s.cmd.slice(0, 300)}`
      )
      return left
    })
  } catch (e) {
    r.stopped = String(e.message ?? e).slice(0, 400)
  } finally {
    fs.writeFileSync(join(OUT, `${id}-app.log`), o.log.slice(-3e6))
    fs.writeFileSync(join(OUT, `${id}.json`), JSON.stringify(r, null, 1))
    try {
      o.destroy()
      L.kill(+shell?.split(' ')[0])
    } catch (e) {
      say('destroy', e.message)
    }
    if (image) {
      await sleep(2000)
      L.sh('/usr/bin/hdiutil', ['detach', at, '-force'])
    }
  }
  const isCut = name.includes('quit-cut')
  const verdict = /RIG: /.test(r.stopped)
    ? 'NOT TESTED'
    : r.stopped
      ? 'NOT PASSED'
      : !n.hit
        ? 'NOT TESTED, the moment was missed'
        : isCut && !n.interrupted
          ? 'passed, but does not count: the quit interrupted no copy, or launchd had not started the service'
          : 'PASS'
  say(`EDGE ${r.os} ${id}: ${verdict}`, r.stopped ?? '')
  return { isDone: Boolean(r.stopped) || n.interrupted === true }
}
for (const k of kinds) {
  // `quit-cut`: fresh profiles until a quit interrupts the copy; the first failure ends it too.
  for (let i = 1; i <= (k.endsWith('quit-cut') ? 6 : 1); i++) {
    const { isDone } = await session(k.endsWith('quit-cut') ? `${k}-${i}` : k).catch((e) => {
      say(`EDGE ${process.platform}-${process.arch} ${round}-e-${k}: NOT PASSED`, e.stack)
      return { isDone: true }
    })
    if (isDone) {
      break
    }
  }
}
process.exit(0)
