# UI: laptop w wozie (osoba C)

Główny ekran to **laptop w wozie**: działa offline, ma lokalną bazę wszystkich mieszkań osiedla, oznacza mieszkania z problemami na podstawie odczytów odbiornika (B), a pracownik wpisuje na nim wyniki wizyt po powrocie do wozu. Sztab dostaje raport (plik) dopiero po powrocie do bazy, bo w trasie nie ma internetu. Telefony ekip nie są potrzebne.

Kod: [`ui/`](../ui) · Dane mapy: [`data/`](../data) · Kontrakt: [KONTRAKT.md](KONTRAKT.md) §4.3 (pliki mapy), §5 (ws/REST), §6 (synchronizacja)

## Co jest zrobione

| Zadanie | Gdzie | Stan |
|---|---|---|
| C1 dane mapy | `data/osiedle.geojson`, `data/strefa.geojson`, `data/trasa.geojson`, podkład `data/warszawa-osm.geojson` (generator: `python3 tools/gen_mapa_warszawa.py` lub `just ui-gen-mapa`) | ✅ **prawdziwy fragment Warszawy (Saska Kępa) z OpenStreetMap**: 6 prawdziwych bloków A–F (al. Stanów Zjednoczonych 16 i 20, Lotaryńska 48, Saska 10 i 6, Afrykańska 7; model 2 klatki × 10 pięter × 4 lokale = 480), A–C w strefie zalewu od Wisły, pętla 2,05 km po prawdziwych ulicach, baza ok. 400 m od osiedla. Podkład (ulice z podpisami, budynki, Wisła) jest wkompilowany w paczkę, a atrybucja OSM jest na mapie. Stary generator `ui/tools/gen-mapa.ts` tworzy osiedle syntetyczne tylko z flagą `--syntetyczna`. |
| C2 **laptop w wozie** (główny ekran) | `ui/src/sztab/` → `http://<komputer-B>:5173/` | ✅ mapa offline (Leaflet bez kafelków), wóz z okręgiem zasięgu, budynki: kolor + kształt + liczby, legenda, zegar symulacji, numer i etap przejazdu (dojazd do trasy / w trakcie / zakończony) |
| C3 przekrój bloku | `ui/src/sztab/Przekroj.tsx` | ✅ klik w blok → siatka piętro × lokal (klatki obok siebie), klik w lokal → szczegóły (Δ, ostatnia aktywność, przejazdy…) |
| C4 mieszkania do sprawdzenia + baner | `ListaWizyt.tsx`, `Baner.tsx`, `raport.ts` | ✅ P1/P3 z analizy odczytów; **wynik wizyty wpisuje pracownik na laptopie** po powrocie do wozu (2 przyciski: **OSOBA BYŁA** albo **NIKOGO**; można poprawić); **„Raport dla sztabu”** zapisuje plik JSON (mieszkania z problemami jeszcze niesprawdzone, `mieszkaniaSprawdzone` z wynikiem wizyty, np. „B m. 22: OSOBA BYŁA, 12:05”, oraz wszystkie wizyty z historią), który przekazuje się w sztabie po powrocie, bo w trasie nie ma połączenia; baner trybu kryzysowego z odliczaniem i PIN-em |
| C5 PWA ekipy (telefony) | `ui/src/ekipa/` | ⏸ **nieużywane w demo**: wyniki wizyt wpisuje się na laptopie w wozie. Kod zostaje jako opcja (outbox w IndexedDB, synchronizacja z konfliktami). |
| C6 system wizualny | `ui/src/wspolne/paleta.ts`, `style.css` | ✅ ciemne tło, kontrast ≥ 7:1 (sprawdzany testem), czcionki ≥ 18 px (sprawdzane testem), każdy status = kolor + kształt + etykieta |
| C7 prezentacja, nagranie | – | ❌ do zrobienia ręcznie (szkielet slajdów: PLAN-PROJEKTU §10) |

Dodatkowo: **makieta odbiornika** (`ui/mock-server/`), czyli serwer zgodny z KONTRAKT §5 i §6, który odgrywa scenariusz z PLAN §5. Pozwala pracować i ćwiczyć demo bez backendu osoby B. Prawdziwy odbiornik zastępuje ją 1:1 na porcie 3000.

