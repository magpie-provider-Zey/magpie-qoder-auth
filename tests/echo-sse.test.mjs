import test from "node:test"
import assert from "node:assert/strict"
import { _internal } from "../index.mjs"

const { events, opened, answer, servedModelFor } = _internal

function json(text) {
  return new Response(text, { headers: { "content-type": "application/json" } })
}

function frame(obj) {
  const body = typeof obj === "string" ? obj : JSON.stringify(obj)
  return `data: ${JSON.stringify({ statusCodeValue: 200, body })}\n\n`
}

function qoderBody(chunks) {
  return chunks.map((chunk) => frame(chunk)).join("")
}

function qoderResponse(chunks, splitEvery = 0) {
  const text = qoderBody(chunks)
  if (!splitEvery) return new Response(text, { headers: { "content-type": "text/event-stream" } })
  const bytes = new TextEncoder().encode(text)
  const stream = new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += splitEvery) controller.enqueue(bytes.slice(i, i + splitEvery))
      controller.close()
    },
  })
  return new Response(stream, { headers: { "content-type": "text/event-stream" } })
}

async function collect(it) {
  const out = []
  for await (const e of it) out.push(e)
  return out
}

test("servedModelFor always rewrites upstream values to the requested public id", () => {
  const m = { key: "flash", name: "标准" }
  assert.equal(servedModelFor("flash", "flash", m), "flash")
  assert.equal(servedModelFor("FLASH", "flash", m), "flash")
  assert.equal(servedModelFor("标准", "flash", m), "flash")
  assert.equal(servedModelFor("", "flash", m), "flash")
  assert.equal(servedModelFor("other-model", "flash", m), "flash")
  assert.equal(servedModelFor("pro", "flash", m), "flash")
})

test("servedModelFor rewrites QwenWork mapped labels and never leaks another upstream value", () => {
  const m = {
    key: "deepseek-flash",
    id: "deepseek-v4.1-flash-1017",
    apiId: "deepseek-flash",
    name: "DeepSeek V4.1 Flash 1017",
    aliases: ["deepseek-flash"],
    config: { display_name: "DeepSeek-V4.1-Flash" },
  }
  const id = "deepseek-v4.1-flash-1017"
  assert.equal(servedModelFor("deepseek-flash", id, m), id)
  assert.equal(servedModelFor("DeepSeek-V4.1-Flash", id, m), id)
  assert.equal(servedModelFor("DeepSeek V4.1 Flash 1017", id, m), id)
  assert.equal(servedModelFor("qwork-openai-chat-mode-pool", id, m), id)
  assert.equal(servedModelFor(id, "deepseek-flash", m), id)
  assert.equal(servedModelFor("DeepSeek-V4.1-Flash", "deepseek-flash", m), id)
  assert.equal(servedModelFor("qwork-openai-chat-mode-pool", "deepseek-flash", m), id)
  assert.equal(servedModelFor("deepseek-flash", "deepseek-flash", m), id)
  assert.equal(servedModelFor("", "deepseek-flash", m), id)
  const bare = { id, name: "DeepSeek V4.1 Flash 1017" }
  assert.equal(servedModelFor("deepseek-flash", id, bare), id)
  assert.equal(servedModelFor("qwork-openai-chat-mode-pool", id, bare), id)
  assert.equal(servedModelFor("deepseek-v4.1-flash-1214", id, m), id)
  assert.equal(servedModelFor("qwork-openai-chat-mode-pool", "flash", { key: "flash", name: "标准" }), "flash")
  assert.equal(servedModelFor("deepseek-flash", "flash", { key: "flash", name: "标准" }), "flash")
  assert.equal(servedModelFor("qwork-openai-chat-mode-pool", "minimax-m4", { key: "minimax-m4", name: "MiniMax M4" }), "minimax-m4")
})

test("answer echoes the QwenWork public id for a mapped model in JSON and SSE", async () => {
  const m = {
    key: "deepseek-flash",
    id: "deepseek-v4.1-flash-1017",
    apiId: "deepseek-flash",
    name: "DeepSeek V4.1 Flash 1017",
    config: { display_name: "DeepSeek-V4.1-Flash" },
  }
  const want = "deepseek-v4.1-flash-1017"
  const jsonRes = qoderResponse([
    { id: "x", model: "DeepSeek-V4.1-Flash", choices: [{ delta: { content: "hi" } }] },
    "[DONE]",
  ])
  const jsonOpened = await opened(jsonRes, [])
  const out = await answer(jsonOpened, { model: want, stream: false }, want, m)
  assert.equal((await out.json()).model, want)

  const sseRes = qoderResponse([
    { id: "x", model: "DeepSeek-V4.1-Flash", choices: [{ delta: { content: "hi" } }] },
    "[DONE]",
  ])
  const sseOpened = await opened(sseRes, [])
  const sseOut = await answer(sseOpened, { model: want, stream: true }, want, m)
  const text = await sseOut.text()
  const lines = text.split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
  for (const line of lines) assert.equal(JSON.parse(line.slice(6)).model, want)
})

