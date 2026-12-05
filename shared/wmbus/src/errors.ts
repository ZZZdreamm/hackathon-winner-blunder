export type WmbusErrorCode =
  | 'BAD_HEX'
  | 'BAD_INPUT'
  | 'TOO_SHORT'
  | 'BAD_LENGTH'
  | 'BAD_CRC'
  | 'UNSUPPORTED_CI'
  | 'UNSUPPORTED_MODE'
  | 'MISSING_KEY'
  | 'DECRYPT_FAILED'
  | 'BAD_RECORD';

/** Błąd kodeka wM-Bus z kodem, po którym odbiornik może zdecydować, co zrobić z ramką. */
export class WmbusError extends Error {
  readonly code: WmbusErrorCode;

  constructor(code: WmbusErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'WmbusError';
    this.code = code;
  }
}
