/** An answer the screens understand: a code they can act on, and a sentence for the log. */
export type ErrorCode = "forbidden" | "not_found" | "invalid" | "nothing_to_undo" | "unauthorized" | "conflict" | "too_many";

const STATUS: Record<ErrorCode, number> = { unauthorized: 401, forbidden: 403, not_found: 404, invalid: 400, nothing_to_undo: 409, conflict: 409, too_many: 429 };

export class HttpError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message?: string) {
    super(message ?? code);
    this.name = "HttpError";
    this.status = STATUS[code];
  }
}

export const fail = (code: ErrorCode, message?: string): never => { throw new HttpError(code, message); };
