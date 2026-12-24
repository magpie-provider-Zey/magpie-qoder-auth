import test from "node:test"
import assert from "node:assert/strict"
import { _internal } from "../index.mjs"
import { redactText, redactHeaders } from "../src/redact.mjs"

const { failure, errorResponse, retryAfterSeconds } = _internal

test("401 with no code is a lapsed sign-in (401, lapsed)", () => {
  const f = failure(401, "")
  assert.equal(f.status, 401)
  assert.equal(f.lapsed, true)
  assert.match(f.message, /登录已失效/)
})

test("401 with code 105 is a lapsed sign-in", () => {
  const f = failure(401, JSON.stringify({ code: 105, message: "Login expired" }))
  assert.equal(f.status, 401)
  assert.equal(f.lapsed, true)
})

test("403 with code 105 is a lapsed sign-in", () => {
  const f = failure(403, JSON.stringify({ code: 105, message: "Login expired" }))
  assert.equal(f.status, 401)
  assert.equal(f.lapsed, true)
})

test("401 with explicit sign-in wording and another code is lapsed", () => {
  const f = failure(401, JSON.stringify({ code: "999", message: "Login expired for this account" }))
  assert.equal(f.status, 401)
  assert.equal(f.lapsed, true)
})

test("403 risk/permission code is not lapsed and keeps status/code", () => {
  const f = failure(403, JSON.stringify({ code: "4100404", message: "Risk control blocked" }))
  assert.equal(f.status, 403)
  assert.equal(f.lapsed, undefined)
  assert.equal(f.code, "4100404")
  assert.equal(f.type, "forbidden")
  assert.equal(f.signIn, "")
  assert.match(f.message, /风控/)
  assert.doesNotMatch(f.message, /sign in again/)
})

test("403 with code 10605 but no queue object is not lapsed", () => {
  const f = failure(403, JSON.stringify({ code: "10605", message: "service busy" }))
  assert.equal(f.status, 503)
  assert.equal(f.lapsed, undefined)
  assert.equal(f.retryAfter, 30)
})

test("401 with another code is not lapsed and keeps the sign-in", () => {
  const f = failure(401, JSON.stringify({ code: "777", message: "unusual refusal" }))
  assert.equal(f.status, 401)
  assert.equal(f.lapsed, undefined)
  assert.equal(f.signIn, "kept")
  assert.equal(f.type, "authentication_error")
  assert.doesNotMatch(f.message, /lapsed/)
})

test("403 allowance wording stays a 429 quota, kept and not renewed", () => {
  const f = failure(403, "Daily allowance exhausted. Confirm to continue at 0.8 times the normal model price using credits.")
  assert.equal(f.status, 429)
  assert.equal(f.lapsed, undefined)
  assert.equal(f.signIn, "")
  assert.match(f.message, /usage limit reached/)
})

test("402 becomes a quota error with insufficient_quota", () => {
  const f = failure(402, JSON.stringify({ message: "payment required" }))
  assert.equal(f.status, 402)
  assert.equal(f.type, "insufficient_quota")
  assert.match(f.message, /额度不足/)
})

test("QwenWork 402 Payment Required frame is quota, never the 502 Error in upstream response", () => {
  for (const body of [
    JSON.stringify({ code: "402", message: "Error in upstream response" }),
    JSON.stringify({ message: "Error in upstream response" }),
  ]) {
    const f = failure(402, body)
    assert.equal(f.status, 402)
    assert.equal(f.type, "insufficient_quota")
    assert.equal(f.signIn, "")
    assert.match(f.message, /账号额度不足/)
    assert.match(f.message, /HTTP 402/)
  }
  const other = failure(400, JSON.stringify({ message: "Error in upstream response" }))
  assert.equal(other.status, 502, "a non-402 upstream failure is still a 502")
})

