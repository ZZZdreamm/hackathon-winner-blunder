/**
 * Sterowanie panelem reżysera z terminala (to samo co przyciski w przeglądarce).
 *
 *   npm run ctl -- state
 *   npm run ctl -- jump                 # przewiń do następnego przejazdu
 *   npm run ctl -- speed 60             # 0 = pauza
 *   npm run ctl -- action a5-on         # szybka akcja z scenario-config.ts
 *   npm run ctl -- water D off|on
 *   npm run ctl -- model 25120005 OSOBA
 *   npm run ctl -- reset
 *   CTL_URL=ws://192.168.1.10:8080/panel npm run ctl -- jump
 */
import { WebSocket } from 'ws';

const url = process.env.CTL_URL ?? 'ws://localhost:8080/panel';
const [cmd, a1, a2] = process.argv.slice(2);

function build(): object | 'state' {
  switch (cmd) {
    case 'state':
      return 'state';
    case 'jump':
      return { type: 'ctl', cmd: 'jump' };
    case 'reset':
      return { type: 'ctl', cmd: 'reset' };
    case 'speed':
      return { type: 'ctl', cmd: 'speed', speed: Number(a1) };
    case 'action':
      return { type: 'ctl', cmd: 'action', id: a1 };
    case 'water':
      return { type: 'ctl', cmd: 'water', buildingId: a1, on: a2 === 'on' };
    case 'model':
      return { type: 'ctl', cmd: 'setModel', meterIds: [a1], model: a2 };
    default:
      console.error('użycie: ctl state|jump|reset|speed N|action ID|water B on|off|model METER_ID MODEL');
      process.exit(2);
  }
}

const request = build();
let sent = false;
const ws = new WebSocket(url);
const timeout = setTimeout(() => {
  console.error(`brak odpowiedzi z ${url}`);
  process.exit(1);
}, 5000);

ws.on('error', (e) => {
  console.error(`błąd połączenia z ${url}: ${e.message}`);
  process.exit(1);
});
ws.on('message', (raw) => {
  const msg = JSON.parse(String(raw)) as Record<string, unknown>;
  if (request === 'state' && msg.type === 'state') {
    const { models, flowing, silent, ...rest } = msg;
    void models;
    void flowing;
    void silent;
    console.log(JSON.stringify(rest, null, 2));
    clearTimeout(timeout);
    ws.close();
  } else if (request !== 'state' && msg.type === 'init' && !sent) {
    sent = true; // reset wysyła init ponownie: polecenie idzie tylko raz
    ws.send(JSON.stringify(request));
  } else if (msg.type === 'ack') {
    console.log(`${msg.ok ? 'OK' : 'BŁĄD'}: ${String(msg.message)}`);
    clearTimeout(timeout);
    ws.close();
    process.exitCode = msg.ok ? 0 : 1;
  }
});
