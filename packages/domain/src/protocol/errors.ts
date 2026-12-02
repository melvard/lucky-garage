/**
 * Service error codes. Every failed request carries exactly one code; the
 * client decides whether to retry from `retryable`, never from the message.
 */
export const SERVICE_ERROR_CODES = [
  /** The request did not match the protocol schema. */
  "INVALID_REQUEST",
  /** The envelope's protocol version is not supported. */
  "PROTOCOL_MISMATCH",
  "SESSION_NOT_FOUND",
  /** A new round was requested while another round is still open. */
  "ROUND_IN_PROGRESS",
  "ROUND_NOT_FOUND",
  /** The round is not in a state that allows the requested action. */
  "ROUND_STATE",
  "INSUFFICIENT_FUNDS",
  /** The coin value is not one of the active configuration's coin values. */
  "INVALID_STAKE",
  /** An idempotency key was reused for a different request. */
  "IDEMPOTENCY_CONFLICT",
  /** A configuration failed validation. */
  "CONFIG_INVALID",
  "CONFIG_NOT_FOUND",
  /** Configuration activation is blocked while a round is open. */
  "CONFIG_LOCKED",
  /** Refill is only allowed when the balance cannot cover the minimum bet. */
  "REFILL_NOT_ALLOWED",
  /** Debug operations are disabled (embedded demo mode). */
  "DEBUG_DISABLED",
  /** A storage transaction failed and was rolled back. Safe to retry. */
  "STORAGE_FAILURE",
  /** The wallet could not authorise the debit. The round was rejected; nothing was debited. */
  "WALLET_UNAVAILABLE",
  /** The client gave up waiting for a response (client-side only). */
  "TIMEOUT",
  /** The transport was closed (client-side only). */
  "TRANSPORT_CLOSED",
  "INTERNAL",
] as const;

export type ServiceErrorCode = (typeof SERVICE_ERROR_CODES)[number];

/** Codes after which repeating the same request (same idempotency key) is safe and may succeed. */
export const RETRYABLE_CODES: ReadonlySet<ServiceErrorCode> = new Set([
  "STORAGE_FAILURE",
  "TIMEOUT",
]);

/** Plain, structured-clone-safe error carried in responses. */
export interface ServiceErrorData {
  readonly code: ServiceErrorCode;
  readonly message: string;
  readonly retryable: boolean;
}

/** Throwable form of a service error, used on both sides of the transport. */
export class ServiceError extends Error {
  override readonly name = "ServiceError";
  readonly retryable: boolean;

  constructor(
    readonly code: ServiceErrorCode,
    message: string,
    retryable: boolean = RETRYABLE_CODES.has(code),
  ) {
    super(message);
    this.retryable = retryable;
  }

  toData(): ServiceErrorData {
    return { code: this.code, message: this.message, retryable: this.retryable };
  }

  static fromData(data: ServiceErrorData): ServiceError {
    return new ServiceError(data.code, data.message, data.retryable);
  }
}
