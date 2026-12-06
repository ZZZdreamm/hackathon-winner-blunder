/** Stan trybu kryzysowego z odliczaniem (C4) oraz włączanie i kończenie kryzysu (KONTRAKT §5.2). */
import { useEffect, useState, type FormEvent } from "react";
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

  const anuluj = (): void => {
    setTryb("brak");
    setBlad(null);
    setPin("");
  };

  useEffect(() => {
    if (tryb === "brak") return;
    const naKlawisz = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      setTryb("brak");
      setBlad(null);
      setPin("");
    };
    window.addEventListener("keydown", naKlawisz);
    return () => window.removeEventListener("keydown", naKlawisz);
  }, [tryb]);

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
    <div className={`kryzys ${aktywny ? "kryzys-aktywny" : wygasl ? "kryzys-wygasl" : "kryzys-wylaczony"}`}>
      <div
        className="kryzys-stan"
        role="status"
        aria-live="polite"
        title={
          aktywny
            ? (kryzys.area ?? domyslnyObszar)
            : wygasl
              ? "Nowe ramki nie są dekodowane"
              : "Odbiornik nie używa kluczy liczników"
        }
      >
        {aktywny ? (
          <>
            <span className="kryzys-kropka" aria-hidden="true" />
            <strong>Kryzys</strong>
            <span className="kryzys-odliczanie">
              <b>{pozostalo(simTime, kryzys.expiresAt)}</b>
            </span>
          </>
        ) : wygasl ? (
          <strong>Wygasł</strong>
        ) : (
          <strong>Wyłączony</strong>
        )}
      </div>
      {aktywny || wygasl ? (
        <button type="button" className="przycisk przycisk-niebezpieczny" onClick={() => setTryb("konczenie")}>
          Zakończ
        </button>
      ) : (
        <button type="button" className="przycisk przycisk-glowny" onClick={() => setTryb("wlaczanie")}>
          Włącz kryzys
        </button>
      )}
      {tryb !== "brak" && (
        <div className="dialog-tlo" onMouseDown={(e) => e.target === e.currentTarget && anuluj()}>
          <form
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-kryzys-tytul"
            onSubmit={(e) => void wyslij(e)}
          >
            <h2 id="dialog-kryzys-tytul">{tryb === "konczenie" ? "Zakończyć kryzys?" : "Włącz tryb kryzysowy"}</h2>
            <p className="dialog-opis">
              {tryb === "konczenie"
                ? "Dziennik odczytów i wyniki wizyt zostaną usunięte. Zapisz wcześniej raport dla sztabu."
                : "Odbiornik zacznie dekodować ramki liczników z obszaru przez 72 h."}
            </p>
            {tryb === "wlaczanie" && (
              <label className="pole">
                <span>Obszar</span>
                <input value={obszar} onChange={(e) => setObszar(e.target.value)} required />
              </label>
            )}
            <label className="pole">
              <span>PIN</span>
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
            {blad && (
              <p className="blad" role="alert">
                {blad}
              </p>
            )}
            <div className="dialog-przyciski">
              <button type="button" className="przycisk przycisk-tekstowy" onClick={anuluj}>
                Anuluj
              </button>
              <button
                type="submit"
                className={`przycisk ${tryb === "konczenie" ? "przycisk-niebezpieczny-pelny" : "przycisk-glowny"}`}
                disabled={wysylanie}
              >
                {tryb === "konczenie" ? "Usuń dane i zakończ" : "Włącz na 72 h"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
