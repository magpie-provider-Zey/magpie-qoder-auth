import test from "node:test"
import assert from "node:assert/strict"
import { QoderAuthPlugin, QoderCNAuthPlugin, QwenWorkAuthPlugin, QwenWorkEnterpriseAuthPlugin, _internal } from "../index.mjs"

const {
  modelInfo,
  configModel,
  runtimeModel,
  QWENWORK_MODELS,
  QWENWORK_PUBLIC_MODELS,
  SITES,
  limitContext,
  contextTagOf,
  nameWithId,
  normalizeLimitAndTag,
  publicModelFor,
  publicModelTable,
  modelEnabled,
  freeOf,
  rateOf,
  windowsOf,
  windowFor,
  lingmaModel,
  LINGMA_MODELS,
  LINGMA_PUBLIC_MODELS,
  QODER_PUBLIC_MODELS,
} = _internal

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
  assert.equal(m.tag, "131K")
  assert.equal(m.images, true)
  assert.equal(m.thinks, true)
  assert.deepEqual(m.efforts, ["low", "high"])
})

test("QwenWork maps deepseek-flash to the clean public id; other providers keep their ids", () => {
  assert.deepEqual(QWENWORK_PUBLIC_MODELS["deepseek-flash"], {
    id: "deepseek-v4.1-flash-1017",
    name: "DeepSeek V4.1 Flash 1017",
  })
  const raw = { key: "deepseek-flash", display_name: "DeepSeek-V4.1-Flash", is_reasoning: true, max_input_tokens: 131072 }
  const m = modelInfo(raw, SITES.qwenwork)
  assert.equal(m.key, "deepseek-flash")
  assert.equal(m.id, "deepseek-v4.1-flash-1017")
  assert.equal(m.apiId, "deepseek-flash")
  assert.equal(m.name, "DeepSeek V4.1 Flash 1017")
  assert.deepEqual(m.aliases, ["deepseek-flash"])
  assert.equal(m.config, raw)
  for (const id of ["qoder", "qoder-cn", "qoder-team"]) {
    const other = modelInfo(raw, SITES[id])
    assert.equal(other.id, undefined, `${id} keeps no public-id override`)
    assert.equal(other.name, "DeepSeek-V4.1-Flash (deepseek-flash)")
  }
  const enterprise = modelInfo(raw, SITES["qwenwork-enterprise"])
  assert.equal(enterprise.key, "deepseek-flash")
  assert.equal(enterprise.id, "deepseek-v4.1-flash-1017")
  assert.equal(enterprise.apiId, "deepseek-flash")
  assert.equal(enterprise.name, "DeepSeek V4.1 Flash 1017")
  assert.deepEqual(enterprise.aliases, ["deepseek-flash"])
  assert.equal(nameWithId(enterprise.name, enterprise.id), enterprise.name)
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
    assert.ok(nameWithId(m.name, m.id) === m.name, `${m.id} name carries the public id`)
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
  assert.deepEqual(Object.keys(out).sort(), ["deepseek-v4.1-flash-1017", "kimi-k3.1-pro"])
  assert.equal(out.flash, undefined)
  assert.equal(out["deepseek-flash"], undefined, "old id is an alias, never a listed model")
  assert.equal(out["minimax-m4"], undefined, "disabled model is not listed")
  const ds = out["deepseek-v4.1-flash-1017"]
  assert.equal(ds.id, "deepseek-v4.1-flash-1017")
  assert.equal(ds.name, "DeepSeek V4.1 Flash 1017")
  assert.equal(ds.apiId, "deepseek-flash")
  assert.equal(ds.api.id, "deepseek-flash")
  assert.deepEqual(ds.limit, { context: 131072, output: 65536 })
  assert.equal(ds.tag, "131K")
  assert.equal(ds.capabilities.reasoning, true)
  const kimi = out["kimi-k3.1-pro"]
  assert.equal(kimi.capabilities.attachment, true)
  assert.deepEqual(kimi.limit, { context: 1_000_000 })
  assert.equal(kimi.tag, undefined, "1M model carries no K tag")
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
  assert.deepEqual(Object.keys(first).sort(), ["deepseek-v4.1-flash-1017", "kimi-k3.1-pro"])

  mode = "fail"
  const second = await plugin.provider.models(provider, { auth: qwenAuth() })
  assert.deepEqual(Object.keys(second).sort(), ["deepseek-v4.1-flash-1017", "kimi-k3.1-pro"])
  assert.equal(second.flash, undefined, "must not fall back to the 3 stale placeholders")
  assert.equal(second["deepseek-flash"], undefined, "old id stays out of the last-good table")
  assert.equal(second[Symbol.for("magpie.fellBack")], true)
  assert.equal(second[Symbol.for("magpie.stale")], true)
  assert.equal(second["deepseek-v4.1-flash-1017"].limit.output, 65536)
  assert.equal(second["deepseek-v4.1-flash-1017"].apiId, "deepseek-flash")
  assert.equal(second["deepseek-v4.1-flash-1017"].name, "DeepSeek V4.1 Flash 1017")
  assert.ok(warnings.some((w) => /using last good catalog/.test(w)))

  mode = "empty"
  const third = await plugin.provider.models(provider, { auth: qwenAuth() })
  assert.deepEqual(Object.keys(third).sort(), ["deepseek-v4.1-flash-1017", "kimi-k3.1-pro"])
  assert.equal(third[Symbol.for("magpie.stale")], true)
})

