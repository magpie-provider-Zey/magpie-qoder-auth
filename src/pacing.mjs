// Local patch: per-account concurrency, minimum spacing and 429 cooldown for
// upstream Qoder/QwenWork calls. Modelled after marvis request-gate.mjs and
// bohr src/sigma.mjs; state is per plugin instance (one per site).

function envInt(name, fallback, { allowZero = false } = {}) {
  const raw = process.env[name]
  if (raw === undefined || raw === "") return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) return fallback
  return Math.floor(value)
}

export const DEFAULT_CONCURRENCY = 2
export const DEFAULT_GLOBAL_CONCURRENCY = 8
export const DEFAULT_MIN_INTERVAL_MS = 250
export const DEFAULT_COOLDOWN_MS = 30_000
export const DEFAULT_MAX_COOLDOWN_MS = 10 * 60_000

function abortErrorOf(signal) {
  return signal?.reason ?? new DOMException("The operation was aborted.", "AbortError")
}

function waitFor(ms, signal) {
  if (!(ms > 0)) return Promise.resolve()
  if (signal?.aborted) return Promise.reject(abortErrorOf(signal))
  return new Promise((resolve, reject) => {
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(abortErrorOf(signal))
    }
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      signal?.removeEventListener?.("abort", onAbort)
      resolve()
    }, ms)
    signal?.addEventListener?.("abort", onAbort, { once: true })
    if (signal?.aborted) onAbort()
  })
}

function makeReleaser(owner, state, limit) {
  let released = false
  return () => {
    if (released) return
    released = true
    releaseSlot(owner, state, limit)
  }
}

function acquireSlot(owner, state, limit, signal) {
  if (state.active < limit) {
    state.active += 1
    return Promise.resolve(makeReleaser(owner, state, limit))
  }
  if (signal?.aborted) return Promise.reject(abortErrorOf(signal))
  return new Promise((resolve, reject) => {
    const waiter = { resolve, reject, signal, onAbort: null }
    waiter.onAbort = () => {
      const index = state.queue.indexOf(waiter)
      if (index >= 0) state.queue.splice(index, 1)
      reject(abortErrorOf(signal))
    }
    signal?.addEventListener?.("abort", waiter.onAbort, { once: true })
    state.queue.push(waiter)
  })
}

function releaseSlot(owner, state, limit) {
  state.active = Math.max(0, state.active - 1)
  while (state.queue.length > 0 && state.active < limit) {
    const waiter = state.queue.shift()
    waiter.signal?.removeEventListener?.("abort", waiter.onAbort)
    if (waiter.signal?.aborted) {
      waiter.reject(abortErrorOf(waiter.signal))
      continue
    }
    state.active += 1
    waiter.resolve(makeReleaser(owner, state, limit))
  }
  if (state.active === 0 && state.queue.length === 0) owner?.delete(state)
}

export function createAccountGate({
  concurrency = envInt("QODER_MAX_CONCURRENCY", DEFAULT_CONCURRENCY),
  globalConcurrency = envInt("QODER_GLOBAL_CONCURRENCY", DEFAULT_GLOBAL_CONCURRENCY),
  minIntervalMs = envInt("QODER_MIN_INTERVAL_MS", DEFAULT_MIN_INTERVAL_MS, { allowZero: true }),
  cooldownMs = envInt("QODER_COOLDOWN_MS", DEFAULT_COOLDOWN_MS, { allowZero: true }),
  maxCooldownMs = envInt("QODER_COOLDOWN_MAX_MS", DEFAULT_MAX_COOLDOWN_MS, { allowZero: true }),
  now = Date.now,
  sleep = waitFor,
} = {}) {
  const perKey = new Map()
  const global = { active: 0, queue: [] }
  const lastStartAt = new Map()
  const cooldownUntil = new Map()

  const stateOf = (key) => {
    let state = perKey.get(key)
    if (!state) {
      state = { active: 0, queue: [] }
      perKey.set(key, state)
    }
    return state
  }

  return {
    /** Wait for a per-account and global slot, then respect the account's spacing. */
    async acquire(key, signal) {
      const state = stateOf(key)
      const releasePer = await acquireSlot(perKey, state, concurrency, signal)
      let releaseGlobal
      try {
        releaseGlobal = await acquireSlot(null, global, globalConcurrency, signal)
      } catch (error) {
        releasePer()
        throw error
      }
      try {
        const last = lastStartAt.get(key) ?? -Infinity
        const wait = Math.max(0, last + minIntervalMs - now())
        if (wait > 0) await sleep(wait, signal)
        if (signal?.aborted) throw abortErrorOf(signal)
        lastStartAt.set(key, now())
      } catch (error) {
        releaseGlobal()
        releasePer()
        throw error
      }
      let released = false
      return () => {
        if (released) return
        released = true
        releaseGlobal()
        releasePer()
      }
    },

    /** Remaining local cooldown for an account in milliseconds (0 when clear). */
    cooldownRemaining(key) {
      const until = cooldownUntil.get(key) ?? 0
      if (until <= now()) {
        if (cooldownUntil.has(key)) cooldownUntil.delete(key)
        return 0
      }
      return until - now()
    },

    /** Record a 429: use upstream Retry-After when given, else the base cooldown. */
    noteRateLimit(key, retryAfterSeconds = 0) {
      const hinted = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? Math.ceil(retryAfterSeconds * 1000) : 0
      const cap = Math.max(cooldownMs, maxCooldownMs)
      const span = Math.min(cap, Math.max(cooldownMs, hinted))
      if (!(span > 0)) return 0
      const until = now() + span
      const previous = cooldownUntil.get(key) ?? 0
      if (until > previous) cooldownUntil.set(key, until)
      return Math.max(0, (cooldownUntil.get(key) ?? until) - now())
    },

    clearCooldown(key) {
      if (key === undefined) cooldownUntil.clear()
      else cooldownUntil.delete(key)
    },

    reset() {
      perKey.clear()
      global.active = 0
      global.queue.length = 0
      lastStartAt.clear()
      cooldownUntil.clear()
    },

    snapshot() {
      return {
        concurrency,
        globalConcurrency,
        minIntervalMs,
        cooldownMs,
        maxCooldownMs,
        activeGlobal: global.active,
        waitingGlobal: global.queue.length,
        accounts: perKey.size,
        cooldowns: cooldownUntil.size,
      }
    },
  }
}
