/** Klient WebSocket do odbiornika (KONTRAKT §5.1) z automatycznym ponownym łączeniem. */
import { parsujZdarzenieUi, type ZdarzenieUi } from "../wspolne/kontrakt";
import type { StanPolaczenia } from "./stan";

export interface OpcjePolaczenia {
  url: string;
  naZdarzenie: (z: ZdarzenieUi) => void;
  naStan: (s: StanPolaczenia) => void;
  /** do testów: fabryka gniazda */
  utworzGniazdo?: (url: string) => WebSocket;
}

/** WebSocket.CONNECTING — jako stała, bo w testach (Node) globalny WebSocket może nie istnieć. */
const CONNECTING = 0;

/** Zwraca funkcję zamykającą połączenie. */
export function polacz(o: OpcjePolaczenia): () => void {
  let gniazdo: WebSocket | null = null;
  let zamkniete = false;
  let opoznienieMs = 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const utworz = o.utworzGniazdo ?? ((url: string) => new WebSocket(url));

  const zaplanuj = (): void => {
    if (zamkniete || timer) return;
    timer = setTimeout(() => {
      timer = null;
      start();
    }, opoznienieMs);
    opoznienieMs = Math.min(opoznienieMs * 2, 5000);
  };

  const start = (): void => {
    if (zamkniete) return;
    o.naStan("laczenie");
    let ws: WebSocket;
    try {
      ws = utworz(o.url);
    } catch {
      o.naStan("rozlaczono");
      zaplanuj();
      return;
    }
    gniazdo = ws;
    ws.onopen = () => {
      opoznienieMs = 1000;
      o.naStan("polaczono");
    };
    ws.onmessage = (ev: MessageEvent) => {
      if (typeof ev.data !== "string") return;
      const z = parsujZdarzenieUi(ev.data);
      if (z) o.naZdarzenie(z);
    };
    ws.onclose = () => {
      if (gniazdo !== ws) return;
      gniazdo = null;
      if (!zamkniete) {
        o.naStan("rozlaczono");
        zaplanuj();
      }
    };
    ws.onerror = () => {
      ws.close();
    };
  };

  start();
  return () => {
    zamkniete = true;
    if (timer) clearTimeout(timer);
    const ws = gniazdo;
    gniazdo = null;
    if (!ws) return;
    ws.onmessage = null;
    if (ws.readyState === CONNECTING) {
      // Zamknięcie w trakcie łączenia daje w przeglądarce ostrzeżenie (np. podwójny montaż
      // w React StrictMode) — zamykamy zaraz po otwarciu.
      ws.onopen = () => ws.close();
      ws.onerror = null;
    } else {
      ws.close();
    }
  };
}
