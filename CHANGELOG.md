# CHANGELOG

## 0.2.105-local.1 — 2026-12-17

Local reversible patch on `@magpie-community/opencode-qoder-auth` 0.2.105
(installed copy). Upstream version and model IDs are unchanged; model
display names are still managed by the host's `settings.modelNames`.

### Changed

- **Response `model` echo rule** (`index.mjs`): chat responses report the
  requested model ID in JSON and every SSE chunk. Upstream `model` values
  equal to the model key, display name (e.g. `标准`) or requested ID are
  rewritten to the requested ID; any other upstream value is passed through,
  so real swaps stay visible. Upstream chunk `model` is now read instead of
  discarded.
- **Reasoning double-write**: inbound `delta.reasoning` is accepted beside
  `delta.reasoning_content`; outbound JSON `message` and SSE deltas carry
  both `reasoning_content` and `reasoning` with the same text.
- **401/403 classification**: only no code, code `105`, or explicit
  sign-in-expired wording is treated as lapsed (renewed once). Other 401/403
  refusals (risk, permission, content) keep their status/code, return
  `type: "forbidden"` for 403, and never trigger a refresh. A lapsed sign-in
  whose refresh fails or is refused returns 401 with
  `X-Magpie-Sign-In: expired` (never `kept`).
- **402 / 404 / Retry-After**: 402 returns `insufficient_quota`, 404 returns
  `model_unavailable` (both with Chinese hints); upstream `Retry-After` is
  parsed (seconds or HTTP date), returned to the host, and used for a
  per-account cooldown.
- **Redaction** (`src/redact.mjs`): error messages, raw-body appends, model
  listing failures and error responses redact Bearer headers, `pt-`/`jt-`
  tokens, `cpk_`/`cpa_` keys and token fields.
- **QwenWork catalog**: a failed or empty qwork catalog keeps the account's
  last good list and marks it `magpie.fellBack` + `magpie.stale` instead of
  dropping back to the three static placeholder models. The static
  QwenWork models gain `context: 131072` / `images: false`.
- **Capabilities**: `limit.output` uses the listing's `max_output_tokens`
  (learned caps and `OUTPUT_CAPS` still apply); `is_reasoning` without
  effort levels declares `reasoning: true` in both config and runtime
  models.
- **Request resilience** (`src/pacing.mjs`): per-account concurrency (2),
  global concurrency (8), per-account spacing (250 ms) and a 429 cooldown
  (base 30 s, capped at 10 min, overridden by `Retry-After`). Tunable via
  `QODER_MAX_CONCURRENCY`, `QODER_GLOBAL_CONCURRENCY`,
  `QODER_MIN_INTERVAL_MS`, `QODER_COOLDOWN_MS`, `QODER_COOLDOWN_MAX_MS`.
- **SSE idle timeout**: after the first event, a stream that sends nothing
  for `QODER_SSE_IDLE_MS` (default 120 s) is cancelled and ends with a 504
  `stream_idle_timeout` (or an SSE error frame if the answer already
  began).
- **Engineering**: new offline `tests/` suite and `scripts/check.mjs`;
  README corrections for model echo, error table and QwenWork fallback;
  `docs/LOCAL-PATCHES.md` and `NOTICE.md`.

### Verification

- `node --test`: 54 tests, 54 pass, 0 fail, exit 0 (Node v24.22.1).
- `node scripts/check.mjs`: `CHECK_OK tests=54 pass=54 fail=0 files=5
  syntax=11 patterns=25 markers=10`, exit 0.
- `node --check` on `index.mjs`, `src/redact.mjs`, `src/pacing.mjs`, all
  tests and `scripts/check.mjs`: exit 0.
- All tests are offline with mocked `fetch`; no real account or gateway
  was contacted.

### Not verified

- Live QwenWork/Qoder responses, real display-name/model-field content from
  upstream, and behavior after `magpie plugin off/on` (not run here).
- Real concurrency/cooldown timing against upstream, and real long-running
  SSE streams at the 120 s idle boundary.
