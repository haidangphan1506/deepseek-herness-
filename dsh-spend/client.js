/**
 * Spend readings for the Web UI composer statistics row.
 *
 * DSH reports token usage but no money: the pi-ai catalog's cost metadata is
 * deliberately unused by the harness. This Client module prices the session's
 * durable token totals, and the newest finished turn's recorded usage, at the
 * rates below, adding two pills beside the host's activity/usage pills. Each
 * pill toggles between US dollars and Vietnamese đồng at a live USD→VND rate.
 * It registers into `conversation.composer.dock` only; no Host row, session
 * event, or request.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-spend',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-spend'

    /**
     * USD per 1,000,000 tokens, keyed by provider model id.
     *
     * Copied from the pi-ai catalog shipped with DSH 0.2.2-rc.5
     * (`@earendil-works/pi-ai/dist/providers/data/deepseek.json`). DSH never
     * reads that metadata, so the rates live here; edit this table when a
     * provider changes prices. A model missing from the table shows no pill.
     */
    const PRICES = {
      'deepseek-flash': { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0 },
      'deepseek-v4-pro': { input: 1.32, output: 3.96, cacheRead: 0.044, cacheWrite: 0 },
    }

    /** Live USD→VND rate endpoint: no key, `access-control-allow-origin: *`. */
    const RATE_URL = 'https://open.er-api.com/v6/latest/USD'
    /** A daily-reference rate stays fresh for this long before the next fetch. */
    const RATE_TTL_MS = 12 * 60 * 60 * 1000
    const STORAGE_KEY = 'dsh-spend.currency'

    const CSS = [
      '.dshspend_anchor{display:inline-flex;min-width:0;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));}',
      '.dshspend_pill{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;max-width:100%;padding:1px 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-variant-numeric:tabular-nums;line-height:inherit;white-space:nowrap;cursor:pointer;}',
      '.dshspend_pill svg{width:14px;height:14px;flex:none;}',
      '@media (hover:hover){.dshspend_pill:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);}}',
      '.dshspend_label{min-width:0;overflow:hidden;text-overflow:ellipsis;}',
    ].join('')

    // ---------------------------------------------------------------- currency state

    /** Toggled unit, the cached live rate, and the request state shared by both pills. */
    const currency = {
      mode: 'usd',
      /** VND per USD. */
      rate: null,
      /** CNY per USD, for a Platform wallet denominated in yuan. */
      cny: null,
      rateAt: null,
      loading: false,
      failed: false,
    }
    const currencyListeners = new Set()
    let retryTimer = null

    /** Read the persisted unit and cached rate; corrupt or absent storage keeps defaults. */
    function loadStoredCurrency() {
      try {
        if (typeof localStorage === 'undefined') return
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
        if (stored === null || typeof stored !== 'object') return
        currency.mode = stored.currency === 'vnd' ? 'vnd' : 'usd'
        currency.rate = Number.isFinite(stored.rate) && stored.rate > 0 ? stored.rate : null
        currency.cny = Number.isFinite(stored.cny) && stored.cny > 0 ? stored.cny : null
        currency.rateAt = Number.isFinite(stored.rateAt) ? stored.rateAt : null
      } catch (error) {
        // Private mode or foreign value: run with defaults.
      }
    }

    /** Persist the unit and the last successful rate; failures are harmless. */
    function persistCurrency() {
      try {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          currency: currency.mode,
          rate: currency.rate,
          cny: currency.cny,
          rateAt: currency.rateAt,
        }))
      } catch (error) {
        // Storage unavailable: the toggle still works for this page life.
      }
    }

    /** Immutable view for React state; both pills subscribe to this one object's fields. */
    function currencyView() {
      return {
        mode: currency.mode,
        rate: currency.rate,
        cny: currency.cny,
        loading: currency.loading,
        failed: currency.failed,
      }
    }

    /** @param listener - called after any currency change. @returns unsubscribe. */
    function subscribeCurrency(listener) {
      currencyListeners.add(listener)
      return () => { currencyListeners.delete(listener) }
    }

    function emitCurrency() {
      for (const listener of currencyListeners) listener()
    }

    /** Fetch the daily USD→VND rate once (12h cache), keeping the last good value on failure. */
    function ensureRate() {
      const now = Date.now()
      if (currency.rate !== null && currency.rateAt !== null && now - currency.rateAt < RATE_TTL_MS) return
      if (currency.loading) return
      currency.loading = true
      currency.failed = false
      emitCurrency()

      const controller = typeof AbortController === 'function' ? new AbortController() : null
      const timer = controller === null ? null : setTimeout(() => controller.abort(), 10000)
      fetch(RATE_URL, { cache: 'no-store', ...(controller === null ? {} : { signal: controller.signal }) })
        .then(response => (response.ok ? response.json() : Promise.reject(new Error('rate endpoint answered ' + response.status))))
        .then((data) => {
          const rate = data && data.rates ? Number(data.rates.VND) : NaN
          if (!Number.isFinite(rate) || rate <= 0) throw new Error('response carries no VND rate')
          const cny = data.rates ? Number(data.rates.CNY) : NaN
          currency.rate = rate
          currency.cny = Number.isFinite(cny) && cny > 0 ? cny : currency.cny
          currency.rateAt = Date.now()
          persistCurrency()
        })
        .catch(() => {
          currency.failed = true
          if (retryTimer === null) {
            retryTimer = setTimeout(() => {
              retryTimer = null
              if (currency.mode === 'vnd' && currency.rate === null) ensureRate()
            }, 30000)
          }
        })
        .finally(() => {
          if (timer !== null) clearTimeout(timer)
          currency.loading = false
          emitCurrency()
        })
    }

    /** Flip both pills between US dollars and đồng, fetching the rate on first use. */
    function toggleCurrency() {
      currency.mode = currency.mode === 'vnd' ? 'usd' : 'vnd'
      persistCurrency()
      emitCurrency()
      if (currency.mode === 'vnd') ensureRate()
    }

    loadStoredCurrency()

    /** Subscribe one component to the shared currency state. */
    function useCurrency() {
      const [view, setView] = React.useState(currencyView)
      React.useEffect(() => subscribeCurrency(() => setView(currencyView())), [])
      return view
    }

    // ---------------------------------------------------------------- account balance

    /** Account wallet balance read through the account plugin's remote method. */
    const balance = { status: 'idle', wallets: [], bonus: [], at: 0 }
    const balanceListeners = new Set()
    /** Installed while the account remote is available; null keeps the balance pill hidden. */
    let loadBalance = null

    /** Immutable balance view for React state. */
    function balanceView() {
      return { status: balance.status, wallets: balance.wallets, bonus: balance.bonus }
    }

    /** @param listener - called after any balance change. @returns unsubscribe. */
    function subscribeBalance(listener) {
      balanceListeners.add(listener)
      return () => { balanceListeners.delete(listener) }
    }

    function emitBalance() {
      for (const listener of balanceListeners) listener()
    }

    /** Ask for a fresh balance; a no-op when this profile has no account surface. */
    function refreshBalance() {
      if (loadBalance !== null) void loadBalance()
    }

    /** Subscribe one component to the shared balance state. */
    function useBalance() {
      const [view, setView] = React.useState(balanceView)
      React.useEffect(() => subscribeBalance(() => setView(balanceView())), [])
      return view
    }

    // ---------------------------------------------------------------- pricing

    /**
     * Rate row for one model id.
     * @param model - provider model id from a recorded route.
     * @returns the rate row, or undefined for a model this table does not know.
     */
    function priceOf(model) {
      return typeof model === 'string' && Object.prototype.hasOwnProperty.call(PRICES, model) ? PRICES[model] : undefined
    }

    /**
     * Estimated USD for four disjoint token buckets (session totals or one turn).
     * @param usage - token-usage projection value or turn token usage.
     * @param price - rate row for the model that produced the usage.
     * @returns estimated spend in USD.
     */
    function estimateUsd(usage, price) {
      const input = usage.uncachedInputTokens || 0
      const output = usage.outputTokens || 0
      const cacheRead = usage.cacheReadTokens || 0
      const cacheWrite = usage.cacheWriteTokens || 0
      return (input * price.input + output * price.output
        + cacheRead * price.cacheRead + cacheWrite * price.cacheWrite) / 1e6
    }

    /**
     * Session estimate, adding the in-flight request while one streams: its
     * prompt (split by the session's measured cache-hit share) plus the output
     * produced so far. Settled totals already carry every finished request.
     * @param usage - settled token-usage projection value.
     * @param price - rate row for the session route.
     * @param pressure - context-pressure projection value, if served.
     * @param streaming - whether a request is in flight.
     * @param liveOutput - streamed output tokens so far.
     * @returns estimated session spend in USD.
     */
    function estimateSessionUsd(usage, price, pressure, streaming, liveOutput) {
      const settled = estimateUsd(usage, price)
      if (!streaming) return settled
      const promptTokens = pressure
        ? (pressure.projectedTokens !== undefined ? pressure.projectedTokens
          : pressure.pressureTokens !== undefined ? pressure.pressureTokens : 0)
        : 0
      const billed = usage.uncachedInputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
      const hit = billed > 0 ? usage.cacheReadTokens / billed : 0
      const cacheRead = Math.round(promptTokens * hit)
      const uncached = Math.max(0, promptTokens - cacheRead)
      return settled + (uncached * price.input + cacheRead * price.cacheRead + liveOutput * price.output) / 1e6
    }

    /**
     * USD reading with four decimals, so sub-cent spend stays readable.
     * @param usd - non-negative spend.
     * @returns display text.
     */
    function formatUsd(usd) {
      if (!(usd > 0)) return '$0.0000'
      if (usd < 0.0001) return '<$0.0001'
      return '$' + usd.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })
    }

    /**
     * Đồng reading: whole đồng, Vietnamese grouping, matching the unit's own
     * scale (no cents), with a floor for sub-đồng amounts.
     * @param vnd - non-negative spend in đồng.
     * @returns display text.
     */
    function formatVnd(vnd) {
      if (!(vnd > 0)) return '0 ₫'
      if (vnd < 1) return '<1 ₫'
      return Math.round(vnd).toLocaleString('vi-VN', { maximumFractionDigits: 0 }) + ' ₫'
    }

    /**
     * Platform wallet text: two decimals with the wallet's own symbol.
     * @param wallet - account wallet.
     * @returns display text, or '' when the amount is not a number.
     */
    function formatNative(wallet) {
      const value = Number(wallet.balance)
      if (!Number.isFinite(value)) return ''
      return (wallet.currency === 'CNY' ? '¥' : '$') + value.toFixed(2)
    }

    /**
     * Wallet balance in the toggled unit. A yuan wallet converts through the
     * USD→CNY and USD→VND legs of the same daily rate.
     * @param wallet - account wallet.
     * @param view - currency state.
     * @returns the amount text; `…` while the first rate request runs, `—` when unknown.
     */
    function formatBalance(wallet, view) {
      const value = Number(wallet.balance)
      if (!Number.isFinite(value)) return '—'
      if (wallet.currency === 'USD') {
        if (view.mode !== 'vnd') return formatUsd(value)
        if (view.rate === null) return view.loading ? '…' : '—'
        return formatVnd(value * view.rate)
      }
      if (wallet.currency === 'CNY') {
        if (view.cny === null) return view.loading ? '…' : '—'
        if (view.mode !== 'vnd') return formatUsd(value / view.cny)
        if (view.rate === null) return view.loading ? '…' : '—'
        return formatVnd(value * view.rate / view.cny)
      }
      return formatNative(wallet)
    }

    /**
     * The wallet worth showing: the first funded one, else the first reported.
     * @param wallets - account wallets.
     * @returns one wallet, or null when the account reported none.
     */
    function pickWallet(wallets) {
      if (!Array.isArray(wallets) || wallets.length === 0) return null
      const funded = wallets.find(wallet => Number(wallet.balance) > 0)
      return funded || wallets[0]
    }

    /**
     * Funded bonus wallets in their own units.
     * @param wallets - bonus wallets.
     * @returns `¥1.00 + $2.00`, or '' when no bonus is funded.
     */
    function bonusSummary(wallets) {
      return (Array.isArray(wallets) ? wallets : [])
        .filter(wallet => Number(wallet.balance) > 0)
        .map(formatNative)
        .filter(text => text !== '')
        .join(' + ')
    }

    /**
     * One spend reading in the toggled unit.
     * @param usd - spend in US dollars.
     * @param view - currency state.
     * @returns the amount text; `…` while the first rate request runs, `—` when it failed.
     */
    function formatAmount(usd, view) {
      if (view.mode !== 'vnd') return formatUsd(usd)
      if (view.rate === null) return view.loading ? '…' : '—'
      return formatVnd(usd * view.rate)
    }

    /**
     * Model of the latest recorded request. `next` is only a pending picker
     * choice, so it must never reprice usage a request already produced.
     * @param selection - `modelSelection` projection value.
     * @returns the model id, or undefined before the first request.
     */
    function sessionModel(selection) {
      const route = selection && (selection.lastUsed || selection.next)
      return route && typeof route.model === 'string' ? route.model : undefined
    }

    /**
     * Model that produced one finished turn. Turn usage lists every billed
     * route, so a single distinct route prices the turn exactly.
     * @param usage - turn token usage from the newest turn tail.
     * @param selection - `modelSelection` projection value as a fallback.
     * @returns the model id, or undefined when no route is known.
     */
    function turnModel(usage, selection) {
      const routes = usage && Array.isArray(usage.routes) ? usage.routes : []
      const models = [...new Set(routes.map(route => route && route.model).filter(model => typeof model === 'string'))]
      if (models.length === 1) return models[0]
      return sessionModel(selection)
    }

    /**
     * Token usage of the newest loaded turn, when its evidence is complete.
     * Selector for the Chat snapshot; returns a stable reference per turn.
     * @param snapshot - Chat snapshot.
     * @returns the turn's token usage, or undefined while the turn is unfinished
     *   or its evidence is incomplete.
     */
    function selectNewestTurnUsage(snapshot) {
      const timeline = snapshot && snapshot.timeline
      if (!timeline || !Array.isArray(timeline.turnOrder) || timeline.turnOrder.length === 0) return undefined
      const turn = timeline.turns.get(timeline.turnOrder[timeline.turnOrder.length - 1])
      const data = turn && turn.data
      const tail = data && typeof data.get === 'function' ? data.get('turn-tail') : undefined
      return tail ? tail.tokenUsage : undefined
    }

    /**
     * Whether a model request is streaming right now.
     * @param snapshot - Chat snapshot.
     * @returns true while the partial assistant is live.
     */
    function selectLiveRequest(snapshot) {
      return Boolean(snapshot && snapshot.legacy && snapshot.legacy.partial)
    }

    /**
     * Output tokens the in-flight request has produced so far, from the live
     * partial assistant: text, reasoning and tool-call arguments are all billed
     * output. Rounded so stream deltas re-render only every few dozen tokens.
     * @param snapshot - Chat snapshot.
     * @returns estimated output tokens, `0` when nothing is streaming.
     */
    function selectLiveOutputTokens(snapshot) {
      const partial = snapshot && snapshot.legacy ? snapshot.legacy.partial : null
      if (partial === null || partial === undefined) return 0
      let chars = 0
      for (const block of partial.blocks || []) {
        if (block === null || block === undefined) continue
        if (typeof block.text === 'string') chars += block.text.length
        else if (block.kind === 'tool-call' && typeof block.argsRaw === 'string') chars += block.argsRaw.length
      }
      if (chars === 0) return 0
      return Math.ceil(chars / 4 / 32) * 32
    }

    /**
     * Number of loaded turns; a stable reading that changes when a prompt
     * finishes, which is when the account balance can have moved.
     * @param snapshot - Chat snapshot.
     * @returns loaded turn count.
     */
    function selectTurnCount(snapshot) {
      const order = snapshot && snapshot.timeline ? snapshot.timeline.turnOrder : undefined
      return Array.isArray(order) ? order.length : 0
    }

    // ---------------------------------------------------------------- rendering

    /** Session-total coin glyph; strokes inherit the pill's text color so both themes follow the host. */
    function Coin() {
      return h('svg', { viewBox: '0 0 16 16', 'aria-hidden': true, fill: 'none' },
        h('circle', { cx: 8, cy: 8, r: 6.4, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', {
          d: 'M9.9 5.6c-.4-.5-1-.8-1.8-.8-1 0-1.7.5-1.7 1.3 0 1.9 3.5.9 3.5 2.8 0 .8-.8 1.3-1.9 1.3-.8 0-1.5-.3-1.9-.8',
          stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round',
        }),
        h('path', { d: 'M8 4.2v7.6', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))
    }

    /** Finished-turn glyph: one clockwise arrow. */
    function TurnArrow() {
      return h('svg', { viewBox: '0 0 16 16', 'aria-hidden': true, fill: 'none' },
        h('path', {
          d: 'M13 8a5 5 0 1 1-1.5-3.6',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M13.3 2.9v2.7h-2.7',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        }))
    }

    /** Account-balance glyph: a wallet with a clasp. */
    function Wallet() {
      return h('svg', { viewBox: '0 0 16 16', 'aria-hidden': true, fill: 'none' },
        h('rect', { x: 2, y: 4, width: 12, height: 9, rx: 2, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', { d: 'M2 6.6h12', stroke: 'currentColor', strokeWidth: 1.3 }),
        h('circle', { cx: 11.2, cy: 9.8, r: 1, fill: 'currentColor' }))
    }

    /** Rate reading for the tooltip, grouped like the host's token figures. */
    function formatRate(rate) {
      return Math.round(rate).toLocaleString('en-US')
    }

    /**
     * Tooltip text: the reading, what a click does, and the rate when in đồng.
     * @param t - locale seat.
     * @param key - `session.tooltip` or `turn.tooltip`.
     * @param amount - formatted amount, possibly `…`/`—`.
     * @param model - priced model id.
     * @param view - currency state.
     * @returns the full tooltip and accessible name.
     */
    function spendTooltip(t, key, amount, model, view, live) {
      const parts = [t(key, { amount, model })]
      if (live) parts.push(t('live.note'))
      parts.push(t(view.mode === 'vnd' ? 'toggle.usd' : 'toggle.vnd'))
      if (view.mode === 'vnd') {
        parts.push(view.rate !== null
          ? t('rate.line', { rate: formatRate(view.rate) })
          : view.loading ? t('rate.loading') : t('rate.missing'))
      }
      return parts.join(' · ')
    }

    /**
     * Balance tooltip: the reading, the wallet's own denomination when it
     * differs, any funded bonus, what a click does, and the rate in đồng.
     * @param t - locale seat.
     * @param amount - formatted amount, possibly `…`/`—`.
     * @param wallet - the wallet shown.
     * @param state - balance state.
     * @param view - currency state.
     * @returns the full tooltip and accessible name.
     */
    function balanceTooltip(t, amount, wallet, state, view) {
      const parts = [t('balance.tooltip', { amount })]
      const native = formatNative(wallet)
      if (native !== '' && (wallet.currency !== 'USD' || view.mode === 'vnd')) {
        parts.push(t('balance.native', { native }))
      }
      const bonus = bonusSummary(state.bonus)
      if (bonus !== '') parts.push(t('balance.bonus', { bonus }))
      parts.push(t(view.mode === 'vnd' ? 'toggle.usd' : 'toggle.vnd'))
      if (view.mode === 'vnd') {
        parts.push(view.rate !== null
          ? t('rate.line', { rate: formatRate(view.rate) })
          : view.loading ? t('rate.loading') : t('rate.missing'))
      }
      return parts.join(' · ')
    }

    /** One pill: anchor, clickable button, icon, reading, and the tooltip/accessible name. */
    function ReadingPill({ stat, icon, text, tooltip }) {
      return h('span', { className: 'dshspend_anchor', 'data-composer-stat': stat },
        h('button', {
          type: 'button',
          className: 'dshspend_pill',
          title: tooltip,
          'aria-label': tooltip,
          onClick: toggleCurrency,
        },
        icon,
        h('span', { className: 'dshspend_label' }, text)))
    }

    /**
     * Session total: whole-session token totals priced at the model of the
     * latest request. Guarded so a dock without the projection seat renders
     * nothing instead of throwing in the slot entry.
     */
    function SessionSpend(props) {
      return typeof props.useProjection === 'function' && typeof props.useChat === 'function'
        ? h(SessionSpendReading, props)
        : null
    }

    function SessionSpendReading({ useProjection, useChat, t }) {
      const view = useCurrency()
      const usage = useProjection('tokenUsage')
      const selection = useProjection('modelSelection')
      const pressure = useProjection('contextPressure')
      const streaming = useChat(selectLiveRequest)
      const liveOutput = useChat(selectLiveOutputTokens)
      const model = sessionModel(selection)
      const price = priceOf(model)
      if (usage === undefined || usage === null || price === undefined) return null
      const usd = estimateSessionUsd(usage, price, pressure, streaming, liveOutput)
      if (!(usd > 0)) return null
      const amount = formatAmount(usd, view)
      return h(ReadingPill, {
        stat: 'spend',
        icon: h(Coin),
        text: typeof t === 'function' ? t('session.pill', { amount }) : 'session ≈ ' + amount,
        tooltip: typeof t === 'function'
          ? spendTooltip(t, 'session.tooltip', amount, model, view, streaming)
          : 'Estimated spend for this session: ' + amount + ' at ' + model + ' rates',
      })
    }

    /**
     * Newest finished turn: the exact per-turn accounting the Chat turn tail
     * already derives, including its billed route. Hidden while a turn is still
     * running or its evidence is incomplete.
     */
    function TurnSpend(props) {
      return typeof props.useChat === 'function' && typeof props.useProjection === 'function'
        ? h(TurnSpendReading, props)
        : null
    }

    function TurnSpendReading({ useChat, useProjection, t }) {
      const view = useCurrency()
      const usage = useChat(selectNewestTurnUsage)
      const selection = useProjection('modelSelection')
      const model = turnModel(usage, selection)
      const price = priceOf(model)
      if (usage === undefined || usage === null || price === undefined) return null
      const usd = estimateUsd(usage, price)
      if (!(usd > 0)) return null
      const amount = formatAmount(usd, view)
      return h(ReadingPill, {
        stat: 'turn-spend',
        icon: h(TurnArrow),
        text: typeof t === 'function' ? t('turn.pill', { amount }) : 'turn ≈ ' + amount,
        tooltip: typeof t === 'function'
          ? spendTooltip(t, 'turn.tooltip', amount, model, view)
          : 'Estimated spend for the last finished turn: ' + amount + ' at ' + model + ' rates',
      })
    }

    /**
     * Remaining account money, shown once the account remote reports a wallet.
     * Refreshes when a new turn finishes, which is when spend moved.
     */
    function BalancePill(props) {
      return typeof props.useChat === 'function' ? h(BalanceReading, props) : null
    }

    function BalanceReading({ useChat, t }) {
      const view = useCurrency()
      const state = useBalance()
      const turnCount = useChat(selectTurnCount)
      React.useEffect(() => { refreshBalance() }, [turnCount])
      const wallet = pickWallet(state.wallets)
      if (wallet === null) return null
      const amount = formatBalance(wallet, view)
      return h(ReadingPill, {
        stat: 'balance',
        icon: h(Wallet),
        text: typeof t === 'function' ? t('balance.pill', { amount }) : 'balance ≈ ' + amount,
        tooltip: typeof t === 'function'
          ? balanceTooltip(t, amount, wallet, state, view)
          : 'Account balance: ' + amount,
      })
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        // Untyped single-locale form: a plugin namespace outside the Host's
        // merged LocaleNamespaceMap. The two-argument typed form requires both
        // baseline locales (zh and en) and would throw for this namespace.
        ctx.effect(() => {
          const disposers = [
            ctx.locale.register(NS, 'en', {
              'session.pill': 'session ≈ {amount}',
              'session.tooltip': 'Estimated spend for this session: {amount} at {model} rates',
              'turn.pill': 'turn ≈ {amount}',
              'turn.tooltip': 'Estimated spend for the last finished turn: {amount} at {model} rates',
              'live.note': 'includes the streaming request so far',
              'balance.pill': 'balance ≈ {amount}',
              'balance.tooltip': 'Account balance: {amount}',
              'balance.native': 'wallet {native}',
              'balance.bonus': 'bonus {bonus}',
              'toggle.usd': 'click to show in US dollars',
              'toggle.vnd': 'click to show in đồng',
              'rate.line': 'USD→VND {rate}',
              'rate.loading': 'loading the USD→VND rate…',
              'rate.missing': 'USD→VND rate unavailable',
            }),
            ctx.locale.register(NS, 'vi', {
              'session.pill': 'phiên ≈ {amount}',
              'session.tooltip': 'Chi phí ước tính của phiên này: {amount} theo giá {model}',
              'turn.pill': 'lượt ≈ {amount}',
              'turn.tooltip': 'Chi phí ước tính của lượt vừa xong: {amount} theo giá {model}',
              'live.note': 'gồm cả request đang chạy',
              'balance.pill': 'còn lại ≈ {amount}',
              'balance.tooltip': 'Số dư tài khoản: {amount}',
              'balance.native': 'ví {native}',
              'balance.bonus': 'thưởng {bonus}',
              'toggle.usd': 'bấm để hiện bằng đô la Mỹ',
              'toggle.vnd': 'bấm để hiện bằng đồng',
              'rate.line': 'tỉ giá USD→VND {rate}',
              'rate.loading': 'đang tải tỉ giá USD→VND…',
              'rate.missing': 'không lấy được tỉ giá USD→VND',
            }),
          ]
          return () => { for (const dispose of disposers) dispose() }
        }, 'dsh-spend: dictionaries')

        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.plugin = '@local/dsh-spend'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'dsh-spend: styles')

        // The balance line needs the account plugin's remote and metadata seat.
        // Optional on purpose: a profile without an account surface keeps the
        // spend pills and simply never shows a balance.
        ctx.inject(['remote', 'remote.account', 'accountUi'], (scope) => {
          scope.effect(() => {
            let inFlight = false
            let lastAttempt = 0
            loadBalance = async () => {
              if (inFlight || Date.now() - lastAttempt < 10000) return
              inFlight = true
              lastAttempt = Date.now()
              if (balance.status === 'idle') {
                balance.status = 'loading'
                emitBalance()
              }
              try {
                const result = await Promise.race([
                  scope.remote.account.getBalance(
                    scope.accountUi.clientMetadata(ctx.locale.getSnapshot().active)),
                  new Promise((_resolve, reject) => setTimeout(() => reject(new Error('balance timeout')), 15000)),
                ])
                if (!result || !result.ok) throw new Error('account balance request failed')
                if (result.value === null) {
                  balance.wallets = []
                  balance.bonus = []
                  balance.status = 'signed-out'
                } else if (result.value.status !== 'ready') {
                  balance.status = 'failed'
                } else {
                  balance.wallets = result.value.value
                  balance.bonus = result.value.bonusWallets
                  balance.status = 'ready'
                  balance.at = Date.now()
                  if (balance.wallets.some(wallet => wallet.currency === 'CNY')) ensureRate()
                }
              } catch (error) {
                // Fall back to the account page's own cached read, which already
                // holds exactly these wallets when its access grant is live.
                const snapshot = typeof scope.accountUi.getSnapshot === 'function'
                  ? scope.accountUi.getSnapshot()
                  : undefined
                const cached = snapshot && snapshot.details ? snapshot.details.balance : undefined
                if (cached && cached.status === 'ready') {
                  balance.wallets = cached.value
                  balance.bonus = cached.bonusWallets
                  balance.status = 'ready'
                  balance.at = Date.now()
                  if (balance.wallets.some(wallet => wallet.currency === 'CNY')) ensureRate()
                } else {
                  balance.status = 'failed'
                }
              }
              inFlight = false
              emitBalance()
            }
            void loadBalance()
            return () => { loadBalance = null }
          }, 'dsh-spend: account balance source')
        })

        // A persisted đồng preference resolves its rate on activation; US
        // dollars never touch the network.
        if (currency.mode === 'vnd') ensureRate()

        // One dock entry per reading, so each pill can be replaced by id.
        ctx.slots.inject('conversation.composer.dock', function* () {
          yield ctx.slots.register({
            name: 'conversation.composer.dock',
            id: 'spend',
            order: 2,
            locale: NS,
          }, SessionSpend)
          yield ctx.slots.register({
            name: 'conversation.composer.dock',
            id: 'turn-spend',
            order: 3,
            locale: NS,
          }, TurnSpend)
          yield ctx.slots.register({
            name: 'conversation.composer.dock',
            id: 'balance',
            order: 4,
            locale: NS,
          }, BalancePill)
        })
      },
    }
  },
})
