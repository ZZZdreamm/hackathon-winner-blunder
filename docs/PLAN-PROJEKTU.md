# HeartBeat Waterdown: plan projektu

**Drużyna:** Blunder Squad · **Hackathon:** BEST Hacking League 2026, „Cyfrowa Tarcza: Systemy Odporne na Kryzys”
**Okno pracy:** 5.12.2026 12:00 → 6.12.2026 12:00 · **Slajdy do:** 6.12 11:45

Szczegółowe formaty danych są w [KONTRAKT.md](KONTRAKT.md). Instalacja prawdziwego toru radiowego jest w [instrukcja-wmbusmeters-apator.md](instrukcja-wmbusmeters-apator.md).

---

## 1. Pomysł w jednym akapicie

Wodomierze i podzielniki ciepła w blokach coraz częściej nadają swój stan drogą radiową (Wireless M-Bus, 868,95 MHz) co kilkanaście sekund. Mają własną baterię na 10–12 lat, więc **nadają dalej w blackoucie**. W kryzysie wóz straży, patrol albo autobus miejski przejeżdża przez osiedle z tanim odbiornikiem (RTL-SDR). Jeśli między dwoma przejazdami stan licznika rośnie, w mieszkaniu ktoś jest. Na tej podstawie system rysuje **mapę znaków życia** i układa **kolejkę wizyt**:

- **weryfikacja ewakuacji:** w strefie, z której wszyscy mieli wyjść, w mieszkaniu 5 ktoś odkręca wodę, więc trzeba po niego wrócić;
- **odsiew fałszywych alarmów:** stały, równy przepływ to cieknąca spłuczka, a nie człowiek. Cały budynek bez zużycia oznacza brak wody w budynku, a nie 40 zasłabnięć.

Mieszkaniec nie musi nic robić. System pomaga ludziom, którzy nie mogą wezwać pomocy: nieprzytomnym, po upadku, z demencją i niewychodzącym z domu.

## 2. Fakty do prezentacji (zweryfikowane i do poprawienia)

| Twierdzenie | Status | Jak mówić na slajdzie |
|---|---|---|
| „Od 2027 wszystkie wodomierze muszą być radiowe” | **Nieprecyzyjne.** Obowiązek dotyczy **ciepłomierzy, podzielników kosztów ogrzewania i wodomierzy ciepłej wody** w budynkach wielolokalowych. Urządzenia zamontowane przed 22.05.2021 trzeba wymienić na zdalnie odczytywalne do **1.01.2027** (ustawa z 20.04.2021 o zmianie ustawy o efektywności energetycznej, wdrożenie dyrektywy EED, art. 9c). Zimnej wody przepis nie obejmuje, ale wodociągi i tak masowo przechodzą na odczyt radiowy. | „Od 1.01.2027 praktycznie każde mieszkanie w bloku z ciepłą wodą z sieci ma co najmniej jedno urządzenie radiowe.” |
| Apator AT-WMBUS-04 | moduł radiowy z wejściem impulsowym, 868,95 MHz, zasięg do ok. 300 m w terenie otwartym (w zabudowie przyjmujemy 150 m), bateria do 12 lat, przesyła m.in. aktualną objętość, historię objętości, przepływ i zdarzenia (alarmy) | przykład licznika „z półki” |
| Apator AT-WMBUS-08 / -16 | tryb **Wireless M-Bus T1**, 868,95 MHz, jednokierunkowo, zasięg < 300 m w terenie otwartym (w zabudowie przyjmujemy 150 m). **AT-WMBUS-16-2 wycofany z produkcji**, ale wciąż zainstalowany | |
| Apator IN-WMBUS (APT-WMBUS-NA-1) | nakładka radiowa na wodomierze Apator, odczyt walk-by i drive-by, IP68, sterownik `apatorna1` w wmbusmeters | główny przykład „licznik Apator” |
| Odbiór u wodociągów | Apator: moduł **APT-VERTI-1** na urządzeniu z Androidem i oprogramowanie **Inkasent**, stacjonarnie **HUB-WMBUS** | „Wodociągi już tak jeżdżą. My zmieniamy tylko cel.” |
| Interwał nadawania | **zależy od konfiguracji.** Przykładowo u innego producenta (Tauron AMI) konfigurowalny od 10 s do 1800 s. Liczniki mogą mieć **okna pracy** (np. tylko w dni robocze, w godzinach 8–20) | ryzyko: patrz §9 |
| Szyfrowanie | AES-128 (EN 13757-7, tryb 5, AES-CBC), klucze ma wodociąg lub zarządca | slajd o prywatności |

