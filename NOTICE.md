# NOTICE

This package is `@magpie-community/opencode-qoder-auth` 0.2.105, from
`magpie-community/plugins` (`packages/qoder`, MIT; see `LICENSE-CLIProxyAPI`).
The local repository is an independent private fork maintained under
`magpie-provider-Zey/magpie-qoder-auth`; the baseline import and
machine-local patch ledger are recorded in `PROVENANCE.md`.

Attribution carried over from upstream:

- The Qoder protocol (endpoints, COSY envelope, body codec and device flow)
  is ported from [CLIProxyAPI](https://github.com/ufec/CLIProxyAPI)'s Qoder
  support by way of magpie. Its MIT license text is in
  `LICENSE-CLIProxyAPI`.
- Site details, error codes and model-list behavior documented in
  `README.md` come from the upstream package comments and its linked
  issue/PR references.

Local additions (not part of the upstream package):

- `src/redact.mjs`, `src/pacing.mjs`
- `tests/*.test.mjs`, `scripts/check.mjs`
- `CHANGELOG.md`, `docs/LOCAL-PATCHES.md`, `PROVENANCE.md`, this file
- Local edits to `index.mjs` and `README.md`

Local patch rounds on 0.2.105 (2026-12-17):

- `0.2.105-local.1`: response model echo rule, reasoning double-write,
  401/403/402/404 and Retry-After classification, redaction, QwenWork
  last-good/stale catalog, capability fields, request pacing and SSE idle
  timeout.
- `0.2.105-local.2`: QwenWork public model id clean-up — the qwork catalog's
  `deepseek-flash` entry is listed as `deepseek-v4.1-flash-1017`
  (`DeepSeek V4.1 Flash 1017`), with upstream `deepseek-flash` kept in
  `apiId` / `api.id` and accepted as a request alias only. Qoder, Qoder CN,
  Qoder Teams and QwenWork Enterprise model ids are unchanged.
- `0.2.105-local.3`: response echo normalizes to the catalog public id; the
  QwenWork pool label `qwork-openai-chat-mode-pool` and intl label
  `deepseek-flash` are recognized as the same model; unknown upstream
  models still pass through unchanged.

No new third-party dependencies or vendored code were added. The local
patch is intended to be replayed from the clean 0.2.105 snapshot in the
local patch set `magpie-qoder-auth`.
