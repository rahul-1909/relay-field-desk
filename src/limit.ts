// Runs at most `limit` tasks at once and starts the rest in arrival order.
export function limiter(limit: number) {
  let active = 0
  const waiting: (() => void)[] = []
  return async function run<T>(task: () => Promise<T>, signal: AbortSignal): Promise<T> {
    if (active < limit) active++
    else await new Promise<void>(resolve => waiting.push(resolve))
    try {
      // The request may have failed or been abandoned while this task was queued.
      signal.throwIfAborted()
      return await task()
    } finally {
      // Hand the slot straight to the next task, so a new arrival cannot take it as well.
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }
}
