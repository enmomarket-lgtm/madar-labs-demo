/* What went wrong, as the server said it, and the words for it. One place, so every screen says the same thing. */
import { ApiError, type ApiErrorCode } from "./lab-api";

/** "unknown": the failure did not come from the server's own refusals (a fault in the page itself). */
export const codeOf = (error: unknown): ApiErrorCode | "unknown" => (error instanceof ApiError ? error.code : "unknown");

/** A reason that says something beside "it did not work", for a save and for a load alike. */
const TOLD = ["forbidden", "not_found", "conflict", "too_many", "network", "server", "nothing_to_undo"];

/**
 * The wording for a change that failed: `t(problemKey(error))`.
 * `loading`: for a list that could not be loaded, where "not saved" would be the wrong thing to say.
 */
export function problemKey(error: unknown, loading = false): string {
  const code = codeOf(error);
  return TOLD.includes(code) ? `err.api.${code}` : loading ? "err.data.other" : code === "invalid" ? "err.api.invalid" : "toast.failed";
}
