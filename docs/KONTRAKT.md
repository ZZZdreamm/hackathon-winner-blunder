# HeartBeat Waterdown: kontrakty między komponentami

Wersja 1 (5.12.2026). Właściciele: §1–2 osoba A, §3, §5 i §6 osoba B, §4 osoba C. Zmiana kontraktu wymaga zgody całego zespołu.

```
licznik ──§1 ramka wM-Bus──▶ eter ──§2 WebSocket──▶ odbiornik ──§3 Reading──▶ analiza ──§5 ws/ui──▶ UI mapy
                                                       ▲ §4 baza wodociągów                │
                                                                                           └──§6 /api/sync──▶ PWA ekipy
```

---

## 1. Ramka radiowa: licznik → odbiornik (Wireless M-Bus)

### 1.1. Warstwa fizyczna (prawdziwe liczniki i opcjonalny nadajnik CC1101)

| Parametr | Wartość |
|---|---|
| Norma | EN 13757-4 (radio), EN 13757-3 (dane), EN 13757-7 (szyfrowanie) |
| Częstotliwość | **868,95 MHz** (pasmo SRD) |
| Tryb | **T1**: licznik → odbiornik, jednokierunkowo, bez potwierdzeń |
| Modulacja | 2-FSK, 100 kchip/s, kodowanie „3 z 6” |
| Format ramki | A (CRC-16 po każdym bloku, wielomian 0x3D65) |
| Interwał | konfigurowalny (rzędu 10–120 s), możliwe okna pracy (pole `txWindow` w §4) |
| Czas trwania ramki | ok. 7–8 ms dla ~63 B |

W symulatorze i w eterze (§2) przesyłamy ramkę **po usunięciu CRC**, tak jak loguje ją `wmbusmeters --logtelegrams`. Pole L oznacza liczbę bajtów po polu L, bez CRC.

### 1.2. Nagłówek (bajty jawne)

| Offset | Pole | Rozmiar | Wartość w symulatorze | Znaczenie |
|---|---|---|---|---|
| 0 | L | 1 | długość − 1 | liczba bajtów po L |
| 1 | C | 1 | `44` | SND_NR: licznik nadaje bez żądania |
| 2 | M | 2 | `01 06` | producent `APA`, little-endian: `((A−64)<<10)\|((P−64)<<5)\|(A−64)` = 0x0601 |
| 4 | ID | 4 | BCD, LE | numer licznika, np. `42 00 12 25` → **25120042** |
| 8 | VER | 1 | `01` | wersja (format naszego symulatora) |
| 9 | TYPE | 1 | `07` / `06` / `08` | woda zimna / woda ciepła / podzielnik ciepła |
| 10 | CI | 1 | `7A` | krótki nagłówek warstwy aplikacji |
| 11 | ACC | 1 | 0–255, +1 przy każdej ramce | licznik dostępu: wektor IV i odrzucanie duplikatów |
| 12 | STS | 1 | `00`, `04` = słaba bateria | status |
| 13 | CFG | 2 | `0x0500 \| (N<<4)`, LE | tryb szyfrowania 5, N zaszyfrowanych bloków po 16 B |
| 15 | dane | 16·N | AES | zaszyfrowane rekordy §1.4 |

**Uwaga:** prawdziwe urządzenia Apator mają częściowo zastrzeżony format danych, dlatego wmbusmeters ma dla nich osobne sterowniki (`apatorna1`, `apator162`). Symulator nadaje ramki ze standardowymi rekordami EN 13757-3, a ingest (§3) sprowadza oba źródła do wspólnego formatu.

### 1.3. Szyfrowanie (tryb 5, EN 13757-7)

- AES-128-CBC, **bez dopełnienia PKCS#7**: dane dopełniamy bajtami `2F` do wielokrotności 16 B. W Node: `createCipheriv('aes-128-cbc', key, iv).setAutoPadding(false)`.
- **IV** = M (2 B) ‖ ID (4 B) ‖ VER (1 B) ‖ TYPE (1 B) ‖ ACC ×8.
- Poprawne odszyfrowanie zawsze zaczyna się od `2F 2F`. Jeśli nie, mamy zły klucz.
- Klucz: 16 B na licznik, z bazy wodociągów (§4).

### 1.4. Rekordy danych (po odszyfrowaniu)