Źródła: strony produktów Apator (wmbus-04, AT-WMBUS-16-2, IN-WMBUS, karta APT-VERTI-1, HUB-WMBUS), karta katalogowa AT-WMBUS-02-1, ustawa z 20.04.2021 (Dz.U. 2021 poz. 868), rp.pl „Zostały dwa miesiące na wymianę wodomierzy ciepłej wody”, wmbusmeters.org/drivers.

## 3. Sprzęt: konkretne modele

### 3.1. Po stronie mieszkania (już zamontowane, nic nie kupujemy)

| Urządzenie | Producent / model | Radio | Odczyt otwartym oprogramowaniem |
|---|---|---|---|
| Wodomierz z nakładką | **Apator JS Smart+ z IN-WMBUS (APT-WMBUS-NA-1)** | wM-Bus 868,95 MHz | wmbusmeters, sterownik `apatorna1` |
| Moduł impulsowy | **Apator AT-WMBUS-04** | wM-Bus 868,95 MHz, do ok. 300 m (w zabudowie 150 m) | brak sterownika: trzeba dopisać sterownik XMQ (instrukcja §4.2) |
| Nakładka (starsza baza) | **Apator AT-WMBUS-16-2** (JS 1,6÷4-02 Smart) | wM-Bus T1, 868,95 MHz | `apator162` |
| Podzielnik kosztów ciepła | **Apator E-ITN 30 / E-ITN 40** | wM-Bus | `apatoreitn`, `apatoreitn40` |
| Wodomierz innego producenta | **Kamstrup flowIQ 2101 / MULTICAL 21** | wM-Bus C1 | `multical21`: stan bieżący, stan docelowy (dobowy), flagi LEAK/BURST/DRY |

### 3.2. Po stronie ratownika (zestaw do wozu)

| Rola | Model | Orientacyjny koszt | Uwagi |
|---|---|---|---|
| Odbiornik SDR (wariant tani, demo) | **RTL-SDR Blog V4** (tuner R828D) albo **NooElec NESDR SMArt v5** | 100–250 zł | `rtl_sdr` → `rtl_wmbus` → `wmbusmeters` |
| Odbiornik dedykowany (wariant wdrożeniowy) | **IMST iM871A-USB** albo **Würth Elektronik (Amber) AMB8465-M** | ok. 200–400 zł | stick wM-Bus, odbiera T1/C1 bez demodulacji SDR, mniej prądu i CPU. wmbusmeters: `im871a`, `amb8465` |
| Antena | dipol 868 MHz albo antena magnetyczna na dach (ramię λ/4 ≈ 8,2–8,6 cm) | 30–80 zł | na dachu pojazdu |
| Komputer | **Raspberry Pi 5 (4 GB)** albo dowolny laptop z Linuksem | ok. 300 zł | zasilanie z gniazda 12 V w pojeździe, ok. 5 W |
| GPS | odbiornik USB **u-blox NEO-M8N** (np. VK-172 / G-Mouse) | ok. 50 zł | pozycja każdego odczytu, mapa pokrycia |
| Profesjonalny odpowiednik | **Apator APT-VERTI-1 + Inkasent** | – | to, czym wodociągi jeżdżą dziś |

**Zestaw na jeden pojazd kosztuje poniżej ok. 700 zł** i składa się z gotowych, otwartych komponentów.

### 3.3. Nadajnik do demo (opcjonalnie, tylko jeśli zdobędziemy sprzęt)

