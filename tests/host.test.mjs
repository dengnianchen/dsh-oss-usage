/**
 * Host-half checks: payload shapes, the two same-origin routes, and the
 * configuration write path.
 *
 * The live endpoint is contacted once; when it is unreachable (offline, VPN off)
 * that block reports SKIP instead of failing, so the suite still gates the code.
 */
import { apply, parseSnapshot, parseQuota, normalizeConfig, DEFAULT_ENDPOINT } from '../index.js'

const checks = []
const check = (name, ok, extra) => {
  checks.push([name, ok])
  if (!ok && extra !== undefined) console.log('  ↳', name, extra)
}
const skip = (name, why) => { checks.push([name, 'skip']); console.log('SKIP', name, '—', why) }

// 1. Aggregate body (the service's real shape)
const aggregate = JSON.stringify({
  ok: true, unit: 'GB', updated_at: '2026-12-01T13:43:08+08:00',
  accounts: {
    datafrontier: {
      account: 'datafrontier', url: 'http://sdoc.pjlab.org.cn/d-ceph-ssd/datafrontier/quota',
      total_gb: 102400, used_gb: 91867.07, available_gb: 10532.93, used_percent: 89.71, ok: true,
      raw: '"账户id: datafrontier 总可用: 102400.00 GB, 已使用配额: 91867.07 GB"',
    },
    datafrontier2: {
      account: 'datafrontier2', url: 'http://sdoc.pjlab.org.cn/d-ceph2-ssd/datafrontier2/quota',
      total_gb: 51200, used_gb: 46250.65, available_gb: 4949.35, used_percent: 90.33, ok: true,
      raw: '{"success": true, "account_name": "datafrontier2", "hard_quota": "51200.00 GB", "used": "46250.65 GB"}',
    },
    knowledge: {
      account: 'knowledge', url: 'http://xsky-query.sre.svc.h.pjlab.org.cn/hdd2_user/knowledge',
      total_gb: 51200, used_gb: 3212.97, available_gb: 47987.03, used_percent: 6.28, ok: true,
      raw: '{"available":"47987.03GB","quota":"51200.00GB","used":"3212.97GB","username":"knowledge"}',
    },
  },
  total_gb: 204800, used_gb: 141330.69, available_gb: 63469.31, used_percent: 69.01,
})
const snap = parseSnapshot(aggregate)
check('aggregate ok', snap.ok === true)
check('three accounts', snap.accounts.length === 3, snap.accounts?.length)
check('keeps server order', snap.accounts.map(a => a.label).join(',') === 'datafrontier,datafrontier2,knowledge', snap.accounts.map(a => a.label))
check('available parsed', snap.accounts[0].availableGB === 10532.93, snap.accounts[0].availableGB)
check('percent parsed', snap.accounts[2].percent === 6.3, snap.accounts[2].percent)
check('totals summed', Math.round(snap.totals.usedGB) === 141331, snap.totals)
check('updated_at carried', snap.updatedAt === '2026-12-01T13:43:08+08:00')

// 2. accounts as an array, mixed value types
const arr = parseSnapshot(JSON.stringify({
  accounts: [
    { account: 'a', total_gb: '1 TB', used_gb: '100 GB' },
    { account: 'b', hard_quota: '51200.00 GB', used: '46250.65 GB' },
  ],
}))
check('array container', arr.ok && arr.accounts.length === 2 && arr.accounts[0].totalGB === 1024, JSON.stringify(arr.accounts))
check('array derives percent', arr.accounts[0].percent === 9.8, arr.accounts[0].percent)

// 3. Failed sub-account recovers sizes from its raw body
const broke = parseSnapshot(JSON.stringify({
  accounts: { broken: { account: 'broken', ok: false, error: 'proxy timeout', raw: '"账户id: broken 总可用: 2048.00 GB, 已使用配额: 1024.00 GB"' } },
}))
check('failed row keeps error', broke.ok && broke.accounts[0].error === 'proxy timeout', JSON.stringify(broke.accounts))
check('failed row recovers sizes from raw', broke.accounts[0].totalGB === 2048 && broke.accounts[0].usedGB === 1024, JSON.stringify(broke.accounts[0]))

// 4. Legacy single-account bodies
check('legacy json object', parseSnapshot('{"success": true, "account_name": "x", "hard_quota": "51200.00 GB", "used": "46250.65 GB"}').accounts[0].totalGB === 51200)
check('legacy json string', parseSnapshot(JSON.stringify('账户id: y 总可用: 1024.00 GB, 已使用配额: 512.00 GB')).accounts[0].usedGB === 512)
check('legacy plain text', parseQuota('账户id: z 总可用: 100.00 GB, 已使用配额: 25.00 GB').ok)
check('garbage rejected', parseSnapshot('{"success":false}').ok === false)
check('empty body rejected', parseSnapshot('   ').ok === false)

