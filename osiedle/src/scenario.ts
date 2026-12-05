import { aptKey, type OsiedleData } from './data';
import { SimMeter } from './meter';
import type { Segment } from './models';
import { hash32, mulberry32 } from './rng';
import { EMPTY_SHARE, ORIGIN_MS, ROLES, SENIOR_SILENT_FROM_MS, type Role } from './scenario-config';

/**
 * Tworzy liczniki z historią zużycia od ORIGIN_MS zgodnie z PLAN-PROJEKTU §5:
 * - poza strefą: OSOBA (albo PUSTE dla ok. 12% mieszkań),
 * - w strefie: OSOBA do nakazu ewakuacji, potem PUSTE,
 * - role szczególne z scenario-config.ts (pozostali w strefie, wyciek, senior w ciszy).
 */
export function buildMeters(data: OsiedleData): SimMeter[] {
  const evacMs = Math.min(...data.zones.map((z) => z.evacuationOrderedAtMs));
  return data.meters.map((def) => {
    const building = data.buildings.get(def.buildingId);
    if (!building) throw new Error(`nieznany budynek ${def.buildingId}`);
    const key = aptKey(def.buildingId, def.apartment);
    const role: Role | null = ROLES[key] ?? null;
    const empty = role === null && mulberry32(hash32('puste', def.meterId))() < EMPTY_SHARE;

    const segments: Segment[] = [{ start: ORIGIN_MS, model: empty ? 'PUSTE' : 'OSOBA' }];
    switch (role) {
      case 'POZOSTAL':
      case 'AKTYWNY':
        break;
      case 'WYCIEK':
        segments.push({ start: evacMs, model: 'WYCIEK' });
        break;
      case 'SENIOR_CISZA':
        segments.push({ start: SENIOR_SILENT_FROM_MS, model: 'PUSTE' });
        break;
      case 'EWAKUACJA_KLIK':
      case null:
        if (building.inZone && Number.isFinite(evacMs) && !empty) {
          segments.push({ start: evacMs, model: 'PUSTE' });
        }
        break;
    }
    return new SimMeter(def, building.center, building.inZone, segments, role);
  });
}