Moduł **TI CC1101 868 MHz** (np. **EBYTE E07-M1101D-SMA**) z **ESP32 DevKitC** nadaje ramki T1 z naszego kodera (kodowanie 3 z 6 robione programowo). Pasmo 868,7–869,2 MHz to pasmo SRD: do 25 mW e.r.p. przy cyklu pracy ≤ 0,1%. Ramka z naszego symulatora trwa ok. 7–8 ms, więc nadawanie co 10 s daje cykl pracy ok. 0,08%. **Nie jest to wymagane:** demo działa w pełni programowo (§5).

## 4. Architektura

> **Aktualizacja (5.12, wieczór):** główny ekran to **laptop w wozie**. Odbiornik B i UI C działają na nim offline, z lokalną bazą wszystkich mieszkań. Laptop oznacza mieszkania z problemami, a pracownik wpisuje na nim wynik wizyty po powrocie do wozu (telefony ekip nie są używane). Sztab dostaje **raport (plik)** dopiero po powrocie do bazy, bo w trasie nie ma internetu. Sztab jest dodatkiem. Lista MOPS została usunięta z projektu. Przejazd w demo trwa 10 s (`PASS_REAL_S`).

### 4.1. Tor docelowy (wdrożenie)

```
mieszkanie                         wóz ratowniczy (offline)                           sztab kryzysowy (offline, LAN)
┌───────────┐  wM-Bus T1/C1     ┌──────────────────────────────────────┐  dziennik  ┌──────────────────────────────┐
│ wodomierz │  868,95 MHz       │ antena ─▶ RTL-SDR / iM871A           │  NDJSON    │ analiza statusów mieszkań    │
│ (bateria  │ ─ ─ ─ ─ ─ ─ ─ ─ ▶ │   ─▶ rtl_wmbus ─▶ wmbusmeters        │ ─────────▶ │ kolejka wizyt (P1 na górze)  │
│ 10–12 lat)│  co 10–120 s,     │   ─▶ nasz ingest + GPS ─▶ dziennik   │ USB/Wi-Fi  │ mapa znaków życia            │
└───────────┘  jednokierunkowo  └──────────────────────────────────────┘ po powrocie└──────────────┬───────────────┘
                                                                                                 │ sync zdarzeń
                                                          baza wodociągów (id → adres, klucze AES)│ (lokalna Wi-Fi,
                                                          wgrana PRZED kryzysem, szyfrowana       ▼  przy okazji)
                                                                                         ┌───────────────────┐
                                                                                         │ PWA ekipy wizyt   │
                                                                                         │ 1 zadanie, 4 przyc.│
                                                                                         └───────────────────┘
```

Nic nie wymaga chmury ani internetu. Licznik nadaje sam, odbiornik tylko słucha (zero nadawania), a sztab i ekipy synchronizują się po lokalnej sieci w chwili, gdy są w zasięgu.

### 4.2. Tor demo (2 komputery i telefon)

```
 KOMPUTER A: „OSIEDLE”                       KOMPUTER B: „WÓZ + SZTAB”                         TELEFON: „EKIPA”
┌──────────────────────────────┐            ┌─────────────────────────────────────────┐ HTTP   ┌────────────────┐
│ Panel reżysera (www :8080)   │ WebSocket  │ odbiornik (Node, :3000)                 │ /sync  │ PWA ekipy      │
│ Symulator 480 wodomierzy     │ ws://A:8080│  ingest ─▶ dekoder wM-Bus (AES-CBC)     │◀──────▶│ IndexedDB      │
│ Koder wM-Bus T1 + AES (tryb 5)│ ── /air ─▶│  ─▶ dziennik NDJSON ─▶ analiza          │ (LAN)  │ kolejka zdarzeń│
│ Eter: zasięg 150 m, RSSI,    │ ramki hex  │  ─▶ kolejka wizyt ─▶ ws ─▶ UI mapy      │        │ (outbox)       │
│ straty i kolizje             │◀── pos ────│  symulowany GPS (trasa.geojson)         │        └────────────────┘
│ Zegar symulacji (×1…×600)    │            │  baza wodociągów: data/meters.json      │
└──────────────────────────────┘            └─────────────────────────────────────────┘
        ▲ wymiana na sprzęt bez zmian w B: wodomierz ─868,95 MHz─▶ RTL-SDR ─▶ wmbusmeters ─▶ ingest (stdin)
```

