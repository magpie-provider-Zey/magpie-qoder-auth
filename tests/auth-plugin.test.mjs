import test from "node:test"
import assert from "node:assert/strict"
import { QwenWorkAuthPlugin, _internal } from "../index.mjs"

function qwenAuth(overrides = {}) {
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
    ...overrides,
  }
}

function clientStub(saved = []) {
  return {
    auth: {
      async lock(_params, fn) {
        return fn(undefined)
      },
      async set(arg) {
        saved.push(arg)
      },
    },
    app: { async log() {} },
  }
}

function jsonResponse(obj, status = 200, headers = {}) {
  return new Response(typeof obj === "string" ? obj : JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", ...headers },
  })
}

const LISTING = {
  qwork: [
    { key: "deepseek-flash", display_name: "DeepSeek-V4.1-Flash", enable: true, is_vl: false, is_reasoning: true, max_input_tokens: 131072, max_output_tokens: 65536 },
  ],
}

function frame(obj) {
  const body = typeof obj === "string" ? obj : JSON.stringify(obj)
  return `data: ${JSON.stringify({ statusCodeValue: 200, body })}\n\n`
}

function chatResponse(model = "DeepSeek-V4.1-Flash") {
  return new Response(
    [
      frame({ id: "c1", model, choices: [{ delta: { reasoning_content: "想", content: "你好" } }] }),
      frame({ id: "c1", model, choices: [], usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } }),
      frame("[DONE]"),
    ].join(""),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  )
}

function installFetch(t, handler) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => handler(String(input instanceof URL ? input.href : typeof input === "string" ? input : input.url), init)
  t.after(() => {
    globalThis.fetch = original
  })
}

function withFastGate(t) {
  const previous = process.env.QODER_MIN_INTERVAL_MS
  process.env.QODER_MIN_INTERVAL_MS = "0"
  t.after(() => {
    if (previous === undefined) delete process.env.QODER_MIN_INTERVAL_MS
    else process.env.QODER_MIN_INTERVAL_MS = previous
  })
}

