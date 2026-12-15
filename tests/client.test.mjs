/**
 * Client-half checks: both surfaces render the shipped markup, the sidebar rail
 * hides the card, and the settings control drives the settings shell.
 *
 * Runs without the browser or react-dom: `./react-shim.mjs` stands in for React
 * and renders elements back to HTML-like text.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { reactWithStates, render } from './react-shim.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = join(ROOT, 'client.js')
const PACKAGE = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

const zh = {
  title: 'OSS 用量', nav: 'OSS 用量', refresh: '刷新用量', openSettings: '打开 OSS 用量设置',
  loading: '读取中', failed: '读取失败', unavailable: '接口不可用', updated: '更新于 {time}',
  used: '已用', quota: '总计', remaining: '剩余', hint: 'hint', noAccounts: '端点没有返回账户',
  pageIntro: 'intro', endpointLabel: '端点地址', endpointHelp: 'help', refreshLabel: '刷新间隔（秒）',
  refreshHelp: 'help2', save: '保存', reset: '恢复默认', saved: '已保存', saveFailed: '保存失败',
  invalidUrl: '请填写以 http:// 或 https:// 开头的地址', readOnly: '只读', currentTitle: '当前端点返回',
  accounts: '{count} 个账户', previewLoading: '正在读取端点…', previewFailed: '端点读取失败',
  totalsLine: '合计 剩余 {free} / {total}', refreshing: '读取中…',
}
const t = (key, params) => {
  const template = zh[key] ?? key
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (name, name2) => (name2 in params ? String(params[name2]) : name))
}

/** Evaluate client.js once and hand back its loader definition. */
let definition
function loadDefinition() {
  if (definition !== undefined) return definition
  let captured
  const window = { __ModuleLoader__: { load(entry) { captured = entry } } }
  const document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  new Function('window', 'document', readFileSync(SOURCE, 'utf8'))(window, document)
  definition = captured
  return definition
}

/**
 * Apply the plugin against a stub client context.
 * @param {object} react - React stand-in handed to the factory.
 * @param {object} [extra] - extra stub context members (for example `entriesOfSlot`).
 * @returns {{ registrations: object[], locales: object[] }} what the plugin registered.
 */
function applyPlugin(react, extra = {}) {
  const registrations = []
  const locales = []
  const module = loadDefinition().factory(id => {
    if (id === 'react') return react
    throw new Error(`unexpected require: ${id}`)
  })
  module.apply({
    effect(effect) { effect() },
    locale: { register(ns, dicts) { locales.push({ ns, dicts }); return () => {} }, bind() { return t } },
    slots: {
      inject(name, factory) { factory() },
      register(options, component) { registrations.push({ options, component }); return () => {} },
      ...extra,
    },
  })
  return { registrations, locales }
}

/** @param {string} slot - slot name. @param {object} react - React stand-in. @param {object} [extra] - stub extras. @returns {object} the registered options. */
function optionsOf(slot, react, extra = {}) {
  const { registrations } = applyPlugin(react, extra)
  const found = registrations.find(entry => entry.options.name === slot)
  if (found === undefined) throw new Error(`no registration for ${slot}`)
  return found.options
}

/** @param {object} state - card state. @param {object} [props] - extra card props. @returns {string} rendered card. */
function renderCard(state, props = {}) {
  const react = reactWithStates([state, false])
  const { registrations } = applyPlugin(react)
  const card = registrations.find(entry => entry.options.name === 'sidebar.footer.action')
  return render(card.component({ wide: true, t, openSettings: () => {}, ...props }))
}

/** @param {unknown[]} states - scripted state sequence. @returns {string} rendered settings page. */
function renderPage(states) {
  const react = reactWithStates(states)
  const { registrations } = applyPlugin(react)
  const page = registrations.find(entry => entry.options.name === 'settings.section')
  return render(page.component({ t }))
}

const aggregate = {
  ok: true,
  endpoint: 'http://s-20261029134631-tghmw.ailab-integrate.pjh-service.org.cn/oss-usage',
  fetchedAt: new Date().toISOString(),
  updatedAt: '2026-12-01T13:43:08+08:00',
  refreshMs: 30000,
  accounts: [
    { id: 'datafrontier', label: 'datafrontier', totalGB: 102400, usedGB: 91867.07, availableGB: 10532.93, percent: 89.7 },
    { id: 'datafrontier2', label: 'datafrontier2', totalGB: 51200, usedGB: 46250.65, availableGB: 4949.35, percent: 90.3 },
    { id: 'knowledge', label: 'knowledge', totalGB: 51200, usedGB: 3212.97, availableGB: 47987.03, percent: 6.3 },
  ],
  totals: { totalGB: 204800, usedGB: 141330.69, availableGB: 63469.31, percent: 69 },
}