**Kluczowa decyzja:** eter (`ws://A:8080/air`) przesyła **tylko surowe ramki hex**, takie same, jakie dałby prawdziwy odbiornik. Odbiornik nie dostaje z symulatora adresu, stanu ani „podpowiedzi”. Wszystko odczytuje sam, odszyfrowując ramki kluczami z lokalnej bazy wodociągów. Dzięki temu podmiana symulatora na RTL-SDR nie wymaga zmian w odbiorniku.

Jedyne „oszustwo” symulacji: odbiornik wysyła do eteru swoją (symulowaną) pozycję GPS, żeby eter mógł policzyć zasięg, RSSI i utratę ramek. W rzeczywistości załatwia to fizyka.

### 4.3. Technologie

| Warstwa | Technologia | Dlaczego |
|---|---|---|
| Symulator, eter, odbiornik | **TypeScript + Node.js 20**, biblioteka `ws` | jeden język w całym projekcie, wspólny kodek |
| Kodek wM-Bus | własny moduł `shared/wmbus` (TS), szyfrowanie przez `node:crypto` (`aes-128-cbc`, `setAutoPadding(false)`) | ramki zgodne z EN 13757-3/-4/-7, sprawdzane wektorem testowym |
| Wektor wzorcowy | `tools/wmbus_test_vector.py` (Python, `cryptography`) | niezależna implementacja: oba kodeki muszą dać identyczny hex |
| Magazyn w odbiorniku | **dziennik NDJSON** (dopisywanie, jedna linia na zdarzenie) | odporny na zanik zasilania, bez bazy i bez kompilacji natywnej |
| UI wozu i sztabu | **Vite + React + Leaflet**, mapa z **lokalnego GeoJSON** (bez kafelków z internetu) | działa w 100% offline, wysoki kontrast |
| Ekipa | **PWA** (service worker + IndexedDB), zdarzenia w outboksie | działa bez sieci, synchronizuje się, gdy sieć wróci |
| Tor sprzętowy (opcja) | `rtl-sdr`, `rtl-wmbus`, `wmbusmeters` | otwarte, gotowe, przetestowane w terenie |

## 5. Scenariusz demo (4 godziny w ok. 5 minutach)

Osiedle: 6 bloków × 2 klatki × 10 pięter × 4 mieszkania = **480 wodomierzy**. Bloki A, B i C leżą w **strefie ewakuacji** (zalew). Połowa wodomierzy ma rekord dobowy (stan o północy), połowa nie. Zegar symulacji jest przyspieszony: ×5 podczas przejazdu (widać jadący wóz), a między przejazdami przycisk „przewiń do następnego przejazdu” (×600).

| Czas symulacji | Co się dzieje | Co widać na mapie (komputer B) |
|---|---|---|
| 06:00 | nakaz ewakuacji bloków A–C (tło fabuły) | – |
| 08:00 | szef sztabu włącza **tryb kryzysowy** dla obszaru (wygasa automatycznie po 72 h) | baner „TRYB KRYZYSOWY – wygasa za 72:00” |
| 08:00–08:15 | **przejazd 1** | wóz jedzie po trasie, budynki zmieniają kolor w miarę odbioru. Liczniki z rekordem dobowym mają status od razu. Pozostałe dostają „ZA MAŁO DANYCH – CZEKA NA KOLEJNY PRZEJAZD” |
| 08:15–10:00 | w panelu reżysera prowadzący ustawia pędzlem **osoba** w bloku A m. 5 („odkręca wodę”) | – |
| 10:00–10:15 | **przejazd 2** | **czerwone kropki**: 3 mieszkania w strefie z przyrostem („KTOŚ MÓGŁ ZOSTAĆ”). **Żółty**: blok B m. 17, stały przepływ 12 l/h, wyciek, nie człowiek (alarm odsiany). **Szary**: 2 liczniki bez odbioru (F m. 7 i F m. 58 nadają tylko w dni robocze, a jest niedziela) |
| 10:15 | kolejka wizyt: P1 blok A m. 5, B m. 22, C m. 63, P3 wyciek B m. 17 | ekipa na telefonie dostaje zadanie i klika „POMOC” |
| 10:20 | **konflikt:** dwie ekipy offline odwiedzają to samo mieszkanie. Jedna zgłasza „NIKOGO”, druga „KARETKA” | po synchronizacji wygrywa zgłoszenie ważniejsze (KARETKA), oba zostają w historii z oznaczeniem „sprzeczne raporty” |
| 12:00 | **przejazd 3** | potwierdzenie: blok A m. 5 bez zmian po ewakuacji (zielony ✓ „zabrany”) |
| koniec | szef sztabu: **„Zakończ kryzys, usuń dane”** | dziennik odczytów skasowany, zostaje tylko raport zbiorczy |