| DIF VIF | Pole | Rozmiar | Jednostka | Wymagane |
|---|---|---|---|---|
| `2F 2F` | znacznik początku | – | – | tak |
| `04 6D` | czas licznika | 4 B, typ F (CP32) | data i godzina | tak |
| `04 13` | **stan bieżący** | 4 B uint LE | **litr** (VIF 0x13 = 10⁻³ m³) | tak |
| `42 6C` | data rekordu dobowego (pamięć 1) | 2 B, typ G (CP16) | data | tylko liczniki z historią |
| `44 13` | **stan o północy** (pamięć 1) | 4 B uint LE | litr | tylko liczniki z historią |
| `02 3B` | przepływ chwilowy | 2 B uint LE | l/h | tak |
| `02 FD 17` | flagi alarmów | 2 B LE | bity §1.5 | tak |
| `2F …` | dopełnienie | do 16 B | – | – |

Parser **musi** przeglądać rekordy kolejno (DIF → długość, bit 6 DIF = numer pamięci, VIF `FD` → kolejny bajt VIFE), a nie czytać ich ze stałych przesunięć. Licznik bez historii pomija dwa rekordy i ma wtedy N = 2.

### 1.5. Flagi alarmów (`02 FD 17`), definicja projektu

| Bit | Flaga | Znaczenie |
|---|---|---|
| 0 | `WYCIEK` | ciągły przepływ dłużej niż próg licznika |
| 1 | `PEKNIECIE` | bardzo duży przepływ |
| 2 | `PRZEPLYW_WSTECZNY` | odwrotny kierunek przepływu |
| 3 | `MAGNES` | próba manipulacji magnesem |
| 4 | `SUCHO` | brak wody w rurze |

W prawdziwych licznikach format alarmów zależy od producenta (np. Kamstrup: `LEAK`, `BURST`, `DRY`, `REVERSE`). Ingest mapuje je na powyższe nazwy.

### 1.6. Wektor testowy (obowiązkowy test jednostkowy A1 i B2)

Generuje go `python3 tools/wmbus_test_vector.py`. Klucz demo: `0123456789ABCDEF0123456789ABCDEF`. Licznik 25120042, ACC = `1C`, 2026-12-05 21:30, stan 123 456 l, o północy 123 391 l, przepływ 0, bez flag.

```
plaintext: 2F2F 046D1E15453C 041340E20100 426C453C 4413FFE10100 023B0000 02FD170000 2F×15
telegram : 3E4401064200122501077A1C0030055174DEE23D7C990841EC2AFFA4C1DD241D425BF571FDD6803AA84C14EC
           02F4B87203899C8D69547F77F9F4D5600F223D
```

Rozbiór nagłówka: `3E` L=62 · `44` C · `0106` APA · `42001225` ID 25120042 · `01` VER · `07` woda · `7A` CI · `1C` ACC · `00` STS · `3005` tryb 5, 3 bloki · reszta to 48 B AES.

Drugi przypadek (wyciek): ID 25120043, ACC `2A`, stan = północ = 88 210 l, przepływ 12 l/h, flaga `WYCIEK`:
```
3E4401064300122501077A2A0030056B3310A467B60AF17260B44210DE50D41C3BBC1F504A27A20211B2E39F64AED4AC087D89B1AA4D90309AA141C8469C22
```

---

## 2. Eter: symulowany kanał radiowy (WebSocket)

`ws://<komputer-A>:8080/air`. Każda wiadomość to jeden obiekt JSON. Eter **nie** przesyła odbiornikowi niczego, czego nie dałoby się odebrać z prawdziwego radia (poza zegarem symulacji).

### 2.1. Odbiornik → eter

```json
{"type":"hello","role":"receiver","rxId":"WOZ-01"}
{"type":"pos","rxId":"WOZ-01","lat":52.22010,"lon":21.01020}
```
`pos` wysyłamy co 1 s czasu rzeczywistego i zawsze po zmianie pozycji. Wiadomość `pos` bez wcześniejszego `hello` też rejestruje odbiornik.

**Most radiowy → eter** (A6, `npm run bridge`): ramki z prawdziwego RTL-SDR trafiają do wszystkich odbiorników, bez modelu zasięgu.

