# CHANGELOG

## 0.2.105-local.3 — 2026-12-17

Local reversible patch on `@magpie-community/opencode-qoder-auth` 0.2.105
(installed copy). Upstream version unchanged.

### Changed

- **Response echo / served model** (`index.mjs`): `servedModelFor` now
  returns the catalog public id (`m.id` when the catalog maps one, else the
  requested id) instead of echoing the raw requested id. The QwenWork
  gateway's upstream pool label `qwork-openai-chat-mode-pool` and the
  qwenwork-intl raw key `deepseek-flash` are recognized as equivalent labels
  of the mapped public model `deepseek-v4.1-flash-1017`
  (`QWENWORK_UPSTREAM_LABELS`); any other upstream model still passes
  through unchanged, so a real model switch stays visible. This fixes
  `usage.jsonl` `served` and response `model` showing raw labels when magpie
  passes `api.id` (`deepseek-flash`) as `body.model`.
- **Tests**: 61 → 63; updated the old `servedModelFor` assertion that
  expected `deepseek-flash`, added pool/intl label matrix cases (including
  unrelated-model passthrough) and JSON/SSE end-to-end cases with the host's
  `api.id` request and the pool label upstream echo.
- **Check marker**: `scripts/check.mjs` markers 11 → 12
  (`QWENWORK_UPSTREAM_LABELS`).

### Verification

- `node --test`: 63 tests, 63 pass, 0 fail, exit 0 (Node v24.22.1).
- `node scripts/check.mjs`: `CHECK_OK tests=63 pass=63 fail=0 files=5
  syntax=11 patterns=25 markers=12`, exit 0.
- `node --check` on `index.mjs`, `src/*.mjs`, `scripts/check.mjs` and all
  `tests/*.test.mjs`: exit 0.
- All tests are offline with mocked `fetch`; no real account or gateway
  was contacted.

### Not verified

- Live QwenWork / qwenwork-intl responses after reload; the running 3425
  gateway was not reloaded here. The qwenwork-intl provider is installed
  from `magpie-qwenwork-affiliate` (not this package); its own plugin path
  was not modified by this patch set.
- Real upstream `model` echo values and behavior after `magpie plugin
  off/on` (not run here).

## 0.2.105-local.2 — 2026-12-17

Local reversible patch on `@magpie-community/opencode-qoder-auth` 0.2.105
(installed copy). Upstream version unchanged.

### Changed

- **QwenWork public model id** (`index.mjs`): the QwenWork public cloud
  catalog's `deepseek-flash` entry is exposed as the clean public id
  `deepseek-v4.1-flash-1017` with display name
  `DeepSeek V4.1 Flash 1017`. The mapping applies to the live qwork catalog
  (`/algo/api/v2/model/list`), its last-good copy, the `config` hook merge
  and the `provider.models` fallback table; runtime models carry `id`,
  `apiId` and `api.id` = `deepseek-flash`. Requests entering upstream keep
  the real `deepseek-flash` key in `model_config.key`, `X-Model-Key` and
  `business.model_key`; the old id `deepseek-flash` remains accepted as a
  request alias only (never listed). Qoder, Qoder CN, Qoder Teams and
  QwenWork Enterprise model ids are unchanged.
- **Echo / SSE**: `servedModelFor` rewrites the upstream key,
  `m.config.display_name` (e.g. `DeepSeek-V4.1-Flash`), public id, `apiId`,
  new display name and known aliases to the catalog public id; unknown
  upstream models still pass through unchanged.
- **Tests**: 54 → 61; updated QwenWork catalog/SSE expectations and added
  cases for the id map, old-alias requests, upstream request body key,
  last-good, fallback table, config merge and echo in JSON/SSE.

### Verification

- `node --test`: 61 tests, 61 pass, 0 fail, exit 0 (Node v24.22.1) at
  local.2; combined with local.3 the repo tree runs 63 tests, 63 pass.
- `node scripts/check.mjs`: `CHECK_OK tests=61 pass=61 fail=0 files=5
  syntax=11 patterns=25 markers=11`, exit 0 at local.2.
- All tests are offline with mocked `fetch`; no real account or gateway
  was contacted.

### Not verified

- Live QwenWork catalog raw display names, real gateway `model` echoes, and
  behavior after `magpie plugin off/on` (not run here).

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
