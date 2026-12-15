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
// A resource route only answers GET/HEAD, so the writable one must be a handler.
check('quota route is a resource', typeof routes.get('/api/oss-usage/quota')?.resource === 'function')
check('settings route is a handler',
  typeof routes.get('/api/oss-usage/settings')?.handler === 'function'
  && routes.get('/api/oss-usage/settings')?.resource === undefined)

const headers = { 'sec-fetch-site': 'same-origin', host: '127.0.0.1:3080' }

/** Minimal IncomingMessage stand-in. */
function nodeRequest({ method = 'GET', headers: requestHeaders = {}, body } = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(body, 'utf8')]
  return {
    method,
    headers: requestHeaders,
    async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk },
  }
}

/** Minimal ServerResponse stand-in. */
function nodeResponse() {
  const state = { status: 0, headers: {}, payload: '' }
  return {
    state,
    writeHead(status, responseHeaders) { state.status = status; Object.assign(state.headers, responseHeaders ?? {}) },
    end(payload) { state.payload = payload ?? '' },
    json() { return JSON.parse(state.payload) },
  }
}

/** Call the settings handler like the carrier would. */
async function callSettings(options) {
  const response = nodeResponse()
  await routes.get('/api/oss-usage/settings').handler(nodeRequest({ headers, ...options }), response)
  return { status: response.state.status, body: response.json() }
}
const quota = await routes.get('/api/oss-usage/quota').resource(new Request('http://127.0.0.1:3080/api/oss-usage/quota', { headers }))
const live = await quota.json()
if (live.ok === true && Array.isArray(live.accounts) && live.accounts.length > 0) {
  check('live quota readable', live.accounts.length >= 3, JSON.stringify(live).slice(0, 300))
  check('live totals present', typeof live.totals?.usedGB === 'number')
} else {
  skip('live quota readable', `endpoint unreachable: ${live.error ?? 'unknown'}`)
  skip('live totals present', 'endpoint unreachable')
}

const settingsGet = await callSettings()
check('settings GET', settingsGet.body.ok && settingsGet.body.endpoint === DEFAULT_ENDPOINT && settingsGet.body.writable === true, JSON.stringify(settingsGet.body))

const post = await callSettings({
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({ endpoint: 'http://example.com/oss-usage', refreshMs: 60000 }),
})
check('settings POST saves', post.status === 200 && post.body.ok && edits.length === 1 && edits[0].endpoint === 'http://example.com/oss-usage', JSON.stringify(post.body))
check('POST merges row config', edits[0].refreshMs === 60000)

const bad = await callSettings({
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({ endpoint: 'ftp://nope' }),
})
check('rejects non-http endpoint', bad.status === 400, bad.status)

const malformed = await callSettings({
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: '{not json',
})
check('rejects malformed body', malformed.status === 400, malformed.status)

const oversized = await callSettings({
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({ endpoint: 'http://example.com/x', pad: 'x'.repeat(9000) }),
})
check('rejects oversized body', oversized.status === 400, oversized.status)

const cross = await routes.get('/api/oss-usage/quota').resource(
  new Request('http://127.0.0.1:3080/api/oss-usage/quota', { headers: { 'sec-fetch-site': 'cross-site' } }),
)
check('cross-site rejected', cross.status === 403)

const wrongMethod = await routes.get('/api/oss-usage/quota').resource(
  new Request('http://127.0.0.1:3080/api/oss-usage/quota', { method: 'POST', headers }),
)
check('quota rejects other methods', wrongMethod.status === 405)

// 7. A timed-out read keeps the last good numbers and flags the payload.
{
  const original = globalThis.fetch
  const payload = JSON.stringify({
    ok: true, updated_at: '2026-12-01T13:43:08+08:00',
    accounts: {
      alpha: { account: 'alpha', total_gb: 100, used_gb: 40, available_gb: 60, used_percent: 40, ok: true },
      beta: { account: 'beta', total_gb: 200, used_gb: 150, available_gb: 50, used_percent: 75, ok: true },
    },
  })
  const failing = []
  const routes = new Map()
  const stubRoutes = () => routes
  globalThis.fetch = async () => {
    if (failing.length === 0) return new Response(payload, { status: 200 })
    if (failing[0] === 'timeout') throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })
    return new Response(JSON.stringify({
      accounts: {
        alpha: { account: 'alpha', total_gb: 100, used_gb: 45, available_gb: 55, used_percent: 45, ok: true },
        beta: { account: 'beta', ok: false, error: 'proxy timeout' },
      },
    }), { status: 200 })
  }
  apply({
    fiber: { entry: { options: { id: 'oss-usage' } } },
    get: () => undefined,
    inject: (names, callback) => callback({
      webServer: { register: route => { stubRoutes().set(route.path, route); return () => routes.delete(route.path) } },
      effect: effect => { const dispose = effect(); return () => { if (typeof dispose === 'function') dispose() } },
    }),
  }, { endpoint: 'http://stub.example/oss-usage', refreshMs: 30000, timeoutMs: 20000 })

  const read = async (query) => (await routes.get('/api/oss-usage/quota').resource(
    new Request(`http://127.0.0.1:3080/api/oss-usage/quota${query ?? ''}`, { headers }),
  )).json()

  const first = await read()
  check('stub first read ok', first.ok === true && first.accounts.length === 2, JSON.stringify(first).slice(0, 200))

  failing.push('timeout')
  const timedOut = await read('?force=1')
  check('timeout keeps accounts', timedOut.ok === false && timedOut.stale === true && timedOut.accounts.length === 2, JSON.stringify(timedOut).slice(0, 300))
  check('timeout keeps numbers', timedOut.accounts[0].totalGB === 100 && timedOut.accounts[0].usedGB === 40, JSON.stringify(timedOut.accounts[0]))
  check('timeout marks rows stale', timedOut.accounts.every(row => row.stale === true))
  check('timeout keeps totals and stamp', timedOut.totals?.usedGB === 190 && timedOut.updatedAt === '2026-12-01T13:43:08+08:00', JSON.stringify(timedOut.totals))
  check('timeout carries the reason', String(timedOut.error).includes('timeout'))

  failing.push('partial')
  failing.shift()
  const partial = await read('?force=1')
  const alpha = partial.accounts.find(row => row.id === 'alpha')
  const beta = partial.accounts.find(row => row.id === 'beta')
  check('partial read keeps the working account', alpha.stale !== true && alpha.usedGB === 45, JSON.stringify(alpha))
  check('partial read refills the failed account', beta.stale === true && beta.usedGB === 150 && beta.totalGB === 200, JSON.stringify(beta))
  check('partial read stays ok', partial.ok === true && partial.stale !== true)

  globalThis.fetch = original
}

for (const [name, ok] of checks) console.log(ok === 'skip' ? `SKIP ${name}` : ok ? 'PASS ' + name : 'FAIL ' + name)
const failures = checks.filter(([, ok]) => ok === false).length
console.log(failures === 0 ? `ALL PASS (${checks.length})` : `${failures} FAILURES of ${checks.length}`)
process.exitCode = failures === 0 ? 0 : 1