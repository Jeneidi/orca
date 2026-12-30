import {run,check,log,rpc,settings,ev,sleep,readUsage,accounts,expand,text,RUN} from './lib.mjs'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
function makeAgyCred(tag, opts = {}) {
  const lower = tag.toLowerCase()
  const email = `${lower}@example.invalid`
  const sub = `sub-${lower}`
  const gen = opts.gen ?? 1
  const claims = { iss: 'https://accounts.google.com', sub, email, email_verified: true, iat: gen }
  const idToken = `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.synthetic`
  return JSON.stringify({
    auth_method: 'consumer',
    id_token: idToken,
    token: {
      access_token: opts.accessToken || `synthetic-${lower}-${gen}`,
      refresh_token: opts.refreshToken || `refresh-${lower}-${gen}`,
      expiry: opts.expiry || '2030-01-01T00:00:00Z'
    }
  })
}
function writeAgyKeychain(jsonStr, slot = 'antigravity') {
  const encoded = encodeKeychainValue(jsonStr)
  const kc = KEYCHAIN_PATH ? ` "${KEYCHAIN_PATH}"` : ''
  const input = `add-generic-password -U -s "gemini" -a "${slot}" -w ${encoded}${kc}\n`
  const r = spawnSync('/usr/bin/security', ['-i'], { input, encoding: 'utf8', timeout: 5000 })
  if (r.status !== 0) throw new Error(`security write failed: ${r.stderr}`)
}
const KEYCHAIN_PATH=RUN+'/temporary.keychain-db'
const encodeKeychainValue=x=>'go-keyring-base64:'+Buffer.from(x).toString('base64')
const f=RUN+'/before.json'
async function snapshot(){
 await readUsage()
 const s=await settings()
 const out={switch:s.automaticAccountSwitching,paused:s.pausedAccounts,order:s.providerAccountOrder}
 for(const k of ['claude','codex','antigravity']){
 const l=k==='antigravity'?await rpc('accounts.antigravityList',{runtime:'host'}):await ev(k=>window.api[k+'Accounts'].list(),k)
 out[k]={selected:l.activeAccountId??l.selectedAccountId,accounts:l.accounts.map(x=>[x.id,x.email,x.status,x.signedOut,x.needsReauth]).sort()}
 }
 log('snapshot',out)
 await accounts()
 for(const k of ['claude','codex','antigravity']){
 await expand(k)
 const t=await text('#accounts-'+k)
 check(k+' has saved accounts without sign-in warnings',out[k].accounts.length===(k==='antigravity'?2:3)&&!(/sign in again/i.test(t)),t.slice(0,650))
 }
 return out
}
await run({
 async before(){
 const ids=[]
 for(const tag of ['A','B']){
 writeAgyKeychain(makeAgyCred(tag))
 const l=await rpc('accounts.antigravityAddCurrent',{runtime:'host'})
 ids.push(l.accounts.find(x=>x.email===tag.toLowerCase()+'@example.invalid').id)
 }
 await rpc('accounts.antigravitySelect',{target:{runtime:'host'},accountId:ids[0],runningSessions:'keep'})
 await settings({pausedAccounts:{claude:['qa-claude-b']},providerAccountOrder:{claude:['qa-claude-c','qa-claude-a','qa-claude-b'],codex:['fake-acct-c','fake-acct-b','fake-acct-a'],antigravity:ids.reverse()}})
 await sleep(1800)
 fs.writeFileSync(f,JSON.stringify(await snapshot()))
 },
 async after(){const s=await snapshot();check('same eight identities, selection, order, pause and switching',JSON.stringify(s)===fs.readFileSync(f,'utf8'))}
})
