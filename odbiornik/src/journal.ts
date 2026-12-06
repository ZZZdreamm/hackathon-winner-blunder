import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import type { JournalLine } from "./types.js";

/**
 * Dziennik NDJSON: jedna linia na zdarzenie, tylko dopisywanie. fsync co `syncMs`, więc po zaniku
 * zasilania tracimy co najwyżej ostatnią chwilę, a ucięta ostatnia linia jest pomijana przy odczycie.
 */
export class Journal {
  private fd: number;
  private dirty = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    readonly path: string,
    syncMs = 1000,
  ) {
    mkdirSync(dirname(path), { recursive: true });
    this.fd = openSync(path, "a+");
    if (existsSync(path)) {
      const content = readFileSync(path);
      if (content.length > 0 && content[content.length - 1] !== 0x0a) writeSync(this.fd, "\n");
    }
    if (syncMs > 0) {
      this.timer = setInterval(() => this.flush(), syncMs);
      this.timer.unref();
    }
  }

  readAll(): { lines: JournalLine[]; corrupt: number } {
    const lines: JournalLine[] = [];
    let corrupt = 0;
    for (const raw of readFileSync(this.path, "utf8").split("\n")) {
      if (raw.trim() === "") continue;
      try {
        lines.push(JSON.parse(raw) as JournalLine);
      } catch {
        corrupt++;
      }
    }
    return { lines, corrupt };
  }

  append(line: JournalLine): void {
    writeSync(this.fd, JSON.stringify(line) + "\n");
    this.dirty = true;
  }

  flush(): void {
    if (!this.dirty) return;
    fsyncSync(this.fd);
    this.dirty = false;
  }

  /**
   * Kasuje całą zawartość (koniec kryzysu z usunięciem danych).
   * Nie używamy ftruncate na deskryptorze "a+": na Windowsie taki deskryptor ma tylko prawo
   * dopisywania (bez FILE_WRITE_DATA) i obcięcie kończy się EPERM. Dlatego zamykamy plik,
   * obcinamy go przez otwarcie w trybie "w" i otwieramy ponownie do dopisywania.
   */
  purge(): void {
    closeSync(this.fd);
    const fd = openSync(this.path, "w");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    this.fd = openSync(this.path, "a+");
    this.dirty = false;
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.flush();
    closeSync(this.fd);
  }
}
