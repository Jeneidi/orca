// node judge-takeover.mjs <dir...>: applies TAKEOVER.md
import * as fs from 'node:fs'
import { join } from 'node:path'
const all = process.argv.slice(2).flatMap((d) =>
  fs
    .readdirSync(d, { recursive: true })
    .filter((f) => /(^|[\\/])[1-9]\d*-t-\w+\.json$/.test(f))
    .map((f) => JSON.parse(fs.readFileSync(join(d, f), 'utf8')))
)
const KINDS = [
  'control',
  'upgrade',
  'reverse',
  'main',
  'mainrev',
  'pub',
  'pubbusy',
  'mainup',
  'mainupbusy',
  'controlbusy',
  'fixup',
  'fixupbusy',
  'fixself',
  'fixselfbusy'
]
/** How much later `a` is than `b`: the median of all pairs, and what the true value lies above and below with 95 % each. */
const later = (a, b) => {
  const d = a.flatMap((x) => b.map((y) => x - y)).sort((x, y) => x - y)
  const k = Math.floor(
    d.length / 2 - 1.645 * Math.sqrt((d.length * (a.length + b.length + 1)) / 12)
  )
  return k < 1
    ? { mid: d[d.length >> 1], low: -Infinity, high: Infinity }
    : { mid: d[d.length >> 1], low: d[k - 1], high: d[d.length - k] }
}
{
  const at = (from) => Array.from({ length: 12 }, (_, i) => from + i * 100)
  if (!(later(at(6300), at(5000)).low > 0 && later(at(5000), at(5000)).low < 0)) {
    throw new Error('the comparison is blind')
  }
}
const ROWS = { arm64: { light: 12, busy: 12 }, x64: { light: 6, busy: 4 } }
const tally = (a) => a.reduce((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})
for (const os of [...new Set(all.map((r) => r.os))].sort()) {
  const of = (k) => all.filter((r) => r.os === os && r.kind === k).sort((a, b) => a.round - b.round)
  const block = [],
    unproven = [],
    also = [],
    failedAt = {},
    hashes = {}
  const hasFix = all.some((r) => r.os === os && r.kind.startsWith('fix')),
    today = []
  // A process kind, or a number of them, that no control session leaves.
  const most = {}
  for (const r of [...of('control'), ...of('controlbusy')]) {
    for (const [k, v] of Object.entries(tally(r.notes.left ?? []))) {
      most[k] = Math.max(most[k] ?? 0, v)
    }
  }
  console.log(`\n== ${os}; left after control ${JSON.stringify(most)}`)
  for (const k of KINDS) {
    const s = of(k)
    if (!s.length && (/^(main|pub|fix|controlbusy)/.test(k) || of('pub').length || hasFix)) {
      continue
    }
    const took = s.filter((r) => r.notes.took).length
    console.log(
      `${k}: ${s.length} sessions, steps ${s.flatMap((r) => r.steps).filter((x) => x.ok).length} of ${s.flatMap((r) => r.steps).length}, took over in ${took}`
    )
    const found = []
    for (const r of s) {
      const n = r.notes
      for (const i of [n.install1, ...n.opens.map((e) => e.install)].filter(Boolean)) {
        ;(hashes[i.v] ??= new Set()).add(i.runtime)
      }
      for (const x of r.steps.filter((y) => !y.ok)) {
        found.push(`round ${r.round} ${x.name}: ${x.error.slice(0, 400)}`)
      }
      const more = Object.entries(tally(n.left ?? [])).filter(([p, v]) => v > (most[p] ?? 0))
      if (more.length && !k.startsWith('control')) {
        found.push(`round ${r.round} leaves ${JSON.stringify(more)}`)
      }
      for (const e of n.opens) {
        console.log(
          `  round ${r.round} open ${e.i}: ${e.before?.app} ${e.before?.pid} -> ${e.after?.map((d) => `${d.app} ${d.pid}`)}; ${e.said?.took ?? `kept: ${e.said?.kept.join(' | ') || '-'}`}; fallback ${e.said?.fallback.join() || '-'}; ready ${e.ready} ms, lines on screen ${e.drawn} ms; missing/repeated ${Object.entries(
            e.lines ?? {}
          )
            .map(
              ([w, l]) =>
                `${w} ${l.missing}/${l.repeated}${l.covers ? '' : ' (not back to the quit)'}`
            )
            .join(', ')}`
        )
      }
      for (const e of n.opens.filter((x) => x.main?.looks)) {
        console.log(
          `    open ${e.i} main process: looks at the copy ${e.main.looks.map((x) => `${x.ms} ms, of which it stood still ${x.still}`).join('; ') || '-'}; longest standstill ${e.main.longest} ms; ${e.main.tools} tools; own log: ${e.said?.asked?.join(', ') || '-'}; this takeover's code took ${e.said?.attempt?.join() || '-'} ms; launchd first asked to given up ${e.main.tried ?? '-'} ms; calls ${JSON.stringify(e.main.calls.slice(0, 12))}`
        )
      }
      if (n.alone) {
        console.log(`    preparation alone, ms ${JSON.stringify(n.alone)}`)
      }
      if (n.opens[0]?.seed) {
        console.log(`    prepared beforehand, ms ${JSON.stringify(n.opens[0].seed)}`)
      }
      console.log(
        `    first start: fallback ${n.first?.fallback?.join() || '-'}; service ${n.service1?.map((x) => x.cmd.slice(0, 110))}`
      )
    }
    found.forEach((f) => console.log(`  FAIL ${f}`))
    failedAt[k] = found
    const wanted = ROWS[os.split('-')[1]][k.endsWith('busy') ? 'busy' : 'light']
    if (s.length !== wanted) {
      block.push(`${k} has ${s.length} of ${wanted} rounds`)
    }
    if (/^(upgrade|reverse|pub)/.test(k) && !hasFix) {
      block.push(...found.map((f) => `${k} ${f}`))
      if (took < 2) {
        unproven.push(`${k} took over in ${took} of ${s.length}`)
      }
    } else if (k.startsWith('fix')) {
      block.push(...found.map((f) => `${k} ${f}`))
      for (const r of s) {
        if (!(r.notes.tookAt <= 2 && r.notes.tookAt)) {
          block.push(`${k} round ${r.round} took over at open ${r.notes.tookAt}`)
        }
      }
      const now = of(k.endsWith('busy') ? 'pubbusy' : 'pub')
      const drawnAt = (a, i) =>
        a
          .filter((r) => r.notes.opens[i])
          .map((r) => (typeof r.notes.opens[i].drawn === 'number' ? r.notes.opens[i].drawn : 90000))
      const isLightArm = os.endsWith('arm64') && !k.endsWith('busy')
      for (const i of [0, 1]) {
        const [x, y] = [drawnAt(s, i), drawnAt(now, i)]
        if (!x.length || !y.length) {
          today.push([null, `${k} open ${i + 1}: nothing to compare`])
          continue
        }
        const c = later(x, y)
        const met = c.low > 0 ? false : (isLightArm ? c.high <= 800 : c.mid <= 0) ? true : null
        today.push([
          met,
          `${k} open ${i + 1}: ${c.mid} ms later than today, between ${c.low} and ${c.high}`
        ])
        for (const [name, other] of [
          ['main', of(k.endsWith('busy') ? 'mainupbusy' : 'mainup')],
          ['control', of(k.endsWith('busy') ? 'controlbusy' : 'control')]
        ]) {
          if (other.length) {
            const v = later(x, drawnAt(other, i))
            console.log(
              `  open ${i + 1} against ${name}: ${v.mid} ms later, between ${v.low} and ${v.high} (not judged)`
            )
          }
        }
      }
      const own = s.flatMap((r) => r.notes.opens.flatMap((e) => e.said?.attempt ?? []))
      const at = own.toSorted((x, y) => x - y)
      console.log(
        `  ${k}: this takeover's own code, ms per open: ${own}; median ${at[at.length >> 1]}, longest ${at.at(-1)} (not judged)`
      )
      if (!now.length) {
        today.push([false, `${k}: nothing to compare with`])
      }
      const waits = s.flatMap((r) => r.notes.opens.flatMap((e) => e.said?.waits ?? []))
      const limit = os.endsWith('arm64') ? 28000 : 1000
      const inTime = waits.length > 0 && Math.max(...waits) <= limit
      today.push([inTime, `${k} waits for the copy ${waits} ms, limit ${limit}`])
      if (!inTime && !os.endsWith('arm64')) {
        block.push(`${k} waits for the copy ${Math.max(...waits)} ms, limit ${limit}`)
      }
      // The first open after an update against an open with nothing to take over, same load.
      const base = of(k.endsWith('busy') ? 'controlbusy' : 'control')
      const mid = (a) => a.toSorted((x, y) => x - y)[Math.floor(a.length / 2)]
      const drawn = (a) =>
        a.map((r) => r.notes.opens[0]?.drawn).map((x) => (typeof x === 'number' ? x : Infinity))
      const [mine, plain] = [drawn(s), drawn(base)]
      console.log(
        `  first open, lines on screen ms: ${mine} against ${plain} with nothing to take over; copy ready by ${s.map((r) => r.notes.opens[0]?.copyReadyBy ?? '-')}`
      )
      if (!os.endsWith('arm64') && !(mid(mine) <= mid(plain) + 2000)) {
        block.push(`${k} first open is slower: median ${mid(mine)} against ${mid(plain)} ms`)
      }
    } else if (found.length) {
      also.push(`${k}: ${found.length}`)
    }
  }
  const h = Object.values(hashes).map((x) => [...x])
  // TAKE and TAKE2 are one commit; there each open proved its version instead.
  if (
    (!hasFix && h.some((x) => x.length !== 1)) ||
    (!hasFix && new Set(h.flat()).size !== h.length)
  ) {
    block.push(`the runtime hashes do not prove which build ran ${JSON.stringify(h)}`)
  }
  // Counted apart: starts of each build that had to prepare a new copy, and how many ran out of time.
  const late = {}
  for (const r of all.filter((x) => x.os === os)) {
    for (const e of [
      { said: r.notes.first, v: r.notes.first && r.notes.daemons1?.[0]?.app },
      ...r.notes.opens.map((x) => ({ ...x, v: r.notes.second }))
    ]) {
      const c = (late[`${e.v} ${e.i ? `open ${e.i}` : 'first start'}`] ??= [0, 0])
      c[1]++
      c[0] +=
        e.said?.fallback?.includes('deadline') || e.said?.kept?.some((x) => /deadline/.test(x))
          ? 1
          : 0
    }
  }
  console.log(`preparation timed out, of starts: ${JSON.stringify(late)}`)
  if (also.length) {
    console.log(`failures without the PRs: ${also.join('; ')}`)
  }
  for (const [met, what] of today) {
    console.log(`  ${met ? 'met' : met === null ? 'NOT DECIDED' : 'NOT MET'} ${what}`)
  }
  if (hasFix) {
    if (os.endsWith('arm64')) {
      block.push(
        ...today
          .filter(([met]) => !met)
          .map(([met, what]) => `${met === null ? 'not decided' : 'longer than today'}: ${what}`)
      )
    }
    console.log(
      `NOT LONGER THAN TODAY ${os}: ${today.some(([met]) => met === false) ? 'NOT MET' : today.length && today.every(([met]) => met) ? 'MET' : 'NOT DECIDED'}`
    )
  }
  console.log(
    `VERDICT ${os}: ${block.length ? `NOT PASSED\n  ${block.join('\n  ')}` : unproven.length ? `NOT PROVEN\n  ${unproven.join('\n  ')}` : 'PASS'}`
  )
}
