#!/usr/bin/env node
// Local patch: offline check entry for the installed @magpie-community/opencode-qoder-auth.
// 1) syntax-check every .mjs; 2) scan the main sources for dangerous patterns;
// 3) verify local patch markers; 4) run node --test and fail when 0 tests ran.
import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const failures = []
const notes = []

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (name.endsWith(".mjs")) out.push(full)
  }
  return out
}

const srcFiles = ["index.mjs", "opencode.mjs", "opencode2.mjs", ...walk(join(root, "src"))]
const testDir = join(root, "tests")
let testFiles = []
try {
  testFiles = walk(testDir).filter((f) => f.endsWith(".test.mjs"))
} catch {
  failures.push("tests/ directory missing")
}
const scriptFiles = walk(join(root, "scripts"))
const allFiles = [...srcFiles, ...walk(testDir), ...scriptFiles]

// 1. syntax checks
let syntaxChecks = 0
for (const file of allFiles) {
  const r = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" })
  syntaxChecks += 1
  if (r.status !== 0) failures.push(`node --check failed: ${relative(root, file)}: ${(r.stderr || r.stdout).trim().slice(0, 400)}`)
}

// 2. dangerous pattern scan on shipped sources
const danger = [
  [/\beval\s*\(/, "eval("],
  [/\bnew\s+Function\s*\(/, "new Function("],
  [/\brequire\s*\(\s*["']node:child_process["']\s*\)/, "require(child_process)"],
  [/\bexecSync\s*\(/, "execSync("],
  [/-----BEGIN (?:RSA )?PRIVATE KEY-----/, "private key literal"],
]
let patternChecks = 0
for (const file of srcFiles) {
  const text = readFileSync(file, "utf8")
  for (const [re, label] of danger) {
    patternChecks += 1
    if (re.test(text)) failures.push(`dangerous pattern ${label} in ${relative(root, file)}`)
  }
}

// 3. local patch markers (keep in sync with reapply.ps1 / manifest-snippet.json)
const markers = [
  ["index.mjs", "function servedModelFor("],
  ["index.mjs", "x-magpie-error-model"],
  ["index.mjs", 'QODER_SSE_IDLE_MS'],
  ["index.mjs", "function retryAfterSeconds("],
  ["index.mjs", "LAPSED_TEXT"],
  ["index.mjs", "const gate = createAccountGate()"],
  ["index.mjs", "magpie.stale"],
  ["index.mjs", "m.output = outputCap(m)"],
  ["index.mjs", "QWENWORK_PUBLIC_MODELS"],
  ["index.mjs", "QWENWORK_UPSTREAM_LABELS"],
  ["index.mjs", "QODER_PUBLIC_MODELS"],
  ["index.mjs", "LINGMA_PUBLIC_MODELS"],
  ["index.mjs", "function limitContext("],
  ["index.mjs", "function contextTagOf("],
  ["index.mjs", "const publicModelFor ="],
  ["index.mjs", "function modelEnabled("],
  ["index.mjs", "delta.reasoning_content || delta.reasoning"],
  ["src/redact.mjs", "export function redactText"],
  ["src/pacing.mjs", "export function createAccountGate"],
]
for (const [rel, needle] of markers) {
  try {
    const text = readFileSync(join(root, rel), "utf8")
    if (!text.includes(needle)) failures.push(`marker missing in ${rel}: ${needle}`)
  } catch {
    failures.push(`file missing for marker: ${rel}`)
  }
}

// 4. tests: 0 tests must fail the gate
const testCount = testFiles.length
if (testCount === 0) failures.push("guard: no tests/*.test.mjs found (0 tests)")

let passed = 0
let failed = 0
let ran = 0
if (testCount > 0) {
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...testFiles], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  })
  const out = `${r.stdout || ""}\n${r.stderr || ""}`
  const pick = (label) => {
    const m = new RegExp(`^# ${label} (\\d+)$`, "m").exec(out)
    return m ? Number(m[1]) : null
  }
  ran = pick("tests") ?? 0
  passed = pick("pass") ?? 0
  failed = pick("fail") ?? 0
  notes.push(`node --test exit=${r.status} tests=${ran} pass=${passed} fail=${failed}`)
  if (r.status !== 0) failures.push(`node --test exited ${r.status}`)
  if (ran === 0) failures.push("guard: node --test reported 0 tests")
  if (failed !== 0) failures.push(`node --test reported ${failed} failed`)
  if (passed !== ran) failures.push(`node --test pass (${passed}) != tests (${ran})`)
}

if (failures.length > 0) {
  console.error("CHECK_FAILED")
  for (const f of failures) console.error(`- ${f}`)
  for (const n of notes) console.error(`- ${n}`)
  process.exit(1)
}
console.log(
  `CHECK_OK tests=${ran} pass=${passed} fail=${failed} files=${testCount} syntax=${syntaxChecks} patterns=${patternChecks} markers=${markers.length}`,
)
for (const n of notes) console.log(n)