const checks = []
const check = (name, ok, extra) => {
  checks.push([name, ok])
  if (!ok && extra !== undefined) console.log('  ↳', name, extra)
}

// Module identity: the loader id must equal the package name.
check('module id equals package name', loadDefinition().id === PACKAGE.name, `${loadDefinition().id} vs ${PACKAGE.name}`)

// --- sidebar card ---
const card = renderCard({ phase: 'ready', data: aggregate, error: undefined })
check('card class', card.includes('dso-oss-card'))
check('card title', card.includes('OSS 用量'))
check('three rows', (card.match(/class="dsoq-row"/g) ?? []).length === 3, (card.match(/class="dsoq-row"/g) ?? []).length)
check('first free/total', card.includes('10.3 TB / 100 TB'))
check('second free/total', card.includes('4.8 TB / 50 TB'))
check('third free/total', card.includes('46.9 TB / 50 TB'))
check('stamp from updatedAt', card.includes('更新于 13:43'))
check('warn band', card.includes('data-level="warn"'))
check('high band', card.includes('data-level="high"'))
check('scroll cap css', card.includes('max-height:132px'))
check('no percent label', !/>\s*\d+(\.\d+)?%\s*</.test(card))
check('rail renders nothing', renderCard({ phase: 'ready', data: aggregate }, { wide: false }) === '')
check('no rounded frame',
  !card.includes('border-radius:12px') && !card.includes('border:1px solid var(--dsw-alias-border-l1)'),
  card.slice(card.indexOf('.dso-oss-card'), card.indexOf('.dso-oss-card') + 220))
check('top separator only',
  card.includes('.dso-oss-card{') && /border-top:0?\.?5px solid/.test(card),
  card.slice(card.indexOf('.dso-oss-card'), card.indexOf('.dso-oss-card') + 220))
check('settings button present', card.includes('aria-label="打开 OSS 用量设置"'))
check('settings after refresh', card.indexOf('aria-label="打开 OSS 用量设置"') > card.indexOf('aria-label="刷新用量"'))
check('two icon buttons', (card.match(/class="dso-oss-icon"/g) ?? []).length === 2)
check('controls share one group', card.includes('class="dso-oss-tools"'))
// Side padding matches the sidebar's other rows (8px column inset + 12px row padding).
check('row-aligned side padding', /padding:8px 12px 11px/.test(card), card.slice(card.indexOf('.dso-oss-card'), card.indexOf('.dso-oss-card') + 200))
// Same column as the sibling block: 2px between buttons, pulled 2px right to match its padding.
check('tools match sibling spacing', /\.dso-oss-tools\{[^}]*gap:2px;margin-right:-2px/.test(card), card.match(/\.dso-oss-tools\{[^}]*\}/g))
// Header matches the sibling sidebar block: 11.5px/640 title, 10.5px stamp, 20px icon buttons.
check('title typography', /\.dso-oss-title\{[^}]*font-size:11\.5px;font-weight:640/.test(card), card.match(/\.dso-oss-title\{[^}]*\}/g))
check('stamp typography', /\.dso-oss-stamp\{[^}]*font-size:10\.5px/.test(card))
check('icon hit area 20px', /\.dso-oss-icon\{[^}]*width:20px;height:20px/.test(card))
check('refresh icon is 16px', card.includes('width="16" height="16"') && card.includes('M13.5 8a5.5 5.5 0 1 1-1.9-4.16'))
check('gear icon is 14px', card.includes('width="14" height="14"') && card.includes('M8 10.2a2.2 2.2 0 1 0 0-4.4'))

const failedCard = renderCard({ phase: 'ready', data: { ok: false, error: 'HTTP 502', accounts: [] }, error: undefined })
check('no-data failure text', failedCard.includes('接口不可用') && failedCard.includes('HTTP 502'), failedCard.slice(-300))

