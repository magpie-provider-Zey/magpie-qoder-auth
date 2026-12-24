# Local patch notes (0.2.105-local.1 / local.2 / local.3 / local.4 / local.5)

This file documents the local, reversible patch on the installed copy of
`@magpie-community/opencode-qoder-auth@0.2.105`. Upstream package contents
remain recognizable; see `CHANGELOG.md` for what changed and how it was
tested.

## File map

| File | Role |
|---|---|
| `index.mjs` | Upstream plugin entry; local edits: echo rule, 401/403/402/404, Retry-After, redaction use, QwenWork last-good/stale, public model ids (Qoder/CN/Teams/QwenWork/Lingma), 1M limit normalization + K tags, availability filter, capability fields, reasoning double-write, SSE idle timeout, gate wiring |
| `opencode.mjs` | Upstream OpenCode 1.x export list (unchanged) |
| `opencode2.mjs` | Upstream OpenCode 2.x adapter (unchanged) |
| `src/redact.mjs` | New: `redactText`, `redactHeaders` |
| `src/pacing.mjs` | New: `createAccountGate` (per-account/global concurrency, spacing, 429 cooldown) |
| `tests/error-classify.test.mjs` | New: failure matrix, 401/403/402/404, Retry-After, redaction, errorResponse headers |
| `tests/echo-sse.test.mjs` | New: `servedModelFor`, events, JSON/SSE echo (always public id, post-content model events), reasoning double-write, split chunks, `[DONE]`, idle timeout |
| `tests/catalog-capabilities.test.mjs` | New: `modelInfo`, 1M normalization, K tags/tag merge, `freeOf`/`rateOf`, config/runtime capabilities, public ids, QwenWork/Qoder live catalog filtering and last-good/stale fallback, disabled request refusal |
| `tests/pacing.test.mjs` | New: gate concurrency, spacing, cooldown/clamp, abort, reset |
| `tests/auth-plugin.test.mjs` | New: refresh single-flight/failure, 401 lapsed→expired, retry after relogin, 403 no refresh, 429 cooldown, SSE success, idle 504 |
| `scripts/check.mjs` | New: syntax + dangerous-pattern + marker checks + `node --test` gate (fails on 0 tests) |
| `README.md` | Upstream docs; small edits to model-echo, error table, QwenWork fallback, plus local-patch section |
| `CHANGELOG.md` | New: local change log and verification scope |
| `NOTICE.md` | New: attribution and local-addition boundary |
| `docs/LOCAL-PATCHES.md` | New: this file |

## Behavior details

- **Echo**: `servedModelFor(upstream, requested, m)` always returns the
  requested public model id (`m.id` when the catalog maps one, else
  `requested`). Upstream's raw key, pool label (`qwork-openai-chat-mode-pool`),
  display name or any other value never leaks into the response. `answer`
  computes the value once and both JSON and SSE (and the usage chunk) use
  the same `servedModel`, including when an upstream `model` arrives after
  content.
- **Public ids**: Qoder/CN/Teams raw keys (`smodel`, `cmodel`, `qmodel_38max`,
  `qfmodel`, `qmodel_latest`, `qmodel`, `kmodel_latest`, `kmodel`, `gmodel`,
  `gfmodel`, `dmodel`, `dfmodel`, `mmodel`, `lmodel`) map to clean slugs
  (`sonus`, `cantus`, `qwen3.8-max`, ..., `qoduck`); Lingma's
  `qmodel_latest`, `dashscope_qmodel`, `q36fmodel` map to `qwen3.7-max`,
  `qwen3.7-plus`, `qwen3.6-flash`; QwenWork's `deepseek-flash` maps to
  `deepseek-v4.1-flash-1017` on both `qwenwork` and `qwenwork-enterprise`
  (the enterprise flagship uses the same mapping when its live catalog
  carries that raw key). Display names always carry the public id's
  letters/digits (`nameWithId`), never the raw key; upstream keeps the raw
  key in `key` / `apiId` / `model_config.key` / `X-Model-Key`, and old raw
  ids remain request aliases. Static `MODELS`, `QWENWORK_MODELS` and
  persisted config slots are migrated to the public ids. The `config` hook
  merges an old raw slot's tag/name/limit into its public id entry (public
  persisted values win; the raw slot fills missing fields and supplies its
  tag when the public entry has none), never dropping the raw slot with a
  `continue`. `publicModelTable` handles raw and public keys together with
  the same precedence, and its tag fallback matches `provider.models`
  `savedTag` (public id tag first, else raw alias tag, ignoring empty
  strings). Qoder CN's `config` hook also migrates the Lingma raw slots
  `dashscope_qmodel` / `q36fmodel` to `qwen3.7-plus` / `qwen3.6-flash`.
  Old persisted public slots whose name predates the id suffix (e.g.
  QwenWork `flash` / `pro` named `标准` / `高级`) get the public id's
  letters/digits through `nameWithId` in both the `config` hook and the
  `provider.models` fallback table, without exposing any raw key.