```json
{"type":"hello","role":"bridge","rxId":"MOST-RADIO"}
{"type":"inject","hex":"3E440106…","rssi":-80}
```
`hex` może zawierać CRC formatu A: eter je sprawdza i usuwa. Na błędną wiadomość eter odpowiada `{"type":"error","message":"…"}`.

### 2.2. Eter → odbiornik

```json
{"type":"clock","simTime":"2026-12-06T08:03:12Z","speed":5}
{"type":"frame","simTime":"2026-12-06T08:03:12Z","rssi":-87,"mode":"T1","hex":"3E440106..."}
{"type":"frame","simTime":"2026-12-06T08:03:13Z","rssi":-80,"mode":"T1","hex":"…","source":"radio"}
```
- `clock`: co 1 s i przy każdej zmianie prędkości. **Jedyne źródło czasu w demo:** wszystkie komponenty liczą czas z `simTime`, a nie z zegara systemowego.
- `frame`: surowa ramka §1 (hex, wielkie litery, bez CRC). `simTime` to chwila nadania: według niej odbiornik ustala numer przejazdu. Pole `source: "radio"` oznacza ramkę z prawdziwego odbiornika (przez most). Takiej ramki zwykle nie odszyfrujemy kluczem demo, więc trafia do `unknown`.
- Czas symulacji jest w **UTC** i wyświetlany bez przeliczania stref. Pauza (`speed: 0`) oznacza, że liczniki milkną.

### 2.3. Model propagacji (implementacja A)

- Każdy licznik nadaje co **2–4 s czasu rzeczywistego** (z losowym przesunięciem; `TX_MIN_MS`/`TX_MAX_MS`). Wartości liczone są z czasu symulacji, a ACC rośnie o 1 przy każdej ramce, także nieodebranej.
- Ramka trafia do odbiornika, gdy odległość d ≤ **300 m** (`RANGE_M`). Prawdopodobieństwo odbioru sygnału: `0,95 − 0,6·(d/300)²`.
- **Kolizje (ALOHA):** dodatkowo ramka przeżywa z prawdopodobieństwem `exp(−2 · 0,008 s · Σ 1/txIntervalS)`, gdzie suma obejmuje nadające liczniki w zasięgu odbiornika (dla 160 liczników daje to ok. 0,85). Liczy się to z fizycznych interwałów liczników, a nie z przyspieszonego zegara demo.
- `rssi = round(−40 − 25·log10(max(d,1)) ± 3)` dBm, czyli od ok. −37 dBm tuż przy liczniku do ok. −105 dBm przy 300 m.
- Licznik z `txWindow` (§4) poza oknem nie nadaje.
- **Automatyczna prędkość zegara:** gdy szybki zegar (> ×5) wjeżdża w przejazd, symulator cofa go do startu przejazdu i zwalnia do ×5. Po końcu przejazdu przyspiesza do ×60 (`PASS_SPEED`, `AFTER_PASS_SPEED`).

### 2.4. Panel reżysera → symulator

`ws://<komputer-A>:8080/panel`. To wewnętrzny interfejs osoby A, a odbiornik nie może z niego korzystać (to byłoby „podglądanie prawdy”). Wiadomości `{"type":"ctl","cmd":…}`: `speed` (`speed`), `jump`, `reset`, `setModel` (`meterIds`, `model` ∈ `OSOBA`/`PUSTE`/`WYCIEK`/`BEZ_WODY`), `water` (`buildingId`, `on`), `action` (`id`). Serwer odpowiada `{"type":"ack","ok":…,"message":…}`. Z terminala to samo robi `npm run ctl -- jump`.

---

## 3. Reading: znormalizowany odczyt (wyjście ingestu)

Ingest tworzy ten sam obiekt z eteru i z `wmbusmeters`. Każdy odczyt to jedna linia w dzienniku `odbiornik/data/dziennik.ndjson`.

```json
{
  "kind": "reading",
  "meterId": "25120042",
  "rxTime": "2026-12-06T08:03:12Z",
  "meterTime": "2026-12-06T08:03:00Z",
  "totalL": 123456,
  "midnightL": 123391,
  "midnightDate": "2026-12-06",
  "flowLph": 0,
  "flags": [],
  "lowBattery": false,
  "rssi": -87,
  "acc": 28,
  "passId": 2,
  "pos": {"lat": 52.22010, "lon": 21.01020},
  "source": "eter"
}
```

