import type { MopsEntry, TxWindow } from './types';

/**
 * Scenariusz demo z PLAN-PROJEKTU §5. Jedno źródło prawdy dla generatora danych i symulatora.
 * Czas symulacji jest w UTC i wyświetlany bez przeliczania stref.
 */

/** Od kiedy liczymy historię zużycia (2 doby przed demo). */
export const ORIGIN_MS = Date.UTC(2026, 11, 4, 0, 0);
/** Zegar po starcie i po resecie: 5 min przed pierwszym przejazdem, zatrzymany. */
export const START_MS = Date.UTC(2026, 11, 6, 7, 55);
export const EVACUATION_AT = '2026-12-06T06:00:00Z';
export const PASS_SCHEDULE = ['2026-12-06T08:00:00Z', '2026-12-06T10:00:00Z', '2026-12-06T12:00:00Z'];
/** Senior z listy MOPS przestaje zużywać wodę o 20:00 dnia poprzedniego (14 h ciszy o 10:00). */
export const SENIOR_SILENT_FROM_MS = Date.UTC(2026, 11, 5, 20, 0);
/** Udział mieszkań pustych od początku (wyjazd, pustostan). */
export const EMPTY_SHARE = 0.12;

export type Role =
  /** W strefie, ewakuowany o 06:00; prowadzący „odkręca wodę” z panelu. */
  | 'EWAKUACJA_KLIK'
  /** W strefie, mimo nakazu został w mieszkaniu. */
  | 'POZOSTAL'
  /** W strefie, ewakuowany, zostawił cieknącą spłuczkę (12 l/h). */
  | 'WYCIEK'
  /** Lista MOPS, brak zużycia od 20:00 dnia poprzedniego. */
  | 'SENIOR_CISZA'
  /** Lista MOPS, aktywny (nigdy nie pusty). */
  | 'AKTYWNY';

export const ROLES: Record<string, Role> = {
  'A/5': 'EWAKUACJA_KLIK',
  'B/22': 'POZOSTAL',
  'C/63': 'POZOSTAL',
  'B/17': 'WYCIEK',
  'E/12': 'SENIOR_CISZA',
  'D/3': 'AKTYWNY',
  'F/40': 'AKTYWNY',
};

export const MOPS: MopsEntry[] = [
  { buildingId: 'E', apartment: '12', category: 'SAMOTNY_SENIOR' },
  { buildingId: 'D', apartment: '3', category: 'SAMOTNY_SENIOR' },
  { buildingId: 'F', apartment: '40', category: 'NIEPELNOSPRAWNOSC' },
];

/** Wymuszone hasDailyHistory dla mieszkań kluczowych dla demo (reszta: co drugi licznik). */
export const DAILY_HISTORY_OVERRIDES: Record<string, boolean> = {
  'A/5': false, // pierwszy przejazd: CZEKA, drugi: AKTYWNOSC
  'B/22': true,
  'C/63': false,
  'B/17': true,
  'E/12': true, // CISZA widoczna już po pierwszym przejeździe
};

export const TX_WINDOW_ALWAYS: TxWindow = { days: '1-7', from: '00:00', to: '24:00' };
/** Liczniki nadające tylko w dni robocze 8–20: w niedzielę 6.12 dają BRAK_DANYCH. */
export const TX_WINDOW_OVERRIDES: Record<string, TxWindow> = {
  'F/7': { days: '1-5', from: '08:00', to: '20:00' },
  'F/58': { days: '1-5', from: '08:00', to: '20:00' },
};

/** Szybkie akcje panelu reżysera. */
export const QUICK_ACTIONS = [
  { id: 'a5-on', label: 'Odkręć wodę: blok A, m. 5', kind: 'model', apt: 'A/5', model: 'OSOBA' },
  { id: 'a5-off', label: 'Ewakuowano: blok A, m. 5 (zakręć)', kind: 'model', apt: 'A/5', model: 'PUSTE' },
  { id: 'd-off', label: 'Odetnij wodę: blok D', kind: 'water', buildingId: 'D', on: false },
  { id: 'd-on', label: 'Przywróć wodę: blok D', kind: 'water', buildingId: 'D', on: true },
] as const;

export type QuickAction = (typeof QUICK_ACTIONS)[number];
