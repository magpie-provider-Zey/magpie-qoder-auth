# CHANGELOG

## 0.2.105-local.10 — 2026-12-24 错误带模型 ID；402 额度不足不再归成 502

- **错误带模型 ID** (`index.mjs`): `errorResponse` 新增 `model` 字段——响应头 `x-magpie-error-model`、正文 `error.model` 与顶层 `model` 均写实际发往上游的模型 key（如 `deepseek-flash`；模型未解析时为请求的模型 ID），文案未含该 ID 时补 `（模型 <id>）`，仍走 `redactText` 脱敏。`ask` / `askLingma` / `answer` 的所有错误出口（上游 429/404/400/401/402/502/503/504、本地未知或禁用模型 400、冷却 429、积分用完 429、超时、流内错误帧）都带上模型；本地冷却 429 文案写明 `模型 <id>`。
- **402 按额度不足上报** (`index.mjs`): `failure()` 把 `status === 402` 或 `code === "402"` 的判断移到 `UPSTREAM_FAILED`（"Error in upstream response" → 502）之前，返回 402 `insufficient_quota`，文案「账号额度不足（上游 HTTP 402…）」。QwenWork 流内帧 `statusCodeValue: 402` + `{"code":"402","message":"Error in upstream response"}` 不再变成 502「上游错误」；非 402 的 "Error in upstream response" 仍为 502；402 不进入 429 冷却（`noteRateLimit` 只认 429）。
- 测试：`tests/error-classify.test.mjs` 增加 402 流内帧/非 402 对照与 `errorResponse` 模型字段用例；`tests/auth-plugin.test.mjs` 增加 429/404/400 与 402 流内帧端到端用例、冷却 429 文案与 `x-magpie-error-model` 断言；`tests/echo-sse.test.mjs` 增加回答前错误与 SSE 错误帧的模型字段断言。`node --test` 110/110、`node scripts/check.mjs` CHECK_OK（markers=19）。

## 0.2.105-local.9 — 2026-12-24 近 1M 上下文不再显示 1000K

- **999,500–999,999 按 1M 显示** (`index.mjs`): `contextTagOf` / `limitContext` 把四舍五入到 1,000K 的真实窗口（QwenWork 的 Kimi K3.2 Flash 为 999,963）归一到 1,000,000，不再写 `1000K` tag（1M 徽章由前端画）；旧的 `1000K` 持久化 tag 会被清掉，其他 tag 文字保留；真实值仍留在 model 上供 `windowFor` 用。999,499 及以下照旧写 K tag（`999K`）。
- 测试：`tests/catalog-capabilities.test.mjs` 新增该边界用例；`node --test` 105/105、`node scripts/check.mjs` CHECK_OK。

## 0.2.105-local.8 — 2026-12-23

- **Renewal lock failures** (`index.mjs`): `inLock` rethrows a lock error raised before `fn` runs instead of calling `fn(undefined)`, so a host whose renewal lock could not be taken does not spend a one-time refresh token outside the lock. Hosts without `auth.lock` and older lock stubs that return without calling `fn` keep the unlocked path.
- **OpenCode 2 adapter** (`opencode2.mjs`): `wrapFetch` keeps `init.method`, `init.body` and the rest of `init` (including `init.signal`) on a `Request` input, reads the Request body only when `init.body` is absent and the effective method is not GET/HEAD, and falls back to the Request signal.
- **Empty personal catalog** (`index.mjs`): confirmed the empty live catalog fallback lists the declared static models with display names for Qoder and Qoder CN and Lingma; added tests. The `queueCount` "ahead" wording was present in the repo and was left unchanged.
- **Check-in environment fallback** (`index.mjs`): daily check-in tries the account's remembered native environment first, then the site default (Qoder `3`, Qoder CN `0`), then `4`/`3`/`0`/`5`, capped at 4 environments and 8 campaign requests. A working environment (claimed or already claimed today) is remembered per site and uid in `~/.cache/magpie/qoder-checkin-env.json` (atomic write, mode 0600) and later check-ins try it first; device identity still comes from Qoder's `runtime-info`. New tests cover the fallback, persistence and direct hit.

## 0.2.105-local.7 — 2026-12-21