| Pole | Reguła |
|---|---|
| `midnightL`, `midnightDate`, `meterTime`, `flowLph` | `null`, gdy brak w ramce |
| `passId` | nadaje odbiornik: numer okrążenia trasy (§4), a nie licznik |
| `source` | `"eter"` (symulator), `"radio"` (ramka z RTL-SDR przez most) albo `"wmbusmeters"` (JSON) |
| `acc`, `rssi` | `null`, gdy źródło ich nie podaje (JSON wmbusmeters nie ma licznika dostępu) |
| duplikaty | ta sama para (`meterId`, `acc`) w tym samym przejeździe zostaje odrzucona przed zapisem |
| ramka nieodszyfrowana / nieznany ID | zapisujemy `{"kind":"unknown","hex":…,"rssi":…}` do statystyk pokrycia, bez dalszej analizy |

**Mapowanie z JSON wmbusmeters** (most A6, linia po linii na stdin):

| wmbusmeters | Reading |
|---|---|
| `id` | `meterId` |
| `total_m3` × 1000 | `totalL` |
| `target_m3` × 1000 (np. `multical21`) | `midnightL` |
| `flow_m3h` × 1000 (jeśli jest) | `flowLph` |
| `current_status` zawiera `LEAK` / `BURST` / `DRY` | `flags`: `WYCIEK` / `PEKNIECIE` / `SUCHO` |
| `timestamp` | `rxTime` (w trybie sprzętowym to czas rzeczywisty) |

Wzorcowa implementacja dekodowania i budowy `Reading`: `osiedle/src/receiver.ts` (klasa `TestReceiver`) oraz mapowanie JSON w `osiedle/src/bridge-parse.ts`. Kodek: pakiet `@hb/wmbus` (`decodeTelegram`, `toReadingFields`).

Inne linie w dzienniku: `{"kind":"pass","passId":2,"event":"start"|"end","simTime":…}`, `{"kind":"crisis",…}`, `{"kind":"event",…}` (zdarzenie ekipy z §6).

---

## 4. Baza wodociągów i dane mapy (pliki w `data/`)

Wgrywane **przed kryzysem**. Nie zawierają żadnych danych osobowych.

### 4.1. `data/meters.json` (generuje A2)

```json
{
  "version": 1,
  "meters": [{
    "meterId": "25120005",
    "medium": "woda_zimna",
    "manufacturer": "APA",
    "deviceType": 7,
    "aesKey": "60BA513691C7AE7074E915F9A4DFDD9D",
    "buildingId": "A", "staircase": 1, "floor": 1, "apartment": "5",
    "riserId": "A-1-P1",
    "hasDailyHistory": true,
    "txIntervalS": 16,
    "txWindow": {"days": "1-7", "from": "00:00", "to": "24:00"}
  }]
}
```
`medium` ∈ `woda_zimna`, `woda_ciepla`, `podzielnik`. `riserId` to pion, czyli te same mieszkania na kolejnych piętrach jednej klatki. Numeracja w demo: `2512NNNN` w kolejności budynek → klatka → piętro → mieszkanie (480 liczników, A m.5 = 25120005). Mieszkania numerowane w klatce od parteru: klatka 1 ma m. 1–40, klatka 2 m. 41–80, 4 na piętrze. Klucze demo to pierwsze 16 B SHA-256 z `hb-demo-key-<meterId>`. W demo klucze są jawne. Docelowo plik jest szyfrowany, a klucze odblokowuje włączenie trybu kryzysowego.

### 4.2. `data/mops.json`

```json
[{"buildingId": "E", "apartment": "12", "category": "SAMOTNY_SENIOR"}]
```
`category` ∈ `SAMOTNY_SENIOR`, `NIEPELNOSPRAWNOSC`, `OPIEKA_DOMOWA`. Bez nazwisk.

### 4.3. Pliki GeoJSON (przygotowuje C1, współrzędne WGS84)

