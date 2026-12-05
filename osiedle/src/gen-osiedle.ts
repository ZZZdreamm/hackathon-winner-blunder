/**
 * A2: generator danych osiedla (KONTRAKT §4).
 *
 *   npm run gen:osiedle                 # meters.json + mops.json; GeoJSON tylko jeśli ich brak
 *   npm run gen:osiedle -- --force-geo  # nadpisuje też osiedle/strefa/trasa.geojson
 *
 * Pliki GeoJSON należą do osoby C (C1). Generator tworzy je tylko jako punkt startowy.
 * meters.json zawsze powstaje z budynków w osiedle.geojson, więc po podmianie mapy wystarczy
 * uruchomić generator ponownie.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_DATA_DIR, aptKey } from './data';
import { offsetToLatLon, type LatLon, type Position } from './geo';
import {
  DAILY_HISTORY_OVERRIDES,
  EVACUATION_AT,
  MOPS,
  PASS_SCHEDULE,
  ROLES,
  TX_WINDOW_ALWAYS,
  TX_WINDOW_OVERRIDES,
} from './scenario-config';
import type { BuildingsGeo, MeterDef, MetersDb, RouteGeo, ZoneGeo } from './types';

const CENTER: LatLon = { lat: 52.22, lon: 21.01 };
const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
const pos = (x: number, y: number): Position => {
  const p = offsetToLatLon(CENTER, x, y);
  return [round6(p.lon), round6(p.lat)];
};
const rect = (cx: number, cy: number, w: number, h: number): Position[] => [
  pos(cx - w / 2, cy - h / 2),
  pos(cx + w / 2, cy - h / 2),
  pos(cx + w / 2, cy + h / 2),
  pos(cx - w / 2, cy + h / 2),
  pos(cx - w / 2, cy - h / 2),
];

/**
 * Układ: 2 rzędy po 3 bloki, odstępy 260 m (wsch.-zach.) i 320 m (płn.-płd.), żeby przy zasięgu
 * 300 m budynki „zapalały się” stopniowo w trakcie przejazdu. Strefa zalewowa: rząd północny.
 */
const BLOCKS: Array<{ id: string; x: number; y: number }> = [
  { id: 'A', x: -260, y: 160 },
  { id: 'B', x: 0, y: 160 },
  { id: 'C', x: 260, y: 160 },
  { id: 'D', x: -260, y: -160 },
  { id: 'E', x: 0, y: -160 },
  { id: 'F', x: 260, y: -160 },
];

function defaultOsiedle(): BuildingsGeo {
  return {
    type: 'FeatureCollection',
    features: BLOCKS.map((b) => ({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [rect(b.x, b.y, 64, 14)] },
      properties: { buildingId: b.id, label: `Blok ${b.id}`, staircases: 2, floors: 10, aptsPerFloor: 4 },
    })),
  };
}

function defaultStrefa(): ZoneGeo {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [rect(0, 195, 760, 270)] },
        properties: {
          zoneId: 'Z1',
          name: 'Strefa ewakuacji – zalew',
          evacuationOrderedAt: EVACUATION_AT,
        },
      },
    ],
  };
}

function defaultTrasa(): RouteGeo {
  // Pętla wokół osiedla, start w narożniku płd.-zach., kierunek zgodny z ruchem wskazówek zegara.
  const loop: Position[] = [pos(-340, -230), pos(-340, 230), pos(340, 230), pos(340, -230), pos(-340, -230)];
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: loop },
        properties: {
          name: 'Pętla patrolu – osiedle',
          speedKmh: 30,
          depot: pos(-900, -230),
          schedule: PASS_SCHEDULE,
          repeatEveryMin: 120,
        },
      },
    ],
  };
}

/** Deterministyczny klucz DEMO: SHA-256 z numeru licznika (nigdy w prawdziwym wdrożeniu). */
function demoKey(meterId: string): string {
  return createHash('sha256').update(`hb-demo-key-${meterId}`).digest('hex').slice(0, 32).toUpperCase();
}

function buildMeters(osiedle: BuildingsGeo): MeterDef[] {
  const meters: MeterDef[] = [];
  let seq = 0;
  for (const f of osiedle.features) {
    const b = f.properties;
    for (let st = 1; st <= b.staircases; st++) {
      for (let floor = 0; floor < b.floors; floor++) {
        for (let p = 1; p <= b.aptsPerFloor; p++) {
          seq++;
          const apartment = String((st - 1) * b.floors * b.aptsPerFloor + floor * b.aptsPerFloor + p);
          const key = aptKey(b.buildingId, apartment);
          const meterId = `2512${String(seq).padStart(4, '0')}`;
          meters.push({
            meterId,
            medium: 'woda_zimna',
            manufacturer: 'APA',
            deviceType: 7,
            aesKey: demoKey(meterId),
            buildingId: b.buildingId,
            staircase: st,
            floor,
            apartment,
            riserId: `${b.buildingId}-${st}-P${p}`,
            hasDailyHistory: DAILY_HISTORY_OVERRIDES[key] ?? seq % 2 === 1,
            txIntervalS: 16,
            txWindow: TX_WINDOW_OVERRIDES[key] ?? TX_WINDOW_ALWAYS,
          });
        }
      }
    }
  }
  if (seq > 9999) throw new Error('za dużo liczników dla schematu numeracji 2512NNNN');
  return meters;
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function main(): void {
  const dir = process.env.DATA_DIR ?? DEFAULT_DATA_DIR;
  const forceGeo = process.argv.includes('--force-geo');
  mkdirSync(dir, { recursive: true });

  const geoFiles: Array<[string, () => unknown]> = [
    ['osiedle.geojson', defaultOsiedle],
    ['strefa.geojson', defaultStrefa],
    ['trasa.geojson', defaultTrasa],
  ];
  for (const [file, make] of geoFiles) {
    const path = join(dir, file);
    if (forceGeo || !existsSync(path)) {
      writeJson(path, make());
      console.log(`zapisano ${path}`);
    } else {
      console.log(`pozostawiono istniejący ${path} (użyj --force-geo, aby nadpisać)`);
    }
  }

  const osiedle = JSON.parse(readFileSync(join(dir, 'osiedle.geojson'), 'utf8')) as BuildingsGeo;
  const meters = buildMeters(osiedle);
  const db: MetersDb = { version: 1, meters };
  writeJson(join(dir, 'meters.json'), db);
  writeJson(join(dir, 'mops.json'), MOPS);

  const keys = new Set(meters.map((m) => aptKey(m.buildingId, m.apartment)));
  const missing = [...Object.keys(ROLES), ...MOPS.map((m) => aptKey(m.buildingId, m.apartment))].filter(
    (k) => !keys.has(k),
  );
  console.log(`zapisano ${join(dir, 'meters.json')}: ${meters.length} liczników`);
  console.log(`zapisano ${join(dir, 'mops.json')}: ${MOPS.length} wpisy`);
  if (missing.length > 0) {
    console.warn(`UWAGA: scenariusz odwołuje się do mieszkań, których nie ma na mapie: ${missing.join(', ')}`);
  }
}

main();
