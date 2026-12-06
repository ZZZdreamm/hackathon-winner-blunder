import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addCrcFormatA, bytesToHex, decodeTelegram, FLAG } from '@hb/wmbus';
import { collisionFreeProbability, Eter, newClient, signalProbability } from '../src/air';
import { parseBridgeLine } from '../src/bridge-parse';
import { aptKey, loadData } from '../src/data';
import { distanceM } from '../src/geo';
import { inTxWindow, SimMeter } from '../src/meter';
import { LEAK_LPH } from '../src/models';
import { buildMeters } from '../src/scenario';
import { ORIGIN_MS } from '../src/scenario-config';
import { DEFAULT_WORLD_OPTIONS, World } from '../src/world';

const data = loadData();
const T = (hhmm: string, day = 6): number => Date.parse(`2026-12-0${day}T${hhmm}:00Z`);

function meterAt(meters: SimMeter[], apt: string): SimMeter {
  const m = meters.find((x) => aptKey(x.def.buildingId, x.def.apartment) === apt);
  assert.ok(m, `brak mieszkania ${apt}`);
  return m;
}

const delta = (m: SimMeter, a: number, b: number): number => m.truthAt(b).totalL - m.truthAt(a).totalL;

describe('dane osiedla (A2)', () => {
  it('480 liczników, 6 budynków, strefa obejmuje dokładnie A, B, C', () => {
    assert.equal(data.meters.length, 480);
    assert.equal(data.buildings.size, 6);
    const inZone = [...data.buildings.values()].filter((b) => b.inZone).map((b) => b.buildingId);
    assert.deepEqual(inZone, ['A', 'B', 'C']);
    const withHistory = data.meters.filter((m) => m.hasDailyHistory).length;
    assert.ok(withHistory >= 230 && withHistory <= 250, `z historią dobową: ${withHistory}`); // ok. połowa
  });

  it('trasa: czas przejazdu = długość / prędkość, każdy blok w zasięgu trasy, baza poza zasięgiem', () => {
    const r = data.route;
    assert.ok(r.lengthM > 500 && r.lengthM < 5000, `długość ${r.lengthM}`);
    assert.equal(r.passDurationMs, Math.round((r.pathLengthM / (r.speedKmh / 3.6)) * 1000));
    assert.ok(r.pathLengthM > r.lengthM, 'ścieżka przejazdu obejmuje dojazd z bazy i powrót');
    assert.ok(r.passDurationMs > 120_000, 'przejazd krótszy niż 2 min psuje harmonogram testów');
    for (const b of data.buildings.values()) {
      assert.ok(distanceM(r.depot, b.center) > 350, `baza w promieniu przejazdu odbiornika (350 m) od bloku ${b.buildingId}`);
      const nearest = Math.min(...r.points.map((p) => distanceM(p, b.center)));
      assert.ok(nearest < 250, `blok ${b.buildingId} ${Math.round(nearest)} m od trasy`);
    }
  });

  it('harmonogram: 08:00, 10:00, 12:00, potem co 2 h; pozycja w bazie między przejazdami', () => {
    const r = data.route;
    assert.equal(r.passAt(T('08:02'))?.passId, 1);
    assert.equal(r.passAt(T('09:00')), null);
    assert.equal(r.passAt(T('10:01'))?.passId, 2);
    assert.equal(r.nextPass(T('12:30')).passId, 4);
    assert.equal(r.nextPass(T('12:30')).startMs, T('14:00'));
    const idle = r.positionAt(T('09:00'));
    assert.equal(idle.inPass, false);
    assert.equal(idle.lat, r.depot.lat);
    const start = r.positionAt(T('08:00'));
    assert.ok(distanceM(start, r.depot) < 1, 'przejazd zaczyna się w bazie (jak GPS odbiornika)');
    const half = r.positionAt(T('08:00') + r.passDurationMs / 2);
    // Na pętli = na którymś jej odcinku (a–half–b to prawie prosta a–b).
    const onLoop = r.points.slice(1).some((b, i) => {
      const a = r.points[i]!;
      return distanceM(a, half) + distanceM(half, b) - distanceM(a, b) < 1;
    });
    assert.ok(onLoop, 'w połowie przejazdu wóz jest na pętli');
  });
});

