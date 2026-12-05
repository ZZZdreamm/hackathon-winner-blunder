// Panel reżysera (komputer A). Czysty JS bez budowania; łączy się z ws://<host>/panel.

const MODEL_OF_CODE = { O: 'OSOBA', P: 'PUSTE', W: 'WYCIEK', S: 'BEZ_WODY' };
const CODE_OF_MODEL = { OSOBA: 'O', PUSTE: 'P', WYCIEK: 'W', BEZ_WODY: 'S' };
const MODEL_LABEL = {
  OSOBA: 'Osoba: odkręć wodę',
  PUSTE: 'Puste / ewakuowane',
  WYCIEK: 'Wyciek 12 l/h',
  BEZ_WODY: 'Bez wody',
};
const DAYS = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb'];
const SVGNS = 'http://www.w3.org/2000/svg';

const $ = (sel) => document.querySelector(sel);

let ws = null;
let init = null;
let brush = 'OSOBA';
let proj = null;
/** Indeks licznika → { el, numEl, meter, className } */
let cells = [];
/** buildingId → { button, badge } */
let blockHeaders = new Map();

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

function svgEl(tag, attrs = {}, text) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

const pad2 = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;

let toastTimer = null;
function toast(message, isError = false) {
  const t = $('#toast');
  t.textContent = message;
  t.classList.toggle('err', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  else toast('Brak połączenia z serwerem osiedla', true);
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/panel`);
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'init') {
      init = msg;
      buildUI();
    } else if (msg.type === 'state' && init) {
      render(msg);
    } else if (msg.type === 'ack') {
      toast(msg.message, !msg.ok);
    }
  };
  ws.onclose = () => {
    $('#clock-date').textContent = 'rozłączono: ponawiam…';
    setTimeout(connect, 1500);
  };
}

// ---------- elementy stałe ----------

for (const b of document.querySelectorAll('[data-speed]')) {
  b.addEventListener('click', () => send({ type: 'ctl', cmd: 'speed', speed: Number(b.dataset.speed) }));
}
$('#jump').addEventListener('click', () => send({ type: 'ctl', cmd: 'jump' }));
$('#reset').addEventListener('click', () => {
  if (confirm('Zresetować scenariusz do stanu początkowego (07:55, pauza)?')) send({ type: 'ctl', cmd: 'reset' });
});

// ---------- budowa interfejsu po "init" ----------

function buildUI() {
  $('#range-label').textContent = `${init.config.rangeM} m`;
  buildActions();
  buildBrushes();
  buildBlocks();
  buildMap();
}

function buildActions() {
  const box = $('#actions');
  box.replaceChildren();
  for (const a of init.quickActions) {
    const b = el('button', {}, a.label);
    b.addEventListener('click', () => send({ type: 'ctl', cmd: 'action', id: a.id }));
    box.append(b);
  }
}

function buildBrushes() {
  const box = $('#brushes');
  box.replaceChildren();
  for (const model of init.models) {
    const b = el('button', { role: 'radio', 'data-model': model });
    b.append(el('span', { class: `sw m-${CODE_OF_MODEL[model]}` }), document.createTextNode(MODEL_LABEL[model] ?? model));
    b.addEventListener('click', () => {
      brush = model;
      updateBrushes();
    });
    box.append(b);
  }
  updateBrushes();
}

function updateBrushes() {
  for (const b of document.querySelectorAll('#brushes button')) {
    const on = b.dataset.model === brush;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
  }
}

function positionInFloor(meter, aptsPerFloor) {
  const m = /-P(\d+)$/.exec(meter.riserId);
  if (m) return Number(m[1]);
  return ((Number(meter.apartment) - 1) % aptsPerFloor) + 1;
}

function buildBlocks() {
  const box = $('#blocks');
  box.replaceChildren();
  cells = new Array(init.meters.length);
  blockHeaders = new Map();

  const index = new Map();
  init.meters.forEach((m, i) => {
    const b = init.buildings.find((x) => x.buildingId === m.buildingId);
    index.set(`${m.buildingId}|${m.staircase}|${m.floor}|${positionInFloor(m, b ? b.aptsPerFloor : 4)}`, i);
  });

  for (const b of init.buildings) {
    const block = el('div', { class: `block${b.inZone ? ' in-zone' : ''}` });
    const header = el('header');
    const title = el('div');
    title.append(el('strong', {}, b.label), document.createTextNode(' '));
    if (b.inZone) title.append(el('span', { class: 'badge' }, 'strefa ewakuacji'));
    const badge = el('span', { class: 'badge dry', hidden: '' }, 'bez wody');
    title.append(document.createTextNode(' '), badge);
    const waterBtn = el('button', {}, 'Odetnij wodę');
    waterBtn.addEventListener('click', () => {
      const off = waterBtn.dataset.off === '1';
      send({ type: 'ctl', cmd: 'water', buildingId: b.buildingId, on: off });
    });
    header.append(title, waterBtn);
    blockHeaders.set(b.buildingId, { button: waterBtn, badge });

    const cols = ['24px'];
    for (let st = 1; st <= b.staircases; st++) {
      if (st > 1) cols.push('6px');
      cols.push(`repeat(${b.aptsPerFloor}, minmax(0, 1fr))`);
    }
    const grid = el('div', { class: 'grid' });
    grid.style.gridTemplateColumns = cols.join(' ');

    for (let floor = b.floors - 1; floor >= 0; floor--) {
      grid.append(el('div', { class: 'floor-label', title: `piętro ${floor}` }, floor === 0 ? 'P' : String(floor)));
      for (let st = 1; st <= b.staircases; st++) {
        if (st > 1) grid.append(el('div', { class: 'gap' }));
        for (let p = 1; p <= b.aptsPerFloor; p++) {
          const i = index.get(`${b.buildingId}|${st}|${floor}|${p}`);
          if (i === undefined) {
            grid.append(el('div'));
            continue;
          }
          const m = init.meters[i];
          const cell = el('button', { class: 'cell' });
          const num = el('span', { class: 'num' }, m.apartment);
          cell.append(num);
          if (m.role) cell.append(el('span', { class: 'role', 'aria-hidden': 'true' }, '★'));
          cell.addEventListener('click', () =>
            send({ type: 'ctl', cmd: 'setModel', meterIds: [m.meterId], model: brush }),
          );
          cells[i] = { el: cell, meter: m, className: '', model: '' };
          grid.append(cell);
        }
      }
    }
    block.append(header, grid);
    box.append(block);
  }
}

// ---------- mapa ----------

function buildMap() {
  const geo = init.geo;
  const pts = [];
  for (const f of geo.osiedle.features) pts.push(...f.geometry.coordinates[0]);
  for (const f of geo.strefa.features) pts.push(...f.geometry.coordinates[0]);
  const route = geo.trasa.features[0];
  pts.push(...route.geometry.coordinates, route.properties.depot);

  const lons = pts.map((p) => p[0]);
  const lats = pts.map((p) => p[1]);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const cos = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const wU = (maxLon - minLon) * cos;
  const hU = maxLat - minLat;
  const padX = wU * 0.06;
  const padY = Math.max(hU * 0.08, padX);
  const s = 1000 / (wU + 2 * padX);
  const H = Math.round((hU + 2 * padY) * s);
  proj = {
    x: (lon) => ((lon - minLon) * cos + padX) * s,
    y: (lat) => (maxLat - lat + padY) * s,
    m: (meters) => (meters / 111320) * s,
  };
  const pt = (p) => `${proj.x(p[0]).toFixed(1)},${proj.y(p[1]).toFixed(1)}`;

  const map = $('#map');
  map.setAttribute('viewBox', `0 0 1000 ${H}`);
  map.replaceChildren();
  const base = svgEl('g', { id: 'base' });
  map.append(base);
  loadBasemap(base, pt);

  for (const f of geo.strefa.features) {
    map.append(svgEl('polygon', { class: 'zone', points: f.geometry.coordinates[0].map(pt).join(' ') }));
  }
  map.append(svgEl('polyline', { class: 'route', points: route.geometry.coordinates.map(pt).join(' ') }));
  const depot = route.properties.depot;
  map.append(svgEl('rect', { class: 'depot', x: proj.x(depot[0]) - 12, y: proj.y(depot[1]) - 12, width: 24, height: 24 }));
  map.append(svgEl('text', { class: 'depot-label', x: proj.x(depot[0]) + 18, y: proj.y(depot[1]) + 6 }, 'baza'));
  for (const f of geo.osiedle.features) {
    const b = init.buildings.find((x) => x.buildingId === f.properties.buildingId);
    map.append(
      svgEl('polygon', { class: `bld${b && b.inZone ? ' zone-in' : ''}`, points: f.geometry.coordinates[0].map(pt).join(' ') }),
    );
    if (b) {
      map.append(svgEl('text', { class: 'bld-label', x: proj.x(b.center.lon), y: proj.y(b.center.lat) - 26 }, b.buildingId));
    }
  }
  map.append(svgEl('g', { id: 'dyn' }));
}

/** Podkład z OpenStreetMap (data/warszawa-osm.geojson); bez niego mapa działa jak dotąd. */
let basemapCache = null;
async function loadBasemap(group, pt) {
  try {
    basemapCache ??= await (await fetch('/data/warszawa-osm.geojson')).json();
  } catch {
    return;
  }
  const order = ['water', 'park', 'building', 'road'];
  for (const kind of order) {
    for (const f of basemapCache.features) {
      if (f.properties.kind !== kind) continue;
      const g = f.geometry;
      if (kind === 'road') {
        const cls = f.properties.class || '';
        const w = cls.startsWith('primary') ? 7 : cls.startsWith('secondary') ? 6 : cls.startsWith('tertiary') ? 5 : cls === 'service' ? 1.5 : 3;
        group.append(svgEl('polyline', { class: `osm-road${cls === 'service' ? ' minor' : ''}`, 'stroke-width': w, points: g.coordinates.map(pt).join(' ') }));
      } else {
        const d = g.coordinates.map((ring) => `M${ring.map(pt).join('L')}Z`).join('');
        group.append(svgEl('path', { class: `osm-${kind}`, d }));
      }
    }
  }
  if (basemapCache.attribution) {
    $('#osm-attribution').textContent = basemapCache.attribution;
  }
}

function renderMap(state) {
  const dyn = $('#dyn');
  if (!dyn || !proj) return;
  dyn.replaceChildren();
  const receivers = state.receivers.filter((r) => r.role === 'receiver' && r.pos);
  if (receivers.length === 0 && state.vehicle) {
    const v = state.vehicle;
    dyn.append(svgEl('circle', { class: 'vehicle-ghost', cx: proj.x(v.lon), cy: proj.y(v.lat), r: 12 }));
    dyn.append(svgEl('text', { class: 'rx-label', x: proj.x(v.lon) + 16, y: proj.y(v.lat) - 14 }, 'wóz wg planu (brak odbiornika)'));
  }
  for (const r of receivers) {
    const cx = proj.x(r.pos.lon);
    const cy = proj.y(r.pos.lat);
    dyn.append(svgEl('circle', { class: 'rx-range', cx, cy, r: proj.m(init.config.rangeM) }));
    dyn.append(svgEl('circle', { class: 'rx', cx, cy, r: 11 }));
    dyn.append(svgEl('text', { class: 'rx-label', x: cx + 16, y: cy - 14 }, r.rxId ?? 'odbiornik'));
  }
}

// ---------- odświeżanie stanu ----------

function render(state) {
  const now = new Date(state.clock.simTime);
  const speed = state.clock.speed;
  $('#clock').textContent = `${hhmm(now)}:${pad2(now.getUTCSeconds())}`;
  $('#clock-date').textContent =
    `${DAYS[now.getUTCDay()]} ${pad2(now.getUTCDate())}.${pad2(now.getUTCMonth() + 1)}.${now.getUTCFullYear()} · ` +
    (speed === 0 ? 'PAUZA' : `prędkość ×${speed}`);
  for (const b of document.querySelectorAll('[data-speed]')) {
    b.classList.toggle('active', Number(b.dataset.speed) === speed);
  }

  const cur = state.pass.current;
  if (cur) {
    $('#pass-text').textContent =
      `PRZEJAZD ${cur.passId} W TOKU · ${Math.round(cur.progress * 100)}% · koniec ok. ${hhmm(new Date(cur.endsAt))}`;
    $('#pass-bar').style.width = `${Math.min(100, cur.progress * 100).toFixed(1)}%`;
  } else {
    const next = new Date(state.pass.next.startsAt);
    const mins = Math.max(0, Math.round((next - now) / 60000));
    $('#pass-text').textContent =
      `Wóz w bazie · następny przejazd nr ${state.pass.next.passId} o ${hhmm(next)} ` +
      `(za ${Math.floor(mins / 60)} h ${pad2(mins % 60)} min czasu symulacji)`;
    $('#pass-bar').style.width = '0%';
  }

  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (!c) continue;
    const code = state.models[i] ?? 'P';
    const m = c.meter;
    const cls =
      `cell m-${code}` +
      (state.flowing[i] === '1' ? ' flow' : '') +
      (state.silent[i] === '1' ? ' silent' : '') +
      (m.mops ? ' mops' : '');
    if (cls !== c.className) {
      c.el.className = cls;
      c.className = cls;
    }
    const model = MODEL_OF_CODE[code] ?? code;
    if (model !== c.model) {
      c.model = model;
      c.el.title =
        `${m.buildingId} m. ${m.apartment} · licznik ${m.meterId} · piętro ${m.floor} · ${model}` +
        (m.hasDailyHistory ? ' · historia dobowa' : '') +
        (m.mops ? ` · MOPS: ${m.mops}` : '') +
        (m.role ? ` · rola: ${m.role}` : '');
    }
  }

  for (const [id, h] of blockHeaders) {
    const off = state.waterOff.includes(id);
    h.button.dataset.off = off ? '1' : '0';
    h.button.textContent = off ? 'Przywróć wodę' : 'Odetnij wodę';
    h.badge.hidden = !off;
  }

  const body = $('#rx-body');
  body.replaceChildren();
  const rxs = state.receivers.filter((r) => r.role);
  if (rxs.length === 0) {
    const tr = el('tr');
    tr.append(el('td', { colspan: 6 }, 'brak połączonych odbiorników'));
    body.append(tr);
  }
  for (const r of rxs) {
    const tr = el('tr');
    tr.append(
      el('td', {}, `${r.rxId ?? '?'}${r.role === 'bridge' ? ' (most radiowy)' : ''}`),
      el('td', {}, String(r.stats.delivered)),
      el('td', {}, String(r.stats.outOfRange)),
      el('td', {}, String(r.stats.lostSignal)),
      el('td', {}, String(r.stats.lostCollision)),
      el('td', {}, r.role === 'bridge' ? `wstrzyknięto ${r.stats.injected}` : `${r.load} ramek/s`),
    );
    body.append(tr);
  }
  $('#tx-total').textContent = String(state.tx.total);
  renderMap(state);
}

connect();
