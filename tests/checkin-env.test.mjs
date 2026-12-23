import test from "node:test"
import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { QoderAuthPlugin, _internal } from "../index.mjs"

const { checkinEnvCandidates, checkinEnvFile, CHECKIN_ENV_ORDER, CHECKIN_ENV_MAX, CHECKIN_CALL_MAX, RUNTIMES } = _internal

async function isolateHome(t) {
  const home = await mkdtemp(join(tmpdir(), "qoder-checkin-"))
  const saved = {
    USERPROFILE: process.env.USERPROFILE,
    HOME: process.env.HOME,
    QODER_RUNTIME_INFO: process.env.QODER_RUNTIME_INFO,
  }
  process.env.USERPROFILE = home
  process.env.HOME = home
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(home, { recursive: true, force: true })
  })
  return home
}

async function fakeRuntime(home) {
  const file = join(home, process.platform === "win32" ? "runtime-info.cmd" : "runtime-info.sh")
  const body = process.platform === "win32"
    ? `@echo off\r\nset "E=%~1"\r\necho {"machineToken":"tok-%E%","machineType":"5"}\r\n`
    : `#!/bin/sh\nprintf '{"machineToken":"tok-%s","machineType":"5"}\\n' "$1"\n`
  await writeFile(file, body, "utf8")
  if (process.platform !== "win32") await chmod(file, 0o755)
  process.env.QODER_RUNTIME_INFO = file
  return file
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } })
}

const CLAIMABLE = () => [
  {
    actionType: "CLAIM_BENEFIT",
    claimStatus: "CLAIMABLE",
    campaignId: "daily-1",
    startAt: new Date(Date.now() - 3_600_000).toISOString(),
    endAt: new Date(Date.now() + 3_600_000).toISOString(),
    benefit: { amount: 100 },
  },
]

function mockCampaignFetch(t, plan) {
  const original = globalThis.fetch
  const listTokens = []
  const claimUrls = []
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof URL ? input.href : typeof input === "string" ? input : input.url)
    const headers = new Headers(init?.headers ?? {})
    const token = headers.get("cosy-machinetoken") ?? ""
    if (url.includes("/sash/api/v1/me/campaigns")) {
      if (url.endsWith("/claim")) {
        claimUrls.push(url)
        return json({ status: plan.claim?.(token) ?? "CLAIMED", benefit: { amount: 100 } })
      }
      listTokens.push(token)
      return json({ campaigns: plan.list(token) })
    }
    if (url.includes("/sash/api/v2/me/usage")) {
      return json({ displayMode: "qoder", qoderUsage: { userType: "personal_ultra", userQuota: { total: 800, used: 0 } } })
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  t.after(() => {
    globalThis.fetch = original
  })
  return { listTokens, claimUrls }
}

function qoderAuth(overrides = {}) {
  return {
    type: "oauth",
    access: "qoder-access-1",
    refresh: "qoder-refresh-1",
    deviceToken: "qoder-device-1",
    deviceRefresh: "qoder-device-refresh-1",
    uid: "u-checkin",
    vpc: "",
    machineId: "m1",
    orgId: "",
    expires: Date.now() + 3_600_000,
    ...overrides,
  }
}

function clientStub() {
  return {
    auth: {
      async lock(_params, fn) {
        return fn(undefined)
      },
      async set() {},
    },
    app: { async log() {} },
  }
}

test("checkin environments start with the remembered one and stay capped", () => {
  const { qoder, "qoder-cn": cn } = RUNTIMES
  assert.deepEqual(checkinEnvCandidates(qoder, undefined), ["3", "4", "0", "5"])
  assert.deepEqual(checkinEnvCandidates(qoder, "4"), ["4", "3", "0", "5"])
  assert.deepEqual(checkinEnvCandidates(cn, undefined), ["0", "4", "3", "5"])
  assert.deepEqual(checkinEnvCandidates(cn, "5"), ["5", "0", "4", "3"])
  assert.equal(checkinEnvCandidates(qoder, "9").length, CHECKIN_ENV_MAX)
  assert.ok(CHECKIN_ENV_ORDER.length >= 4)
  assert.ok(CHECKIN_CALL_MAX >= CHECKIN_ENV_MAX)
})

test("checkin falls back to the next native environment and remembers it", async (t) => {
  const home = await isolateHome(t)
  await fakeRuntime(home)
  const mock = mockCampaignFetch(t, {
    list: (token) => (token === "tok-4" ? CLAIMABLE() : []),
    claim: () => "CLAIMED",
  })
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const result = await plugin.auth.checkin(async () => qoderAuth())
  assert.equal(result.outcome, "claimed")
  assert.equal(result.credit, 100)
  assert.deepEqual(mock.listTokens, ["tok-3", "tok-4"])
  assert.equal(mock.claimUrls.length, 1)
  const saved = JSON.parse(await readFile(checkinEnvFile(), "utf8"))
  assert.equal(saved.qoder["u-checkin"], "4")
})

test("a later check-in goes straight to the remembered environment", async (t) => {
  const home = await isolateHome(t)
  await fakeRuntime(home)
  const mock = mockCampaignFetch(t, {
    list: (token) => (token === "tok-4" ? CLAIMABLE() : []),
    claim: () => "CLAIMED",
  })
  const firstPlugin = await QoderAuthPlugin({ client: clientStub() })
  const first = await firstPlugin.auth.checkin(async () => qoderAuth())
  assert.equal(first.outcome, "claimed")
  assert.deepEqual(mock.listTokens, ["tok-3", "tok-4"])
  mock.listTokens.length = 0
  mock.claimUrls.length = 0
  const secondPlugin = await QoderAuthPlugin({ client: clientStub() })
  const second = await secondPlugin.auth.checkin(async () => qoderAuth())
  assert.equal(second.outcome, "claimed")
  assert.deepEqual(mock.listTokens, ["tok-4"], "the remembered environment is tried first")
  assert.equal(mock.claimUrls.length, 1)
})