describe('modele zużycia i licznik (A3)', () => {
  const meters = buildMeters(data);

  it('deterministyczne: dwa niezależne zestawy liczników dają identyczne stany', () => {
    const again = buildMeters(data);
    for (const i of [0, 77, 250, 479]) {
      assert.deepEqual(meters[i]!.truthAt(T('10:17')), again[i]!.truthAt(T('10:17')));
    }
  });

  it('stan licznika nigdy nie maleje', () => {
    const m = meters[10]!;
    let last = -1;
    for (let t = ORIGIN_MS; t < T('12:00'); t += 7 * 60_000) {
      const v = m.truthAt(t).totalL;
      assert.ok(v >= last);
      last = v;
    }
  });

  it('osoba zużywa wodę w każdej godzinie dnia', () => {
    const m = meterAt(meters, 'D/3');
    for (let h = 6; h < 22; h++) {
      const a = T(`${String(h).padStart(2, '0')}:00`, 5);
      assert.ok(delta(m, a, a + 3_600_000) >= 2, `godzina ${h}`);
    }
  });

  it('scenariusz §5: przejazd 1 → 2 bez akcji panelu', () => {
    const p1 = T('08:00');
    const p2 = T('10:00');
    const zoneActive = meters
      .filter((m) => m.inZone && m.role !== 'WYCIEK' && delta(m, p1, p2) > 0)
      .map((m) => aptKey(m.def.buildingId, m.def.apartment))
      .sort();
    assert.deepEqual(zoneActive, ['B/22', 'C/63']);
    assert.equal(delta(meterAt(meters, 'B/17'), p1, p2), 2 * LEAK_LPH);
    assert.ok(meterAt(meters, 'B/17').truthAt(p1).flags & FLAG.WYCIEK);
    assert.ok(delta(meterAt(meters, 'F/40'), p1, p2) >= 3);
  });

  it('„odkręć wodę” w A m.5 daje co najmniej 25 l przyrostu', () => {
    const fresh = buildMeters(data);
    const a5 = meterAt(fresh, 'A/5');
    assert.equal(delta(a5, T('08:00'), T('10:00')), 0);
    a5.setModel(T('08:30'), 'OSOBA', 25);
    assert.ok(delta(a5, T('08:00'), T('10:00')) >= 25);
    assert.ok(a5.flowAt(T('08:31')) > 0);
  });

  it('wyciek: flaga dopiero po 60 min; brak wody: flaga SUCHO i zero zużycia', () => {
    const m = buildMeters(data)[0]!;
    m.setModel(T('09:00'), 'WYCIEK');
    assert.equal(m.flagsAt(T('09:30')), 0);
    assert.equal(m.flagsAt(T('10:00')), FLAG.WYCIEK);
    m.setModel(T('10:00'), 'BEZ_WODY');
    assert.equal(m.flagsAt(T('10:05')), FLAG.SUCHO);
    assert.equal(delta(m, T('10:00'), T('11:00')), 0);
  });

  it('ramka licznika dekoduje się do prawdy symulacji', () => {
    const m = meterAt(meters, 'B/22');
    const t = T('10:03');
    const d = decodeTelegram(m.nextFrame(t), m.key);
    const truth = m.truthAt(t);
    assert.equal(d.header.meterId, m.meterId);
    assert.equal(d.totalL, truth.totalL);
    assert.equal(d.dailyL, truth.midnightL);
    assert.equal(d.dailyDate, '2026-12-06');
    assert.equal(d.meterTime?.toISOString(), '2026-12-06T10:03:00.000Z');
  });

  it('okno nadawania: F m.7 milczy w niedzielę, nadaje w poniedziałek 8–20', () => {
    const f7 = meterAt(meters, 'F/7');
    assert.equal(f7.isTransmitting(T('10:00')), false); // niedziela 6.12
    assert.equal(inTxWindow(f7.def.txWindow, Date.parse('2026-12-07T08:00:00Z')), true);
    assert.equal(inTxWindow(f7.def.txWindow, Date.parse('2026-12-07T20:00:00Z')), false);
    assert.equal(meterAt(meters, 'F/8').isTransmitting(T('10:00')), true);
  });
});