test("answer normalizes QwenWork pool and intl labels to the public id when host sends api.id", async () => {
  const m = {
    key: "deepseek-flash",
    id: "deepseek-v4.1-flash-1017",
    apiId: "deepseek-flash",
    name: "DeepSeek V4.1 Flash 1017",
    aliases: ["deepseek-flash"],
    config: { display_name: "DeepSeek-V4.1-Flash" },
  }
  const want = "deepseek-v4.1-flash-1017"
  for (const upstream of ["qwork-openai-chat-mode-pool", "deepseek-flash"]) {
    const jsonRes = qoderResponse([
      { id: "x", model: upstream, choices: [{ delta: { content: "hi" } }] },
      "[DONE]",
    ])
    const out = await answer(await opened(jsonRes, []), { model: "deepseek-flash", stream: false }, "deepseek-flash", m)
    assert.equal((await out.json()).model, want, `JSON echo for ${upstream}`)

    const sseRes = qoderResponse([
      { id: "x", model: upstream, choices: [{ delta: { content: "hi" } }] },
      "[DONE]",
    ])
    const sseOut = await answer(await opened(sseRes, []), { model: "deepseek-flash", stream: true }, "deepseek-flash", m)
    const lines = (await sseOut.text()).split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
    assert.ok(lines.length >= 1)
    for (const line of lines) assert.equal(JSON.parse(line.slice(6)).model, want, `SSE echo for ${upstream}`)
  }
  const swapRes = qoderResponse([
    { id: "x", model: "deepseek-v4.1-flash-1214", choices: [{ delta: { content: "hi" } }] },
    "[DONE]",
  ])
  const swapOut = await answer(await opened(swapRes, []), { model: "deepseek-flash", stream: false }, "deepseek-flash", m)
  assert.equal((await swapOut.json()).model, want, "upstream raw value never leaks")
})

test("events yields upstream model first, accepts delta.reasoning, keeps usage", async () => {
  const res = qoderResponse([
    { id: "x", model: "标准", choices: [{ delta: { reasoning: "先想一下" } }] },
    { id: "x", model: "标准", choices: [{ delta: { content: "回答" } }] },
    { id: "x", model: "标准", choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } },
    "[DONE]",
  ])
  const { it, first } = await opened(res, [])
  const out = [first.value, ...(await collect(it))]
  assert.deepEqual(out[0], { model: "标准" })
  assert.ok(out.some((e) => e.reasoning === "先想一下"))
  assert.ok(out.some((e) => typeof e.text === "string" && e.text.includes("回答")))
  const stop = out.find((e) => e.stop)
  assert.equal(stop.usage.total_tokens, 7)
})

test("answer JSON echoes requested id, not display name, and double-writes reasoning", async () => {
  const res = qoderResponse([
    { id: "x", model: "标准", choices: [{ delta: { reasoning_content: "想", content: "你好" } }] },
    { id: "x", model: "标准", choices: [], usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 } },
    "[DONE]",
  ])
  const { it, first } = await opened(res, [])
  const m = { key: "flash", name: "标准" }
  const chat = { model: "flash", stream: false, messages: [] }
  const out = await answer({ it, first }, chat, "flash", m)
  assert.equal(out.status, 200)
  const body = await out.json()
  assert.equal(body.model, "flash")
  assert.equal(body.choices[0].message.content, "你好")
  assert.equal(body.choices[0].message.reasoning_content, "想")
  assert.equal(body.choices[0].message.reasoning, "想")
})

test("answer JSON rewrites an unknown upstream model to the requested id", async () => {
  const res = qoderResponse([
    { id: "x", model: "qwen3.8-max-preview", choices: [{ delta: { content: "hi" } }] },
    "[DONE]",
  ])
  const { it, first } = await opened(res, [])
  const m = { key: "flash", name: "标准" }
  const out = await answer({ it, first }, { model: "flash", stream: false }, "flash", m)
  const body = await out.json()
  assert.equal(body.model, "flash")
})

