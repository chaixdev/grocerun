import { beforeEach, describe, expect, it } from 'vitest'
import { accountScopedDbName, getRxDb } from '../database'

describe('account-scoped database naming (GROCERUN-62)', () => {
  beforeEach(() => {
    sessionStorage.clear()
    localStorage.clear()
  })

  it('maps distinct account keys to distinct database names', () => {
    expect(accountScopedDbName('account-a')).toBe('grocerun-account-a-v9')
    expect(accountScopedDbName('account-b')).toBe('grocerun-account-b-v9')
    expect(accountScopedDbName('account-a')).not.toBe(accountScopedDbName('account-b'))
  })

  it('getRxDb() throws when there is no authenticated account key', () => {
    expect(() => getRxDb()).toThrow(/no authenticated account key/)
  })
})
