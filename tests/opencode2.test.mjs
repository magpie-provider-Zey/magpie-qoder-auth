import test from "node:test"
import assert from "node:assert/strict"

import { wrapFetch } from "../opencode2.mjs"

const BASE = "https://configured.example/v1"
const TARGET = "https://loader.example/v1"
const PLACEHOLDER = "opencode2-v1-key"

function harness() {
  const calls = []
  const send = async (input, init) => {
    calls.push({ input, init })
    return new Response("ok")
  }
  const wrapped = wrapFetch(send, BASE, async () => ({
    baseURL: TARGET,
    key: "real-key",
    headers: { "x-loader": "1" },
  }))
  return { calls, wrapped }
}

test("wrapFetch keeps init.signal and the Request method/body on a Request input", async () => {
  const { calls, wrapped } = harness()
  const controller = new AbortController()
  const input = new Request(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${PLACEHOLDER}`, "x-req": "1" },
    body: '{"a":1}',
  })
  await wrapped(input, { signal: controller.signal })
  assert.equal(calls.length, 1)
  const { input: url, init } = calls[0]
  assert.equal(url, `${TARGET}/chat/completions`)
  assert.equal(init.method, "POST")
  assert.equal(init.body, '{"a":1}')
  assert.equal(init.signal, controller.signal)
  const headers = new Headers(init.headers)
  assert.equal(headers.get("authorization"), "Bearer real-key")
  assert.equal(headers.get("x-req"), "1")
  assert.equal(headers.get("x-loader"), "1")
})

test("wrapFetch keeps init.method, init.body and init.signal over a Request", async () => {
  const { calls, wrapped } = harness()
  const controller = new AbortController()
  const input = new Request(`${BASE}/chat/completions`, { method: "POST", body: "original" })
  await wrapped(input, { method: "PUT", body: "override", signal: controller.signal, redirect: "manual" })
  const { init } = calls[0]
  assert.equal(init.method, "PUT")
  assert.equal(init.body, "override")
  assert.equal(init.signal, controller.signal)
  assert.equal(init.redirect, "manual")
})

test("wrapFetch reads the Request body when only init.method overrides it", async () => {
  const { calls, wrapped } = harness()
  const controller = new AbortController()
  const input = new Request(`${BASE}/chat/completions`, { method: "POST", body: "from-request" })
  await wrapped(input, { method: "PATCH", signal: controller.signal })
  const { init } = calls[0]
  assert.equal(init.method, "PATCH")
  assert.equal(init.body, "from-request")
  assert.equal(init.signal, controller.signal)
})

test("wrapFetch sends no body for GET and keeps the Request signal when init has none", async () => {
  const { calls, wrapped } = harness()
  const input = new Request(`${BASE}/models`, { method: "GET" })
  await wrapped(input, {})
  const { init } = calls[0]
  assert.equal(init.method, "GET")
  assert.equal(init.body, undefined)
  assert.ok(init.signal instanceof AbortSignal)
  assert.equal(init.signal.aborted, false)
})

test("wrapFetch passes a string input with its method, body and signal", async () => {
  const { calls, wrapped } = harness()
  const controller = new AbortController()
  await wrapped(`${BASE}/chat/completions`, { method: "POST", body: "x", signal: controller.signal })
  const { input: url, init } = calls[0]
  assert.equal(url, `${TARGET}/chat/completions`)
  assert.equal(init.method, "POST")
  assert.equal(init.body, "x")
  assert.equal(init.signal, controller.signal)
  assert.equal(new Headers(init.headers).get("x-loader"), "1")
})
