import test from "node:test"
import assert from "node:assert/strict"

import { _internal } from "../index.mjs"

const { nextLapse, parseAccountContext } = _internal

const NOW = Date.parse("2026-12-21T00:00:00.000Z")
const SOON = "2026-12-21T08:00:00.000Z"
const LATER = "2026-12-22T08:00:00.000Z"

const ctx = (remaining) => ({ data: { plan: { name: "个人基础版" }, quota: { total: null, used: null, remaining } } })
const wallets = (rows) => ({ data: { active_wallets: { wallets: rows } } })

test("partial lapsing batch on a balance window is not reported to routing", () => {
  const out = parseAccountContext(ctx(4.878), wallets([{ balance: 0.0284, valid_to: SOON }]), NOW)
  assert.deepEqual(out.windows, [{ name: "Credits", balance: 4.878, unit: "credits", display: "4.88 credits" }])
})

test("whole-balance lapsing batch keeps runsOutAt and runsOut", () => {
  const out = parseAccountContext(ctx(5), wallets([{ balance: 5, valid_to: SOON }]), NOW)
  assert.equal(out.windows.length, 1)
  assert.equal(out.windows[0].runsOutAt, SOON)
  assert.equal(out.windows[0].runsOut, 5)
})

test("several batches: only a soonest batch covering all remaining credits is reported", () => {
  const partial = parseAccountContext(ctx(5), wallets([
    { balance: 2, valid_to: SOON },
    { balance: 3, valid_to: LATER },
  ]), NOW)
  assert.equal("runsOutAt" in partial.windows[0], false)
  assert.equal("runsOut" in partial.windows[0], false)

  const whole = parseAccountContext(ctx(5), wallets([
    { balance: 5, valid_to: SOON },
    { balance: 3, valid_to: LATER },
  ]), NOW)
  assert.equal(whole.windows[0].runsOutAt, SOON)
  assert.equal(whole.windows[0].runsOut, 5)
})

test("expired and empty batches are skipped before deciding the next lapse", () => {
  const out = parseAccountContext(ctx(4), wallets([
    { balance: 0, valid_to: SOON },
    { balance: 2, valid_to: "2026-12-20T08:00:00.000Z" },
    { balance: 4, valid_to: SOON },
  ]), NOW)
  assert.equal(out.windows[0].runsOutAt, SOON)
  assert.equal(out.windows[0].runsOut, 4)
  assert.deepEqual(nextLapse(wallets([{ balance: 1, valid_to: "bad" }]), NOW), null)
})

test("account with a total keeps the used/total window, no runsOut fields", () => {
  const out = parseAccountContext(
    { data: { quota: { total: 100, used: 20, remaining: 80 } } },
    wallets([{ balance: 80, valid_to: SOON }]),
    NOW,
  )
  assert.deepEqual(out.windows, [{ name: "Credits", used: 20, display: "20 / 100 credits" }])
})