test("QwenWork provider.models remaps a persisted deepseek-flash fallback slot", async () => {
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const provider = {
    models: {
      "deepseek-flash": { name: "标准", limit: { context: 131072, output: 0 }, attachment: false },
    },
  }
  const out = await plugin.provider.models(provider)
  assert.deepEqual(Object.keys(out), ["deepseek-v4.1-flash-1017"])
  assert.equal(out["deepseek-v4.1-flash-1017"].id, "deepseek-v4.1-flash-1017")
  assert.equal(out["deepseek-v4.1-flash-1017"].name, "DeepSeek V4.1 Flash 1017")
  assert.equal(out["deepseek-v4.1-flash-1017"].apiId, "deepseek-flash")
  assert.equal(out["deepseek-v4.1-flash-1017"].limit.context, 131072)
})

test("QwenWork config hook fills context/images on static models", async () => {
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const config = {}
  await plugin.config(config)
  const models = config.provider.qwenwork.models
  assert.ok(models.flash)
  assert.deepEqual(models.flash.limit, { context: 131072 })
  assert.equal(models.flash.tag, "131K")
  assert.equal(models.flash.name, "标准 Flash")
  assert.equal(models.flash.attachment, false)
  assert.deepEqual(models.flash.modalities, { input: ["text"], output: ["text"] })
  assert.ok(models.pro)
  assert.ok(models["qwen3.8-max-preview"])
  assert.equal(models["qwen3.8-max-preview"].tag, "131K")
})

test("QwenWork config hook renames a persisted deepseek-flash slot to the public id", async () => {
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const config = {
    provider: {
      qwenwork: {
        models: {
          "deepseek-flash": { name: "标准", limit: { context: 131072, output: 65536 }, tool_call: true },
        },
      },
    },
  }
  await plugin.config(config)
  const models = config.provider.qwenwork.models
  assert.equal(models["deepseek-flash"], undefined)
  assert.equal(models["deepseek-v4.1-flash-1017"].name, "DeepSeek V4.1 Flash 1017")
  assert.deepEqual(models["deepseek-v4.1-flash-1017"].limit, { context: 131072, output: 65536 })
  assert.equal(models["deepseek-v4.1-flash-1017"].tag, "131K")
  assert.ok(models.flash)
  assert.ok(models.pro)
})

test("1M models normalize display limit.context to 1,000,000 while keeping real windows", () => {
  const raw = {
    key: "kimi-k3.1-pro",
    display_name: "Kimi K3.1 Pro",
    max_input_tokens: 1048576,
    context_config: { "200k": { token_count: 200000 }, "1m": { token_count: 1048576, is_default: true } },
  }
  const m = modelInfo(raw, SITES.qoder)
  assert.equal(m.context, 1048576)
  assert.deepEqual(m.windows, [200000, 1048576])
  assert.equal(m.defaultWindow, 1048576)
  assert.equal(m.tag, undefined)
  assert.deepEqual(configModel(m).limit, { context: 1_000_000 })
  assert.equal(configModel(m).tag, undefined)
  assert.deepEqual(runtimeModel(SITES.qoder, { id: m.key, name: m.name, context: m.context }).limit, { context: 1_000_000 })
  // windowFor still chooses from the real windows
  assert.equal(windowFor({ messages: [{ role: "user", content: "hi" }], tools: [] }, m, 1000), 1048576)
  // raw max_input_tokens 1,048,576 without windows also shows 1M
  const plain = modelInfo({ key: "k", display_name: "K", max_input_tokens: 1048576 }, SITES.qoder)
  assert.equal(plain.context, 1048576)
  assert.deepEqual(configModel(plain).limit, { context: 1_000_000 })
  assert.equal(limitContext(1_000_000), 1_000_000)
  assert.equal(limitContext(1_048_576), 1_000_000)
  assert.equal(limitContext(259_000), 259_000)
})

test("a context that would round to 1000K (999,500..999,999) is a 1M window: no 1000K tag", () => {
  // QwenWork's Kimi K3.2 Flash lists 999,963 tokens
  const m = modelInfo({ key: "kimi-k3.2-flash", display_name: "Kimi-K3.2-Flash", max_input_tokens: 999_963 }, SITES.qwenwork)
  assert.equal(m.context, 999_963)
  assert.equal(m.tag, undefined)
  assert.deepEqual(configModel(m).limit, { context: 1_000_000 })
  assert.equal(configModel(m).tag, undefined)
  const rt = runtimeModel(SITES.qwenwork, { id: "kimi-k3.2-flash", name: "Kimi-K3.2-Flash", context: 999_963 })
  assert.equal(rt.tag, undefined)
  assert.equal(rt.limit.context, 1_000_000)
  assert.equal(limitContext(999_963), 1_000_000)
  assert.equal(limitContext(999_500), 1_000_000)
  assert.equal(limitContext(999_499), 999_499)
  assert.equal(contextTagOf(999_963), "")
  assert.equal(contextTagOf(999_963, "fast"), "fast")
  assert.equal(contextTagOf(999_963, "1000K"), "")
  assert.equal(contextTagOf(999_499), "999K")
  // a persisted 1000K tag on a near-1M context is dropped, not kept
  const kept = normalizeLimitAndTag({ name: "Kimi-K3.2-Flash", tag: "1000K", limit: { context: 999_963 } }, 999_963)
  assert.equal(kept.tag, undefined)
  assert.deepEqual(kept.limit, { context: 1_000_000 })
})

