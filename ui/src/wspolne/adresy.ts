/**
 * Adresy odbiornika (komputer B). Domyślnie ta sama domena co strona — Vite przekazuje
 * /ui i /api do localhost:3000 (vite.config.ts). Parametr ?odbiornik=host:port omija proxy.
 */

export interface Adresy {
  ws: string;
  api: string;
}

export function adresyOdbiornika(loc: Pick<Location, "protocol" | "host" | "search">): Adresy {
  const param = new URLSearchParams(loc.search).get("odbiornik");
  const bezpieczny = loc.protocol === "https:";
  const host = param && /^[\w.-]+(:\d+)?$/.test(param) ? param : loc.host;
  return {
    ws: `${bezpieczny ? "wss" : "ws"}://${host}/ui`,
    api: `${bezpieczny ? "https" : "http"}://${host}/api`,
  };
}
