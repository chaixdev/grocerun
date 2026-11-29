/**
 * Client-side API client.
 *
 * Browser-side fetch wrapper that calls /api/v1/* (proxied to NestJS via
 * Vite proxy). Auth tokens are managed by oidc-spa.
 *
 * Mirrors the server-side API client pattern but runs in the browser.
 * See ADR 001 for the simple REST + Zod approach.
 *
 * Auth tokens (including the Playwright test-token bypass) are resolved by
 * `@/core/auth/session` — see session.ts. This client never touches
 * `__grocerun_test_token__` directly.
 */

import { z } from 'zod'
import {
  invalidateSession,
  getAccessToken,
  hasDurableIdentity,
  refreshAccessToken,
} from '@/core/auth/session'

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?: unknown,
    public code?: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export type RequestOptions = {
  headers?: Record<string, string>
}

type ErrorPayload = {
  message?: string
  code?: string
}

async function toApiError(res: Response): Promise<ApiError> {
  const errorData: ErrorPayload = await res.json().catch(() => ({}))
  return new ApiError(
    errorData.message || `API request failed: ${res.statusText}`,
    res.status,
    errorData,
    typeof errorData.code === 'string' ? errorData.code : undefined,
  )
}

function buildHeaders(
  accessToken: string | null | undefined,
  options: RequestInit,
  extra: RequestOptions | undefined,
): HeadersInit {
  return {
    'Content-Type': 'application/json',
    ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
    ...options.headers,
    ...extra?.headers,
  }
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  schema?: z.ZodSchema<T>,
  extra?: RequestOptions,
): Promise<T> {
  const accessToken = await getAccessToken()

  const res = await fetch(`/api/v1${endpoint}`, {
    ...options,
    headers: buildHeaders(accessToken, options, extra),
  })

  // On 401, try refreshing tokens once and retry. A durable cached identity
  // means an offline cold boot may have no in-memory token yet, but an online
  // reconnect can still mint one (AC-008).
  if (res.status === 401 && (accessToken || hasDurableIdentity())) {
    const retryToken = await refreshAccessToken()
    if (!retryToken) {
      // Never wipe durable identity while offline — an online refresh failure
      // is the only server-driven signal that the session is truly dead.
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        invalidateSession()
      }
      throw new ApiError('Session expired', 401)
    }

    try {
      const retryRes = await fetch(`/api/v1${endpoint}`, {
        ...options,
        headers: buildHeaders(retryToken, options, extra),
      })

      if (retryRes.status === 401) {
        invalidateSession()
        throw new ApiError('Session expired', 401)
      }

      if (!retryRes.ok) {
        throw await toApiError(retryRes)
      }

      const data = await retryRes.json()
      // SAFETY: this branch runs only when schema is absent, so the caller opts into trusting the server contract (boundaries are validated server-side by Zod); retryRes.ok was verified above
      return schema ? schema.parse(data) : data as T
    } catch (err) {
      if (err instanceof ApiError) throw err
      // Network error on retry — do NOT invalidate the session
      throw err
    }
  }

  if (!res.ok) {
    throw await toApiError(res)
  }

  const data = await res.json()
  // SAFETY: this branch runs only when schema is absent, so the caller opts into trusting the server contract (boundaries are validated server-side by Zod); res.ok was verified above
  return schema ? schema.parse(data) : data as T
}

/**
 * Client-side API client.
 */
export const api = {
  get<T>(endpoint: string, schema?: z.ZodSchema<T>, options?: RequestOptions): Promise<T> {
    return request(endpoint, { method: 'GET' }, schema, options)
  },

  post<T>(
    endpoint: string,
    body?: unknown,
    schema?: z.ZodSchema<T>,
    options?: RequestOptions,
  ): Promise<T> {
    return request(
      endpoint,
      { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined },
      schema,
      options,
    )
  },

  patch<T>(
    endpoint: string,
    body: unknown,
    schema?: z.ZodSchema<T>,
    options?: RequestOptions,
  ): Promise<T> {
    return request(
      endpoint,
      { method: 'PATCH', body: JSON.stringify(body) },
      schema,
      options,
    )
  },

  delete<T>(endpoint: string, schema?: z.ZodSchema<T>, options?: RequestOptions): Promise<T> {
    return request(endpoint, { method: 'DELETE' }, schema, options)
  },
}