// A stale payload keeps its rows and adds one warning badge instead of an error screen.
const staleCard = renderCard({
  phase: 'ready',
  data: { ...aggregate, ok: false, stale: true, error: 'The operation was aborted due to timeout' },
  error: undefined,
})
check('stale keeps every row', (staleCard.match(/class="dsoq-row"/g) ?? []).length === 3, (staleCard.match(/class="dsoq-row"/g) ?? []).length)
check('stale keeps the numbers', staleCard.includes('10.3 TB / 100 TB'))
check('stale keeps the last-good stamp', staleCard.includes('更新于 13:43'))
check('stale dots amber', staleCard.includes('class="dso-oss-dot" data-tone="warn"'), staleCard.match(/class="dso-oss-dot"[^>]*/g))
check('fresh dot is green', card.includes('class="dso-oss-dot" data-tone="success"'), card.match(/class="dso-oss-dot"[^>]*/g))
check('triangle is gone', !staleCard.includes('dso-oss-warn') && !staleCard.includes('M8 2.4 14.1 13.1H1.9Z'))
check('badge carries the reason', staleCard.includes('The operation was aborted due to timeout'))
check('stale hides the error line', !staleCard.includes('接口不可用'))

// A single account that failed keeps its last numbers, flagged inline.
const staleRowCard = renderCard({
  phase: 'ready',
  data: { ok: true, accounts: [{ id: 'datafrontier', label: 'datafrontier', totalGB: 102400, usedGB: 91867.07, availableGB: 10532.93, percent: 89.7, stale: true, error: 'proxy timeout' }] },
  error: undefined,
})
check('stale row keeps numbers', staleRowCard.includes('10.3 TB / 100 TB') && !staleRowCard.includes('读取失败'))
check('stale row marks itself', staleRowCard.includes('data-stale="true"') && staleRowCard.includes('dsoq-warn'))
check('stale row keeps the reason', staleRowCard.includes('proxy timeout'))

const errorRow = renderCard({ phase: 'ready', data: { ok: true, accounts: [{ id: 'broken', label: 'broken', error: 'proxy timeout' }] }, error: undefined })
check('per-account error row', errorRow.includes('读取失败') && errorRow.includes('proxy timeout'), errorRow.slice(-300))

// The gear must call the injected opener.
let gearOpened = 0
const clickable = renderCard({ phase: 'ready', data: aggregate, error: undefined }, { openSettings: () => { gearOpened += 1 } })
check('gear wired to opener', (() => {
  const react = reactWithStates([{ phase: 'ready', data: aggregate }, false])
  const { registrations } = applyPlugin(react)
  const entry = registrations.find(item => item.options.name === 'sidebar.footer.action')
  const tree = entry.component({ wide: true, t, openSettings: () => { gearOpened += 1 } })
  const button = findNode(tree, node => node.props?.['aria-label'] === '打开 OSS 用量设置')
  button?.props?.onClick?.()
  return gearOpened === 1 && clickable.includes('打开 OSS 用量设置')
})(), gearOpened)

/** @param {unknown} node - element tree. @param {(node: object) => boolean} predicate - match test. @returns {object | undefined} first match. */
function findNode(node, predicate) {
  if (node === null || typeof node !== 'object') return undefined
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findNode(child, predicate)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (predicate(node)) return node
  return findNode(node.children, predicate)
}

// --- settings page ---
const pageStates = [
  { phase: 'ready', endpoint: aggregate.endpoint, refreshMs: 30000, defaultEndpoint: 'http://default.example/oss-usage', writable: true, reason: '' },
  aggregate.endpoint,
  '30',
  { phase: 'ready', data: aggregate, error: undefined },
  undefined,
  false,
]
const page = renderPage(pageStates)
check('page endpoint value', page.includes(`value="${aggregate.endpoint}"`))
check('page endpoint label', page.includes('端点地址'))
check('page save button', page.includes('保存') && page.includes('恢复默认'))
check('page preview rows', (page.match(/class="dsoq-row"/g) ?? []).length === 3, (page.match(/class="dsoq-row"/g) ?? []).length)
check('page meta count', page.includes('3 个账户'))
check('page totals line', page.includes('合计 剩余 62.0 TB / 200 TB'))
check('page updated stamp', page.includes('更新于 13:43'))
check('page refresh seconds', page.includes('value="30"'))

const readOnlyPage = renderPage([
  { phase: 'ready', endpoint: aggregate.endpoint, refreshMs: 30000, defaultEndpoint: 'http://default.example/oss-usage', writable: false, reason: 'no editor' },
  aggregate.endpoint, '30', { phase: 'loading', data: undefined, error: undefined }, undefined, false,
])
check('read-only notice', readOnlyPage.includes('只读') && readOnlyPage.includes('(no editor)'))
check('read-only disables save', /<button[^>]*disabled=""[^>]*>保存<\/button>/.test(readOnlyPage), readOnlyPage.match(/<button[^>]*>保存<\/button>/g))
check('preview loading text', readOnlyPage.includes('正在读取端点…'))