| Plik | Geometria | Właściwości |
|---|---|---|
| `osiedle.geojson` | Polygon na każdy budynek | `buildingId`, `label` („Blok A”), `staircases`, `floors`, `aptsPerFloor` |
| `strefa.geojson` | Polygon | `zoneId`, `name` („Strefa ewakuacji – zalew”), `evacuationOrderedAt` |
| `trasa.geojson` | LineString (zamknięta pętla) | `name`, `speedKmh` (30), `depot` [lon, lat]: postój między przejazdami, poza zasięgiem, `schedule` (godziny startu przejazdów ISO: 08:00, 10:00, 12:00), `repeatEveryMin` (kolejne przejazdy po liście, 120) |

**Przejazd** numer `n` zaczyna się o `schedule[n-1]` w `depot`. Wóz jedzie stałą prędkością po ścieżce baza → pętla (od pierwszego do ostatniego punktu) → baza. Przejazd trwa `długość ścieżki / prędkość` (dla Saskiej Kępy: 2050 m pętli + 1043 m dojazdu i powrotu przy 30 km/h, czyli ok. 371 s czasu symulacji). Poza przejazdem wóz stoi w `depot`. Tak samo działa symulowany GPS odbiornika (`odbiornik/src/gps.ts`) i klasa `Route` w `osiedle/src/route.ts` (`positionAt(t)`, `passAt(t)`). Baza musi stać dalej niż promień przejazdu odbiornika (`PASS_RADIUS_M`, 350 m) od każdego bloku.

**Mapa demo to prawdziwy fragment Warszawy (Saska Kępa) z OpenStreetMap.** Generator `python3 tools/gen_mapa_warszawa.py` tworzy `osiedle.geojson` (6 prawdziwych obrysów bloków: al. Stanów Zjednoczonych 16 i 20, Lotaryńska 48, Saska 10 i 6, Afrykańska 7, z polami `address` i `osmId`), `strefa.geojson` (od Wisły do granicy między blokami C i D), `trasa.geojson` (pętla wyznaczona po prawdziwych ulicach) oraz podkład **`warszawa-osm.geojson`**: obiekty z `properties.kind` ∈ `road` (z `class` i opcjonalnie `name`), `building`, `water` (w tym Wisła) i `park`, plus `attribution`. Podkład jest wkompilowany w UI i serwowany przez panel osiedla (`GET /data/warszawa-osm.geojson`), więc mapa działa offline. Dane: © OpenStreetMap contributors (ODbL), atrybucja jest widoczna na mapie. Model bloku (2 klatki × 10 pięter × 4 lokale) jest umowny: numeracja liczników się nie zmienia.

Generator A (`npm run gen:osiedle`) tworzy pliki GeoJSON tylko, jeśli ich brakuje (`--force-geo` nadpisuje wersją syntetyczną). `meters.json` zawsze powstaje z budynków w `osiedle.geojson`.

Pozycja licznika to środek budynku. Eter (§2.3) liczy odległość do niego.

---

## 5. Odbiornik → UI (`ws://<komputer-B>:3000/ui`) i REST

### 5.1. Zdarzenia (serwer → UI)

```json
{"type":"snapshot","crisis":{…},"vehicle":{…},"meters":[MeterStatus…],"buildings":[…],"tasks":[Task…]}
{"type":"vehicle","lat":52.2201,"lon":21.0102,"passId":2,"simTime":"…","inPass":true}
{"type":"meterStatus", …MeterStatus}
{"type":"buildingStatus","buildingId":"C","status":"BUDYNEK_BEZ_WODY"}
{"type":"tasks","tasks":[Task…]}
{"type":"crisis","active":true,"area":"Osiedle Przykładowe","expiresAt":"2026-12-09T08:00:00Z"}
```

**MeterStatus**
```json
{"meterId":"25120042","buildingId":"A","apartment":"5","floor":1,
 "status":"AKTYWNOSC","confidence":"WYSOKA","inEvacZone":true,"mops":null,
 "deltaL":38,"deltaH":2.0,"lastActivity":"2026-12-06T09:41:00Z","lastSeen":"2026-12-06T10:04:12Z","passes":[1,2]}
```
`status` ∈ `AKTYWNOSC`, `WYCIEK`, `CISZA`, `BUDYNEK_BEZ_WODY`, `CZEKA`, `BRAK_DANYCH` (reguły w PLAN-PROJEKTU §6). `confidence` ∈ `WYSOKA`, `SREDNIA`.

