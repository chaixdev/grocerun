/**
 * Online-only mutation guard (EC-007).
 *
 * List lifecycle and administrative mutations must fail fast while offline
 * instead of being silently queued. TanStack Query's `networkMode: 'online'`
 * pauses mutations when offline, so these hooks assert connectivity inside
 * `mutationFn` (with the app's offline-first default) and surface an explicit
 * `OfflineError`.
 */

export class OfflineError extends Error {
  constructor(message = 'This action requires an internet connection.') {
    super(message)
    this.name = 'OfflineError'
  }
}

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

export function assertOnline(): void {
  if (isOffline()) throw new OfflineError()
}

export function isOfflineError(error: unknown): error is OfflineError {
  return error instanceof OfflineError
}

/** Wrap an online-only mutation body so it rejects immediately offline. */
export function requireOnline<TVariables, TResult>(
  mutation: (variables: TVariables) => Promise<TResult>,
): (variables: TVariables) => Promise<TResult> {
  return async (variables: TVariables): Promise<TResult> => {
    assertOnline()
    return mutation(variables)
  }
}