## Uruchomienie

Wymagany Node ≥ 18.18 (sprawdzone na 18.19).

```bash
just ui-install          # npm ci w ui/
just ui-demo             # makieta :3000 + UI :5173 naraz
# albo osobno:
just ui-mock             # makieta odbiornika (PIN 1234); np. just ui-mock "SPEED=10 AUTOSTART=1"
just ui-dev              # UI; ODBIORNIK=192.168.1.20:3000 just ui-dev — gdy odbiornik jest na innym komputerze
just ui-check            # typy + lint + testy + build
```

- Laptop w wozie: `http://localhost:5173/`
- (opcjonalnie, nieużywane w demo) telefon ekipy: `http://<IP komputera B>:5173/ekipa/?urzadzenie=EKIPA-2`
- Parametr `?odbiornik=host:port` łączy UI bezpośrednio z odbiornikiem, z pominięciem proxy Vite (makieta wysyła nagłówki CORS).

Vite przekazuje `/ui` (WebSocket) i `/api` do `ODBIORNIK` (domyślnie `localhost:3000`), więc telefon łączy się tylko z jednym adresem.

### Scenariusz na makiecie

1. Kliknij **Włącz tryb kryzysowy**, PIN `1234`. Po ok. 2 s wóz wyjeżdża z bazy (przejazd 1, 08:00).
2. Przejazd 1: połowa liczników (z rekordem dobowym) od razu ma status, reszta dostaje ○ „Za mało danych – czeka na kolejny przejazd”. Blok D jest kreskowany (bez wody).
3. Po powrocie do bazy i ok. 8 s przerwy rusza przejazd 2 (10:00). Pojawiają się ● czerwone A m. 5, B m. 23, C m. 61, ▲ wyciek B m. 17, ✕ brak danych F m. 79 i 80 oraz kolejka: P1 strefa ×3, P3 wyciek.
4. Pracownik wraca do wozu i na laptopie klika wynik wizyty na karcie mieszkania: **OSOBA BYŁA** albo **NIKOGO**. Szczegóły (karetka, odmowa wyjścia) idą radiem służbowym. W kontrakcie to nadal kody `POMOC` i `NIKOGO`; `OK` i `KARETKA` zostają w kontrakcie, ale UI ich nie pokazuje. Wynik można poprawić, klikając kartę i inny przycisk. Mieszkanie z zamkniętą wizytą zmienia wygląd na mapie, w liczbach przy bloku i w przekroju: **✓ Sprawdzone: osoba była** (pomarańczowy ptaszek) albo **Sprawdzone: nikogo** (niebieski ptaszek w kółku). Odczyt radiowy nadal widać w szczegółach mieszkania. Gdy odbiornik otworzy dla mieszkania nowe zadanie (np. aktywność po wizycie „nikogo”), mieszkanie wraca do koloru z odczytu. Po przejazdach **Raport dla sztabu** zapisuje plik do przekazania w bazie.
5. Przejazd 3 (12:00): A m. 5 bez aktywności.
6. **Zakończ kryzys, usuń dane** (PIN) czyści mapę i kolejkę, a zegar makiety wraca na 07:55, więc demo można powtórzyć bez restartu.

Zmienne makiety: `PORT` (3000), `PIN` (1234), `SPEED` (12, przyspieszenie zegara), `PAUSE_MS` (8000, postój w bazie), `AUTOSTART=1`.

## Offline i PWA

- Mapa nie pobiera kafelków. Wszystkie warstwy pochodzą z `data/*.geojson` wkompilowanych w paczkę, a Leaflet i style są lokalne. Nic nie wychodzi do internetu.
- Ekipa zapisuje każde zgłoszenie najpierw w **IndexedDB** (outbox, kopia zadań, `deviceId`, `seq`, `cursor`), więc przeżywa ono przeładowanie strony i tryb samolotowy. Z outboxu znikają tylko zdarzenia z `accepted`.
- **Service worker** (`ui/public/ekipa/sw.js`) zapamiętuje powłokę aplikacji, żeby dało się ją otworzyć ponownie bez sieci. Przeglądarki uruchamiają SW **tylko w bezpiecznym kontekście** (HTTPS albo `localhost`). Telefon w sieci lokalnej po `http://192.168.x.x` go nie dostanie. Na demo:
  - wystarczy **nie przeładowywać** strony po przejściu w tryb samolotowy (aplikacja i outbox działają w pamięci i w IndexedDB), albo
  - w Chrome na Androidzie: `chrome://flags/#unsafely-treat-insecure-origin-as-secure` → dodaj `http://<IP>:4173`, albo
  - `adb reverse tcp:4173 tcp:4173` i otwórz `http://localhost:4173/ekipa/` na telefonie.
  SW rejestruje się tylko w buildzie produkcyjnym (`just ui-preview`), żeby nie przeszkadzał przy pracy z Vite.