// 5. Config resolution
check('default endpoint', normalizeConfig(undefined).endpoint === DEFAULT_ENDPOINT)
check('endpoint override', normalizeConfig({ endpoint: 'http://example.com/x' }).endpoint === 'http://example.com/x')
check('endpoint rejects non-url', normalizeConfig({ endpoint: 'ftp://x/y' }).endpoint === DEFAULT_ENDPOINT)
check('refresh clamp', normalizeConfig({ refreshMs: 10 }).refreshMs === 5000, normalizeConfig({ refreshMs: 10 }).refreshMs)
check('timeout clamp', normalizeConfig({ timeoutMs: 999999 }).timeoutMs === 120000)

// 6. Routes against a stub Host context
const routes = new Map()
const edits = []
const fakeEditor = {
  edit: async (entry, change) => { edits.push(change({ endpoint: DEFAULT_ENDPOINT, refreshMs: 30000 })) },
  entries: () => [],
}
apply({
  fiber: { entry: { options: { id: 'oss-usage' } } },
  get: name => (name === 'configEditor' ? fakeEditor : undefined),
  inject: (names, callback) => callback({
    webServer: { register: route => { routes.set(route.path, route); return () => routes.delete(route.path) } },
    effect: effect => { const dispose = effect(); return () => { if (typeof dispose === 'function') dispose() } },
  }),
}, { endpoint: DEFAULT_ENDPOINT, refreshMs: 30000, timeoutMs: 20000 })
check('two routes registered', routes.has('/api/oss-usage/quota') && routes.has('/api/oss-usage/settings'), [...routes.keys()])

const headers = { 'sec-fetch-site': 'same-origin', host: '127.0.0.1:3080' }
const quota = await routes.get('/api/oss-usage/quota').resource(new Request('http://127.0.0.1:3080/api/oss-usage/quota', { headers }))
const live = await quota.json()
if (live.ok === true && Array.isArray(live.accounts) && live.accounts.length > 0) {
  check('live quota readable', live.accounts.length >= 3, JSON.stringify(live).slice(0, 300))
  check('live totals present', typeof live.totals?.usedGB === 'number')
} else {
  skip('live quota readable', `endpoint unreachable: ${live.error ?? 'unknown'}`)
  skip('live totals present', 'endpoint unreachable')
}

const settingsBody = await (await routes.get('/api/oss-usage/settings').resource(
  new Request('http://127.0.0.1:3080/api/oss-usage/settings', { headers }),
)).json()
check('settings GET', settingsBody.ok && settingsBody.endpoint === DEFAULT_ENDPOINT && settingsBody.writable === true, JSON.stringify(settingsBody))

const post = await routes.get('/api/oss-usage/settings').resource(new Request('http://127.0.0.1:3080/api/oss-usage/settings', {
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({ endpoint: 'http://example.com/oss-usage', refreshMs: 60000 }),
}))
const postBody = await post.json()
check('settings POST saves', post.status === 200 && postBody.ok && edits.length === 1 && edits[0].endpoint === 'http://example.com/oss-usage', JSON.stringify(postBody))
check('POST merges row config', edits[0].refreshMs === 60000)

const bad = await routes.get('/api/oss-usage/settings').resource(new Request('http://127.0.0.1:3080/api/oss-usage/settings', {
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({ endpoint: 'ftp://nope' }),
}))
check('rejects non-http endpoint', bad.status === 400, bad.status)

const cross = await routes.get('/api/oss-usage/quota').resource(
  new Request('http://127.0.0.1:3080/api/oss-usage/quota', { headers: { 'sec-fetch-site': 'cross-site' } }),
)
check('cross-site rejected', cross.status === 403)

const wrongMethod = await routes.get('/api/oss-usage/quota').resource(
  new Request('http://127.0.0.1:3080/api/oss-usage/quota', { method: 'POST', headers }),
)
check('quota rejects other methods', wrongMethod.status === 405)

for (const [name, ok] of checks) console.log(ok === 'skip' ? `SKIP ${name}` : ok ? 'PASS ' + name : 'FAIL ' + name)
const failures = checks.filter(([, ok]) => ok === false).length
console.log(failures === 0 ? `ALL PASS (${checks.length})` : `${failures} FAILURES of ${checks.length}`)
process.exitCode = failures === 0 ? 0 : 1