**Task**
```json
{"taskId":"T-0007","meterId":"25120042","buildingId":"A","staircase":1,"floor":1,"apartment":"5",
 "priority":1,"reason":"STREFA_AKTYWNOSC","createdAt":"…",
 "state":"OTWARTE","outcome":null,"conflict":false,"history":[Event…]}
```
`reason` ∈ `STREFA_AKTYWNOSC`, `MOPS_CISZA`, `MOPS_BRAK_DANYCH`, `WYCIEK`, `AKTYWNOSC_PO_WIZYCIE`. `state` ∈ `OTWARTE`, `ZAMKNIETE`, `KONFLIKT`.

### 5.2. REST

| Metoda | Ścieżka | Treść | Efekt |
|---|---|---|---|
| POST | `/api/crisis` | `{"area":"…","ttlHours":72,"pin":"…"}` | włącza tryb kryzysowy. Bez niego dekoder nie używa kluczy |
| POST | `/api/crisis/end` | `{"pin":"…","purge":true}` | wyłącza tryb i kasuje dziennik odczytów. Zostaje raport zbiorczy (liczby, bez numerów lokali) |
| POST | `/api/pass/start` | `{}` | ręczne rozpoczęcie przejazdu (zapas, gdy GPS nie zadziała) |
| POST | `/api/sync` | §6 | synchronizacja ekip |

Tryb kryzysowy wygasa sam po `expiresAt`. Po wygaśnięciu nie dekodujemy nowych ramek.

---

## 6. Synchronizacja sztab ↔ ekipa i rozwiązywanie konfliktów

**Zasady ogólne:** zadania tworzy wyłącznie sztab (jeden zapisujący, więc na zadaniach nie ma konfliktów). Ekipy tylko **dopisują zdarzenia**. Żadne zdarzenie nie jest nadpisywane ani usuwane.

### 6.1. Zdarzenie ekipy

```json
{"eventId":"7f6c1b1e-2c51-4a54-9d43-3b0f1c9a2e10","deviceId":"EKIPA-2","seq":17,
 "taskId":"T-0007","outcome":"KARETKA","note":"","deviceTime":"2026-12-06T10:21:40Z"}
```
`outcome` ∈ `OK` (osoba bezpieczna), `POMOC` (potrzebuje ewakuacji lub zaopatrzenia), `KARETKA` (zagrożenie życia), `NIKOGO` (nikt nie otworzył). `seq` rośnie lokalnie na urządzeniu.

### 6.2. Wymiana

```
POST /api/sync
→ {"deviceId":"EKIPA-2","cursor":123,"events":[Event…]}        # tylko niewysłane zdarzenia z outboksu
← {"cursor":140,"accepted":["7f6c…"],"events":[Event…],"tasks":[Task…]}   # tylko zmiany od cursor
```
- Ekipa trzyma outbox w IndexedDB. Synchronizuje co 15 s, gdy jest sieć, i natychmiast po zdarzeniu `online`. Przy błędach ponawia z wydłużającą się przerwą, do 2 min.
- Serwer dopisuje zdarzenia idempotentnie (po `eventId`) i nadaje im rosnący `serverSeq`. Ekipa usuwa z outboksu tylko zdarzenia z listy `accepted`.

### 6.3. Reguły rozstrzygania

1. **Wygrywa ważniejsze zgłoszenie:** `KARETKA` (4) > `POMOC` (3) > `NIKOGO` (2) > `OK` (1). Lepiej wysłać pomoc niepotrzebnie, niż zgubić alarm.
2. Przy remisie wygrywa późniejszy `deviceTime`, a potem `deviceId` w kolejności alfabetycznej.
3. Różne `outcome` z różnych urządzeń oznaczają `conflict: true` i stan `KONFLIKT`, widoczny w sztabie. Szef sztabu rozstrzyga zdarzeniem z `deviceId: "SZTAB"` i `"resolve": true`, które ma pierwszeństwo przed regułą 1.
4. **Ponowne otwarcie:** jeśli wynik to `NIKOGO`, a późniejszy odczyt licznika daje `AKTYWNOSC`, sztab tworzy nowe zadanie z `reason: "AKTYWNOSC_PO_WIZYCIE"`.
5. Transfer to wyłącznie przyrost: typowe zdarzenie ma ok. 200 B, a pełna synchronizacja po godzinie offline to kilka kB.
