/**
 * dsh-oss-usage — Client half.
 *
 * Two surfaces, one data source:
 *   - the sidebar foot card (above the username) listing every OSS account the
 *     configured aggregation endpoint reports;
 *   - a Settings page (Settings → OSS usage) that edits that endpoint and the
 *     refresh interval, and previews what the card will show.
 *
 * The browser cannot read the upstream endpoints directly (no CORS headers), so
 * both surfaces read the Host half's same-origin routes:
 *   GET  /api/oss-usage/quota
 *   GET  /api/oss-usage/settings
 *   POST /api/oss-usage/settings
 */

window.__ModuleLoader__.load({
  id: '@dyapple/dsh-oss-usage',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'oss-usage'
    const QUOTA_ROUTE = '/api/oss-usage/quota'
    const SETTINGS_ROUTE = '/api/oss-usage/settings'
    const DEFAULT_REFRESH_MS = 30_000
    const MIN_REFRESH_MS = 10_000
    const MAX_REFRESH_MS = 3_600_000
    const SETTINGS_ORDER = 60

    const zh = {
      title: 'OSS 用量',
      nav: 'OSS 用量',
      refresh: '刷新用量',
      openSettings: '打开 OSS 用量设置',
      loading: '读取中',
      failed: '读取失败',
      unavailable: '接口不可用',
      updated: '更新于 {time}',
      used: '已用',
      quota: '总计',
      remaining: '剩余',
      hint: '所有 OSS 账户的实时配额用量（剩余 / 总计），右上角可刷新或打开设置',
      noAccounts: '端点没有返回账户',
      pageIntro: '卡片与设置页共用这个端点；保存后 Host 会按新地址重新读取，卡片自动跟上。',
      endpointLabel: '端点地址',
      endpointHelp: '返回所有 OSS 账户用量的聚合接口（JSON）。也可以填单个账户的 quota 地址，此时只会显示一个账户。',
      refreshLabel: '刷新间隔（秒）',
      refreshHelp: '5–3600 秒，卡片与设置页共用；改完保存立即生效。',
      save: '保存',
      reset: '恢复默认',
      saved: '已保存，正在按新端点读取',
      saveFailed: '保存失败',
      invalidUrl: '请填写以 http:// 或 https:// 开头的地址',
      readOnly: '当前运行环境无法保存配置（缺少配置编辑器或 profile 条目），只能在 cordis.patch.yml 里修改。',
      currentTitle: '当前端点返回',
      accounts: '{count} 个账户',
      previewLoading: '正在读取端点…',
      previewFailed: '端点读取失败',
      totalsLine: '合计 剩余 {free} / {total}',
      refreshing: '读取中…',
      freshTitle: '数据最新',
      staleTitle: '数据可能过期',
      staleRow: '读取超时，显示上次数据',
    }

    const en = {
      title: 'OSS usage',
      nav: 'OSS usage',
      refresh: 'Refresh usage',
      openSettings: 'Open OSS usage settings',
      loading: 'Reading',
      failed: 'Read failed',
      unavailable: 'Endpoint unavailable',
      updated: 'Updated {time}',
      used: 'Used',
      quota: 'Quota',
      remaining: 'Free',
      hint: 'Live quota usage of every OSS account (free / total); the top-right controls refresh and open settings',
      noAccounts: 'The endpoint returned no accounts',
      pageIntro: 'The card and this page share one endpoint. Saving makes the Host re-read it and the card follows.',
      endpointLabel: 'Endpoint URL',
      endpointHelp: 'Aggregation endpoint returning every OSS account as JSON. A single account quota URL also works and then shows one account.',
      refreshLabel: 'Refresh interval (seconds)',
      refreshHelp: '5–3600 seconds, shared by the card and this page; a save applies immediately.',
      save: 'Save',
      reset: 'Restore default',
      saved: 'Saved; reading the new endpoint',
      saveFailed: 'Save failed',
      invalidUrl: 'Enter an address starting with http:// or https://',
      readOnly: 'This runtime cannot save configuration (no configuration editor or profile entry); edit cordis.patch.yml instead.',
      currentTitle: 'What the endpoint returns',
      accounts: '{count} accounts',
      previewLoading: 'Reading the endpoint…',
      previewFailed: 'The endpoint could not be read',
      totalsLine: 'Free {free} / {total}',
      refreshing: 'Reading…',
      freshTitle: 'Up to date',
      staleTitle: 'Data may be stale',
      staleRow: 'Read timed out; showing the previous numbers',
    }

    /** Shared quota-row styles (card and Settings preview). */
    const QUOTA_CSS = `
.dsoq-rows{display:flex;flex-direction:column;gap:6px;min-width:0}
.dsoq-row{display:flex;flex-direction:column;gap:4px;min-width:0}
.dsoq-line{display:flex;align-items:baseline;gap:8px;min-width:0}
.dsoq-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:16px;color:var(--dsw-alias-label-primary)}
.dsoq-amount{flex:none;font-size:11px;line-height:16px;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--dsw-alias-label-secondary)}
.dsoq-amount[data-level="warn"]{color:var(--dsw-alias-state-warn-primary)}
.dsoq-amount[data-level="high"],.dsoq-amount[data-level="error"]{color:var(--dsw-alias-state-error-primary)}
.dsoq-amount[data-level="error"]{font-size:10px}
.dsoq-amount[data-stale="true"]{opacity:.7}
.dsoq-warn{flex:none;font-size:12px;line-height:16px;color:var(--dsw-alias-state-warn-primary)}
.dsoq-track{position:relative;height:3px;border-radius:999px;overflow:hidden;background:color-mix(in srgb, var(--dsw-alias-label-secondary) 20%, transparent)}
.dsoq-fill{height:100%;border-radius:inherit;background:var(--dsw-alias-brand-primary);transition:width 320ms ease}
.dsoq-fill[data-level="warn"]{background:var(--dsw-alias-state-warn-primary)}
.dsoq-fill[data-level="high"]{background:var(--dsw-alias-state-error-primary)}
@media (prefers-reduced-motion:reduce){.dsoq-fill{transition:none}}
`

    /** Card chrome: no frame — the block is separated from the session list above by one hairline. */
    const CARD_CSS = `
.dso-oss-card{display:flex;flex:0 0 100%;flex-direction:column;gap:6px;box-sizing:border-box;width:100%;min-width:0;margin:0;padding:8px 12px 11px;border-top:0.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:16px}
/* The footer-action row is a flex row without wrapping, so a second block in
   the same row would squeeze this one to half width. Wrap only while this
   block is mounted, leaving the row's own layout untouched otherwise. */
[class*='footerActions']:has(.dso-oss-card),[class*='footer-actions']:has(.dso-oss-card){flex-wrap:wrap;align-content:flex-start}
.dso-oss-head{display:flex;align-items:center;gap:6px;min-width:0}
.dso-oss-tools{display:flex;align-items:center;flex:none;gap:2px;margin-right:-2px}
.dso-oss-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;font-weight:640;line-height:18px;color:var(--dsw-alias-label-primary)}
.dso-oss-stamp{flex:none;font-size:10.5px;line-height:18px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dso-oss-dot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary);cursor:default}
.dso-oss-dot[data-tone="warn"]{background:var(--dsw-alias-state-warn-primary)}
.dso-oss-dot[data-tone="error"]{background:var(--dsw-alias-state-error-primary)}
.dso-oss-dot[data-tone="idle"]{background:var(--dsw-alias-state-idle-primary)}
.dso-oss-icon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dso-oss-icon:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dso-oss-icon:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dso-oss-icon[data-spin="true"] svg{animation:dso-oss-spin 900ms linear infinite}
.dso-oss-list{max-height:132px;overflow-y:auto;overscroll-behavior:contain;padding-right:2px}
.dso-oss-empty{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
@keyframes dso-oss-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.dso-oss-icon[data-spin="true"] svg{animation:none}}
`

    /** Settings page chrome. */
    const PAGE_CSS = `
.dso-oss-page{display:flex;flex-direction:column;width:100%;min-width:0;color:var(--dsw-alias-label-primary)}
.dso-oss-field{display:flex;flex-direction:column;gap:6px;min-width:0;padding:16px 0;border-bottom:0.5px solid var(--dsw-alias-border-l2)}
.dso-oss-field:last-child{border-bottom:none;padding-bottom:4px}
.dso-oss-label{font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary)}
.dso-oss-help{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dso-oss-input{box-sizing:border-box;width:100%;height:36px;padding:0 12px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px}
.dso-oss-input::placeholder{color:var(--dsw-alias-label-secondary)}
.dso-oss-input:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-1px}
.dso-oss-input[data-invalid="true"]{border-color:var(--dsw-alias-state-error-primary)}
.dso-oss-number{width:132px}
.dso-oss-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:14px}
.dso-oss-button{display:inline-flex;align-items:center;justify-content:center;height:32px;padding:0 14px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;cursor:pointer}
.dso-oss-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dso-oss-button[data-variant="primary"]{border-color:transparent;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}
.dso-oss-button[data-variant="primary"]:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
.dso-oss-button:disabled{opacity:.55;cursor:default}
.dso-oss-status{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);min-width:0;overflow-wrap:anywhere}
.dso-oss-status[data-tone="success"]{color:var(--dsw-alias-state-success-primary)}
.dso-oss-status[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}
`

    /** @param {number} value - size in GB. @returns {string} compact size label. */
    function formatSize(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      if (value >= 1024) {
        const tb = value / 1024
        return `${tb >= 100 ? tb.toFixed(0) : tb.toFixed(1)} TB`
      }
      return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} GB`
    }

    /** @param {number} value - size in the target unit. @param {number} digits - decimal places. @returns {string} rounded amount without trailing zeros. */
    function shortAmount(value, digits) {
      if (!Number.isFinite(value)) return '—'
      return String(Number(value.toFixed(digits)))
    }

    /** @param {number | undefined} remaining - free space in GB. @param {number | undefined} total - quota in GB. @returns {string} "remaining / total" with a unit on both sides. */
    function amountLabel(remaining, total) {
      if (typeof remaining !== 'number' || typeof total !== 'number' || !Number.isFinite(remaining) || !Number.isFinite(total)) return '—'
      if (total >= 1024) {
        const totalTb = shortAmount(total / 1024, 1)
        if (remaining >= 1024) return `${shortAmount(remaining / 1024, 1)} TB / ${totalTb} TB`
        return `${shortAmount(remaining, 0)} GB / ${totalTb} TB`
      }
      return `${shortAmount(remaining, 0)} GB / ${shortAmount(total, 0)} GB`
    }

    /** @param {number | undefined} percent - usage ratio. @returns {'ok' | 'warn' | 'high'} severity band. */
    function levelOf(percent) {
      if (typeof percent !== 'number' || !Number.isFinite(percent)) return 'ok'
      if (percent >= 90) return 'high'
      if (percent >= 80) return 'warn'
      return 'ok'
    }

    /** @param {unknown} fetchedAt - ISO timestamp. @returns {string} local clock label. */
    function clockOf(fetchedAt) {
      const date = new Date(typeof fetchedAt === 'string' ? fetchedAt : Date.now())
      if (Number.isNaN(date.getTime())) return '--:--'
      return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    }

    /** @param {unknown} value - candidate URL. @returns {boolean} whether it is an http(s) URL. */
    function isHttpUrl(value) {
      if (typeof value !== 'string') return false
      const text = value.trim()
      if (!/^https?:\/\/\S+$/i.test(text)) return false
      try {
        const url = new URL(text)
        return url.protocol === 'http:' || url.protocol === 'https:'
      } catch {
        return false
      }
    }

    /** @param {unknown} value - thrown value. @returns {string} readable message. */
    function messageOf(value) {
      if (value instanceof Error) return value.message
      return String(value)
    }

    /**
     * Read one JSON route.
     * @param {string} url - route path.
     * @param {RequestInit} [options] - fetch options.
     * @returns {Promise<{ status: number, body: any }>} status and decoded body.
     */
    async function readJson(url, options) {
      const heading = options === undefined || options.method === undefined || options.method === 'GET'
        ? { accept: 'application/json' }
        : { accept: 'application/json', 'content-type': 'application/json' }
      const response = await fetch(url, { cache: 'no-store', ...options, headers: { ...heading, ...options?.headers } })
      let body
      try {
        body = await response.json()
      } catch {
        body = undefined
      }
      return { status: response.status, body }
    }

    /** One quota row: name, free / total, and the used-share bar. @param {object} props - row and translate. @returns {object} row element. */
    function QuotaRow({ row, t }) {
      // A stale row still has the last good numbers: show them and mark it,
      // rather than replacing a working readout with an error line.
      if (typeof row.error === 'string' && row.error !== '' && row.stale !== true) {
        return h('div', { className: 'dsoq-row', title: `${row.label ?? row.id}: ${row.error}` }, [
          h('div', { className: 'dsoq-line', key: 'line' }, [
            h('span', { className: 'dsoq-name', key: 'name' }, row.label ?? row.id),
            h('span', { className: 'dsoq-amount', key: 'amount', 'data-level': 'error' }, t('failed')),
          ]),
          h('div', { className: 'dsoq-track', key: 'track' },
            h('div', { className: 'dsoq-fill', 'data-level': 'high', style: { width: '100%', opacity: 0.25 } })),
        ])
      }
      const used = typeof row.usedGB === 'number' ? row.usedGB : undefined
      const total = typeof row.totalGB === 'number' ? row.totalGB : undefined
      const percent = typeof row.percent === 'number'
        ? row.percent
        : used !== undefined && total !== undefined && total > 0 ? Math.round((used / total) * 1_000) / 10 : undefined
      const remaining = typeof row.availableGB === 'number'
        ? row.availableGB
        : used === undefined || total === undefined ? undefined : Math.max(total - used, 0)
      const level = levelOf(percent)
      const stale = row.stale === true && typeof row.error === 'string' && row.error !== ''
      const title = `${t('remaining')} ${formatSize(remaining)} / ${t('quota')} ${formatSize(total)} · ${t('used')} ${formatSize(used)}${
        percent === undefined ? '' : ` · ${percent.toFixed(1)}%`}${stale ? ` · ${t('staleRow')}: ${row.error}` : ''}`
      return h('div', { className: 'dsoq-row', title, 'data-stale': stale ? 'true' : undefined }, [
        h('div', { className: 'dsoq-line', key: 'line' }, [
          h('span', { className: 'dsoq-name', key: 'name' }, row.label ?? row.id),
          stale ? h('span', { key: 'warn', className: 'dsoq-warn', 'aria-label': t('staleRow') }, '•') : null,
          h('span', { className: 'dsoq-amount', key: 'amount', 'data-level': level, 'data-stale': stale ? 'true' : undefined }, amountLabel(remaining, total)),
        ]),
        h('div', {
          className: 'dsoq-track',
          key: 'track',
          role: 'progressbar',
          'aria-label': row.label ?? row.id,
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': percent ?? 0,
        }, h('div', {
          className: 'dsoq-fill',
          'data-level': level,
          style: { width: `${percent === undefined ? 0 : Math.min(Math.max(percent, 0), 100)}%` },
        })),
      ])
    }

    /** Sidebar-foot quota card. @param {object} props - slot props (`wide`, `t`, `openSettings`). @returns {object | null} card or nothing in the rail. */
    function QuotaCard({ wide, t, openSettings }) {
      const [state, setState] = React.useState({ phase: 'loading', data: undefined, error: undefined })
      const [spinning, setSpinning] = React.useState(false)
      const intervalRef = React.useRef(DEFAULT_REFRESH_MS)
      const controllerRef = React.useRef(undefined)
      const timerRef = React.useRef(undefined)
      const aliveRef = React.useRef(true)
      const remembered = React.useRef({ accounts: [], updatedAt: undefined })

      const load = React.useCallback(async (force) => {
        controllerRef.current?.abort()
        const controller = new AbortController()
        controllerRef.current = controller
        if (force) setSpinning(true)
        try {
          const { body } = await readJson(force ? `${QUOTA_ROUTE}?force=1` : QUOTA_ROUTE, { signal: controller.signal })
          if (!aliveRef.current || controller.signal.aborted) return
          if (body === undefined) throw new Error('malformed response')
          if (body !== null && typeof body === 'object' && Number.isFinite(body.refreshMs)) {
            intervalRef.current = Math.min(Math.max(body.refreshMs, MIN_REFRESH_MS), MAX_REFRESH_MS)
          }
          setState({ phase: 'ready', data: body, error: undefined })
        } catch (error) {
          if (!aliveRef.current || controller.signal.aborted) return
          setState((previous) => ({
            phase: previous.data === undefined ? 'error' : 'ready',
            data: previous.data,
            error: messageOf(error),
          }))
        } finally {
          if (aliveRef.current) setSpinning(false)
        }
      }, [])

      React.useEffect(() => {
        aliveRef.current = true
        let stopped = false
        const tick = async () => {
          if (stopped) return
          await load(false)
          if (stopped) return
          timerRef.current = window.setTimeout(tick, intervalRef.current)
        }
        const wake = () => { if (document.visibilityState === 'visible') void load(false) }
        void tick()
        document.addEventListener('visibilitychange', wake)
        window.addEventListener('focus', wake)
        return () => {
          stopped = true
          aliveRef.current = false
          window.clearTimeout(timerRef.current)
          controllerRef.current?.abort()
          document.removeEventListener('visibilitychange', wake)
          window.removeEventListener('focus', wake)
        }
      }, [load])

      if (!wide) return null

      const data = state.data
      const fresh = data !== undefined && Array.isArray(data.accounts) ? data.accounts : []
      // Hold the last read that had rows: a failed read (upstream timeout, host
      // restart) keeps the numbers on screen instead of blanking the block.
      if (fresh.length > 0) {
        remembered.current = { accounts: fresh, updatedAt: data.updatedAt ?? data.fetchedAt }
      }
      const accounts = fresh.length > 0 ? fresh : remembered.current.accounts
      const shownAt = fresh.length > 0 ? data.updatedAt ?? data.fetchedAt : remembered.current.updatedAt
      const stale = accounts.length > 0 && data !== undefined && (data.ok === false || data.stale === true)
      const staleNote = stale ? String(data.error ?? t('staleTitle')) : undefined
      const stamp = shownAt !== undefined
        ? t('updated', { time: clockOf(shownAt) })
        : state.phase === 'loading'
          ? t('loading')
          : t('unavailable')

      // One status dot, like the sibling block: green while the read is fresh,
      // amber when it timed out and the numbers are stale, red with no data.
      const dotTone = accounts.length === 0
        ? (state.phase === 'loading' ? 'idle' : 'error')
        : stale ? 'warn' : 'success'
      const dotNote = accounts.length === 0
        ? (state.phase === 'loading'
          ? t('loading')
          : `${t('unavailable')}${typeof data?.error === 'string' ? `: ${data.error}` : state.error !== undefined ? `: ${state.error}` : ''}`)
        : stale ? `${t('staleTitle')}：${staleNote}` : t('freshTitle')

      const head = h('div', { className: 'dso-oss-head', key: 'head' }, [
        h('span', {
          key: 'dot',
          className: 'dso-oss-dot',
          'data-tone': dotTone,
          title: dotNote,
          'aria-label': dotNote,
          role: 'img',
        }),
        h('span', { className: 'dso-oss-title', key: 'title' }, t('title')),
        h('span', { className: 'dso-oss-stamp', key: 'stamp' }, stamp),
        h('div', { className: 'dso-oss-tools', key: 'tools' }, [
          h('button', {
            key: 'refresh',
            type: 'button',
            className: 'dso-oss-icon',
            'aria-label': t('refresh'),
            title: t('refresh'),
            'data-spin': spinning ? 'true' : undefined,
            onClick: () => { void load(true) },
          }, h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true }, [
            h('path', {
              key: 'arc',
              d: 'M13.5 8a5.5 5.5 0 1 1-1.9-4.16',
              stroke: 'currentColor',
              strokeWidth: 1.6,
              strokeLinecap: 'round',
            }),
            h('path', {
              key: 'tip',
              d: 'M13.6 1.9v3.1h-3.1',
              stroke: 'currentColor',
              strokeWidth: 1.6,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }),
          ])),
          h('button', {
            key: 'settings',
            type: 'button',
            className: 'dso-oss-icon',
            'aria-label': t('openSettings'),
            title: t('openSettings'),
            onClick: () => { openSettings() },
          }, h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true }, [
            h('path', {
              key: 'hub',
              d: 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z',
              stroke: 'currentColor',
              strokeWidth: 1.4,
            }),
            h('path', {
              key: 'cog',
              d: 'M13.1 9.6a1.1 1.1 0 0 0 .22 1.21l.04.04a1.33 1.33 0 1 1-1.88 1.88l-.04-.04a1.1 1.1 0 0 0-1.21-.22 1.1 1.1 0 0 0-.67 1.01v.11a1.33 1.33 0 1 1-2.66 0v-.06a1.1 1.1 0 0 0-.72-1.01 1.1 1.1 0 0 0-1.21.22l-.04.04a1.33 1.33 0 1 1-1.88-1.88l.04-.04a1.1 1.1 0 0 0 .22-1.21 1.1 1.1 0 0 0-1.01-.67h-.11a1.33 1.33 0 1 1 0-2.66h.06a1.1 1.1 0 0 0 1.01-.72 1.1 1.1 0 0 0-.22-1.21l-.04-.04a1.33 1.33 0 1 1 1.88-1.88l.04.04a1.1 1.1 0 0 0 1.21.22h.05a1.1 1.1 0 0 0 .67-1.01v-.11a1.33 1.33 0 1 1 2.66 0v.06a1.1 1.1 0 0 0 .67 1.01 1.1 1.1 0 0 0 1.21-.22l.04-.04a1.33 1.33 0 1 1 1.88 1.88l-.04.04a1.1 1.1 0 0 0-.22 1.21v.05a1.1 1.1 0 0 0 1.01.67h.11a1.33 1.33 0 1 1 0 2.66h-.06a1.1 1.1 0 0 0-1.01.67Z',
              stroke: 'currentColor',
              strokeWidth: 1.2,
              strokeLinejoin: 'round',
            }),
          ])),
        ]),
      ])

      let body = null
      if (accounts.length > 0) {
        body = h('div', { className: 'dsoq-rows dso-oss-list', key: 'rows' },
          accounts.map((row) => h(QuotaRow, { row, t, key: row.id ?? row.label })))
      } else {
        const text = data !== undefined && data.ok === false
          ? `${t('unavailable')}: ${data.error ?? 'unknown error'}`
          : state.error !== undefined
            ? `${t('unavailable')}: ${state.error}`
            : data !== undefined
              ? t('noAccounts')
              : t('loading')
        body = h('div', { className: 'dso-oss-empty', key: 'empty' }, text)
      }

      return h(React.Fragment, null,
        h('style', { key: 'style' }, QUOTA_CSS + CARD_CSS),
        h('div', {
          className: 'dso-oss-card',
          key: 'card',
          role: 'group',
          'aria-label': t('title'),
        }, [head, body]))
    }

    /** Settings page: endpoint, refresh interval, and a preview of the returned accounts. @param {object} props - slot props (`t`). @returns {object} page element. */
    function SettingsPage({ t }) {
      const [saved, setSaved] = React.useState({ phase: 'loading', endpoint: '', refreshMs: DEFAULT_REFRESH_MS, defaultEndpoint: '', writable: true, reason: '' })
      const [endpoint, setEndpoint] = React.useState('')
      const [refreshSeconds, setRefreshSeconds] = React.useState('30')
      const [preview, setPreview] = React.useState({ phase: 'loading', data: undefined, error: undefined })
      const [notice, setNotice] = React.useState(undefined)
      const [busy, setBusy] = React.useState(false)
      const aliveRef = React.useRef(true)

      const applySaved = React.useCallback((body) => {
        setSaved({
          phase: 'ready',
          endpoint: typeof body.endpoint === 'string' ? body.endpoint : '',
          refreshMs: Number.isFinite(body.refreshMs) ? body.refreshMs : DEFAULT_REFRESH_MS,
          defaultEndpoint: typeof body.defaultEndpoint === 'string' ? body.defaultEndpoint : '',
          writable: body.writable !== false,
          reason: typeof body.reason === 'string' ? body.reason : '',
        })
        setEndpoint(typeof body.endpoint === 'string' ? body.endpoint : '')
        setRefreshSeconds(String(Math.round((Number.isFinite(body.refreshMs) ? body.refreshMs : DEFAULT_REFRESH_MS) / 1000)))
      }, [])

      const loadSettings = React.useCallback(async () => {
        try {
          const { body } = await readJson(SETTINGS_ROUTE)
          if (!aliveRef.current || body === undefined || body.ok !== true) return undefined
          applySaved(body)
          return body
        } catch {
          return undefined
        }
      }, [applySaved])

      const loadPreview = React.useCallback(async (force) => {
        try {
          const { body } = await readJson(force === true ? `${QUOTA_ROUTE}?force=1` : QUOTA_ROUTE)
          if (!aliveRef.current) return
          if (body === undefined) throw new Error('malformed response')
          setPreview({ phase: 'ready', data: body, error: undefined })
        } catch (error) {
          if (!aliveRef.current) return
          setPreview((previous) => ({ phase: previous.data === undefined ? 'error' : 'ready', data: previous.data, error: messageOf(error) }))
        }
      }, [])

      React.useEffect(() => {
        aliveRef.current = true
        void loadSettings()
        void loadPreview(false)
        return () => { aliveRef.current = false }
      }, [loadSettings, loadPreview])

      const submit = async (next) => {
        setBusy(true)
        setNotice(undefined)
        try {
          const { status, body } = await readJson(SETTINGS_ROUTE, { method: 'POST', body: JSON.stringify(next) })
          if (status >= 400 || body === undefined || body.ok !== true) {
            throw new Error(body !== undefined && typeof body.error === 'string' ? body.error : `HTTP ${status}`)
          }
          applySaved(body)
          setNotice({ tone: 'success', text: t('saved') })
          window.setTimeout(() => { void loadPreview(true) }, 700)
        } catch (error) {
          // A Host plugin restart can drop the response after the write landed:
          // re-read the settings once and treat a matching value as success.
          const confirmed = await loadSettings()
          if (confirmed !== undefined && confirmed.endpoint === next.endpoint) {
            setNotice({ tone: 'success', text: t('saved') })
            window.setTimeout(() => { void loadPreview(true) }, 700)
          } else {
            setNotice({ tone: 'error', text: `${t('saveFailed')}: ${messageOf(error)}` })
          }
        } finally {
          if (aliveRef.current) setBusy(false)
        }
      }

      const onSave = () => {
        const target = endpoint.trim()
        if (!isHttpUrl(target)) {
          setNotice({ tone: 'error', text: t('invalidUrl') })
          return
        }
        const seconds = Math.min(Math.max(Number(refreshSeconds) || 30, 5), 3600)
        void submit({ endpoint: target, refreshMs: Math.round(seconds * 1000) })
      }

      const onReset = () => {
        const target = saved.defaultEndpoint !== '' ? saved.defaultEndpoint : endpoint
        setEndpoint(target)
        setRefreshSeconds('30')
        if (!isHttpUrl(target)) return
        void submit({ endpoint: target, refreshMs: DEFAULT_REFRESH_MS })
      }

      const data = preview.data
      const accounts = data !== undefined && Array.isArray(data.accounts) ? data.accounts : []
      const totals = data !== undefined && data.totals !== undefined ? data.totals : undefined
      const source = data !== undefined && data.updatedAt !== undefined ? data.updatedAt : data?.fetchedAt
      const meta = accounts.length > 0
        ? [
          t('accounts', { count: accounts.length }),
          totals !== undefined && typeof totals.totalGB === 'number'
            ? t('totalsLine', { free: formatSize(totals.availableGB), total: formatSize(totals.totalGB) })
            : undefined,
          source === undefined ? undefined : t('updated', { time: clockOf(source) }),
        ].filter(part => part !== undefined).join(' · ')
        : data !== undefined && data.ok === false
          ? `${t('previewFailed')}: ${data.error ?? 'unknown error'}`
          : preview.phase === 'error'
            ? `${t('previewFailed')}: ${preview.error}`
            : t('previewLoading')

      const invalid = endpoint.trim() !== '' && !isHttpUrl(endpoint)
      const disabled = busy || !saved.writable || saved.phase === 'loading'

      return h(React.Fragment, null,
        h('style', { key: 'style' }, QUOTA_CSS + PAGE_CSS),
        h('div', { className: 'dso-oss-page', key: 'page' }, [
          h('div', { className: 'dso-oss-field', key: 'endpoint' }, [
            h('label', { className: 'dso-oss-label', key: 'label', htmlFor: 'dso-oss-endpoint' }, t('endpointLabel')),
            h('div', { className: 'dso-oss-help', key: 'help' }, t('endpointHelp')),
            h('input', {
              key: 'input',
              id: 'dso-oss-endpoint',
              className: 'dso-oss-input',
              type: 'url',
              spellCheck: false,
              autoComplete: 'off',
              placeholder: saved.defaultEndpoint,
              value: endpoint,
              'data-invalid': invalid ? 'true' : undefined,
              disabled: busy || !saved.writable,
              onChange: (event) => { setEndpoint(event.target.value) },
              onKeyDown: (event) => { if (event.key === 'Enter') onSave() },
            }),
          ]),
          h('div', { className: 'dso-oss-field', key: 'refresh' }, [
            h('label', { className: 'dso-oss-label', key: 'label', htmlFor: 'dso-oss-refresh' }, t('refreshLabel')),
            h('div', { className: 'dso-oss-help', key: 'help' }, t('refreshHelp')),
            h('input', {
              key: 'input',
              id: 'dso-oss-refresh',
              className: 'dso-oss-input dso-oss-number',
              type: 'number',
              min: 5,
              max: 3600,
              step: 5,
              value: refreshSeconds,
              disabled: busy || !saved.writable,
              onChange: (event) => { setRefreshSeconds(event.target.value) },
            }),
            h('div', { className: 'dso-oss-actions', key: 'actions' }, [
              h('button', {
                key: 'save',
                type: 'button',
                className: 'dso-oss-button',
                'data-variant': 'primary',
                disabled,
                onClick: onSave,
              }, busy ? t('refreshing') : t('save')),
              h('button', {
                key: 'reset',
                type: 'button',
                className: 'dso-oss-button',
                disabled: disabled || saved.defaultEndpoint === '',
                onClick: onReset,
              }, t('reset')),
              notice === undefined
                ? (saved.writable ? null : h('span', { key: 'status', className: 'dso-oss-status', 'data-tone': 'error' }, `${t('readOnly')}${saved.reason === '' ? '' : ` (${saved.reason})`}`))
                : h('span', { key: 'status', className: 'dso-oss-status', 'data-tone': notice.tone }, notice.text),
            ]),
          ]),
          h('div', { className: 'dso-oss-field', key: 'preview' }, [
            h('div', { className: 'dso-oss-label', key: 'title' }, t('currentTitle')),
            h('div', { className: 'dso-oss-help', key: 'meta' }, meta),
            accounts.length > 0
              ? h('div', { className: 'dsoq-rows', key: 'rows' }, accounts.map((row) => h(QuotaRow, { row, t, key: row.id ?? row.label })))
              : null,
          ]),
        ]))
    }

    /**
     * Open the DSH Settings panel on this plugin's section.
     *
     * The settings shell keeps its open state in the store it registers with the
     * `sidebar.settings` entry, and exposes no service for opening it. The slot
     * ledger carries that store handle, so read it from there; when the shell is
     * absent (a profile without the settings bundle) fall back to the settings
     * command's own web shortcut.
     * @param ctx - client plugin context.
     * @returns {boolean} whether an opening path was found.
     */
    function createSettingsOpener(ctx) {
      return () => {
        try {
          for (const entry of ctx.slots.entriesOfSlot('sidebar.settings')) {
            // The ledger keeps the registered store on the entry itself; the
            // `options` copy is the JSON-safe projection and carries no handle.
            const declaration = entry?.store ?? entry?.options?.store
            if (declaration === undefined) continue
            const handle = typeof declaration === 'function' ? declaration() : declaration
            const instance = typeof handle?.create === 'function' ? handle.create() : handle
            const actions = instance?.actions
            if (actions === undefined) continue
            if (typeof actions.openSection === 'function') {
              actions.openSection('oss-usage')
              return true
            }
            if (typeof actions.open === 'function') {
              actions.open()
              return true
            }
          }
        } catch {
          // Fall through to the shortcut path.
        }
        try {
          // Settings command default on the web: primary+alt+Comma.
          window.dispatchEvent(new KeyboardEvent('keydown', {
            key: ',', code: 'Comma', ctrlKey: true, altKey: true, bubbles: true,
          }))
          return true
        } catch {
          return false
        }
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'oss-usage: dictionaries')
        const t = ctx.locale.bind(NS)
        const openSettings = createSettingsOpener(ctx)
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'oss-usage',
          order: 10,
          locale: NS,
          label: () => t('title'),
          inject: () => ({ openSettings }),
        }, QuotaCard))
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'oss-usage',
          order: SETTINGS_ORDER,
          locale: NS,
          label: () => t('nav'),
        }, SettingsPage))
      },
    }
  },
})