test("sub-1M contexts keep real limit.context and carry K tags", () => {
  const cases = [
    [259000, "259K"],
    [400000, "400K"],
    [116000, "116K"],
    [40000, "40K"],
    [131072, "131K"],
    [200000, "200K"],
  ]
  for (const [n, tag] of cases) {
    const m = modelInfo({ key: "m", display_name: "M", max_input_tokens: n }, SITES.qoder)
    assert.equal(m.tag, tag)
    assert.equal(configModel(m).tag, tag)
    assert.equal(configModel(m).limit.context, n)
    const rt = runtimeModel(SITES.qoder, { id: "m", name: "M", context: n })
    assert.equal(rt.tag, tag)
    assert.equal(rt.limit.context, n)
  }
  assert.equal(contextTagOf(180_000, "fast"), "180K · fast")
  assert.equal(contextTagOf(1_000_000, "fast"), "fast")
  assert.equal(contextTagOf(1_000_000, "180K"), "", "1M drops an old K tag")
  assert.equal(contextTagOf(1_048_576, "180K · fast"), "fast", "1M drops old K but keeps other tag text")
  assert.equal(contextTagOf(0, "fast"), "fast")
  assert.equal(contextTagOf(180_000, "180K · fast"), "180K · fast")
  assert.equal(contextTagOf(180_000, "200K · fast"), "180K · fast")
  const long = contextTagOf(180_000, "一个非常非常长的已有标签内容")
  assert.ok([...long].length <= 16)
  assert.ok(long.startsWith("180K · "))
  assert.ok([...contextTagOf(180_000, "x".repeat(40))].length <= 16)
})

test("outputCap reads max_tokens and maxTokens; unknown output is omitted", () => {
  const a = modelInfo({ key: "m", display_name: "M", max_input_tokens: 40000, max_tokens: 8192 }, SITES.qoder)
  assert.equal(a.output, 8192)
  assert.deepEqual(configModel(a).limit, { context: 40000, output: 8192 })
  const b = modelInfo({ key: "m", display_name: "M", max_input_tokens: 40000, maxTokens: 4096 }, SITES.qoder)
  assert.equal(b.output, 4096)
  const c = modelInfo({ key: "m", display_name: "M", max_input_tokens: 40000 }, SITES.qoder)
  assert.equal(c.output, 0)
  assert.deepEqual(configModel(c).limit, { context: 40000 })
})

test("freeOf and rateOf follow the listing price, promotion and enterprise badge", () => {
  assert.equal(freeOf({ price_factor: 0 }), true)
  assert.equal(freeOf({ price_factor: 0.5 }), false)
  assert.equal(freeOf({ is_free: true }), true)
  assert.equal(freeOf({ price_factor: 0, promotion: { active: true, before_promotion_price_factor: 0.5 } }), false)
  assert.deepEqual(rateOf({ price_factor: 0.5 }), { rate: 0.5, rateWas: 0 })
  assert.deepEqual(rateOf({ price_factor: 0, original_price_factor: 0.1 }), { rate: 0, rateWas: 0.1 })
  assert.deepEqual(rateOf({ price_factor: 0, promotion: { active: true, before_promotion_price_factor: 0.5, discount_factor: 0.5 } }), {
    rate: 0.25,
    rateWas: 0.5,
  })
  assert.deepEqual(rateOf({ description: "【2×】 fast" }, true), { rate: 2, rateWas: 0 })
  const free = modelInfo({ key: "m", display_name: "M", max_input_tokens: 40000, price_factor: 0 }, SITES.qoder)
  assert.equal(free.free, true)
  assert.equal(free.rate, 0)
  const priced = modelInfo({ key: "m", display_name: "M", max_input_tokens: 40000, price_factor: 0.8 }, SITES.qoder)
  assert.equal(priced.free, false)
  assert.equal(priced.rate, 0.8)
})

test("Qoder static config models use public ids, names with id, and tags", async () => {
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const config = {}
  await plugin.config(config)
  const models = config.provider.qoder.models
  for (const raw of Object.keys(QODER_PUBLIC_MODELS)) assert.equal(models[raw], undefined, `${raw} is not listed`)
  assert.ok(models.sonus)
  assert.equal(models.sonus.name, "Sonus")
  assert.equal(models.sonus.limit.context, 180_000)
  assert.equal(models.sonus.tag, "180K")
  assert.equal(models.ultimate.limit.context, 1_000_000)
  assert.equal(models.ultimate.tag, undefined)
  assert.equal(models.efficient.limit.context, 200_000)
  assert.equal(models.efficient.tag, "200K")
  assert.equal(models["qwen3.7-max"].limit.context, 1_000_000)
  assert.equal(models["qwen3.7-max"].tag, undefined)
  assert.equal(models["kimi-k2.8-preview"].tag, undefined, "unknown context gets no tag")
  assert.equal(models["kimi-k2.8-preview"].limit.context, undefined)
  for (const [id, entry] of Object.entries(models)) {
    assert.ok(nameWithId(entry.name, id) === entry.name, `${id} name carries the public id`)
  }
})

test("config hook renames persisted raw ids, normalizes 1M, and merges existing tags", async () => {
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const config = {
    provider: {
      qoder: {
        models: {
          smodel: { name: "Sonus", limit: { context: 180_000, output: 0 } },
          lmodel: { name: "QoDuck", limit: { context: 131072, output: 0 } },
          "kimi-k3.1-pro": { name: "Kimi K3.1 Pro", limit: { context: 1_048_576, output: 0 }, tag: "fast" },
          "glm-5.3": { name: "GLM-5.3", limit: { context: 180_000, output: 0 }, tag: "custom" },
        },
      },
    },
  }
  await plugin.config(config)
  const models = config.provider.qoder.models
  assert.equal(models.smodel, undefined)
  assert.ok(models.sonus)
  assert.equal(models.sonus.tag, "180K")
  assert.equal(models.lmodel, undefined)
  assert.equal(models.qoduck.name, "QoDuck")
  assert.equal(models.qoduck.limit.context, 131072)
  assert.equal(models.qoduck.tag, "131K")
  const kimi = models["kimi-k3.1-pro"]
  assert.deepEqual(kimi.limit, { context: 1_000_000 })
  assert.equal(kimi.tag, "fast")
  assert.equal(models["glm-5.3"].tag, "180K · custom")
})