- **Context limits and tags**: `modelInfo` reads `context_config` windows
  first, then `context_length` / `contextLength` / `max_input_tokens` /
  `maxInputTokens`. `limitContext(n)` shows `1,000,000` for any
  real context ≥ 1M (frontend `ctxShort` prints `1M`, not `1.0M`) while
  `windowFor` and `model_config.max_input_tokens` keep the real window;
  smaller contexts keep the real `limit.context`. `contextTagOf(n, tag)`
  writes `Math.round(n/1000)+"K"` as the model `tag` for 0 < n < 1M
  (`131K`, `259K`, `400K`, `116K`, `40K`), merges an existing tag as
  `180K · original` and truncates to 16 code points; 1M/unknown contexts get
  no K tag, and a real context ≥ 1M strips an old leading K tag while
  keeping other tag text (`"180K"` -> `""`, `"180K · fast"` -> `"fast"`).
  `configModel`, `runtimeModel`, `config` hook merge and `provider.models`
  fallback/`savedTag` merge all share the helpers. The `config` hook treats
  a persisted `limit.context` as evidence ahead of the static model snapshot
  (a live 259K limit is not overwritten by a static 180K/131K value) and
  normalizes the same way as `provider.models`. Unknown `limit.context`/
  `limit.output` fields are omitted (no guessed 0).
