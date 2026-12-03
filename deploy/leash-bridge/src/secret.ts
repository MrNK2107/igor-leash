/**
 * The fleet key. It is the only secret the bridge holds (igor-ros2 requirement 3.1), so it never
 * leaves this wrapper as text: string conversion, JSON and Node's inspector all print
 * "[redacted]". `bytes()` is what HMAC uses; the gate encodes the env value as UTF-8 too.
 */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  bytes(): Buffer {
    return Buffer.from(this.#value, 'utf8');
  }

  /** True when `text` contains the secret (used to scrub log lines and responses). */
  occursIn(text: string): boolean {
    return this.#value.length > 0 && text.includes(this.#value);
  }

  /** `text` with every occurrence of the secret replaced. */
  scrub(text: string): string {
    return this.#value.length > 0 ? text.split(this.#value).join('[redacted]') : text;
  }

  toString(): string {
    return '[redacted]';
  }

  toJSON(): string {
    return '[redacted]';
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return 'Secret([redacted])';
  }
}
