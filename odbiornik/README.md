# Odbiornik (osoba B): wóz + sztab

Node 20+ / TypeScript, uruchamiany przez `tsx` (bez kroku budowania).

```bash
cd odbiornik
npm install
npm run check                 # typy + 43 testy (w tym cały scenariusz z PLAN §5)

npm start                     # dane z ../data, eter ws://localhost:8080/air, API :3000
npm start -- --eter ws://192.168.1.10:8080/air
npm start -- --stdin --eter none --gps none < wmbusmeters.log   # tor sprzętowy (A6)
```

Bez komputera A i plików z `data/` (A2, C1): `npm run mock-eter` w jednym terminalu i
`npm run start:fixtures` w drugim. Makieta danych leży w `test/fixtures/data` (`npm run gen-fixtures`).
Makieta eteru przyjmuje komendy: `curl -X POST localhost:8080/ctl -d '{"speed":600}'`,
`-d '{"jumpTo":"2026-12-06T09:59:00Z"}'`, `-d '{"model":{"buildingId":"A","apartment":"5","model":"OSOBA_AKTYWNA"}}'`.

Zmienne: `CRISIS_PIN` (1234), `SILENCE_HOURS` (6), `PASS_SCHEDULE` (domyślnie brak: harmonogram jak w osiedlu z `data/trasa.geojson`, czyli `schedule` i potem co `repeatEveryMin` bez końca; zmienna, np. "08:00,10:00", tylko nadpisuje go stałymi godzinami),
`PASS_RADIUS_M` (350), `GPS_MAX_SPEEDUP` (100; musi być ≥ prędkości zegara w przejeździe, ok. ×78,5).

## Co jest zrobione

| Zadanie | Gdzie |
|---|---|
| B1 ingest: eter (`ws`) i stdin (JSON wmbusmeters, `telegram=\|HEX\|`, sam hex) → jeden `Reading` | `src/eter.ts`, `src/ingest.ts`, `Receiver.ingestLine` |
| B2 dekoder wM-Bus (AES-CBC tryb 5, DIF/VIF), duplikaty (`meterId`+`acc` w przejeździe), dziennik NDJSON z fsync i odtwarzaniem po restarcie | `src/wmbus.ts`, `src/journal.ts` |
| B3 symulowany GPS po `trasa.geojson` (harmonogram przejazdów), `passId` z wjazdu/wyjazdu z promienia osiedla | `src/gps.ts`, `src/passes.ts` |
| B4 statusy (PLAN §6), reguła budynku i pionu, kolejka wizyt P1/P2/P3 | `src/analysis.ts`, `src/tasks.ts` |
| B5 `ws://:3000/ui` i REST | `src/server.ts` |
| B6 `/api/sync`: idempotencja po `eventId`, wspólny kursor, rozstrzyganie konfliktów §6.3 | `src/tasks.ts`, `Receiver.sync` |

Kodek daje bajt w bajt wektory z KONTRAKT §1.6. Gdy A dostarczy `shared/wmbus`, `src/wmbus.ts` można
podmienić; testy w `test/wmbus.test.ts` pilnują zgodności.

## API dla C (uzupełnienia kontraktu §5)

- REST: `POST /api/crisis`, `POST /api/crisis/end`, `POST /api/pass/start`, `POST /api/sync` jak w kontrakcie.
  Dodatkowo `GET /api/snapshot` (to samo co pierwsza wiadomość ws), `GET /api/health` i
  `POST /api/vehicle/dispatch` (wysyła symulowany wóz w trasę poza harmonogramem). CORS: `*`.
- `MeterStatus` ma dodatkowe pola: `staircase`, `riserId`, `silentH`, `flowLph`, `note` (gotowe zdanie
  do dymka, np. „stały przepływ 12 l/h i flaga wycieku: wyciek, nie człowiek”) oraz `visit`
  (`{taskId, outcome, closedAt}` ostatniej zamkniętej wizyty; `POMOC` = rysuj „✓ zabrany”).
- `buildingStatus.status` ∈ `BUDYNEK_BEZ_WODY`, `NORMALNY`; wiadomość ma też `counts` (liczba liczników w każdym statusie).
- Dodatkowe wiadomości ws: `{"type":"pass","passId":2,"event":"start"|"end","simTime":…}`.
  Snapshot ma też `passId`, `stats` i `report` (raport zbiorczy po „Zakończ kryzys”).
- Odpowiedź `/api/sync` ma dodatkowo `simTime` i (gdy trzeba) `rejected: [{eventId, error}]`.
  Zdarzenia z listy `rejected` są błędne i nie trzeba ich ponawiać.
- Czasy są w czasie symulacji (`simTime` eteru); `serverTime` zdarzenia to czas przyjęcia przez sztab.

## Doprecyzowania reguł z PLAN §6

- `CZEKA` tylko wtedy, gdy nie ma punktu odniesienia (pierwszy odczyt, w strefie: pierwszy po nakazie
  ewakuacji, po wizycie: pierwszy po wizycie). Gdy jest z czym porównać, a przyrostu brak (< 3 l), status
  to `CISZA`: z pewnością wysoką po ≥ `SILENCE_HOURS` ciszy (licząc całą historię, także stan o północy),
  krócej ze średnią. Cisza nie tworzy zadań.
- `BUDYNEK_BEZ_WODY` nie dotyczy budynków w strefie ewakuacji: tam cisza całego budynku to skutek
  ewakuacji, a nie brak wody.
- Po wizycie zakończonej `POMOC`/`KARETKA` licznik jest oceniany tylko na odczytach po wizycie, więc
  zużycie sprzed ewakuacji nie zapala znowu czerwonej kropki.
- W trakcie przejazdu licznik jeszcze nieodebrany zachowuje stan z poprzedniego przejazdu.
  `BRAK_DANYCH` pojawia się dopiero po zakończeniu przejazdu.
- Konflikt §6.3 porównuje ostatnie zgłoszenie każdego urządzenia (po `seq`).
- **Strefa ewakuacji:** odczyty i stan o północy sprzed `evacuationOrderedAt` nie dowodzą obecności (woda mogła być zużyta przed wyjściem). Licznik z historią dobową w strefie po 1. przejeździe dostaje więc `CZEKA` („czeka na 2. przejazd po nakazie ewakuacji”), a `AKTYWNOSC` dopiero z przyrostu po nakazie. Brak przyrostu od takiej północy nadal daje `CISZA`, a flaga wycieku z licznika daje `WYCIEK` także bez punktu odniesienia. Bez tej reguły każdy licznik z historią w strefie dawał po 1. przejeździe fałszywe „KTOŚ ZOSTAŁ” (ok. 75 zadań P1 w demo).
- **Pauza eteru:** wiadomość `clock` z `speed: 0` zatrzymuje zegar odbiornika (wcześniej był ekstrapolowany ze starą prędkością i co sekundę skakał).
