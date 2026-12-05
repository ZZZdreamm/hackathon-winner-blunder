/** Baner trybu kryzysowego z odliczaniem (C4) oraz włączanie i kończenie kryzysu (KONTRAKT §5.2). */
import { useState, type FormEvent } from "react";
import type { Kryzys } from "../wspolne/kontrakt";
import { pozostalo } from "../wspolne/czas";

interface Props {
  kryzys: Kryzys;
  simTime: string | null;
  domyslnyObszar: string;
  naWlacz: (obszar: string, pin: string) => Promise<void>;
  naZakoncz: (pin: string) => Promise<void>;
}

type Tryb = "brak" | "wlaczanie" | "konczenie";

export function czyWygasl(k: Kryzys, simTime: string | null): boolean {
  if (!k.active || !k.expiresAt || !simTime) return false;
  return new Date(k.expiresAt).getTime() <= new Date(simTime).getTime();
}

export function BanerKryzysu({ kryzys, simTime, domyslnyObszar, naWlacz, naZakoncz }: Props) {
  const [tryb, setTryb] = useState<Tryb>("brak");
  const [pin, setPin] = useState("");
  const [obszar, setObszar] = useState(domyslnyObszar);
  const [blad, setBlad] = useState<string | null>(null);
  const [wysylanie, setWysylanie] = useState(false);

  const wygasl = czyWygasl(kryzys, simTime);
  const aktywny = kryzys.active && !wygasl;

  const wyslij = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setWysylanie(true);
    setBlad(null);
    try {
      if (tryb === "wlaczanie") await naWlacz(obszar.trim() || domyslnyObszar, pin);
      else await naZakoncz(pin);
      setTryb("brak");
      setPin("");
    } catch (err) {
      setBlad(err instanceof Error ? err.message : String(err));
    } finally {
      setWysylanie(false);
    }
  };

  return (
    <div className={`baner ${aktywny ? "baner-aktywny" : "baner-nieaktywny"}`} role="status" aria-live="polite">
      <div className="baner-tekst">
        {aktywny ? (
          <>
            <strong>TRYB KRYZYSOWY</strong>
            <span>{kryzys.area ?? domyslnyObszar}</span>
            <span className="baner-odliczanie">
              wygasa za <b>{pozostalo(simTime, kryzys.expiresAt)}</b>
            </span>
          </>
        ) : wygasl ? (
          <>
            <strong>TRYB KRYZYSOWY WYGASŁ</strong>
            <span>nowe ramki nie są dekodowane</span>
          </>
        ) : (
          <>
            <strong>Tryb kryzysowy wyłączony</strong>
            <span>odbiornik nie używa kluczy liczników</span>
          </>
        )}
      </div>
      {tryb === "brak" ? (
        aktywny || wygasl ? (
          <button type="button" className="przycisk przycisk-niebezpieczny" onClick={() => setTryb("konczenie")}>
            Zakończ kryzys, usuń dane
          </button>
        ) : (
          <button type="button" className="przycisk przycisk-glowny" onClick={() => setTryb("wlaczanie")}>
            Włącz tryb kryzysowy
          </button>
        )
      ) : (
        <form className="baner-formularz" onSubmit={(e) => void wyslij(e)}>
          {tryb === "wlaczanie" && (
            <label>
              Obszar
              <input value={obszar} onChange={(e) => setObszar(e.target.value)} required />
            </label>
          )}
          <label>
            PIN
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              required
              autoFocus
            />
          </label>
          <button
            type="submit"
            className={`przycisk ${tryb === "konczenie" ? "przycisk-niebezpieczny" : "przycisk-glowny"}`}
            disabled={wysylanie}
          >
            {tryb === "konczenie" ? "Potwierdź: usuń dane" : "Włącz na 72 h"}
          </button>
          <button
            type="button"
            className="przycisk przycisk-drugi"
            onClick={() => {
              setTryb("brak");
              setBlad(null);
              setPin("");
            }}
          >
            Anuluj
          </button>
          {blad && (
            <p className="blad" role="alert">
              {blad}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