Zapas na wypadek awarii na scenie: nagranie ekranu całego scenariusza (osoba C, do 10:30).

## 6. Logika analizy (serce projektu)

Dla każdego licznika bierzemy ostatni odczyt z każdego przejazdu. Δ to przyrost objętości w litrach, Δt to czas między odczytami.

| Status | Warunek | Kolor i kształt |
|---|---|---|
| `AKTYWNOSC` | Δ ≥ 3 l **i** przepływ zmienny (raz > 0, raz 0) albo brak oznak wycieku | czerwony ● w strefie ewakuacji, zielony ● poza nią |
| `WYCIEK` | flaga wycieku z licznika **albo** przepływ > 0 w każdym odczycie i Δ/Δt ≈ przepływ (±30%) | żółty ▲ |
| `CISZA` | Δ = 0 od poprzedniego odczytu (pewność wysoka po ≥ 6 h, próg do ustawienia; krócej średnia) | szary □ (obrys kwadratu); nie tworzy zadania |
| `BUDYNEK_BEZ_WODY` | wszystkie liczniki w budynku mają Δ = 0. Wtedy **nie generujemy CISZY** dla tego budynku | szare kreskowanie budynku |
| `CZEKA` | tylko jeden odczyt i brak rekordu dobowego | biały obrys ○ |
| `BRAK_DANYCH` | licznik nieodebrany w ostatnim przejeździe | szary ✕ |

**Licznik z rekordem dobowym:** przy pierwszym przejeździe liczymy Δ = stan bieżący − stan o północy, a Δt = czas od północy. Wtedy wystarczy jeden przejazd.

**Porównanie w pionie:** jeśli wszyscy w pionie mają CISZĘ (np. zakręcony zawór na pionie), obniżamy pewność CISZY do „średniej”.

**Priorytety wizyt:**
- **P1:** strefa ewakuacji z `AKTYWNOSC` (zużycie wody po nakazie ewakuacji: ktoś mógł zostać)
- **P3:** `WYCIEK` w strefie ewakuacji (informacja dla wodociągów)

Kolejność w grupie: najdłuższy czas od ostatniej aktywności.

## 7. Podział zadań (3 osoby)

Każda osoba ma swój kontrakt i może pracować na makietach, nie czekając na pozostałych. Wektor testowy z `tools/wmbus_test_vector.py` jest już gotowy.

### Osoba A: „Radio i osiedle” (komputer A): **zrobione 5.12 wieczorem**

Instrukcja uruchomienia: [osiedle/README.md](../osiedle/README.md). Testy: `npm test` (47 testów, w tym wektory z KONTRAKT §1.6 i test na prawdziwym WebSocket).

