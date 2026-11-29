/**
 * Fetch helper for Playwright fixture seeding and test setup.
 *
 * Node's global `fetch` (undici) pools keep-alive sockets. The NestJS dev
 * server closes idle keep-alive sockets after ~5s, so a request made after a
 * slow fixture step (subprocess-based SQL reset, multi-second journey) can be
 * written to a socket the server is closing at the same instant and fail with
 * `read ECONNRESET` before the response arrives.
 *
 * Sending `Connection: close` makes undici tear the socket down after each
 * response, so setup traffic never reuses a socket that outlived the server's
 * idle timeout. Journey traffic inside a single test is unaffected.
 */
export function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('Connection', 'close')
  return fetch(url, { ...init, headers })
}