test("answer JSON with no upstream model uses the requested id", async () => {
  const res = qoderResponse([
    { id: "x", choices: [{ delta: { content: "hi" } }] },
    "[DONE]",
  ])
  const { it, first } = await opened(res, [])
  const out = await answer({ it, first }, { model: "flash", stream: false }, "flash", { key: "flash", name: "标准" })
  const body = await out.json()
  assert.equal(body.model, "flash")
})

test("answer SSE echoes requested id in every chunk, double-writes reasoning, ends with [DONE]", async () => {
  const res = qoderResponse([
    { id: "x", model: "标准", choices: [{ delta: { reasoning_content: "想", content: "答" } }] },
    { id: "x", model: "标准", choices: [], usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 } },
    "[DONE]",
  ])
  const { it, first } = await opened(res, [])
  const m = { key: "flash", name: "标准" }
  const out = await answer({ it, first }, { model: "flash", stream: true }, "flash", m)
  assert.equal(out.headers.get("content-type"), "text/event-stream")
  const text = await out.text()
  assert.match(text, /data: \[DONE\]\n\n$/)
  const lines = text.split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
  assert.ok(lines.length >= 3)
  for (const line of lines) {
    const payload = JSON.parse(line.slice(6))
    assert.equal(payload.model, "flash")
  }
  const reasoningChunk = lines.map((l) => JSON.parse(l.slice(6))).find((p) => p.choices?.[0]?.delta?.reasoning_content)
  assert.equal(reasoningChunk.choices[0].delta.reasoning_content, "想")
  assert.equal(reasoningChunk.choices[0].delta.reasoning, "想")
  const usageChunk = lines.map((l) => JSON.parse(l.slice(6))).find((p) => p.usage)
  assert.equal(usageChunk.model, "flash")
  assert.equal(usageChunk.usage.total_tokens, 3)
})

test("answer SSE rewrites an unknown upstream model to the requested id in every chunk", async () => {
  const res = qoderResponse([
    { id: "x", model: "another-model", choices: [{ delta: { content: "hi" } }] },
    "[DONE]",
  ])
  const { it, first } = await opened(res, [])
  const out = await answer({ it, first }, { model: "flash", stream: true }, "flash", { key: "flash", name: "标准" })
  const text = await out.text()
  const lines = text.split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
  for (const line of lines) assert.equal(JSON.parse(line.slice(6)).model, "flash")
})

test("answer JSON and SSE agree when the upstream model arrives after content", async () => {
  const chunks = [
    { id: "x", choices: [{ delta: { content: "hi" } }] },
    { id: "x", model: "late-upstream-model", choices: [{ delta: { content: " there" } }] },
    { id: "x", model: "late-upstream-model", choices: [], usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 } },
    "[DONE]",
  ]
  const m = { key: "deepseek-flash", id: "deepseek-v4.1-flash-1017", name: "DeepSeek V4.1 Flash 1017" }
  const want = "deepseek-v4.1-flash-1017"

  const jsonOut = await answer(await opened(qoderResponse(chunks), []), { model: want, stream: false }, want, m)
  const body = await jsonOut.json()
  assert.equal(body.model, want)
  assert.equal(body.choices[0].message.content, "hi there")
  assert.equal(body.usage.total_tokens, 3)

  const sseOut = await answer(await opened(qoderResponse(chunks), []), { model: want, stream: true }, want, m)
  const lines = (await sseOut.text()).split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
  assert.ok(lines.length >= 2)
  for (const line of lines) assert.equal(JSON.parse(line.slice(6)).model, want)
  const usageChunk = lines.map((l) => JSON.parse(l.slice(6))).find((p) => p.usage)
  assert.equal(usageChunk.model, want)
  assert.equal(usageChunk.usage.total_tokens, 3)
})

test("events and answer survive records split across chunks (and UTF-8 bytes)", async () => {
  const res = qoderResponse(
    [
      { id: "x", model: "标准", choices: [{ delta: { content: "你好世界" } }] },
      "[DONE]",
    ],
    5,
  )
  const { it, first } = await opened(res, [])
  const out = await answer({ it, first }, { model: "flash", stream: false }, "flash", { key: "flash", name: "标准" })
  const body = await out.json()
  assert.equal(body.model, "flash")
  assert.equal(body.choices[0].message.content, "你好世界")
})

