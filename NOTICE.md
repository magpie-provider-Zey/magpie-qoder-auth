# NOTICE

This package is `@magpie-community/opencode-qoder-auth` 0.2.105, from
`magpie-community/plugins` (`packages/qoder`, MIT; see `package.json` and
upstream repository metadata).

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
- `CHANGELOG.md`, `docs/LOCAL-PATCHES.md`, this file
- Local edits to `index.mjs` and `README.md`

No new third-party dependencies or vendored code were added. The local
patch is intended to be replayed from the clean 0.2.105 snapshot in the
local patch set `magpie-qoder-auth`.