describe('eter (A4)', () => {
  it('model propagacji', () => {
    assert.equal(signalProbability(0, 150), 0.95);
    assert.ok(Math.abs(signalProbability(150, 150) - 0.35) < 1e-9);
    assert.equal(signalProbability(151, 150), 0);
    assert.equal(collisionFreeProbability(0, 8), 1);
    assert.ok(Math.abs(collisionFreeProbability(30, 8) - Math.exp(-0.48)) < 1e-12);
  });

  function setup(rngValue: number): { eter: Eter; meters: SimMeter[]; sent: object[]; rx: ReturnType<typeof newClient> } {
    const meters = buildMeters(data);
    const eter = new Eter({ rangeM: 300, airtimeMs: 8, rng: () => rngValue, meters: () => meters, simNow: () => T('08:00') });
    const sent: object[] = [];
    const rx = newClient((m) => sent.push(m));
    eter.attach(rx);
    return { eter, meters, sent, rx };
  }

  it('odbiornik pod blokiem A dostaje ramki z A, nie z F; ACC rośnie zawsze', () => {
    const { eter, meters, sent, rx } = setup(0);
    assert.equal(eter.handleMessage(rx, JSON.stringify({ type: 'hello', role: 'receiver', rxId: 'WOZ-1' })), null);
    const a = data.buildings.get('A')!.center;
    assert.equal(eter.handleMessage(rx, JSON.stringify({ type: 'pos', lat: a.lat, lon: a.lon })), null);
    const a1 = meterAt(meters, 'A/1');
    const f1 = meterAt(meters, 'F/1');
    const accF = f1.acc;
    assert.equal(eter.transmit(a1, T('08:00')), 1);
    assert.equal(eter.transmit(f1, T('08:00')), 0);
    assert.equal(f1.acc, (accF + 1) & 0xff);
    assert.equal(sent.length, 1);
    const frame = sent[0] as { type: string; hex: string; rssi: number; simTime: string };
    assert.equal(frame.type, 'frame');
    assert.equal(frame.simTime, '2026-12-06T08:00:00Z');
    assert.equal(decodeTelegram(frame.hex, a1.key).header.meterId, a1.meterId);
    assert.equal(rx.stats.outOfRange, 1);
  });

  it('pech (rng ≈ 1): ramka ginie, licznik strat rośnie', () => {
    const { eter, meters, sent, rx } = setup(0.999);
    const a = data.buildings.get('A')!.center;
    eter.handleMessage(rx, JSON.stringify({ type: 'pos', lat: a.lat, lon: a.lon }));
    eter.transmit(meterAt(meters, 'A/1'), T('08:00'));
    assert.equal(sent.length, 0);
    assert.equal(rx.stats.lostSignal, 1);
  });

  it('walidacja wiadomości i wstrzykiwanie ramek z mostu', () => {
    const { eter, meters, sent, rx } = setup(0);
    assert.match(eter.handleMessage(rx, 'nie-json') ?? '', /JSON/);
    assert.match(eter.handleMessage(rx, JSON.stringify({ type: 'pos', lat: 'x' })) ?? '', /lat/);
    const bridge = newClient(() => undefined);
    eter.attach(bridge);
    const hex = bytesToHex(meterAt(meters, 'C/1').nextFrame(T('08:00')));
    assert.match(eter.handleMessage(bridge, JSON.stringify({ type: 'inject', hex })) ?? '', /bridge/);
    eter.handleMessage(bridge, JSON.stringify({ type: 'hello', role: 'bridge' }));
    eter.handleMessage(rx, JSON.stringify({ type: 'hello', role: 'receiver' }));
    const withCrc = bytesToHex(addCrcFormatA(Buffer.from(hex, 'hex')));
    sent.length = 0;
    assert.equal(eter.handleMessage(bridge, JSON.stringify({ type: 'inject', hex: withCrc, rssi: -71 })), null);
    assert.deepEqual(sent[0], { type: 'frame', simTime: '2026-12-06T08:00:00Z', rssi: -71, mode: 'T1', hex, source: 'radio' });
  });
});

