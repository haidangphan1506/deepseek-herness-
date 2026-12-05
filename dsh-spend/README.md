# Session spend

Adds an estimated spend reading (US dollars) to the Web UI composer statistics
row — the line under the message box that already shows turns, steps,
tokens-per-second, total tokens and cache hit — beside those host readings.

## What it shows

Two readings, each four decimals so sub-cent spend stays readable (below
$0.0001 a pill shows `<$0.0001`):

- **`session ≈ $0.1234`** — whole-session spend. Token counts come from DSH's
  durable `tokenUsage` projection and the route from `modelSelection` (the
  latest recorded request), so paging or compaction cannot change it. While a
  request streams, the pill adds that request's estimate — its prompt from
  `contextPressure`, split by the session's measured cache-hit share, plus the
  partial response's tokens — so it climbs in real time and settles to the
  exact figure when the request lands. The tooltip says when the reading
  includes the in-flight request.
- **`turn ≈ $0.0123`** — spend of the newest finished turn, i.e. the prompt
  that just ran. The count is the exact per-turn accounting the Chat turn tail
  already derives (`TurnTokenUsage`), including its billed provider/model route;
  the pill is hidden while a turn is still running or its evidence is
  incomplete, and appears when the turn finishes.
- **`balance ≈ $12.3456`** — money left on the signed-in DeepSeek Platform
  account. It reads the account plugin's `getBalance` remote (the same wallets
  the Settings → Account page shows), shows the first funded wallet, and
  refreshes when a turn finishes and on page load. A yuan wallet converts
  through the USD→CNY and USD→VND legs of the same daily rate. A profile
  without a platform account (for example an API key only) or a signed-out
  account shows no balance pill.

All three price or convert through the rates in `PRICES` and the daily USD rate;
spend figures price uncached input, output, cache read and cache write.

## Currency toggle

Click any pill to switch all readings between US dollars and Vietnamese
đồng. Dollars keep four decimals; đồng is shown as whole đồng with Vietnamese
grouping (`5.945 ₫`, `<1 ₫` below one đồng). The choice is remembered per
browser in `localStorage` (`dsh-spend.currency`).

The rate is the daily USD→VND reference fetched from
`https://open.er-api.com/v6/latest/USD` (no API key, CORS open) the first time
đồng is shown, then refreshed after 12 hours; the last good rate is cached.
Only the currency request goes out — no token counts, spend figures or session
data leave the page, and a browser that stays on dollars never contacts the
endpoint. If the request fails, the pill shows `—` and the tooltip says the rate
is unavailable; the plugin retries once after 30 seconds, and a further click
retries immediately.

## Limitations

- Session scope only: it does not sum every session in the profile, and
  subagent sessions are separate sessions, so work delegated to them is not
  part of this reading.
- An estimate when a session switches models mid-conversation, because session
  usage is reported per session rather than per model. The session pill prices
  the model the most recent request used, so merely selecting another model in
  the picker does not reprice existing spend; the turn pill prices the turn's
  own single billed route when it has one.
- The turn reading exists only after a turn finishes and only while its turn is
  loaded in the Chat window.
- A model that has no row in the rate table shows no pill at all.
- DSH itself never prices requests; the harness ships pi-ai cost metadata but
  deliberately does not read it, so this plugin owns the rates.

## Rates

`PRICES` at the top of `client.js`, in USD per 1,000,000 tokens per model id.
The English reading is the shipped one; the `vi` dictionary and locale file are
inert in this build, whose Web UI languages are de, en, es, fr, ja, pt, ru and
zh (`en` is the fallback).

| model | input | output | cache read | cache write |
|---|---|---|---|---|
| `deepseek-flash` | 0.30 | 1.20 | 0.006 | 0 |
| `deepseek-v4-pro` | 1.32 | 3.96 | 0.044 | 0 |

The defaults are copied from the pi-ai catalog shipped with DSH 0.2.2-rc.5
(`@earendil-works/pi-ai/dist/providers/data/deepseek.json`). Edit the table in
`client.js` and reload the page when a provider changes prices.

## Scope

The plugin registers one entry in the `conversation.composer.dock` slot. It
adds no Host row, no session event and no model request, and renders nothing
outside that row.
