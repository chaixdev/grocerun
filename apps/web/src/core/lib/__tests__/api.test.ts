import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from '../api'
import {
  invalidateSession,
  getAccessToken,
  hasDurableIdentity,
  refreshAccessToken,
} from '@/core/auth/session'

vi.mock('@/core/auth/session', () => ({
  invalidateSession: vi.fn(),
  getAccessToken: vi.fn(),
  hasDurableIdentity: vi.fn(),
  refreshAccessToken: vi.fn(),
}))

describe('api auth handling', () => {
  beforeEach(() => {
    vi.mocked(invalidateSession).mockReset()
    vi.mocked(getAccessToken).mockReset()
    vi.mocked(hasDurableIdentity).mockReset()
    vi.mocked(hasDurableIdentity).mockReturnValue(false)
    vi.mocked(refreshAccessToken).mockReset()
    vi.stubGlobal('fetch', vi.fn())
  })

  it('uses the cached/app token as Bearer auth', async () => {
    vi.mocked(getAccessToken).mockResolvedValue('cached-token')
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))

    await api.get('/users/me')

    expect(fetch).toHaveBeenCalledWith('/api/v1/users/me', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer cached-token' }),
    }))
  })

  it('forwards extra headers for idempotent mutations', async () => {
    vi.mocked(getAccessToken).mockResolvedValue('cached-token')
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))

    await api.post('/lists/items/add', { name: 'Milk' }, undefined, {
      headers: { 'Idempotency-Key': 'cmd-123' },
    })

    expect(fetch).toHaveBeenCalledWith('/api/v1/lists/items/add', expect.objectContaining({
      headers: expect.objectContaining({ 'Idempotency-Key': 'cmd-123' }),
    }))
  })

  it('exposes the machine-readable error code from the response body', async () => {
    vi.mocked(getAccessToken).mockResolvedValue('cached-token')
    vi.mocked(fetch).mockResolvedValue(new Response(
      JSON.stringify({ message: 'List completed', code: 'LIST_COMPLETED' }),
      { status: 400 },
    ))

    await expect(api.get('/lists/1')).rejects.toMatchObject({
      status: 400,
      code: 'LIST_COMPLETED',
    })
  })

  it('clears invalid cached auth when 401 cannot be refreshed', async () => {
    vi.mocked(getAccessToken).mockResolvedValue('cached-token')
    vi.mocked(refreshAccessToken).mockResolvedValue(null)
    vi.mocked(fetch).mockResolvedValue(new Response('{}', { status: 401 }))

    await expect(api.get('/users/me')).rejects.toBeInstanceOf(ApiError)
    expect(invalidateSession).toHaveBeenCalled()
  })

  it('attempts refresh on 401 when only a durable identity survives (offline cold boot)', async () => {
    vi.mocked(getAccessToken).mockResolvedValue(null)
    vi.mocked(hasDurableIdentity).mockReturnValue(true)
    vi.mocked(refreshAccessToken).mockResolvedValue('fresh-token')
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))

    await expect(api.get('/users/me')).resolves.toEqual({ ok: true })
    expect(refreshAccessToken).toHaveBeenCalled()
    expect(fetch).toHaveBeenLastCalledWith('/api/v1/users/me', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer fresh-token' }),
    }))
  })

  it('invalidates session when refresh succeeds but retry also returns 401', async () => {
    vi.mocked(getAccessToken).mockResolvedValue('stale-token')
    vi.mocked(refreshAccessToken).mockResolvedValue('refreshed-token')
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))   // first request → 401
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))   // retry → also 401

    await expect(api.get('/users/me')).rejects.toBeInstanceOf(ApiError)
    expect(invalidateSession).toHaveBeenCalled()
  })
})
