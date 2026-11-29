import { toast } from "sonner"
import { ApiError } from "./api"
import { isOfflineError } from "@/core/query/network-status"

/**
 * Show an error toast that distinguishes network failures from server errors.
 *
 * Offline-only actions → explicit "requires internet" message (EC-007).
 * TypeError (network down / offline) → generic offline message.
 * ApiError (server responded with error) → the server's message or fallback.
 * Everything else → fallback.
 */
export function networkAwareErrorToast(
  error: unknown,
  fallback: string,
): void {
  if (isOfflineError(error)) {
    toast.error(error.message)
  } else if (error instanceof TypeError) {
    toast.error(
      "No internet connection. Please try again when you're back online.",
    )
  } else if (error instanceof ApiError) {
    toast.error(error.message || fallback)
  } else {
    toast.error(fallback)
  }
}