const noticePage = renderPage([
  { phase: 'ready', endpoint: aggregate.endpoint, refreshMs: 30000, defaultEndpoint: '', writable: true, reason: '' },
  'http://bad', '30', { phase: 'ready', data: aggregate, error: undefined },
  { tone: 'error', text: '请填写以 http:// 或 https:// 开头的地址' }, false,
])
check('notice line', noticePage.includes('请填写以 http:// 或 https:// 开头的地址'))
check('invalid input marked', noticePage.includes('data-invalid="true"'))

const emptyPage = renderPage([
  { phase: 'ready', endpoint: aggregate.endpoint, refreshMs: 30000, defaultEndpoint: '', writable: true, reason: '' },
  aggregate.endpoint, '30', { phase: 'ready', data: { ok: false, error: 'timeout' }, error: undefined }, undefined, false,
])
check('preview failure text', emptyPage.includes('端点读取失败') && emptyPage.includes('timeout'))

// --- settings opener ---
const opened = []
/** @param {object[]} entries - sidebar.settings ledger entries. @returns {() => boolean} the opener. */
function openerFor(entries) {
  const react = reactWithStates([])
  const options = optionsOf('sidebar.footer.action', react, { entriesOfSlot: () => entries })
  return options.inject().openSettings
}

// The shell registers a handle whose create() returns the live instance; the
// ledger exposes it as `entry.store` (top level), while `entry.options` is the
// JSON-safe projection and carries no handle at all.
openerFor([{ store: { create: () => ({ actions: { openSection: id => opened.push(id), open: () => opened.push('open') } }) } }])()
openerFor([{ store: { getSnapshot: () => ({}), actions: { openSection: id => opened.push(id) } } }])()
openerFor([{ store: { create: () => ({ actions: { open: () => opened.push('open-only') } }) } }])()
openerFor([{ store: () => ({ actions: { openSection: id => opened.push(id) } }) }])()
openerFor([{ options: { store: { create: () => ({ actions: { openSection: id => opened.push(id) } }) } } }])()
openerFor([{ options: { id: 'sidebar.settings' } }])()
check('opener selects the oss-usage section', opened[0] === 'oss-usage', JSON.stringify(opened))
check('opener handles a direct instance', opened[1] === 'oss-usage', JSON.stringify(opened))
check('opener falls back to plain open', opened[2] === 'open-only', JSON.stringify(opened))
check('opener calls a store factory', opened[3] === 'oss-usage', JSON.stringify(opened))
check('opener tolerates entry.options.store', opened[4] === 'oss-usage', JSON.stringify(opened))
check('opener never throws without a handle', opened.length === 5, JSON.stringify(opened))

// --- registrations ---
const { registrations, locales } = applyPlugin(reactWithStates([]))
check('two slot registrations', registrations.length === 2, JSON.stringify(registrations.map(entry => entry.options.name)))
check('card slot order/locale',
  registrations[0].options.name === 'sidebar.footer.action'
  && registrations[0].options.order === 10
  && registrations[0].options.locale === 'oss-usage')
check('section registration',
  registrations[1].options.name === 'settings.section'
  && registrations[1].options.id === 'oss-usage'
  && registrations[1].options.order === 60)
check('section label thunk', registrations[1].options.label() === 'OSS 用量')
check('locale registered', locales.length === 1 && locales[0].ns === 'oss-usage')
check('locale has zh and en', locales[0].dicts.zh !== undefined && locales[0].dicts.en !== undefined)
check('zh and en key parity', (() => {
  const zhKeys = Object.keys(locales[0].dicts.zh).sort().join(',')
  const enKeys = Object.keys(locales[0].dicts.en).sort().join(',')
  return zhKeys === enKeys
})(), (() => {
  const zhKeys = new Set(Object.keys(locales[0].dicts.zh))
  const enKeys = new Set(Object.keys(locales[0].dicts.en))
  return `zh-only ${[...zhKeys].filter(k => !enKeys.has(k))} / en-only ${[...enKeys].filter(k => !zhKeys.has(k))}`
})())

for (const [name, ok] of checks) console.log(ok ? 'PASS' : 'FAIL', name)
const failures = checks.filter(([, ok]) => !ok).length
console.log(failures === 0 ? `ALL PASS (${checks.length})` : `${failures} FAILURES of ${checks.length}`)
process.exitCode = failures === 0 ? 0 : 1