test("answer adds [DONE] when upstream omits it", async () => {
  const res = qoderResponse([
    { id: "x", model: "flash", choices: [{ delta: { content: "hi" } }] },
  ])
  const { it, first } = await opened(res, [])
  const out = await answer({ it, first }, { model: "flash", stream: true }, "flash", { key: "flash", name: "flash" })
  const text = await out.text()
  assert.match(text, /data: \[DONE\]\n\n$/)
})

test("answer emits an error frame and calls onDone after the answer began", async () => {
  async function* failing() {
    yield { model: "flash" }
    yield { text: "partial" }
    yield { error: { status: 502, message: "upstream died", code: 502 } }
  }
  const it = failing()
  const first = await it.next()
  let done = 0
  const out = await answer({ it, first }, { model: "flash", stream: true }, "flash", { key: "flash", name: "flash" }, () => {
    done += 1
  })
  const text = await out.text()
  assert.match(text, /"error"/)
  assert.match(text, /upstream died/)
  assert.match(text, /"model":"flash"/)
  assert.equal(done, 1)
})

test("answer errors before the first chunk name the model in header, body and message", async () => {
  const m = { key: "deepseek-flash", id: "deepseek-v4.1-flash-1017", name: "DeepSeek V4.1 Flash 1017" }
  async function* failing() {
    yield { error: { status: 502, message: "upstream died", code: 502 } }
  }
  const it = failing()
  const first = await it.next()
  const out = await answer({ it, first }, { model: "deepseek-flash", stream: false }, "deepseek-flash", m)
  assert.equal(out.status, 502)
  assert.equal(out.headers.get("x-magpie-error-model"), "deepseek-flash")
  const body = await out.json()
  assert.equal(body.error.model, "deepseek-flash")
  assert.match(body.error.message, /模型 deepseek-flash/)
})

test("answer calls onDone exactly once for JSON", async () => {
  const res = qoderResponse([{ id: "x", model: "flash", choices: [{ delta: { content: "hi" } }] }, "[DONE]"])
  const { it, first } = await opened(res, [])
  let done = 0
  const out = await answer({ it, first }, { model: "flash", stream: false }, "flash", { key: "flash", name: "flash" }, () => {
    done += 1
  })
  await out.json()
  assert.equal(done, 1)
})

test("opened enforces an SSE idle timeout and cancels the reader", async () => {
  let cancelled = false
  const body = new ReadableStream({
    pull() {
      return new Promise(() => {})
    },
    cancel() {
      cancelled = true
    },
  })
  const res = { body }
  await assert.rejects(
    async () => {
      const { it } = await opened(res, [], null, 30)
      await it.next()
    },
    (e) => {
      assert.equal(e.code, "stream_idle_timeout")
      assert.equal(e.status, 504)
      assert.match(e.message, /SSE 空闲超时/)
      return true
    },
  )
  assert.equal(cancelled, true)
})

test("answer emits an SSE error frame when the stream idles after the first event", async () => {
  const firstRecord = new TextEncoder().encode(frame({ id: "x", model: "flash", choices: [{ delta: { content: "part" } }] }))
  let cancelled = false
  let sent = false
  const body = new ReadableStream({
    pull(controller) {
      if (!sent) {
        sent = true
        controller.enqueue(firstRecord)
        return
      }
      return new Promise(() => {})
    },
    cancel() {
      cancelled = true
    },
  })
  const res = { body }
  const { it, first } = await opened(res, [], null, 30)
  let done = 0
  const out = await answer({ it, first }, { model: "flash", stream: true }, "flash", { key: "flash", name: "flash" }, () => {
    done += 1
  })
  const text = await out.text()
  assert.match(text, /"content":"part"/)
  assert.match(text, /stream_idle_timeout/)
  assert.match(text, /"type":"timeout"/)
  assert.equal(done, 1)
  assert.equal(cancelled, true)
})

test("sseIdleMs defaults to 120000 and reads QODER_SSE_IDLE_MS", async () => {
  assert.equal(_internal.sseIdleMs(), 120_000)
  const old = process.env.QODER_SSE_IDLE_MS
  process.env.QODER_SSE_IDLE_MS = "42"
  try {
    assert.equal(_internal.sseIdleMs(), 42)
  } finally {
    if (old === undefined) delete process.env.QODER_SSE_IDLE_MS
    else process.env.QODER_SSE_IDLE_MS = old
  }
})

test("json helper unused sanity", () => {
  assert.equal(json("{}").headers.get("content-type"), "application/json")
})