| # | Zadanie | Gdzie | Status |
|---|---|---|---|
| A1 | kodek ramki wM-Bus: nagłówek, AES-CBC tryb 5, rekordy DIF/VIF, CRC formatu A | `shared/wmbus` (pakiet `@hb/wmbus`) | ✅ hex zgodny bajt w bajt z `tools/wmbus_test_vector.py` |
| A2 | generator `data/meters.json` (480 liczników, piony, klucze, okna nadawania) i startowych GeoJSON | `npm run gen:osiedle` | ✅ |
| A3 | modele zużycia: `OSOBA` (pobór co godzinę w dzień, 2–30 l), `PUSTE`, `WYCIEK` (12 l/h, flaga po 60 min), `BEZ_WODY` (flaga SUCHO) i role scenariusza | `osiedle/src/models.ts`, `scenario-config.ts` | ✅ |
| A4 | eter `ws://:8080/air`: zasięg 150 m, RSSI, straty sygnału, kolizje ALOHA, okna nadawania, zegar symulacji | `osiedle/src/air.ts`, `world.ts` | ✅ |
| A5 | panel reżysera `http://:8080/`: mapa, przekroje bloków z pędzlem, odcinanie wody w bloku, prędkość zegara, przewijanie, reset, statystyki odbiorników | `osiedle/panel/`, `npm run ctl` | ✅ |
| A6 | most sprzętowy: `wmbusmeters` / `rtl_wmbus` → eter (ramki) albo stdout (`Reading` z JSON) | `npm run bridge` | ✅ (bez testu na prawdziwym RTL-SDR) |
| A7 | 2 slajdy: ramka wM-Bus z kolorowymi polami, tor odbiorczy ze sprzętem | [docs/slajdy/](slajdy/A-protokol-i-sprzet.md) | ✅ |
| extra | odbiornik testowy: jedzie po trasie, dekoduje, drukuje podsumowanie przejazdu; wzorzec dla B1–B3 | `npm run listen` | ✅ |

### Osoba B: „Odbiornik i analiza” (komputer B, backend)

| # | Zadanie | Gotowe, gdy |
|---|---|---|
| B1 | ingest: klient eteru (`ws`) i wejście `stdin` (linie z wmbusmeters) w jednym formacie `Reading` | oba źródła dają identyczne obiekty |
| B2 | dekodowanie (A1) z kluczami z `meters.json`, odrzucanie duplikatów (`id` + `acc`), dziennik NDJSON | restart procesu nie gubi danych |
| B3 | symulowany GPS: odtwarzanie `data/trasa.geojson`, numer przejazdu (`passId`), wysyłanie `pos` do eteru | przejazd 1/2/3 rozpoznany automatycznie |
| B4 | analiza statusów (§6), sprawdzenie budynku i pionu, kolejka wizyt | testy na 6 przypadkach z §5 dają oczekiwane statusy |
| B5 | API dla UI: `ws://:3000/ui` (zdarzenia) i REST dla trybu kryzysowego oraz usuwania danych | C podpina mapę bez makiet |
| B6 | `/api/sync` dla ekip: idempotentne zdarzenia i rozwiązywanie konfliktów (KONTRAKT §6) | scenariusz konfliktu z §5 daje KARETKA i flagę „sprzeczne raporty” |
| B7 | 1–2 slajdy: algorytm i odsiew fałszywych alarmów | |

### Osoba C: „Interfejs, ekipa i prezentacja” (komputer B, frontend, oraz telefon)

| # | Zadanie | Gotowe, gdy |
|---|---|---|
| C1 | dane mapy: wybór osiedla, `data/osiedle.geojson` (obrysy 6 bloków), `data/strefa.geojson`, `data/trasa.geojson` (pętla wokół bloków) | A i B używają tych plików |
| C2 | widok wozu i sztabu: mapa offline (Leaflet + GeoJSON), pozycja wozu, statusy (kolor **i** kształt), legenda, licznik przejazdów | czytelne z 3 m na projektorze |
| C3 | przekrój bloku: siatka piętro × mieszkanie po kliknięciu w budynek | widać „blok A, m. 5” jednym kliknięciem |
| C4 | lista wizyt (P1/P2/P3) i baner trybu kryzysowego z odliczaniem | |
| C5 | PWA ekipy: **jedno zadanie na ekranie**, adres i piętro, 4 duże przyciski **OK / POMOC / KARETKA / NIKOGO**, wskaźnik „niewysłane: 2” | maks. 1 kliknięcie na raport; działa w trybie samolotowym |
| C6 | system wizualny: ciemne tło, kontrast ≥ 7:1, czcionki ≥ 18 px, nic nie zależy wyłącznie od koloru | |
| C7 | prezentacja (szkielet §10), README, nagranie zapasowe demo | wysłane do 11:45 |