describe('świat: zegar, przejazdy, akcje (A4/A5)', () => {
  function fakeWorld(): { world: World; advance: (ms: number) => void } {
    let real = 1_000_000;
    const world = new World({ ...DEFAULT_WORLD_OPTIONS, data, realNow: () => real, rng: () => 0.5 });
    return { world, advance: (ms) => (real += ms) };
  }

  it('prędkość przejazdu wynika z trasy: jeden przejazd trwa 10 s czasu rzeczywistego', () => {
    const { world } = fakeWorld();
    const realS = data.route.passDurationMs / world.passSpeed / 1000;
    assert.ok(Math.abs(realS - 10) < 0.2, `przejazd trwa ${realS.toFixed(2)} s`);
  });

  it('licznik nadaje co swoje 16 s czasu symulacji (z limitami czasu rzeczywistego)', () => {
    let real = 1_000_000;
    const world = new World({ ...DEFAULT_WORLD_OPTIONS, data, realNow: () => real, rng: () => 0.5 });
    world.setSpeed(world.passSpeed);
    const before = world.txTotal;
    const stepMs = 50;
    for (let t = 0; t < 10_000; t += stepMs) {
      real += stepMs;
      world.tick();
    }
    // 10 s przejazdu ≈ passDuration czasu symulacji → ok. 785 s / 16 s ≈ 49 ramek na licznik
    const perMeter = (world.txTotal - before) / 478; // 2 liczniki nie nadają w niedzielę
    const expected = data.route.passDurationMs / 1000 / 16;
    assert.ok(Math.abs(perMeter - expected) / expected < 0.25, `ramek na licznik: ${perMeter.toFixed(1)}, oczekiwano ok. ${expected.toFixed(1)}`);
  });

  it('szybki zegar wjeżdżający w przejazd cofa się do startu i zwalnia do prędkości przejazdu, po przejeździe ×60', () => {
    const { world, advance } = fakeWorld();
    assert.equal(world.clock.now(), T('07:55'));
    world.setSpeed(600);
    advance(1000); // +600 s symulacji → 08:05
    world.tick();
    assert.equal(world.clock.now(), T('08:00'));
    assert.equal(world.clock.speed, world.passSpeed);
    advance(3_000); // w trakcie przejazdu zegar zostaje na prędkości przejazdu
    world.tick();
    assert.equal(world.clock.speed, world.passSpeed);
    advance(Math.ceil(data.route.passDurationMs / world.passSpeed)); // dojazd + pętla + powrót do bazy
    world.tick();
    assert.equal(world.clock.speed, 60);
  });

  it('w trakcie przejazdu zegar nie przyspieszy powyżej prędkości przejazdu (kliknięcie ani inna zmiana)', () => {
    const { world, advance } = fakeWorld();
    world.jumpToNextPass();
    advance(2_000); // 07:59:40 + ok. 74 s → przejazd trwa
    world.tick();
    assert.ok(world.passInfo().current, 'przejazd powinien trwać');
    assert.equal(world.setSpeed(600), world.passSpeed);
    assert.equal(world.clock.speed, world.passSpeed);
    assert.equal(world.setSpeed(0), 0, 'pauza w trakcie przejazdu jest dozwolona');
    world.clock.setSpeed(600); // zmiana z pominięciem setSpeed
    advance(10);
    world.tick();
    assert.equal(world.clock.speed, world.passSpeed);
  });

  it('„następny przejazd” ustawia 20 s przed startem i prędkość przejazdu', () => {
    const { world } = fakeWorld();
    assert.equal(world.jumpToNextPass(), 1);
    assert.equal(world.clock.now(), T('08:00') - 20_000);
    assert.equal(world.clock.speed, world.passSpeed);
    world.clock.jumpTo(T('08:30'));
    assert.equal(world.jumpToNextPass(), 2);
  });

  it('pauza: liczniki milkną', () => {
    const { world, advance } = fakeWorld();
    advance(10_000);
    world.tick();
    assert.equal(world.txTotal, 0);
    world.setSpeed(1);
    advance(5_000);
    world.tick();
    assert.ok(world.txTotal > 400);
  });

  it('odcięcie wody w D i przywrócenie poprzednich modeli; pędzel „osoba” w A m.5', () => {
    const { world } = fakeWorld();
    const before = world.meters.filter((m) => m.def.buildingId === 'D').map((m) => m.modelAt(world.clock.now()));
    assert.equal(world.setBuildingWater('D', false), 80);
    world.clock.jumpTo(T('08:30'));
    assert.ok(world.meters.filter((m) => m.def.buildingId === 'D').every((m) => m.modelAt(T('08:30')) === 'BEZ_WODY'));
    world.setBuildingWater('D', true);
    const after = world.meters.filter((m) => m.def.buildingId === 'D').map((m) => m.modelAt(T('08:30')));
    assert.deepEqual(after, before);
    assert.equal(world.setModel([world.byApt.get('A/5')!.meterId], 'OSOBA'), 1);
    assert.equal(world.byApt.get('A/5')!.modelAt(T('08:31')), 'OSOBA');
    assert.throws(() => world.setModel(['25120005'], 'XYZ' as never), /nieznany model/);
  });

  it('reset przywraca 07:55, pauzę i modele startowe', () => {
    const { world } = fakeWorld();
    world.setModel([world.byApt.get('A/5')!.meterId], 'OSOBA');
    world.setBuildingWater('D', false);
    world.reset();
    assert.equal(world.clock.now(), T('07:55'));
    assert.equal(world.clock.speed, 0);
    assert.equal(world.waterOff.size, 0);
    assert.equal(world.byApt.get('A/5')!.modelAt(T('08:31')), 'PUSTE');
  });
});

