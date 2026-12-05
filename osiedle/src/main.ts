/**
 * Komputer A: „OSIEDLE”.
 *
 *   npm run osiedle                     # port 8080, zegar zatrzymany na 07:55
 *   npm run osiedle -- --autostart      # zegar od razu ×60
 *   PORT=9000 npm run osiedle
 *
 * Panel reżysera: http://<A>:8080/   Eter dla odbiorników: ws://<A>:8080/air
 */
import { networkInterfaces } from 'node:os';
import { startServer } from './server';

function envNumber(name: string): number | undefined {
  const v = process.env[name];
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`zmienna ${name} musi być liczbą, jest "${v}"`);
  return n;
}

function defined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

const server = await startServer(
  defined({
    port: envNumber('PORT') ?? 8080,
    host: process.env.HOST ?? '0.0.0.0',
    dataDir: process.env.DATA_DIR,
    passRealS: envNumber('PASS_REAL_S'),
    passSpeed: envNumber('PASS_SPEED'),
    afterPassSpeed: envNumber('AFTER_PASS_SPEED'),
    txMinMs: envNumber('TX_MIN_MS'),
    txMaxMs: envNumber('TX_MAX_MS'),
    rangeM: envNumber('RANGE_M'),
    startSpeed: process.argv.includes('--autostart') ? 60 : undefined,
  }),
);

const addrs = Object.values(networkInterfaces())
  .flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal)
  .map((a) => a?.address);

console.log('HeartBeat Waterdown · OSIEDLE (komputer A)');
console.log(`  liczników: ${server.world.meters.length}, budynków: ${server.world.data.buildings.size}`);
console.log(
  `  przejazd: ${Math.round(server.world.data.route.pathLengthM)} m, zegar ×${server.world.passSpeed} → ok. ${(server.world.data.route.passDurationMs / server.world.passSpeed / 1000).toFixed(1)} s`,
);
console.log(`  panel reżysera: http://localhost:${server.port}/`);
for (const a of addrs) console.log(`  eter w sieci LAN: ws://${a}:${server.port}/air  (panel: http://${a}:${server.port}/)`);
console.log('  Ctrl+C kończy.');

const stop = (): void => {
  void server.close().then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