test("errorResponse carries the model id in the header, body and message", async () => {
  const res = errorResponse({ status: 402, message: "账号额度不足（上游 HTTP 402，code 402）：Error in upstream response", model: "deepseek-flash", type: "insufficient_quota", code: "402" })
  assert.equal(res.headers.get("x-magpie-error-model"), "deepseek-flash")
  const body = await res.json()
  assert.equal(body.error.model, "deepseek-flash")
  assert.equal(body.model, "deepseek-flash")
  assert.match(body.error.message, /模型 deepseek-flash/)
  assert.equal(body.error.type, "insufficient_quota")
  const plain = errorResponse({ status: 429, message: "slow（模型 flash）", model: "flash" })
  const pbody = await plain.json()
  assert.equal(pbody.error.message, "slow（模型 flash）", "message already naming the model is not doubled")
})

test("404 becomes model_unavailable", () => {
  const f = failure(404, JSON.stringify({ message: "model not found" }))
  assert.equal(f.status, 404)
  assert.equal(f.type, "model_unavailable")
  assert.match(f.message, /模型或接口不可用/)
})

test("429 reads Retry-After seconds and passes it through", () => {
  const headers = new Headers({ "retry-after": "17" })
  const f = failure(429, JSON.stringify({ message: "too many requests" }), headers)
  assert.equal(f.status, 429)
  assert.equal(f.retryAfter, 17)
})

test("retryAfterSeconds accepts seconds and HTTP dates, rejects junk", () => {
  assert.equal(retryAfterSeconds(new Headers({ "retry-after": "12" })), 12)
  assert.equal(retryAfterSeconds(new Headers({ "retry-after": "0" })), 0)
  const future = new Date(Date.now() + 3000).toUTCString()
  const got = retryAfterSeconds(new Headers({ "retry-after": future }))
  assert.ok(got >= 1 && got <= 4, `expected 1..4, got ${got}`)
  assert.equal(retryAfterSeconds(new Headers({ "retry-after": "nonsense" })), 0)
  assert.equal(retryAfterSeconds(undefined), 0)
})

test("failure does not echo raw credentials and redacts tokens", () => {
  const text = JSON.stringify({
    message: "bad request with Bearer abcdef123456 and pt-abcdef123456 and jt-zyxwvu987654 refresh_token: r-secret-value",
  })
  const f = failure(400, text)
  assert.doesNotMatch(f.message, /abcdef123456/)
  assert.doesNotMatch(f.message, /zyxwvu987654/)
  assert.doesNotMatch(f.message, /r-secret-value/)
  assert.match(f.message, /\[REDACTED\]/)
})

test("429 raw body fallback is redacted too", () => {
  const f = failure(429, JSON.stringify({ message: "All models failed", token: "pt-abcdef123456" }))
  assert.equal(f.status, 429)
  assert.doesNotMatch(f.message, /pt-abcdef123456/)
})

test("errorResponse sets sign-in default kept for 401 and explicit expired", async () => {
  const kept = errorResponse({ status: 401, message: "x" })
  assert.equal(kept.headers.get("X-Magpie-Sign-In"), "kept")
  const expired = errorResponse({ status: 401, message: "x", signIn: "expired" })
  assert.equal(expired.headers.get("X-Magpie-Sign-In"), "expired")
})

test("errorResponse passes Retry-After only when positive and redacts message", async () => {
  const none = errorResponse({ status: 429, message: "slow" })
  assert.equal(none.headers.get("Retry-After"), null)
  const withRetry = errorResponse({ status: 429, message: "Bearer abcdef123456", retryAfter: 9 })
  assert.equal(withRetry.headers.get("Retry-After"), "9")
  const body = await withRetry.json()
  assert.doesNotMatch(body.error.message, /abcdef123456/)
})

test("redactText and redactHeaders cover Qoder credentials", () => {
  const s = redactText("Authorization: Bearer abcdefghijk pt-1234567890 jt-abcdefghij refresh_token=abc123")
  assert.doesNotMatch(s, /abcdefghijk/)
  assert.doesNotMatch(s, /pt-1234567890/)
  assert.doesNotMatch(s, /jt-abcdefghij/)
  assert.doesNotMatch(s, /abc123/)
  const h = redactHeaders({ authorization: "Bearer x", "x-other": "Bearer abcdef123456" })
  assert.equal(h.authorization, "[REDACTED]")
  assert.match(h["x-other"], /\[REDACTED\]/)
})
