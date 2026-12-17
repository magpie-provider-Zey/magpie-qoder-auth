import test from "node:test"
import assert from "node:assert/strict"
import { QwenWorkAuthPlugin, _internal } from "../index.mjs"

const { modelInfo, configModel, runtimeModel, QWENWORK_MODELS, SITES } = _internal

test("modelInfo exposes max_output_tokens as output and keeps context/images/reasoning", () => {
  const m = modelInfo({
    key: "deepseek-flash",
    display_name: "DeepSeek-Flash",
    is_vl: true,
    is_reasoning: true,
    max_input_tokens: 131072,
    max_output_tokens: 65536,
    reasoning_efforts: ["low", "high"],
  })
  assert.equal(m.context, 131072)
  assert.equal(m.output, 65536)
  assert.equal(m.images, true)
  assert.equal(m.thinks, true)
  assert.deepEqual(m.efforts, ["low", "high"])
})

test("modelInfo thinking_config sorts efforts and sets alwaysThinks", () => {
  const m = modelInfo({
    key: "k",
    display_name: "K",
    thinking_config: { enabled: { efforts: { high: {}, low: { is_default: true }, medium: {} } } },
  })
  assert.equal(m.thinks, true)
  assert.equal(m.alwaysThinks, true)
  assert.equal(m.defaultEffort, "low")
  assert.deepEqual(m.efforts, ["low", "medium", "high"])
})

test("is_reasoning without efforts still declares reasoning=true in config and runtime models", () => {
  const m = modelInfo({
    key: "reasoner",
    display_name: "Reasoner",
    is_reasoning: true,
    max_input_tokens: 200000,
    max_output_tokens: 32000,
  })
  assert.equal(m.thinks, true)
  assert.deepEqual(m.efforts, [])
  const cfg = configModel(m)
  assert.equal(cfg.reasoning, true)
  assert.equal(cfg.variants, undefined)
  assert.deepEqual(cfg.limit, { context: 200000, output: 32000 })
  const rt = runtimeModel(SITES.qwenwork, {
    id: m.key,
    name: m.name,
    context: m.context,
    output: m.output,
    images: m.images,
    thinks: m.thinks,
    efforts: [],
  })
  assert.equal(rt.capabilities.reasoning, true)
  assert.deepEqual(rt.limit, { context: 200000, output: 32000 })
})

test("configModel keeps variants when efforts exist", () => {
  const m = modelInfo({
    key: "x",
    display_name: "X",
    reasoning_efforts: ["low", "high"],
    max_input_tokens: 128000,
    max_output_tokens: 8192,
  })
  const cfg = configModel(m)
  assert.equal(cfg.reasoning, true)
  assert.deepEqual(Object.keys(cfg.variants), ["low", "high"])
  assert.deepEqual(cfg.limit, { context: 128000, output: 8192 })
})

test("QWENWORK_MODELS static entries carry context and images", () => {
  assert.equal(QWENWORK_MODELS.length, 3)
  for (const m of QWENWORK_MODELS) {
    assert.equal(typeof m.context, "number")
    assert.ok(m.context > 0, `${m.id} context`)
    assert.equal(typeof m.images, "boolean")
  }
})

function qwenAuth() {
  return {
    type: "oauth",
    access: "access-token-1",
    refresh: "refresh-token-1",
    deviceToken: "access-token-1",
    deviceRefresh: "refresh-token-1",
    deviceChat: true,
    uid: "u1",
    vpc: "",
    machineId: "m1",
    orgId: "",
    expires: Date.now() + 3_600_000,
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

function listingResponse(rows) {
  return new Response(JSON.stringify({ qwork: rows }), { status: 200, headers: { "content-type": "application/json" } })
}

const ROWS = [
  { key: "deepseek-flash", display_name: "标准", enable: true, is_vl: false, is_reasoning: true, max_input_tokens: 131072, max_output_tokens: 65536 },
  { key: "kimi-k3.1-pro", display_name: "Kimi K3.1 Pro", enable: true, is_vl: true, is_reasoning: false, max_input_tokens: 1048576 },
  { key: "minimax-m4", display_name: "MiniMax M4", enable: false, max_input_tokens: 131072 },
]

test("QwenWork provider.models uses the live catalog and its capabilities", async (t) => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return listingResponse(ROWS)
  }
  t.after(() => {
    globalThis.fetch = original
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const provider = { models: { flash: {}, pro: {}, "qwen3.8-max-preview": {} } }
  const out = await plugin.provider.models(provider, { auth: qwenAuth() })
  assert.equal(calls, 1)
  assert.deepEqual(Object.keys(out).sort(), ["deepseek-flash", "kimi-k3.1-pro", "minimax-m4"])
  assert.equal(out.flash, undefined)
  assert.deepEqual(out["deepseek-flash"].limit, { context: 131072, output: 65536 })
  assert.equal(out["deepseek-flash"].capabilities.reasoning, true)
  assert.equal(out["kimi-k3.1-pro"].capabilities.attachment, true)
  assert.equal(out[Symbol.for("magpie.fellBack")], undefined)
})

test("QwenWork catalog failure keeps the last good list and marks it stale", async (t) => {
  const original = globalThis.fetch
  let mode = "ok"
  const warnings = []
  const oldWarn = console.warn
  console.warn = (...args) => warnings.push(args.join(" "))
  globalThis.fetch = async () => {
    if (mode === "ok") return listingResponse(ROWS)
    if (mode === "empty") return listingResponse([])
    return new Response("catalog unavailable", { status: 503 })
  }
  t.after(() => {
    globalThis.fetch = original
    console.warn = oldWarn
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const provider = { models: { flash: { name: "标准" }, pro: { name: "高级" }, "qwen3.8-max-preview": { name: "Qwen3.8-Max" } } }
  const first = await plugin.provider.models(provider, { auth: qwenAuth() })
  assert.deepEqual(Object.keys(first).sort(), ["deepseek-flash", "kimi-k3.1-pro", "minimax-m4"])

  mode = "fail"
  const second = await plugin.provider.models(provider, { auth: qwenAuth() })
  assert.deepEqual(Object.keys(second).sort(), ["deepseek-flash", "kimi-k3.1-pro", "minimax-m4"])
  assert.equal(second.flash, undefined, "must not fall back to the 3 stale placeholders")
  assert.equal(second[Symbol.for("magpie.fellBack")], true)
  assert.equal(second[Symbol.for("magpie.stale")], true)
  assert.equal(second["deepseek-flash"].limit.output, 65536)
  assert.ok(warnings.some((w) => /using last good catalog/.test(w)))

  mode = "empty"
  const third = await plugin.provider.models(provider, { auth: qwenAuth() })
  assert.deepEqual(Object.keys(third).sort(), ["deepseek-flash", "kimi-k3.1-pro", "minimax-m4"])
  assert.equal(third[Symbol.for("magpie.stale")], true)
})

test("QwenWork config hook fills context/images on static models", async () => {
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const config = {}
  await plugin.config(config)
  const models = config.provider.qwenwork.models
  assert.ok(models.flash)
  assert.deepEqual(models.flash.limit, { context: 131072, output: 0 })
  assert.equal(models.flash.attachment, false)
  assert.deepEqual(models.flash.modalities, { input: ["text"], output: ["text"] })
  assert.ok(models.pro)
  assert.ok(models["qwen3.8-max-preview"])
})