describe('most radiowy (A6)', () => {
  const hex = '3E4401064200122501077A1C0030055174DEE23D7C990841EC2AFFA4C1DD241D425BF571FDD6803AA84C14EC02F4B87203899C8D69547F77F9F4D5600F223D';

  it('wmbusmeters --logtelegrams (z separatorem _)', () => {
    const r = parseBridgeLine(`(wmbus) telegram=|${hex.slice(0, 30)}_${hex.slice(30)}|+12`);
    assert.deepEqual(r, { kind: 'telegram', hex, rssi: null });
  });

  it('rtl_wmbus z CRC formatu A', () => {
    const withCrc = bytesToHex(addCrcFormatA(Buffer.from(hex, 'hex')));
    const r = parseBridgeLine(`T1;1;1;2026-12-06 08:00:00.000;97;148;25120042;0x${withCrc}`);
    assert.deepEqual(r, { kind: 'telegram', hex, rssi: null });
  });

  it('JSON wmbusmeters → Reading (KONTRAKT §3)', () => {
    const r = parseBridgeLine(
      '{"media":"water","meter":"multical21","id":"25120042","total_m3":123.456,"target_m3":123.391,' +
        '"current_status":"LEAK","timestamp":"2026-12-06T08:03:12Z"}',
    );
    assert.ok(r && r.kind === 'reading');
    assert.equal(r.reading.totalL, 123456);
    assert.equal(r.reading.midnightL, 123391);
    assert.deepEqual(r.reading.flags, ['WYCIEK']);
    assert.equal(r.reading.rxTime, '2026-12-06T08:03:12Z');
    assert.equal(r.reading.source, 'wmbusmeters');
    assert.equal(r.reading.acc, null);
  });

  it('śmieci są pomijane, zły telegram daje błąd', () => {
    assert.equal(parseBridgeLine('Started config rtlwmbus listening on t1'), null);
    assert.equal(parseBridgeLine(''), null);
    assert.equal(parseBridgeLine('telegram=|3E44|')?.kind, 'error');
  });
});
