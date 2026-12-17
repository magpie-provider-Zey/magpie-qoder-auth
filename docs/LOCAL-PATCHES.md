# Local patch notes (0.2.105-local.1 / local.2 / local.3)

This file documents the local, reversible patch on the installed copy of
`@magpie-community/opencode-qoder-auth@0.2.105`. Upstream package contents
remain recognizable; see `CHANGELOG.md` for what changed and how it was
tested.

## File map

| File | Role |
|---|---|
| `index.mjs` | Upstream plugin entry; local edits: echo rule, 401/403/402/404, Retry-After, redaction use, QwenWork last-good/stale, QwenWork public id `deepseek-v4.1-flash-1017`, capability fields, reasoning double-write, SSE idle timeout, gate wiring |
| `opencode.mjs` | Upstream OpenCode 1.x export list (unchanged) |
| `opencode2.mjs` | Upstream OpenCode 2.x adapter (unchanged) |
| `src/redact.mjs` | New: `redactText`, `redactHeaders` |
| `src/pacing.mjs` | New: `createAccountGate` (per-account/global concurrency, spacing, 429 cooldown) |
| `tests/error-classify.test.mjs` | New: failure matrix, 401/403/402/404, Retry-After, redaction, errorResponse headers |
| `tests/echo-sse.test.mjs` | New: `servedModelFor`, events, JSON/SSE echo, reasoning double-write, split chunks, `[DONE]`, idle timeout |
| `tests/catalog-capabilities.test.mjs` | New: `modelInfo`, config/runtime capabilities, QwenWork live catalog and last-good/stale fallback |
| `tests/pacing.test.mjs` | New: gate concurrency, spacing, cooldown/clamp, abort, reset |
| `tests/auth-plugin.test.mjs` | New: refresh single-flight/failure, 401 lapsed→expired, retry after relogin, 403 no refresh, 429 cooldown, SSE success, idle 504 |
| `scripts/check.mjs` | New: syntax + dangerous-pattern + marker checks + `node --test` gate (fails on 0 tests) |
| `README.md` | Upstream docs; small edits to model-echo, error table, QwenWork fallback, plus local-patch section |
| `CHANGELOG.md` | New: local change log and verification scope |
| `NOTICE.md` | New: attribution and local-addition boundary |
| `docs/LOCAL-PATCHES.md` | New: this file |

## Behavior details

- **Echo**: `servedModelFor(upstream, requested, m)` returns the catalog
  public id (`m.id` when the catalog maps one, else `requested`) when
  upstream is empty or equals the public id, `m.key`, `m.apiId`, `m.name`,
  `m.config.display_name`, a known alias, or a known QwenWork upstream label
  (`qwork-openai-chat-mode-pool` for the public gateway, `deepseek-flash`
  for the intl gateway) (case-insensitive); any other upstream string is
  returned unchanged so a real model switch stays visible. JSON and SSE both
  use this single value. Display names such as `标准` or
  `DeepSeek-V4.1-Flash` never become the response `model`.
- **QwenWork public id**: for provider `qwenwork`, the catalog's
  `deepseek-flash` entry is exposed as `deepseek-v4.1-flash-1017` with
  display name `DeepSeek V4.1 Flash 1017` (`modelInfo`, runtime model `id`,
  last-good, `config` merge and `provider.models` fallback). Upstream keeps
  `deepseek-flash` in `model_config.key` / `X-Model-Key` and the runtime
  model's `apiId` / `api.id`; the old id remains a request alias only.
  Qoder, Qoder CN, Qoder Teams and QwenWork Enterprise ids are unchanged.
- **Reasoning**: inbound reads `delta.reasoning_content || delta.reasoning`;
  outbound JSON sets `message.reasoning_content` and `message.reasoning`;
  outbound SSE delta sets both keys.
- **Auth**: a 401/403 is lapsed only when `code` is empty, `code === "105"`,
  or the message explicitly says login expired / not signed in. Lapsed
  renews once; if renewal fails/returns nothing, the response is 401 with
  `X-Magpie-Sign-In: expired`. Non-lapsed 403 returns
  `type: "forbidden"`, preserves code, and never refreshes.
- **Errors**: 402 → `insufficient_quota`; 404 → `model_unavailable`;
  429/Retry-After parsed and echoed; messages pass through `redactText`.
- **Catalog**: `provider.models` on failure or empty qwork catalog uses
  `listings` last-good for that account and sets `magpie.fellBack` and
  `magpie.stale`. No last-good falls back to the configured static list.
- **Capabilities**: `modelInfo` computes `output` via `outputCap`
  (`max_output_tokens`/`maxOutputTokens`/learned/`OUTPUT_CAPS`);
  `configModel`/`runtimeModel` report `limit.output`; `is_reasoning` without
  efforts sets `reasoning: true`; static `QWENWORK_MODELS` carry
  `context: 131072`, `images: false`.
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
- `limit.output` stays `0` for models whose listing does not report
  `max_output_tokens` and that have no learned cap / `OUTPUT_CAPS` entry.
- Static `QWENWORK_MODELS` labels remain `标准` / `高级` / `Qwen3.8-Max`;
  display names are still expected to be overridden by the host's
  `settings.modelNames`.
- Command-line tests are offline only; they do not contact upstream or
  load into a running magpie gateway.
- The host-level patch manifest (`plugin-patches/manifest.json`) is owned
  by the main session and was not edited by this patch set; merge
  `manifest-snippet.json` there when appropriate.

## Test status

Run from the plugin directory:

```text
node --test                 -> 63 tests, 63 pass, 0 fail, exit 0
node scripts/check.mjs      -> CHECK_OK tests=63 pass=63 fail=0 files=5
                               syntax=11 patterns=25 markers=12, exit 0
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