async function callChat(plugin, auth, body = { model: "deepseek-flash", stream: false, messages: [{ role: "user", content: "hi" }] }) {
  const loader = await plugin.auth.loader(async () => auth)
  return loader.fetch("https://gateway.qwenwork.cn/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
}

test("refresh is single-flight per account and spends the refresh token once", async (t) => {
  withFastGate(t)
  let refreshCalls = 0
  installFetch(t, async (url) => {
    if (url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      await new Promise((r) => setTimeout(r, 20))
      return jsonResponse({ token: "access-token-2", refresh_token: "refresh-token-2", expires_in: 3600 })
    }
    if (url.includes("/account-context")) return jsonResponse({ data: { user: { id: "u1", email: "a@example.com", name: "A" } } })
    throw new Error(`unexpected fetch ${url}`)
  })
  const saved = []
  const plugin = await QwenWorkAuthPlugin({ client: clientStub(saved) })
  const auth = qwenAuth()
  const [a, b] = await Promise.all([plugin.auth.refresh(auth), plugin.auth.refresh(auth)])
  assert.equal(refreshCalls, 1)
  assert.equal(a.access, "access-token-2")
  assert.equal(a.refresh, "refresh-token-2")
  assert.equal(b.access, "access-token-2")
  // auth.refresh returns the changed fields to magpie, which saves them itself
  assert.equal(saved.length, 0)
})

test("failed refresh is not replayed and marks the sign-in expired", async (t) => {
  withFastGate(t)
  let refreshCalls = 0
  installFetch(t, async (url) => {
    if (url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      return jsonResponse({ message: "expired" }, 401)
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const auth = qwenAuth()
  await assert.rejects(plugin.auth.refresh(auth), (e) => e?.signIn === "expired")
  await assert.rejects(plugin.auth.refresh(auth), (e) => e?.signIn === "expired")
  assert.equal(refreshCalls, 2, "a failed refresh must not be cached or replayed")
})

test("401 lapsed with failed relogin returns 401 expired (never kept)", async (t) => {
  withFastGate(t)
  let refreshCalls = 0
  let chatCalls = 0
  installFetch(t, async (url) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) {
      chatCalls += 1
      return jsonResponse({ code: 105, message: "Login expired for Bearer secret-token-abcdef" }, 401)
    }
    if (url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      return jsonResponse({ message: "refused" }, 401)
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const res = await callChat(plugin, qwenAuth())
  assert.equal(res.status, 401)
  assert.equal(res.headers.get("X-Magpie-Sign-In"), "expired")
  const body = await res.json()
  assert.match(body.error.message, /登录已失效/)
  assert.doesNotMatch(body.error.message, /secret-token-abcdef/)
  assert.equal(chatCalls, 1)
  assert.equal(refreshCalls, 1)
})

test("401 lapsed renews once and retries the chat", async (t) => {
  withFastGate(t)
  let refreshCalls = 0
  let chatCalls = 0
  installFetch(t, async (url) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) {
      chatCalls += 1
      if (chatCalls === 1) return jsonResponse({ code: 105, message: "Login expired" }, 401)
      return chatResponse()
    }
    if (url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      return jsonResponse({ token: "access-token-2", refresh_token: "refresh-token-2", expires_in: 3600 })
    }
    if (url.includes("/account-context")) return jsonResponse({ data: { user: { id: "u1", email: "a@example.com" } } })
    throw new Error(`unexpected fetch ${url}`)
  })
  const saved = []
  const plugin = await QwenWorkAuthPlugin({ client: clientStub(saved) })
  const res = await callChat(plugin, qwenAuth())
  assert.equal(res.status, 200)
  assert.equal(chatCalls, 2)
  assert.equal(refreshCalls, 1)
  assert.equal(saved.length, 1)
  const body = await res.json()
  assert.equal(body.model, "deepseek-v4.1-flash-1017")
  assert.equal(body.choices[0].message.reasoning_content, "想")
  assert.equal(body.choices[0].message.reasoning, "想")
})

test("403 risk refusal is not reported lapsed and does not refresh", async (t) => {
  withFastGate(t)
  let refreshCalls = 0
  installFetch(t, async (url) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) return jsonResponse({ code: "4100404", message: "risk control blocked" }, 403)
    if (url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      return jsonResponse({ message: "should not be called" }, 500)
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const res = await callChat(plugin, qwenAuth())
  assert.equal(res.status, 403)
  assert.equal(res.headers.get("X-Magpie-Sign-In"), null)
  assert.equal(refreshCalls, 0)
  const body = await res.json()
  assert.equal(body.error.type, "forbidden")
  assert.match(body.error.message, /不是登录失效/)
})

test("429 Retry-After is returned and opens a cooldown that blocks the next request", async (t) => {
  withFastGate(t)
  let chatCalls = 0
  installFetch(t, async (url) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) {
      chatCalls += 1
      return jsonResponse({ message: "too many requests" }, 429, { "retry-after": "30" })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const auth = qwenAuth()
  const first = await callChat(plugin, auth)
  assert.equal(first.status, 429)
  assert.equal(first.headers.get("Retry-After"), "30")
  const second = await callChat(plugin, auth)
  assert.equal(second.status, 429)
  assert.ok(Number(second.headers.get("Retry-After")) > 0)
  const body = await second.json()
  assert.match(body.error.message, /冷却/)
  assert.match(body.error.message, /模型 deepseek-flash/)
  assert.equal(body.error.model, "deepseek-flash")
  assert.equal(second.headers.get("x-magpie-error-model"), "deepseek-flash")
  assert.equal(chatCalls, 1, "cooldown must not send another upstream chat")
})

test("upstream 429/404/400 errors name the upstream model id that failed", async (t) => {
  withFastGate(t)
  for (const [status, payload] of [
    [429, { message: "too many requests" }],
    [404, { message: "model not found" }],
    [400, { message: "bad request" }],
  ]) {
    let sentKey = ""
    installFetch(t, async (url, init) => {
      if (url.includes("/model/list")) return jsonResponse(LISTING)
      if (url.includes("agent_chat_generation")) {
        sentKey = JSON.parse(_internal.decodeBody(init.body)).model_config.key
        return jsonResponse(payload, status)
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
    const res = await callChat(plugin, qwenAuth(), { model: "deepseek-v4.1-flash-1017", stream: false, messages: [{ role: "user", content: "hi" }] })
    assert.equal(res.status, status, String(status))
    assert.equal(sentKey, "deepseek-flash")
    assert.equal(res.headers.get("x-magpie-error-model"), "deepseek-flash", `header for ${status}`)
    const body = await res.json()
    assert.equal(body.error.model, "deepseek-flash", `error.model for ${status}`)
    assert.equal(body.model, "deepseek-flash", `model for ${status}`)
    assert.match(body.error.message, /模型 deepseek-flash/, `message for ${status}`)
  }
})

test("QwenWork 402 Payment Required frame becomes 402 insufficient_quota naming the model, not 502", async (t) => {
  withFastGate(t)
  let chatCalls = 0
  installFetch(t, async (url) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) {
      chatCalls += 1
      return new Response(
        `data: ${JSON.stringify({ headers: { "Content-Type": ["application/json"] }, body: JSON.stringify({ code: "402", message: "Error in upstream response" }), statusCodeValue: 402, statusCode: "Payment Required" })}\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } },
      )
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const auth = qwenAuth()
  const res = await callChat(plugin, auth, { model: "deepseek-v4.1-flash-1017", stream: false, messages: [{ role: "user", content: "hi" }] })
  assert.equal(res.status, 402)
  assert.equal(chatCalls, 1)
  assert.equal(res.headers.get("x-magpie-error-model"), "deepseek-flash")
  const body = await res.json()
  assert.equal(body.error.type, "insufficient_quota")
  assert.match(body.error.message, /账号额度不足/)
  assert.match(body.error.message, /模型 deepseek-flash/)
  assert.doesNotMatch(body.error.message, /Qoder ended without an answer/)
  assert.equal(body.error.model, "deepseek-flash")
  // a 402 does not open the 429 cooldown: the next request still goes upstream
  await callChat(plugin, auth, { model: "deepseek-v4.1-flash-1017", stream: false, messages: [{ role: "user", content: "hi" }] })
  assert.equal(chatCalls, 2)
})

test("successful SSE chat echoes the requested model id, not the display name", async (t) => {
  withFastGate(t)
  installFetch(t, async (url) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) return chatResponse()
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const res = await callChat(plugin, qwenAuth(), { model: "deepseek-v4.1-flash-1017", stream: true, messages: [{ role: "user", content: "hi" }] })
  assert.equal(res.status, 200)
  assert.match(res.headers.get("content-type"), /text\/event-stream/)
  const text = await res.text()
  assert.doesNotMatch(text, /"model":"DeepSeek-V4\.1-Flash"/)
  const lines = text.split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
  assert.ok(lines.length >= 2)
  for (const line of lines) assert.equal(JSON.parse(line.slice(6)).model, "deepseek-v4.1-flash-1017")
  assert.match(text, /"reasoning":"想"/)
  assert.match(text, /"reasoning_content":"想"/)
  assert.match(text, /data: \[DONE\]\n\n$/)
})

test("QwenWork public id sends upstream deepseek-flash and echoes the public id", async (t) => {
  withFastGate(t)
  let sent
  installFetch(t, async (url, init) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) {
      sent = { headers: init?.headers, body: JSON.parse(_internal.decodeBody(init.body)) }
      return chatResponse()
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const res = await callChat(plugin, qwenAuth(), { model: "deepseek-v4.1-flash-1017", stream: false, messages: [{ role: "user", content: "hi" }] })
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.model, "deepseek-v4.1-flash-1017")
  assert.equal(body.choices[0].message.content, "你好")
  assert.equal(sent.body.model_config.key, "deepseek-flash")
  assert.equal(sent.body.model_config.display_name, "DeepSeek-V4.1-Flash")
  assert.equal(sent.body.business.model_key, undefined)
  assert.equal(sent.headers["X-Model-Key"], "deepseek-flash")
})

test("QwenWork accepts deepseek-flash as an old request alias and echoes the public id", async (t) => {
  withFastGate(t)
  let sent
  installFetch(t, async (url, init) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) {
      sent = JSON.parse(_internal.decodeBody(init.body))
      return chatResponse()
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const res = await callChat(plugin, qwenAuth(), { model: "deepseek-flash", stream: true, messages: [{ role: "user", content: "hi" }] })
  assert.equal(res.status, 200)
  const text = await res.text()
  const lines = text.split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
  assert.ok(lines.length >= 2)
  for (const line of lines) assert.equal(JSON.parse(line.slice(6)).model, "deepseek-v4.1-flash-1017")
  assert.equal(sent.model_config.key, "deepseek-flash")
  assert.equal(sent.model_config.display_name, "DeepSeek-V4.1-Flash")
})

test("QwenWork echoes the public id when host sends api.id and upstream reports its pool/intl label", async (t) => {
  withFastGate(t)
  let upstreamModel = "qwork-openai-chat-mode-pool"
  let sent
  installFetch(t, async (url, init) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) {
      sent = JSON.parse(_internal.decodeBody(init.body))
      return chatResponse(upstreamModel)
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  for (const upstream of ["qwork-openai-chat-mode-pool", "deepseek-flash"]) {
    upstreamModel = upstream
    const res = await callChat(plugin, qwenAuth(), { model: "deepseek-flash", stream: false, messages: [{ role: "user", content: "hi" }] })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.model, "deepseek-v4.1-flash-1017", `response model for ${upstream}`)
    assert.equal(sent.model_config.key, "deepseek-flash")
    assert.equal(sent.model_config.display_name, "DeepSeek-V4.1-Flash")
  }
})

test("SSE idle timeout surfaces as 504 stream_idle_timeout before the answer starts", async (t) => {
  withFastGate(t)
  const prev = process.env.QODER_SSE_IDLE_MS
  process.env.QODER_SSE_IDLE_MS = "40"
  t.after(() => {
    if (prev === undefined) delete process.env.QODER_SSE_IDLE_MS
    else process.env.QODER_SSE_IDLE_MS = prev
  })
  installFetch(t, async (url) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(": keepalive\n\n"))
        },
        pull() {
          return new Promise(() => {})
        },
      })
      return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const plugin = await QwenWorkAuthPlugin({ client: clientStub() })
  const res = await callChat(plugin, qwenAuth())
  assert.equal(res.status, 504)
  const body = await res.json()
  assert.equal(body.error.code, "stream_idle_timeout")
  assert.match(body.error.message, /SSE 空闲超时/)
})

test("a renewal lock that fails before fn does not refresh outside the lock", async (t) => {
  withFastGate(t)
  let refreshCalls = 0
  installFetch(t, async (url) => {
    if (url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      return jsonResponse({ token: "access-token-2", refresh_token: "refresh-token-2", expires_in: 3600 })
    }
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    throw new Error(`unexpected fetch ${url}`)
  })
  const client = {
    auth: {
      async lock() {
        throw new Error("busy")
      },
      async set() {},
    },
    app: { async log() {} },
  }
  const plugin = await QwenWorkAuthPlugin({ client })
  const res = await callChat(plugin, qwenAuth({ expires: Date.now() - 1000 }))
  assert.equal(res.status, 502)
  assert.equal(refreshCalls, 0, "a lock that threw before fn ran must not spend the refresh token without it")
  const body = await res.json()
  assert.match(body.error.message, /renewal lock not taken/)
})

test("a host without auth.lock still renews and answers the request", async (t) => {
  withFastGate(t)
  let refreshCalls = 0
  let chatCalls = 0
  installFetch(t, async (url) => {
    if (url.includes("/model/list")) return jsonResponse(LISTING)
    if (url.includes("agent_chat_generation")) {
      chatCalls += 1
      return chatResponse()
    }
    if (url.includes("/deviceToken/refresh")) {
      refreshCalls += 1
      return jsonResponse({ token: "access-token-2", refresh_token: "refresh-token-2", expires_in: 3600 })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  const saved = []
  const client = { auth: { async set(arg) { saved.push(arg) } }, app: { async log() {} } }
  const plugin = await QwenWorkAuthPlugin({ client })
  const res = await callChat(plugin, qwenAuth({ expires: Date.now() - 1000 }))
  assert.equal(res.status, 200)
  assert.equal(refreshCalls, 1)
  assert.equal(chatCalls, 1)
  assert.equal(saved.length, 1)
})