**Integracja i właściciele kontraktów:** A odpowiada za KONTRAKT §1–2, B za §3, §5 i §6, C za §4 (pliki danych mapy). Zmiana kontraktu wymaga zgody wszystkich na kanale zespołu.

## 8. Harmonogram (od teraz do 12:00)

| Godzina | Wszyscy | A | B | C |
|---|---|---|---|---|
| 20:00–20:30 | zatwierdzenie KONTRAKT.md, szkielet repo (`osiedle/`, `odbiornik/`, `ekipa/`, `shared/`, `data/`) | | | |
| 20:30–00:30 | | A1, A2 | B1, B2 (na wektorze testowym) | C1, C2 (na makiecie `Reading`) |
| **00:30** | **Punkt kontrolny 1:** ramka z A przechodzi przez eter do B i zapala budynek na mapie C | | | |
| 00:30–04:00 | spanie zmianowe (każdy co najmniej 2 h) | A3, A4 | B3, B4 | C3, C4, C6 |
| 04:00–07:00 | | A5, A6 (opcja) | B5, B6 | C5 |
| **07:00** | **Punkt kontrolny 2 (zamrożenie funkcji):** cały scenariusz z §5 od początku do końca | | | |
| 07:00–10:00 | poprawki, próby demo (co najmniej 3), slajdy | A7 | B7 | C7 |
| 10:30 | nagranie zapasowe demo | | | |
| **11:30** | **wysłanie slajdów** (termin 11:45) | | | |
| **12:00** | **koniec prac, ostatni push** | | | |

## 9. Ryzyka i odpowiedzi (także na pytania jury)

| Ryzyko lub pytanie | Odpowiedź |
|---|---|
| **Prywatność:** „to inwigilacja trybu życia” | Dane z liczników są używane wyłącznie w trybie kryzysowym, który włącza szef sztabu dla konkretnego obszaru. Tryb wygasa automatycznie, a po kryzysie dane są usuwane. Przetwarzanie odbywa się lokalnie, bez chmury. Nie zbieramy żadnych nowych danych o ludziach: system zna tylko numery liczników i adresy lokali z bazy wodociągów, bez nazwisk. Podstawa prawna: ustawa z 5.12.2024 o ochronie ludności i obronie cywilnej oraz RODO art. 6 ust. 1 lit. d i e (żywotne interesy, zadanie publiczne). |
| **Szyfrowanie:** „przecież ramki są zaszyfrowane” | Tak, i to dobrze. Klucze ma wodociąg lub zarządca. Wdrożenie wymaga porozumienia z miejską spółką: klucze trafiają do sztabu przed kryzysem i są przechowywane w postaci zaszyfrowanej. |
| **Blackout = brak wody?** | W wysokich blokach pompy podnoszące ciśnienie wymagają prądu, a wodociągi mogą zamknąć dopływ. System to wykrywa (`BUDYNEK_BEZ_WODY`) i **nie** generuje wtedy fałszywych alarmów. Uzupełnieniem są podzielniki ciepła z czujnikiem temperatury. |
| **Okna nadawania** (licznik nadaje tylko np. w godzinach 8–20) | Baza wodociągów zna konfigurację (pole `txWindow`), więc odbiornik planuje przejazdy w oknach. Docelowo przy wymianie liczników warto ustawić nadawanie całodobowe. |
| **Zasięg i prędkość** | W zabudowie przyjmujemy zasięg 150 m (Apator podaje do 300 m w terenie otwartym). Wóz jedzie 20 km/h (5,6 m/s), a pętla wjeżdża na podwórka bloków, więc każdy blok jest w zasięgu ok. 2–3 min. Przy interwale 16 s daje to 7–10 ramek z każdego licznika. Przy interwale 120 s trzeba zwolnić albo zrobić kolejny przejazd. Licznik nieodebrany dostaje status `BRAK_DANYCH`, nigdy „wszystko w porządku”. |
| **Kolizje radiowe** | Ramka trwa ok. 7–8 ms, a liczniki nadają niezależnie (jak w protokole ALOHA). Przy setkach liczników część ramek ginie. Dlatego eter je symuluje, a odbiornik łączy wiele odbiorów i przejazdów. |
| **Różni producenci** | wmbusmeters ma ponad 100 sterowników (Apator, Kamstrup, Diehl, Techem i inne). Część formatów jest zastrzeżona (np. AT-WMBUS-04 nie ma sterownika). Nasz ingest przyjmuje znormalizowany `Reading`, więc nowy producent oznacza nowy sterownik, a nie nowy system. |
| Brak sprzętu radiowego na hackathonie | Tor programowy z identycznym formatem ramek. Sprzęt to opcja (A6). |
| Awaria demo na scenie | nagranie zapasowe, demo na jednym laptopie (A i B lokalnie) jako plan C |