- **Availability**: `modelEnabled` drops entries with `enable:false`,
  `enabled:false`, `isEnabled:false`, `disabled:true`, `available:false`,
  `hidden:true` or `presentation.visible:false` (string booleans are
  case-insensitive: `TRUE/FALSE/1/0/yes/no/on/off`; entries without those
  fields stay for QwenWork's qwork catalog and organization entries). If
  filtering leaves nothing, `readModels` falls back to the chat catalog but
  keeps the non-chat/alias exclusion and explicit-disable constraint, so an
  explicitly disabled/unavailable entry is never listed again. Empty live
  catalogs never overwrite last-good; `provider.models` falls back to
  last-good, then the static config list, with disabled public ids and raw
  aliases removed from both. Disabled models are refused locally: an
  explicitly disabled key outside `off` (organization-private keys) returns
  400 before any relogin/off branch; QwenWork and personal off keys
  keep 400 / the existing off-429 path. `readModels` keeps a separate
  `disabled` key set (raw key + public id) from all entries, while `served`
  and `l.off` still come from personal/subscription entries only:
  `source === "organization"` private keys stay with that sign-in's listing
  and never enter the shared served set or trigger the off/relogin branch.
- **Catalog**: `provider.models` on failure or empty qwork catalog uses
  `listings` last-good for that account and sets `magpie.fellBack` and
  `magpie.stale`. No last-good falls back to the configured static list (or
  the shipped static models when none is given) instead of an empty `{}`.
- **Capabilities**: `modelInfo` computes `output` via `outputCap`
  (`max_output_tokens`/`maxOutputTokens`/`max_tokens`/`maxTokens`/learned/
  `OUTPUT_CAPS`); `configModel`/`runtimeModel` report only known
  `limit.context`/`limit.output`; `is_reasoning` without efforts sets
  `reasoning: true`; static `QWENWORK_MODELS` carry `context: 131072`,
  `images: false` and public names (`标准 Flash`, `高级 Pro`,
  `Qwen3.8-Max Preview`).
- **Reasoning**: inbound reads `delta.reasoning_content || delta.reasoning`;
  outbound JSON sets `message.reasoning_content` and `message.reasoning`;
  outbound SSE delta sets both keys.
- **Auth**: a 401/403 is lapsed only when `code` is empty, `code === "105"`,
  or the message explicitly says login expired / not signed in. Lapsed
  renews once; if renewal fails/returns nothing, the response is 401 with
  `X-Magpie-Sign-In: expired`. Non-lapsed 403 returns
  `type: "forbidden"`, preserves code, and never refreshes.
- **Errors**: 402 (HTTP 402 or body `code: "402"`, including QwenWork's
  in-stream `statusCodeValue: 402` frame carrying "Error in upstream
  response") → 402 `insufficient_quota` with 「账号额度不足」, checked
  before the "Error in upstream response" → 502 rule; non-402 upstream
  failures stay 502; 404 → `model_unavailable`; 429/Retry-After parsed and
  echoed; messages pass through `redactText`.
- **Error model**: every error carries the model id sent upstream —
  header `x-magpie-error-model`, body `error.model` and top-level `model`
  (falls back to the requested model id when the model is unresolved); the
  message gets `（模型 <id>）` appended when it doesn't already name it; SSE
  error frames after the answer began carry `error.model` too; the local
  cooldown 429 message names the model.
- **Resilience**: gate defaults — per-account 2, global 8, spacing 250 ms,
  429 cooldown base 30 s / cap 10 min (overridden by `Retry-After`, capped).
  SSE idle timeout default 120 s. All tunable by env vars listed in
  `CHANGELOG.md`.
- **Gate scope**: the gate is acquired per upstream chat send in `ask`
  (Qoder/Qoder CN/Teams/QwenWork) and released when the attempt errors,
  when a non-stream JSON answer finishes, or when the SSE stream ends /
  errors / is cancelled. `askLingma` is not wrapped by this gate.

## Known limitations

- `provider.models` still reads the live listing on each call; no TTL
  cache and no in-flight single-flight were added to `readModels` (last-good
  only).
- `limit.output` and `limit.context` are omitted when the listing gives
  neither an output cap nor a context, instead of writing guessed `0`s.
- Static `QWENWORK_MODELS` names now carry their public ids (`标准 Flash`,
  `高级 Pro`, `Qwen3.8-Max Preview`); display names can still be overridden
  by the host's `settings.modelNames`.
- Qoder/CN/Teams and Lingma raw-key public ids cover the known static keys
  plus `lmodel`; an unknown live raw key not in the maps stays its own
  public id (with the key appended to the display name when missing).
- QWORK enterprise flagship fallback rows (`is_vl` / `is_reasoning` /
  `max_input_tokens`) remain copied from the public cloud and are not
  verified against a flagship's own catalog; no real `qwenwork-enterprise`
  catalog was observed. The enterprise public-id mapping (`deepseek-flash`
  -> `deepseek-v4.1-flash-1017`) applies when such a catalog returns that
  raw key, and its static fallback (three public-cloud rows) has no mapped
  raw key.
- Plan/套餐 fields from `parseUsage` are not mapped to model permissions
  (no verified mapping exists); availability uses the catalog's own
  enable/disabled/available/visible fields.
- Command-line tests are offline only; they do not contact upstream or
  load into a running magpie gateway.
- The host-level patch manifest (`plugin-patches/manifest.json`) is owned
  by the main session and was not edited by this patch set; merge
  `manifest-snippet.json` there when appropriate.

## Test status

Run from the plugin directory:

```text
node --test                 -> 110 tests, 110 pass, 0 fail, exit 0
node scripts/check.mjs      -> CHECK_OK tests=110 pass=110 fail=0 files=8
                               syntax=14 patterns=25 markers=19, exit 0
```

`scripts/check.mjs` fails with exit 1 if `tests/*.test.mjs` is missing,
if `node --test` reports 0 tests, or if any test fails.

## Rollback

The local patch set `E:\Claude\.code\magpie-runtime\plugin-patches\magpie-qoder-auth`
contains the pre-change backups (`backup-20261217-r2-*`,
`backup-20261217-uid-*`, `backup-20261217-echo`) and the patch file
`qoder-0.2.105-to-local.patch` against
`E:\Claude\.code\magpie-runtime\plugin-patches\_upstream\qoder-0.2.105`.
To roll back, restore `index.mjs` and `README.md` from the backup and
delete the new files listed in the patch set `reapply.ps1` `$touched`.
