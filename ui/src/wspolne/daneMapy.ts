/** Pliki mapy dołączone do paczki aplikacji — zero pobierania z internetu (offline). */
import osiedle from "../../../data/osiedle.geojson?raw";
import strefa from "../../../data/strefa.geojson?raw";
import trasa from "../../../data/trasa.geojson?raw";
import { parsujMape, type Mapa } from "./mapa";

export function wczytajMape(): Mapa {
  return parsujMape(JSON.parse(osiedle), JSON.parse(strefa), JSON.parse(trasa));
}