## 10. Szkielet prezentacji (5 min + 3 min pytań)

1. **Problem** (30 s): w blackoucie najbardziej zagrożeni są ci, którzy nie zadzwonią: nieprzytomni, po upadku, z demencją. Telefony i aplikacje ich nie uratują.
2. **Obserwacja** (30 s): w ich mieszkaniach coś już nadaje co kilkanaście sekund, na baterii, w blackoucie: liczniki radiowe. Obowiązek z 1.01.2027 sprawia, że będą prawie wszędzie.
3. **Jak to działa** (45 s): diagram §4.1. Przejazd, porównanie, mapa, kolejka wizyt.
4. **Demo na żywo** (2 min): scenariusz §5.
5. **Odsiew fałszywych alarmów** (30 s): wyciek, budynek bez wody, porównanie w pionie.
6. **Odporność** (20 s): zero chmury, odbiornik pasywny, ok. 63 B na odczyt, zasilanie 5 W z gniazda w pojeździe, synchronizacja z rozwiązywaniem konfliktów.
7. **Prywatność i prawo** (20 s): tryb kryzysowy z wygasaniem, usuwanie danych po kryzysie, podstawa w ustawie o ochronie ludności.
8. **Sprzęt i koszt** (15 s): RTL-SDR, Raspberry Pi i GPS za mniej niż 700 zł na pojazd; Apator już tak jeździ (Inkasent).
9. **Wdrożenie** (10 s): porozumienie z wodociągiem, klucze w sztabie, pilotaż na jednym osiedlu.

**Pytania do przećwiczenia:** prywatność, szyfrowanie, woda w blackoucie, zasięg i prędkość, inni producenci, „co jeśli ktoś po prostu nie używa wody”. Odpowiedź na ostatnie: cisza nie wysyła ekipy. Zadanie powstaje dopiero z przyrostu zużycia w strefie ewakuacji, czyli z dowodu, że ktoś jest.

## 11. Mapowanie na kryteria oceny

| Kryterium | Waga | Czym punktujemy |
|---|---|---|
| Pomysłowość | 30% | istniejąca infrastruktura użyta w nowym celu, odsiew fałszywych alarmów (wyciek, brak wody, pion), weryfikacja ewakuacji bez udziału mieszkańca |
| Inżynieria odpornościowa | 20% | pełny offline, pasywny odbiór, liczniki na własnych bateriach, mały transfer, synchronizacja przy okazji |
| Praktyczność | 20% | pełny proces: tryb kryzysowy → przejazd → analiza → kolejka → wizyta → raport → usunięcie danych |
| Design | 20% | jedna mapa, kolor **i** kształt, jedno zadanie na ekranie ekipy, 1 kliknięcie na raport |
| Kompletność | 10% | stabilny symulator, rozwiązywanie konfliktów przy synchronizacji, realna ścieżka sprzętowa (wmbusmeters) |
