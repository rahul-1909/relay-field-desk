import type { Site } from './catalog.ts'

// Keeps the most recently used search results, across both depots, for one server.
export function searchCache<T>(limit = 64) {
  const entries = new Map<string, T>()
  // Ranking ignores case, so queries that differ only in case share a result.
  const keyFor = (site: Site, query: string) => site + ':' + query.trim().toLowerCase()
  let hits = 0, misses = 0
  return {
    stats: () => ({ size: entries.size, hits, misses }),
    get(site: Site, query: string, compute: () => T): T {
      const key = keyFor(site, query)
      if (entries.has(key)) {
        hits++
        const value = entries.get(key)!
        entries.delete(key) // Reinsert so that Map order runs from least to most recently used.
        entries.set(key, value)
        return value
      }
      misses++
      const value = compute()
      entries.set(key, value)
      if (entries.size > limit) entries.delete(entries.keys().next().value!)
      return value
    }
  }
}
