# Osiedle: symulator wodomierzy radiowych, eter i panel reżysera (część A)

Komputer A w demo. Symuluje 480 wodomierzy radiowych na osiedlu (6 bloków). Każdy nadaje ramki Wireless M-Bus zaszyfrowane AES-128, tak jak prawdziwy licznik. Do odbiornika (komputer B) trafiają **wyłącznie surowe ramki hex** przez WebSocket („eter”), z modelem zasięgu, strat i kolizji. Prowadzący steruje scenariuszem z panelu w przeglądarce.

Formaty danych opisuje [docs/KONTRAKT.md](../docs/KONTRAKT.md) (§1 ramka, §2 eter, §3 Reading, §4 pliki danych), a scenariusz [docs/PLAN-PROJEKTU.md](../docs/PLAN-PROJEKTU.md) §5.

## Uruchomienie

Wymagania: Node.js ≥ 20. Polecenia uruchamiamy w korzeniu repozytorium.

```bash
npm install                 # raz
npm run gen:osiedle         # raz: data/meters.json, mops.json (+ GeoJSON, jeśli ich brak)
npm run osiedle             # serwer: panel http://localhost:8080/, eter ws://<IP>:8080/air
```

Serwer wypisuje adresy w sieci LAN. Komputer B łączy się z `ws://<IP-komputera-A>:8080/air`.

| Zmienna | Domyślnie | Znaczenie |
|---|---|---|
| `PORT` | 8080 | port HTTP i WebSocket |
| `PASS_SPEED` | 5 | prędkość zegara w trakcie przejazdu (przejazd baza → pętla → baza trwa ok. 74 s) |
| `AFTER_PASS_SPEED` | 60 | prędkość po zakończeniu przejazdu |
| `TX_MIN_MS`, `TX_MAX_MS` | 2000, 4000 | odstęp między ramkami jednego licznika (czas rzeczywisty) |
| `RANGE_M` | 300 | zasięg licznika |
| `DATA_DIR` | `data/` | katalog z plikami z KONTRAKT §4 |

`npm run osiedle -- --autostart` uruchamia zegar od razu (×60). Domyślnie zegar stoi na 07:55 6.12.2026 (niedziela), 5 minut przed pierwszym przejazdem.

## Prowadzenie demo (PLAN-PROJEKTU §5)

1. Panel: **⏭ Następny przejazd**. Zegar skacze na 07:59:40 i jedzie ×5, a wóz wyjeżdża z bazy, objeżdża osiedle (Saska Kępa, pętla 2,05 km) i wraca w ok. 74 s. Potem zegar sam przyspiesza do ×60.
2. Szybka akcja **„Odkręć wodę: blok A, m. 5”**.
3. **⏭ Następny przejazd** (10:00): na mapie B pojawiają się trzy przyrosty w strefie (A m.5, B m.22, C m.63), wyciek w B m.17 i cisza u seniora E m.12.
4. Opcjonalnie: **„Ewakuowano: blok A, m. 5”** i **„Odetnij wodę: blok D”**, potem przejazd 3 (12:00).
5. **↺ Reset** przywraca stan początkowy.

To samo z terminala: `npm run ctl -- jump`, `npm run ctl -- action a5-on`, `npm run ctl -- water D off`, `npm run ctl -- state` (inny komputer: `CTL_URL=ws://<A>:8080/panel`).

Pędzel w panelu ustawia model dowolnego mieszkania: **osoba** (z „odkręceniem wody”, czyli 25 l w 3 min), **puste**, **wyciek**, **bez wody**. Komórka z białą ramką oznacza pobór w tej chwili, ✕ licznik poza oknem nadawania, fioletowa ramka listę MOPS, a ★ rolę w scenariuszu.

## Odbiornik testowy (wzorzec dla osoby B)

```bash
npm run listen                                    # jedzie po trasie wg zegara, drukuje podsumowania przejazdów
npm run listen -- --url ws://192.168.1.10:8080/air
npm run listen -- --pos 52.2214,21.0066           # stoi pod blokiem A
npm run listen -- --ndjson > dziennik.ndjson      # Reading (KONTRAKT §3) na stdout
```

