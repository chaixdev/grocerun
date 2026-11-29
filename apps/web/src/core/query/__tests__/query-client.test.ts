import { describe, expect, it } from 'vitest'
import {
  createAppQueryClient,
  shouldDehydrateMutation,
  QUERY_GC_TIME_MS,
  QUERY_STALE_TIME_MS,
} from '../query-client'

describe('app query client', () => {
  it('uses offline-first reads with the persisted-cache retention windows', () => {
    const client = createAppQueryClient()
    const defaults = client.getDefaultOptions()

    expect(defaults.queries?.networkMode).toBe('offlineFirst')
    expect(defaults.queries?.staleTime).toBe(QUERY_STALE_TIME_MS)
    expect(defaults.queries?.gcTime).toBe(QUERY_GC_TIME_MS)
    expect(QUERY_GC_TIME_MS).toBe(7 * 24 * 60 * 60 * 1000)
  })

  it('never dehydrates mutations into the read cache', () => {
    expect(shouldDehydrateMutation()).toBe(false)
  })
})
