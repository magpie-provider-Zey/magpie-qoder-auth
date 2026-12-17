import test from "node:test"
import assert from "node:assert/strict"
import { createAccountGate } from "../src/pacing.mjs"

function deferred() {
  let resolve
  const promise = new Promise((r) => {
    resolve = r
  })
  return { promise, resolve }
}

test("per-account concurrency queues a second acquire until release", async () => {
  const gate = createAccountGate({ concurrency: 1, globalConcurrency: 4, minIntervalMs: 0 })
  const release1 = await gate.acquire("a")
  let gotSecond = false
  const second = gate.acquire("a").then((release) => {
    gotSecond = true
    return release
  })
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(gotSecond, false)
  release1()
  const release2 = await second
  assert.equal(gotSecond, true)
  release2()
})

test("different accounts run concurrently up to the global limit", async () => {
  const gate = createAccountGate({ concurrency: 1, globalConcurrency: 2, minIntervalMs: 0 })
  const r1 = await gate.acquire("a")
  const r2 = await gate.acquire("b")
  let third = false
  const pending = gate.acquire("c").then((release) => {
    third = true
    return release
  })
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(third, false)
  r1()
  const r3 = await pending
  assert.equal(third, true)
  r2()
  r3()
})

test("minimum spacing waits per account", async () => {
  const waits = []
  let clock = 1000
  const gate = createAccountGate({
    concurrency: 2,
    globalConcurrency: 4,
    minIntervalMs: 250,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms)
      clock += ms
    },
  })
  const r1 = await gate.acquire("a")
  const r2 = await gate.acquire("a")
  assert.deepEqual(waits, [250])
  r1()
  r2()
  const waitsBefore = waits.length
  const r3 = await gate.acquire("b")
  assert.equal(waits.length, waitsBefore, "another account does not wait for a")
  r3()
})

test("429 cooldown honours Retry-After and clamps at maxCooldownMs", () => {
  let clock = 10_000
  const gate = createAccountGate({
    concurrency: 1,
    globalConcurrency: 2,
    minIntervalMs: 0,
    cooldownMs: 5_000,
    maxCooldownMs: 60_000,
    now: () => clock,
  })
  assert.equal(gate.cooldownRemaining("a"), 0)
  assert.equal(gate.noteRateLimit("a", 12), 12_000)
  assert.equal(gate.cooldownRemaining("a"), 12_000)
  assert.equal(gate.cooldownRemaining("b"), 0)
  clock += 4_000
  assert.equal(gate.cooldownRemaining("a"), 8_000)
  // no hint -> base cooldown
  assert.equal(gate.noteRateLimit("b", 0), 5_000)
  // oversized hint -> capped at maxCooldownMs
  assert.equal(gate.noteRateLimit("c", 999), 60_000)
  // a shorter later hint does not shorten an existing cooldown
  assert.equal(gate.noteRateLimit("a", 1), 8_000)
  clock += 100_000
  assert.equal(gate.cooldownRemaining("a"), 0)
  gate.clearCooldown("c")
  assert.equal(gate.snapshot().cooldowns, 1)
})

test("aborting a queued acquire rejects with AbortError", async () => {
  const gate = createAccountGate({ concurrency: 1, globalConcurrency: 1, minIntervalMs: 0 })
  const release = await gate.acquire("a")
  const controller = new AbortController()
  const pending = gate.acquire("a", controller.signal)
  controller.abort()
  await assert.rejects(pending, (e) => e?.name === "AbortError")
  release()
})

test("reset clears slots, spacing and cooldowns", async () => {
  const gate = createAccountGate({ concurrency: 1, globalConcurrency: 2, minIntervalMs: 0, cooldownMs: 1000, maxCooldownMs: 5000 })
  const release = await gate.acquire("a")
  gate.noteRateLimit("a", 2)
  release()
  gate.reset()
  assert.equal(gate.cooldownRemaining("a"), 0)
  assert.equal(gate.snapshot().accounts, 0)
  assert.equal(gate.snapshot().activeGlobal, 0)
  const release2 = await gate.acquire("a")
  release2()
})
