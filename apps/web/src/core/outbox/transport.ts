/**
 * Default outbox transport: maps a queued command to the single-authority REST
 * API through `@/core/lib/api` (which owns auth, 401 refresh, and Zod-free
 * pass-through validation).
 *
 * `@/core/lib/api` is imported lazily so unit tests that inject a transport
 * never load the OIDC/browser auth graph.
 */

import {
  OutboxRequestError,
  type OutboxTransport,
} from './types'

export const defaultOutboxTransport: OutboxTransport = async (request) => {
  const { api, ApiError } = await import('@/core/lib/api')

  const options = { headers: request.headers }

  try {
    switch (request.method) {
      case 'POST':
        return await api.post(request.path, request.body, undefined, options)
      case 'PATCH':
        return await api.patch(request.path, request.body, undefined, options)
      case 'DELETE':
        return await api.delete(request.path, undefined, options)
    }
  } catch (error) {
    if (error instanceof ApiError) {
      throw new OutboxRequestError(error.message, error.status, error.code)
    }
    // Network failures stay as-is and are classified as transient.
    throw error
  }
}