test("Qoder live catalog filters disabled entries and keeps the disable constraint on fallback", async (t) => {
  const original = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ app: [{ key: "smodel", display_name: "Sonus", enable: false, price_factor: 0, max_input_tokens: 180000 }], chat: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  t.after(() => {
    globalThis.fetch = original
  })
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const auth = { ...qwenAuth(), refresh: "refresh-token-1", uid: "u1" }
  const out = await plugin.provider.models({ models: {} }, { auth })
  assert.equal(out.sonus, undefined, "an explicitly disabled public id is not listed on fallback")
  assert.equal(out.smodel, undefined)
  assert.ok(out.fast, "the fallback static catalog still fills the list")
})

test("Qoder empty live catalog falls back to the static config list, never {}", async (t) => {
  const original = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ app: [], chat: [] }), { status: 200, headers: { "content-type": "application/json" } })
  t.after(() => {
    globalThis.fetch = original
  })
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const auth = { ...qwenAuth(), refresh: "refresh-token-1", uid: "u1" }
  const out = await plugin.provider.models({ models: {} }, { auth })
  assert.ok(Object.keys(out).length > 0)
  assert.ok(out.ultimate)
  assert.equal(out.ultimate.limit.context, 1_000_000)
  assert.equal(out.ultimate.tag, undefined)
  assert.ok(out.sonus)
  assert.equal(out.sonus.tag, "180K")
})

test("empty personal catalog lists the declared models with display names", async (t) => {
  const original = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ app: [], chat: [] }), { status: 200, headers: { "content-type": "application/json" } })
  t.after(() => {
    globalThis.fetch = original
  })
  for (const [Plugin, id] of [[QoderAuthPlugin, "qoder"], [QoderCNAuthPlugin, "qoder-cn"]]) {
    const plugin = await Plugin({ client: clientStub() })
    const auth = { ...qwenAuth(), uid: `u-${id}`, machineId: `m-${id}`, orgId: "" }
    const out = await plugin.provider.models({ models: {} }, { auth })
    const keys = Object.keys(out)
    assert.ok(keys.length > 0, `${id} lists declared models on an empty catalog`)
    for (const key of keys) {
      const m = out[key]
      assert.ok(typeof m.name === "string" && m.name.trim(), `${id}/${key} has a display name`)
      assert.equal(nameWithId(m.name, key), m.name, `${id}/${key} name carries its id`)
    }
    assert.equal(out.ultimate.name, "Ultimate")
  }
  assert.equal(lingmaModel({ key: "qmodel_latest" }).name, "Qwen3.7-Max", "a declared Lingma model without a name keeps its display name")
  assert.equal(lingmaModel({ key: "mystery", name: "" }).name, "mystery", "an unnamed Lingma model falls back to its key")
})

