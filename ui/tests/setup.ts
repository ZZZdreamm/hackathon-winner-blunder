// Node 18 nie ma globalnego Web Crypto (przeglądarki i Node ≥ 19 mają) — uzupełniamy na czas testów.
import { webcrypto } from "node:crypto";

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
}