Przykładowe podsumowanie po przejeździe 2 (po „odkręć wodę” w A m.5):

```
=== Przejazd 2: odebrano 477/480 liczników, duplikaty 0, nieznane 0
  strefa: przyrost ≥ 3 l od poprzedniego przejazdu: A m.5 +30 l, B m.22 +19 l, C m.63 +34 l
  flaga WYCIEK: B m.17 (12 l/h)
  MOPS: E m.12 (SAMOTNY_SENIOR): Δ=0 l od: przejazd 1 | D m.3 …: Δ=11 l | F m.40 …: Δ=45 l
  bez odbioru (3): B m.15, F m.7, F m.58
```

To tylko podgląd do weryfikacji symulatora, a nie analiza z PLAN §6 (ta należy do B4). Klasy `TestReceiver` (`src/receiver.ts`) i `Route` (`src/route.ts`) można wprost użyć w odbiorniku.

## Most z prawdziwego radia (A6)

```bash
# surowe ramki z RTL-SDR do eteru (dochodzą do wszystkich odbiorników jako source "radio")
rtl_sdr -f 868.95M -s 1.6e6 - 2>/dev/null | rtl_wmbus | npm run -s bridge -- --eter ws://localhost:8080/air
wmbusmeters --logtelegrams rtlwmbus 2>&1 | npm run -s bridge -- --eter ws://localhost:8080/air

# JSON z wmbusmeters → Reading (KONTRAKT §3) na stdout, do ingestu odbiornika
wmbusmeters --format=json rtlwmbus Lipowa5 apatorna1 12345678 KLUCZ | npm run -s bridge > readings.ndjson
```

Most rozpoznaje linie `telegram=|…|` (wmbusmeters), `T1;…;0x…` (rtl_wmbus) i JSON. Ramki z CRC formatu A sprawdza i oczyszcza. Instalacja toru radiowego: [docs/instrukcja-wmbusmeters-apator.md](../docs/instrukcja-wmbusmeters-apator.md). **Nie było testu na prawdziwym RTL-SDR**: format wyjścia `rtl_wmbus` trzeba potwierdzić na sprzęcie.

## Architektura

```
shared/wmbus/          @hb/wmbus: koder/dekoder ramek (EN 13757-3/-4/-7), CRC, rekordy DIF/VIF
osiedle/src/
  main.ts              start serwera (zmienne środowiskowe)
  server.ts            HTTP (panel, /api/state, /api/init) + WebSocket /air i /panel
  world.ts             zegar + liczniki + harmonogram nadawania + automatyczna prędkość + akcje
  air.ts               eter: zasięg, RSSI, straty, kolizje ALOHA, wstrzykiwanie z mostu
  meter.ts             SimMeter: stan = funkcja czasu, okna nadawania, budowa ramki
  models.ts            modele zużycia (deterministyczne, odporne na przewijanie zegara)
  scenario.ts          budowa liczników z ról scenariusza
  scenario-config.ts   scenariusz: role mieszkań, MOPS, harmonogram, szybkie akcje
  route.ts             trasa i przejazdy (pozycja wozu z czasu symulacji)
  data.ts              wczytanie i walidacja data/ (KONTRAKT §4)
  gen-osiedle.ts       generator danych (A2)
  receiver.ts, listen.ts   odbiornik testowy
  bridge.ts, bridge-parse.ts   most radiowy (A6)
  ctl.ts               sterowanie panelem z terminala
osiedle/panel/         panel reżysera: HTML/CSS/JS bez kroku budowania
```

**Dlaczego stan licznika to funkcja czasu:** przewinięcie zegara o 2 godziny musi dać dokładnie to samo zużycie co płynny upływ czasu. Każdy model liczy więc litry w przedziale [a, b) z deterministycznego generatora (seed = numer licznika i godzina), a nie przez sumowanie kroków.

## Testy

```bash
npm test            # 47 testów: kodek (wektory z KONTRAKT §1.6, CRC), modele, scenariusz, eter, zegar, most, e2e na WebSocket
npm run typecheck   # TypeScript strict
python3 tools/wmbus_test_vector.py   # niezależny wektor wzorcowy w Pythonie
```