test("QwenWork all-disabled catalog keeps the disable constraint and refuses disabled models", async (t) => {
  const original = globalThis.fetch
  let chatCalls = 0
  const rows = [
    { key: "a", display_name: "Alpha", enable: false, max_input_tokens: 40000 },
    { key: "b", display_name: "Beta", disabled: true, max_input_tokens: 116000 },
  ]
  globalThis.fetch = async (url) => {
    const s = String(url)
    if (s.includes("/model/list")) return listingResponse(rows)
    if (s.includes("agent_chat_generation")) {
      chatCalls += 1
      return new Response("{}", { status: 200 })
    }
    throw new Error(`unexpected fetch ${s}`)
  }
  t.after(() => {
    globalThis.fetch = original
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const out = await plugin.provider.models({ models: {} }, { auth: qwenAuth() })
  assert.equal(out.a, undefined, "disabled entry a is not listed")
  assert.equal(out.b, undefined, "disabled entry b is not listed")
  assert.ok(out.flash, "fallback static catalog still fills the list")
  const loader = await plugin.auth.loader(async () => qwenAuth())
  const res = await loader.fetch("https://gateway.qwenwork.cn/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "a", stream: false, messages: [{ role: "user", content: "hi" }] }),
  })
  assert.equal(res.status, 400)
  assert.equal(chatCalls, 0)
})

test("Lingma models use public ids, names with id, and 180K tags", () => {
  assert.equal(LINGMA_MODELS.length, 3)
  for (const raw of LINGMA_MODELS) {
    const m = lingmaModel(raw)
    const pub = LINGMA_PUBLIC_MODELS[raw.key]
    assert.ok(pub)
    assert.equal(m.key, raw.key)
    assert.equal(m.id, pub.id)
    assert.equal(m.apiId, raw.key)
    assert.deepEqual(m.aliases, [raw.key])
    assert.equal(m.name, pub.name)
    assert.equal(m.context, 180_000)
    assert.equal(m.tag, "180K")
    assert.equal(nameWithId(m.name, m.id), m.name)
    const rt = runtimeModel(SITES["qoder-cn"], { ...m })
    assert.equal(rt.id, pub.id)
    assert.equal(rt.apiId, raw.key)
    assert.equal(rt.limit.context, 180_000)
    assert.equal(rt.tag, "180K")
  }
})

test("provider.models merges a saved tag into the live K tag", async (t) => {
  const original = globalThis.fetch
  globalThis.fetch = async () => listingResponse(ROWS)
  t.after(() => {
    globalThis.fetch = original
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const provider = { models: { "deepseek-v4.1-flash-1017": { tag: "fast" } } }
  const out = await plugin.provider.models(provider, { auth: qwenAuth() })
  assert.equal(out["deepseek-v4.1-flash-1017"].tag, "131K · fast")
  const providerAlias = { models: { "deepseek-flash": { tag: "custom" } } }
  const out2 = await plugin.provider.models(providerAlias, { auth: qwenAuth() })
  assert.equal(out2["deepseek-v4.1-flash-1017"].tag, "131K · custom")
  // public-id tag wins over the raw alias, an empty public tag falls back to it
  const providerBoth = { models: { "deepseek-v4.1-flash-1017": { tag: "public" }, "deepseek-flash": { tag: "raw" } } }
  const out3 = await plugin.provider.models(providerBoth, { auth: qwenAuth() })
  assert.equal(out3["deepseek-v4.1-flash-1017"].tag, "131K · public")
  const providerEmptyPublic = { models: { "deepseek-v4.1-flash-1017": { tag: " " }, "deepseek-flash": { tag: "raw" } } }
  const out4 = await plugin.provider.models(providerEmptyPublic, { auth: qwenAuth() })
  assert.equal(out4["deepseek-v4.1-flash-1017"].tag, "131K · raw")
  // a stale K tag on a 1M model is dropped
  const provider1m = { models: { "kimi-k3.1-pro": { tag: "180K" } } }
  const out5 = await plugin.provider.models(provider1m, { auth: qwenAuth() })
  assert.equal(out5["kimi-k3.1-pro"].tag, undefined)
})

test("windowsOf reads context_config and available_context_windows", () => {
  const a = windowsOf({ context_config: { "200k": { token_count: 200000, is_default: true }, "1m": { token_count: 1000000 } } })
  assert.deepEqual(a, { windows: [200000, 1000000], defaultWindow: 200000 })
  const b = windowsOf({ available_context_windows: [400000, 116000], default_context_window: 116000 })
  assert.deepEqual(b, { windows: [116000, 400000], defaultWindow: 116000 })
  assert.equal(modelEnabled({ key: "x", enable: false }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x" }, SITES.qwenwork), true)
  assert.equal(modelEnabled({ key: "x", enable: true }, SITES.qoder), true)
  assert.equal(modelEnabled({ key: "x" }, SITES.qoder), false)
  assert.equal(modelEnabled({ key: "x", source: "organization" }, SITES.qoder), true)
  assert.equal(modelEnabled({ key: "x", presentation: { visible: false } }, SITES.qwenwork), false)
  assert.equal(normalizeLimitAndTag({ limit: { context: 1_048_576, output: 0 } }, 1_048_576).limit.context, 1_000_000)
  assert.equal(normalizeLimitAndTag({ limit: { context: 1_000_000 }, tag: "180K" }, 1_000_000).tag, undefined)
  assert.equal(publicModelFor(SITES.qoder, "smodel").id, "sonus")
  assert.equal(publicModelFor(SITES["qoder-cn"], "qmodel_latest").id, "qwen3.7-max")
  assert.equal(publicModelFor(SITES["qwenwork-enterprise"], "deepseek-flash").id, "deepseek-v4.1-flash-1017")
})

test("modelEnabled reads case-insensitive string booleans and enabled/disabled/hidden fields", () => {
  // QwenWork keeps an entry with no explicit state; an explicit false off drops it.
  assert.equal(modelEnabled({ key: "x", enable: "FALSE" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", enable: " 0 " }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", enable: "No" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", enable: "OFF" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", enable: "TRUE" }, SITES.qwenwork), true)
  assert.equal(modelEnabled({ key: "x", enabled: "YES" }, SITES.qwenwork), true)
  assert.equal(modelEnabled({ key: "x", enabled: "false" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", enabled: "0" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", isEnabled: "FALSE" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", isEnabled: 0 }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", isEnabled: "TRUE" }, SITES.qwenwork), true)
  assert.equal(modelEnabled({ key: "x", is_enabled: "no" }, SITES.qwenwork), false)
  // Qoder's app/chat scene needs an explicit true (in any spelling).
  assert.equal(modelEnabled({ key: "x", enabled: "Yes" }, SITES.qoder), true)
  assert.equal(modelEnabled({ key: "x", isEnabled: "1" }, SITES.qoder), true)
  assert.equal(modelEnabled({ key: "x", enable: "NO" }, SITES.qoder), false)
  // explicit disabled/unavailable/hidden fields win over anything else.
  assert.equal(modelEnabled({ key: "x", disabled: "TRUE" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", disabled: "yes" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", disabled: "1" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", isDisabled: "Yes" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", is_disabled: "TRUE" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", hidden: true }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", hidden: "TRUE" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", isHidden: "1" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", is_hidden: "yes" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", visible: "NO" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", available: "FALSE" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", isAvailable: "0" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", presentation: { hidden: "true" } }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", presentation: { visible: "false", disabled: "YES" } }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", status: "DISABLED" }, SITES.qwenwork), false)
  assert.equal(modelEnabled({ key: "x", visibility: "hidden" }, SITES.qwenwork), false)
  // false-valued negative flags are not off, and explicit true still enables.
  assert.equal(modelEnabled({ key: "x", disabled: "FALSE" }, SITES.qwenwork), true)
  assert.equal(modelEnabled({ key: "x", isDisabled: 0 }, SITES.qwenwork), true)
  assert.equal(modelEnabled({ key: "x", hidden: "no" }, SITES.qwenwork), true)
  assert.equal(modelEnabled({ key: "x", disabled: "0", enable: "TRUE" }, SITES.qoder), true)
})

test("config migration merges old raw slot tag/name/limit into its public id entry", async () => {
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const config = {
    provider: {
      qoder: {
        models: {
          smodel: { name: "Sonus", limit: { context: 180_000, output: 4096 }, tag: "fast" },
        },
      },
    },
  }
  await plugin.config(config)
  const models = config.provider.qoder.models
  assert.equal(models.smodel, undefined)
  assert.ok(models.sonus)
  assert.equal(models.sonus.name, "Sonus")
  assert.deepEqual(models.sonus.limit, { context: 180_000, output: 4096 })
  assert.equal(models.sonus.tag, "180K · fast")
})

test("config migration merges raw and public slots with public values preferred", async () => {
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const config = {
    provider: {
      qoder: {
        models: {
          smodel: { name: "Sonus Old", limit: { context: 180_000, output: 4096 }, tag: "old" },
          sonus: { name: "Sonus", limit: { context: 180_000, output: 8192 } },
        },
      },
    },
  }
  await plugin.config(config)
  const models = config.provider.qoder.models
  assert.equal(models.smodel, undefined)
  assert.equal(models.sonus.name, "Sonus")
  assert.deepEqual(models.sonus.limit, { context: 180_000, output: 8192 })
  assert.equal(models.sonus.tag, "180K · old")
  const config2 = {
    provider: {
      qoder: {
        models: {
          smodel: { name: "Sonus", limit: { context: 180_000 }, tag: "old" },
          sonus: { name: "Sonus", limit: { context: 180_000 }, tag: "new" },
        },
      },
    },
  }
  await plugin.config(config2)
  assert.equal(config2.provider.qoder.models.sonus.tag, "180K · new")
})

test("publicModelTable handles raw and public keys together and keeps the old tag", () => {
  const rawOnly = publicModelTable({ smodel: { name: "Sonus", limit: { context: 131072, output: 4096 }, tag: "fast" } }, SITES.qoder)
  assert.deepEqual(Object.keys(rawOnly), ["sonus"])
  assert.equal(rawOnly.sonus.id, "sonus")
  assert.equal(rawOnly.sonus.apiId, "smodel")
  assert.equal(rawOnly.sonus.name, "Sonus")
  assert.equal(rawOnly.sonus.limit.context, 131072)
  assert.equal(rawOnly.sonus.limit.output, 4096)
  assert.equal(rawOnly.sonus.tag, "131K · fast")
  const both = publicModelTable(
    {
      sonus: { name: "Sonus", limit: { context: 180000 } },
      smodel: { name: "Sonus", limit: { context: 180000, output: 4096 }, tag: "old" },
    },
    SITES.qoder,
  )
  assert.deepEqual(Object.keys(both), ["sonus"])
  assert.equal(both.sonus.tag, "180K · old")
  assert.equal(both.sonus.limit.output, 4096)
  assert.equal(both.sonus.apiId, "smodel")
  const bothTags = publicModelTable({ smodel: { tag: "old" }, sonus: { tag: "new", limit: { context: 180000 } } }, SITES.qoder)
  assert.equal(bothTags.sonus.tag, "180K · new")
})

test("QwenWork enterprise maps raw catalog keys to public ids in config and fallback", async () => {
  const plugin = await QwenWorkEnterpriseAuthPlugin({ client: clientStub() })
  const provider = { models: { "deepseek-flash": { name: "标准", limit: { context: 131072, output: 65536 } } } }
  const out = await plugin.provider.models(provider)
  assert.deepEqual(Object.keys(out), ["deepseek-v4.1-flash-1017"])
  assert.equal(out["deepseek-v4.1-flash-1017"].id, "deepseek-v4.1-flash-1017")
  assert.equal(out["deepseek-v4.1-flash-1017"].apiId, "deepseek-flash")
  assert.equal(out["deepseek-v4.1-flash-1017"].name, "DeepSeek V4.1 Flash 1017")
  assert.equal(out["deepseek-v4.1-flash-1017"].limit.context, 131072)
  assert.equal(out["deepseek-v4.1-flash-1017"].tag, "131K")
  const config = {
    provider: {
      "qwenwork-enterprise": {
        models: { "deepseek-flash": { name: "标准", limit: { context: 131072, output: 65536 } } },
      },
    },
  }
  await plugin.config(config)
  const models = config.provider["qwenwork-enterprise"].models
  assert.equal(models["deepseek-flash"], undefined)
  assert.equal(models["deepseek-v4.1-flash-1017"].name, "DeepSeek V4.1 Flash 1017")
  assert.equal(models["deepseek-v4.1-flash-1017"].tag, "131K")
  assert.equal(models["deepseek-v4.1-flash-1017"].limit.output, 65536)
})

test("config hook keeps a persisted live limit over the static snapshot", async () => {
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const config = {
    provider: {
      qwenwork: {
        models: { flash: { name: "标准 Flash", limit: { context: 259_000 } } },
      },
    },
  }
  await plugin.config(config)
  const models = config.provider.qwenwork.models
  assert.equal(models.flash.limit.context, 259_000)
  assert.equal(models.flash.tag, "259K")
  assert.equal(models.flash.name, "标准 Flash")
  const out = await plugin.provider.models({ models })
  assert.equal(out.flash.limit.context, 259_000)
  assert.equal(out.flash.tag, "259K")
  const qoder = await QoderAuthPlugin({ client: clientStub() })
  const rawConfig = {
    provider: {
      qoder: {
        models: {
          smodel: { name: "Sonus", limit: { context: 259_000, output: 4096 }, tag: "fast" },
        },
      },
    },
  }
  await qoder.config(rawConfig)
  const qmodels = rawConfig.provider.qoder.models
  assert.equal(qmodels.sonus.limit.context, 259_000)
  assert.equal(qmodels.sonus.tag, "259K · fast")
})

test("modelInfo reads context_length and contextLength aliases", () => {
  const a = modelInfo({ key: "m", display_name: "M", context_length: 259_000 }, SITES.qoder)
  assert.equal(a.context, 259_000)
  assert.equal(a.tag, "259K")
  assert.equal(configModel(a).limit.context, 259_000)
  const b = modelInfo({ key: "m", display_name: "M", contextLength: 400_000 }, SITES.qoder)
  assert.equal(b.context, 400_000)
  assert.equal(b.tag, "400K")
  assert.equal(configModel(b).limit.context, 400_000)
  const c = modelInfo({ key: "m", display_name: "M", context_length: 1_048_576 }, SITES.qoder)
  assert.equal(c.context, 1_048_576)
  assert.equal(c.tag, undefined)
  assert.equal(configModel(c).limit.context, 1_000_000)
  const d = modelInfo({ key: "m", display_name: "M", contextLength: 116_000 }, SITES.qoder)
  assert.equal(d.tag, "116K")
})

test("old persisted public slots carry the public id in config and provider.models names", async () => {
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const config = {
    provider: {
      qwenwork: {
        models: {
          flash: { name: "标准", limit: { context: 131072, output: 65536 }, tag: "fast" },
          pro: { name: "高级", limit: { context: 131072 } },
          "deepseek-flash": { name: "标准", limit: { context: 131072 } },
        },
      },
    },
  }
  await plugin.config(config)
  const models = config.provider.qwenwork.models
  assert.equal(models.flash.name, "标准 (flash)")
  assert.equal(nameWithId(models.flash.name, "flash"), models.flash.name)
  assert.equal(models.flash.tag, "131K · fast")
  assert.equal(models.flash.attachment, false, "the static entry merges underneath")
  assert.equal(models.pro.name, "高级 (pro)")
  assert.equal(nameWithId(models.pro.name, "pro"), models.pro.name)
  assert.equal(models["deepseek-flash"], undefined)
  assert.equal(models["deepseek-v4.1-flash-1017"].name, "DeepSeek V4.1 Flash 1017")
  assert.ok(!models["deepseek-v4.1-flash-1017"].name.includes("deepseek-flash"), "raw id is not exposed")

  const provider = {
    models: {
      flash: { name: "标准" },
      pro: { name: "高级" },
      "deepseek-flash": { name: "标准" },
    },
  }
  const out = await plugin.provider.models(provider)
  assert.equal(out.flash.name, "标准 (flash)")
  assert.equal(out.pro.name, "高级 (pro)")
  assert.equal(out["deepseek-v4.1-flash-1017"].name, "DeepSeek V4.1 Flash 1017")
  assert.ok(!out["deepseek-v4.1-flash-1017"].name.includes("deepseek-flash"))
  assert.equal(nameWithId(out.flash.name, "flash"), out.flash.name)

  // A mapped raw slot whose old name lacks the public id never exposes the raw key.
  const qoder = await QoderAuthPlugin({ client: clientStub() })
  const qcfg = {
    provider: { qoder: { models: { smodel: { name: "标准", limit: { context: 180000 } } } } },
  }
  await qoder.config(qcfg)
  assert.equal(qcfg.provider.qoder.models.smodel, undefined)
  assert.equal(qcfg.provider.qoder.models.sonus.name, "Sonus")
  assert.ok(!qcfg.provider.qoder.models.sonus.name.includes("smodel"))
  const qfallback = await qoder.provider.models({ models: { smodel: { name: "标准" } } })
  assert.equal(qfallback.smodel, undefined)
  assert.equal(qfallback.sonus.name, "Sonus")
  assert.ok(!qfallback.sonus.name.includes("smodel"))
})

test("qoder-cn config hook migrates old Lingma raw slots to public ids", async () => {
  const plugin = await QoderCNAuthPlugin({ client: clientStub() })
  const config = {
    provider: {
      "qoder-cn": {
        models: {
          dashscope_qmodel: { name: "Qwen3.7-Plus", limit: { context: 180_000, output: 4096 }, tag: "fast" },
          q36fmodel: { name: "Qwen3.6-Flash", limit: { context: 180_000 } },
        },
      },
    },
  }
  await plugin.config(config)
  const models = config.provider["qoder-cn"].models
  assert.equal(models.dashscope_qmodel, undefined)
  assert.equal(models.q36fmodel, undefined)
  assert.ok(models["qwen3.7-plus"])
  assert.equal(models["qwen3.7-plus"].name, "Qwen3.7-Plus")
  assert.deepEqual(models["qwen3.7-plus"].limit, { context: 180_000, output: 4096 })
  assert.equal(models["qwen3.7-plus"].tag, "180K · fast")
  assert.ok(models["qwen3.6-flash"])
  assert.equal(models["qwen3.6-flash"].name, "Qwen3.6-Flash")
  assert.equal(models["qwen3.6-flash"].tag, "180K")
  assert.ok(models.ultimate, "static CN models stay")
  // provider.models fallback migrates the same raw slots and lists only the public ids.
  const out = await plugin.provider.models({
    models: {
      dashscope_qmodel: { name: "Qwen3.7-Plus", limit: { context: 180_000 } },
      q36fmodel: { name: "Qwen3.6-Flash", limit: { context: 180_000 } },
    },
  })
  assert.equal(out.dashscope_qmodel, undefined)
  assert.equal(out.q36fmodel, undefined)
  assert.equal(out["qwen3.7-plus"].name, "Qwen3.7-Plus")
  assert.equal(out["qwen3.6-flash"].name, "Qwen3.6-Flash")
  assert.equal(publicModelFor(SITES["qoder-cn"], "dashscope_qmodel").id, "qwen3.7-plus")
  assert.equal(publicModelFor(SITES["qoder-cn"], "q36fmodel").id, "qwen3.6-flash")
  assert.equal(publicModelFor(SITES.qoder, "dashscope_qmodel"), undefined)
})

function qoderAuth(overrides = {}) {
  return {
    type: "oauth",
    access: "qoder-access-1",
    refresh: "qoder-refresh-1",
    uid: "q1",
    machineId: "qm1",
    vpc: "",
    orgId: "",
    orgName: "",
    expires: Date.now() + 3_600_000,
    ...overrides,
  }
}

function qoderListing(app, byokEnterprise = []) {
  return new Response(JSON.stringify({ app, chat: [], byok_enterprise: byokEnterprise }), {
    status: 200,
    headers: { "content-type": "application/json" },
  })
}

test("readModels keeps organization private keys out of the shared served set", async (t) => {
  const original = globalThis.fetch
  let refreshCalls = 0
  let chatCalls = 0
  let listCalls = 0
  const authA = qoderAuth({ uid: "ua", machineId: "ma", orgId: "org-a" })
  const authB = qoderAuth({ uid: "ub", machineId: "mb", orgId: "org-b" })
  globalThis.fetch = async (input) => {
    const url = String(input instanceof URL ? input.href : typeof input === "string" ? input : input.url)
    if (url.includes("/model/list")) {
      listCalls += 1
      if (listCalls === 1) {
        return qoderListing(
          [{ key: "fast", display_name: "Fast", enable: true, max_input_tokens: 1_000_000 }],
          [{ key: "org-private", display_name: "Org Private", source: "organization", enable: true, max_input_tokens: 200_000 }],
        )
      }
      return qoderListing([{ key: "fast", display_name: "Fast", enable: true, max_input_tokens: 1_000_000 }])
    }
    if (url.includes("/jobToken/refresh") || url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      return new Response(JSON.stringify({ message: "refused" }), { status: 401, headers: { "content-type": "application/json" } })
    }
    if (url.includes("agent_chat_generation")) {
      chatCalls += 1
      return new Response("{}", { status: 200 })
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  t.after(() => {
    globalThis.fetch = original
  })
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const outA = await plugin.provider.models({ models: {} }, { auth: authA })
  assert.ok(outA["org-private"], "the organization's private model lists for its own sign-in")
  assert.ok(outA.fast)
  const outB = await plugin.provider.models({ models: {} }, { auth: authB })
  assert.ok(outB.fast)
  assert.equal(outB["org-private"], undefined)
  const loader = await plugin.auth.loader(async () => authB)
  const res = await loader.fetch("https://api3.qoder.sh/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "org-private", stream: false, messages: [{ role: "user", content: "hi" }] }),
  })
  assert.equal(res.status, 400)
  assert.equal(refreshCalls, 0, "another sign-in's private key must not trigger relogin")
  assert.equal(chatCalls, 0)
})

test("disabled organization private keys do not enter the off/relogin branch", async (t) => {
  const original = globalThis.fetch
  let refreshCalls = 0
  let chatCalls = 0
  let quotaCalls = 0
  const auth = qoderAuth({ uid: "ua", machineId: "ma", orgId: "org-a" })
  globalThis.fetch = async (input) => {
    const url = String(input instanceof URL ? input.href : typeof input === "string" ? input : input.url)
    if (url.includes("/model/list")) {
      return qoderListing(
        [{ key: "fast", display_name: "Fast", enable: true, max_input_tokens: 1_000_000 }],
        [{ key: "org-disabled", display_name: "Org Disabled", source: "organization", enable: false, max_input_tokens: 200_000 }],
      )
    }
    if (url.includes("/jobToken/refresh") || url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      return new Response(JSON.stringify({ message: "refused" }), { status: 401, headers: { "content-type": "application/json" } })
    }
    if (url.includes("agent_chat_generation")) {
      chatCalls += 1
      return new Response("{}", { status: 200 })
    }
    quotaCalls += 1
    throw new Error(`unexpected fetch ${url}`)
  }
  t.after(() => {
    globalThis.fetch = original
  })
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const loader = await plugin.auth.loader(async () => auth)
  const res = await loader.fetch("https://api3.qoder.sh/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "org-disabled", stream: false, messages: [{ role: "user", content: "hi" }] }),
  })
  assert.equal(res.status, 400)
  assert.equal(refreshCalls, 0)
  assert.equal(chatCalls, 0)
  assert.equal(quotaCalls, 0)
})

test("org-only-disabled catalog is not listed or forwarded upstream", async (t) => {
  const original = globalThis.fetch
  let refreshCalls = 0
  let chatCalls = 0
  let quotaCalls = 0
  const auth = qoderAuth({ uid: "ua", machineId: "ma", orgId: "org-a" })
  globalThis.fetch = async (input) => {
    const url = String(input instanceof URL ? input.href : typeof input === "string" ? input : input.url)
    if (url.includes("/model/list")) {
      return qoderListing([], [
        { key: "org-only-disabled", display_name: "Org Only", source: "organization", enable: false, max_input_tokens: 200_000 },
        { key: "smodel", display_name: "Org Sonus", source: "organization", disabled: "TRUE", max_input_tokens: 180_000 },
      ])
    }
    if (url.includes("/jobToken/refresh") || url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      return new Response(JSON.stringify({ message: "refused" }), { status: 401, headers: { "content-type": "application/json" } })
    }
    if (url.includes("agent_chat_generation")) {
      chatCalls += 1
      return new Response("{}", { status: 200 })
    }
    quotaCalls += 1
    throw new Error(`unexpected fetch ${url}`)
  }
  t.after(() => {
    globalThis.fetch = original
  })
  const plugin = await QoderAuthPlugin({ client: clientStub() })
  const provider = {
    models: {
      "org-only-disabled": { name: "Org Only", limit: { context: 200_000 } },
      sonus: { name: "Sonus", limit: { context: 180_000 } },
    },
  }
  const out = await plugin.provider.models(provider, { auth })
  assert.equal(out["org-only-disabled"], undefined, "a disabled organization key is not listed")
  assert.equal(out.sonus, undefined, "the disabled raw slot's public id is not listed on fallback")
  const loader = await plugin.auth.loader(async () => auth)
  for (const model of ["org-only-disabled", "smodel", "sonus"]) {
    const res = await loader.fetch("https://api3.qoder.sh/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: false, messages: [{ role: "user", content: "hi" }] }),
    })
    assert.equal(res.status, 400, `${model} is refused locally`)
  }
  assert.equal(refreshCalls, 0)
  assert.equal(chatCalls, 0)
  assert.equal(quotaCalls, 0)
})
