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

test("servedModelFor rewrites echo, key and display name; passes unknown upstream through", () => {
  const m = { key: "flash", name: "标准" }
  assert.equal(servedModelFor("flash", "flash", m), "flash")
  assert.equal(servedModelFor("FLASH", "flash", m), "flash")
  assert.equal(servedModelFor("标准", "flash", m), "flash")
  assert.equal(servedModelFor("", "flash", m), "flash")
  assert.equal(servedModelFor("other-model", "flash", m), "other-model")
  assert.equal(servedModelFor("pro", "flash", m), "pro")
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

test("answer JSON passes an unknown upstream model through", async () => {
  const res = qoderResponse([
    { id: "x", model: "qwen3.8-max-preview", choices: [{ delta: { content: "hi" } }] },
    "[DONE]",
  ])
  const { it, first } = await opened(res, [])
  const m = { key: "flash", name: "标准" }
  const out = await answer({ it, first }, { model: "flash", stream: false }, "flash", m)
  const body = await out.json()
  assert.equal(body.model, "qwen3.8-max-preview")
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

test("answer SSE passes an unknown upstream model through in every chunk", async () => {
  const res = qoderResponse([
    { id: "x", model: "another-model", choices: [{ delta: { content: "hi" } }] },
    "[DONE]",
  ])
  const { it, first } = await opened(res, [])
  const out = await answer({ it, first }, { model: "flash", stream: true }, "flash", { key: "flash", name: "标准" })
  const text = await out.text()
  const lines = text.split("\n").filter((l) => l.startsWith("data: ") && l !== "data: [DONE]")
  for (const line of lines) assert.equal(JSON.parse(line.slice(6)).model, "another-model")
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
  assert.equal(done, 1)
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