## Ustalenia do potwierdzenia z zespołem

1. **Numeracja lokali.** `MeterStatus` nie ma pola klatki, więc przekrój wylicza położenie z numeru lokalu: numeracja ciągła przez klatki, piętra od 0 (parter), `numer = (klatka−1)·piętra·lokale + piętro·lokale + pozycja`. Zgadza się z przykładem z KONTRAKT §4.1 (A, kl. 1, piętro 1, m. 5). **Osoba A (generator `meters.json`) musi numerować tak samo.** Lokale spoza układu przekrój wypisuje pod siatką.
2. **`tasks` przez ws** traktujemy jako **pełną listę** zadań (zastępuje poprzednią).
3. **Czas:** odliczanie, „ile temu” i wygaśnięcie kryzysu liczymy z `simTime` (KONTRAKT §2.2). Czas symulacji wyświetlamy **w UTC, bez przeliczania** (`2026-12-06T08:00:00Z` → 08:00), tak jak panel osiedla (A) i harmonogram odbiornika (B), więc oba ekrany demo pokazują te same godziny. Czasem lokalnym urządzenia jest tylko „ostatnia synchronizacja” w aplikacji ekipy.
4. Rozstrzygnięcie konfliktu ze sztabu idzie przez `POST /api/sync` z `deviceId: "SZTAB"`, `resolve: true` (KONTRAKT §6.3 pkt 3).
5. **Reguły §6.3 w kodzie:** `ui/mock-server/logika/rozstrzyganie.ts` (czysta funkcja z testami). Osoba B może ją przenieść do odbiornika. Remis po `deviceTime` rozstrzyga `deviceId` w kolejności alfabetycznej (wygrywa wcześniejszy).

## Testy

`just ui-check` uruchamia `tsc -b`, ESLint, 101 testów (Vitest) i build. Testy obejmują:
- dane mapy (A–C w strefie, baza poza zasięgiem, każdy blok w zasięgu trasy, rozmiary obrysów, walidację błędnych plików),
- numerację lokali (wszystkie 80 lokali w obie strony),
- kontrast ≥ 7:1 dla każdego koloru na każdym tle, zgodność CSS z paletą i minimalny rozmiar czcionek,
- reducer sztabu, opis przejazdu w pasku (w trakcie / dojazd do trasy / zakończony), parser wiadomości ws, klienta ws (ponowne łączenie 1→2→…5 s, zamykanie w trakcie łączenia), reguły rozstrzygania konfliktów, polską odmianę liczebników,
- silnik synchronizacji ekipy na IndexedDB (`fake-indexeddb`): restart, okno cofania, `accepted`, brak sieci, błędy, harmonogram 15 s / backoff 2→4→… s / brak lawiny zapytań przy nieprzyjętych zdarzeniach,
- **test end-to-end**: makieta w osobnym procesie, tryb kryzysowy → 2 przejazdy (480 statusów, zadania) → dwie ekipy z konfliktem → rozstrzygnięcie sztabu → idempotencja → koniec kryzysu z usunięciem danych i powrotem zegara do startu.

Dodatkowo cały scenariusz demo przeszedł w prawdziwym Chromium (Playwright, poza repo). Ekran sztabu 1920×1080 i dwa telefony (Pixel 7) w trybie offline zostały przeklikane od włączenia kryzysu do jego zakończenia, bez błędów i ostrzeżeń w konsoli. Sprawdzone też: ciemne tło mapy, nienachodzące etykiety bloków i podpis strefy.