QwenWork balance window: only report `runsOutAt` / `runsOut` when the soonest lapsing wallet batch covers the whole remaining balance. A smaller soon-lapsing batch on a balance-only window (no total, so magpie's pace `expiring()` treats any `runsOutAt` as the whole balance lapsing) inflated QwenWork's pace to ~12 for 0.0284 of 4.878 credits; now the window keeps the balance display without expiry fields and pace falls back to the default ~0.6. `nextLapse` and `parseAccountContext` are exported through `_internal` with an injectable `now`; new `tests/qwenwork-quota.test.mjs` covers partial vs whole batches, multiple batches, expired/empty batches and total-based windows.

## 0.2.105-local.6 — 2026-12-18

Third-pass targeted fixes on 0.2.105-local.5. Upstream version unchanged.

### Fixed

- **Organization-private disabled keys** (`index.mjs`): `readModels` keeps
  a separate `disabled` key set (raw key + public id) for every explicitly
  disabled/unavailable/hidden entry, while `served` and `off` still come from
  personal/subscription entries only. When filtering leaves nothing, the
  fallback keeps the non-chat/alias exclusion and the explicit-disable
  constraint, so an org-only-disabled catalog never lists those models;
  `provider.models` also strips disabled keys from last-good/static fallback
  tables. The loader refuses a disabled key outside `off` (organization
  private keys) locally with 400 before any relogin/off branch, sending no
  upstream chat and no refresh/usage call.
- **Boolean robustness** (`index.mjs`): `modelEnabled` now reads
  `TRUE/FALSE/1/0/yes/no/on/off` strings case-insensitively and recognizes
  `enabled` / `isEnabled` / `is_enabled` as positive fields, plus explicit
  `disabled` / `isDisabled` / `hidden` / `isHidden` / `visible` /
  `available` / nested `presentation` off fields; false-valued negative
  flags no longer disable a model.
- **Old persisted public slots** (`index.mjs`): `config` and
  `provider.models` fallback apply `nameWithId` to display names (e.g.
  QwenWork `flash` old name `标准` -> `标准 (flash)`, `pro` old name `高级` ->
  `高级 (pro)`) while keeping mapped raw keys out of display names.
- **Qoder CN Lingma slots** (`index.mjs`): qoder-cn public-id lookup also
  maps `dashscope_qmodel` / `q36fmodel` to `qwen3.7-plus` /
  `qwen3.6-flash`, so the `config` hook and fallback table migrate old raw
  slots.
- **Tests**: 84 -> 88 tests covering org-only-disabled catalog (local 400,
  `chatCalls=0`), case-insensitive boolean/hidden fields on Qoder/QwenWork,
  old persisted public slot names in config and fallback, and qoder-cn
  Lingma config migration.

### Verification

- `node --test`: 88 tests, 88 pass, 0 fail, exit 0 (Node v24.22.1).
- `node scripts/check.mjs`: `CHECK_OK tests=88 pass=88 fail=0 files=5
  syntax=11 patterns=25 markers=18`, exit 0.
- Offline tests only (mocked `fetch`); no real account, catalog or gateway
  contacted; no installed copy or magpie config synced.

### Not verified

- Live Qoder/Qoder CN/QwenWork catalogs after reload; real `hidden`/`enabled`
  field shapes beyond the catalog's documented fields.

## 0.2.105-local.5 — 2026-12-18

Second-pass review fixes on 0.2.105-local.4. Upstream version unchanged.

### Fixed

- **Config migration merge** (`index.mjs`): a persisted old raw slot (e.g.
  `smodel`) is merged into its public id entry instead of being skipped with
  `continue`; its tag/name/limit fill the public entry, with persisted public
  values preferred and the static snapshot last. Old raw slots and public
  entries no longer overwrite each other in either key order.
- **Fallback table merge / savedTag** (`index.mjs`): `publicModelTable` handles
  raw and public keys together, keeps the old raw tag when the public entry
  has none, and follows provider.models `savedTag` precedence (public id tag
  first, else raw alias tag; blank tags count as absent).
- **QwenWork enterprise public ids** (`index.mjs`): `site.id =
  "qwenwork-enterprise"` now uses the QwenWork public id mapping
  (`deepseek-flash` -> `deepseek-v4.1-flash-1017`) in modelInfo, config and
  fallback, so ids are not `undefined` and display names do not expose the
  raw key. No real enterprise flagship catalog was observed; its copied
  static fallback rows have no mapped raw key.
- **Context handling** (`index.mjs`): `contextTagOf` strips an old leading K
  tag when the real context is ≥ 1M (`1M + "180K"` -> no tag, keeping other
  tag text); the `config` hook prefers a persisted live `limit.context` over
  the static model snapshot so config and provider.models agree; `modelInfo`
  also reads `context_length` / `contextLength` (plus `maxInputTokens`), and
  `windowFor` / `modelConfig` use the same context helper.
- **Organization private keys** (`index.mjs`): `readModels` updates the shared
  `served` set and `l.off` from personal/subscription entries only, keeping
  `source === "organization"` keys in that sign-in's listing and out of the
  shared relogin and off branches.

### Verification

- `node --test`: 84 tests, 84 pass, 0 fail, exit 0 (Node v24.22.1).
- `node scripts/check.mjs`: `CHECK_OK tests=84 pass=84 fail=0 files=5
  syntax=11 patterns=25 markers=18`, exit 0.
- Offline tests only (mocked `fetch`); no real account, catalog or gateway
  contacted; no installed copy or magpie config synced.

### Not verified

- Live Qoder/QwenWork/Lingma catalogs after reload, including whether a real
  `qwenwork-enterprise` catalog carries `deepseek-flash` or other mapped raw
  keys; its fallback table is still the copied public-cloud list.
- Real account model availability fields beyond the catalog's own
  `enable` / `disabled` / `available` / `visible` fields.

## 0.2.105-local.4 — 2026-12-18

Local patch on `@magpie-community/opencode-qoder-auth` 0.2.105. Upstream
version unchanged.

### Changed

- **Context display and tags** (`index.mjs`): `limitContext` normalizes any
  real context ≥ 1,000,000 to exactly `1,000,000` in `limit.context` (the
  frontend then shows `1M`, not `1.0M`), while `modelInfo.context`,
  `m.windows`, `windowFor` and `model_config.max_input_tokens` keep the real
  window. Real contexts under 1M keep their `limit.context` and get a model
  `tag` of `Math.round(context/1000)+"K"` (`259K`, `400K`, `116K`, `40K`,
  `131K`, `180K`, `200K`); an existing tag is merged as `180K · 原tag` and
  truncated to 16 code points. 1M or unknown contexts get no context tag.
  `configModel`, `runtimeModel`, the `config` hook merge, persisted config
  entries and `provider.models` fallback/saved-tag merging all share the
  helpers. Unknown `limit.context` / `limit.output` are omitted instead of
  writing guessed `0`s; `outputCap` also reads `max_tokens` / `maxTokens`.
- **Availability filter** (`index.mjs`): `modelEnabled` drops entries with
  `enable:false`, `disabled:true`, `available:false` or
  `presentation.visible:false` on every site (QwenWork no longer lists
  disabled models); entries without those fields stay for QwenWork's qwork
  catalog and organization entries. If filtering leaves nothing,
  `readModels` falls back to the full catalog. Empty live catalogs never
  overwrite last-good, and `provider.models` falls back to last-good, then
  the static config list (or the shipped static models) instead of `{}`.
  Disabled models are refused locally (400, or existing off-429 handling)
  and never sent upstream.
- **Echo / served model** (`index.mjs`): `servedModelFor` now always returns
  the requested public model id; no raw key, pool label, display name or
  other upstream value leaks through. `answer` computes `servedModel` once
  and JSON, SSE and the usage chunk all use it, so a `model` event arriving
  after content cannot make the two paths diverge.
- **Public ids and display names** (`index.mjs`): Qoder/CN/Teams raw keys
  (`smodel`, `cmodel`, `qmodel_38max`, `qfmodel`, `qmodel_latest`, `qmodel`,
  `kmodel_latest`, `kmodel`, `gmodel`, `gfmodel`, `dmodel`, `dfmodel`,
  `mmodel`, `lmodel`) and Lingma's three keys map to clean public ids
  (`sonus`, `cantus`, `qwen3.8-max`, ..., `qoduck`; `qwen3.7-max`,
  `qwen3.7-plus`, `qwen3.6-flash`). Static `MODELS`, `QWENWORK_MODELS`
  (`标准 Flash`, `高级 Pro`, `Qwen3.8-Max Preview`), `QWORK_FALLBACK_LISTING`
  and persisted config slots migrate to those ids; display names carry the
  public id's letters/digits (`nameWithId`). Upstream still gets the raw key
  in `key` / `apiId` / `model_config.key` / `X-Model-Key`; old raw ids remain
  request aliases.
- **Packaging**: `package.json` `files` now includes `assets/` so the README
  local logo survives npm tarball installs.
- **Tests / marker**: 63 → 76 tests covering 1M normalization, real windows,
  K tags and tag merge/truncation, `max_tokens` output cap, `freeOf`/`rateOf`,
  persisted config migration, QwenWork/Qoder enable filtering and empty
  fallback, disabled request refusal, Lingma public ids, saved-tag merge,
  strict echo and post-content model events. `scripts/check.mjs` markers
  12 → 18.

### Verification

- `node --test`: 76 tests, 76 pass, 0 fail, exit 0 (Node v24.22.1).
- `node scripts/check.mjs`: `CHECK_OK tests=76 pass=76 fail=0 files=5
  syntax=11 patterns=25 markers=18`, exit 0.
- Offline tests only (mocked `fetch`); no real account or gateway contacted.

### Not verified

- Live Qoder/QwenWork/Lingma catalogs and responses after reload; the
  running gateway was not reloaded and no installed copy was synced.
- Real upstream `model` echo values, real account model availability and
  the enterprise flagship fallback table remain unverified against live
  accounts.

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
