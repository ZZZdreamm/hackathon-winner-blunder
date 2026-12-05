import type { DecodedTelegram } from './frame';

/** Pola odczytu z KONTRAKT §3, które wynikają z samej ramki (bez pozycji, przejazdu i RSSI). */
export interface ReadingFromFrame {
  meterId: string;
  meterTime: string | null;
  totalL: number | null;
  midnightL: number | null;
  midnightDate: string | null;
  flowLph: number | null;
  flags: string[];
  lowBattery: boolean;
  acc: number;
}

export function toReadingFields(d: DecodedTelegram): ReadingFromFrame {
  const hasDaily = d.dailyL !== null && d.dailyDate !== null;
  return {
    meterId: d.header.meterId,
    meterTime: d.meterTime ? d.meterTime.toISOString().replace('.000Z', 'Z') : null,
    totalL: d.totalL,
    midnightL: hasDaily ? d.dailyL : null,
    midnightDate: hasDaily ? d.dailyDate : null,
    flowLph: d.flowLph,
    flags: [...d.flagNames],
    lowBattery: d.lowBattery,
    acc: d.header.acc,
  };
}
