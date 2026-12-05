# HeartBeat Waterdown: urządzenia, moduły i protokoły

## 1. Mieszkanie → wóz → baza: od wodomierza Apatora do wizyty ekipy

Nakładka sama nadaje stan wodomierza. Przejeżdżający wóz tylko słucha – nie odpytuje licznika i nie wysyła potwierdzenia.

```mermaid
flowchart TB
    subgraph HOME["Mieszkanie"]
        TX["Wodomierz Apator JS Smart+<br/>Bateryjna nakładka IN-WMBUS"]
    end
    subgraph VAN["Wóz"]
        RX["Antena dachowa + odbiornik RTL-SDR"]
        PI["Raspberry Pi 5 · Linux<br/>rtl_sdr → rtl_wmbus → wmbusmeters"]
        LOG["Aplikacja wozu<br/>Zapis odczytu w dzienniku NDJSON"]
        RX -->|"USB · próbki sygnału"| PI
        PI -->|"JSON · lokalnie przez stdin"| LOG
    end
    subgraph BASE["Baza wozów · sztab"]
        ANALIZA["Komputer sztabu<br/>Porównanie odczytów z przejazdów"]
        MAPA["Mapa: statusy mieszkań"]
        WIZYTY["Kolejka wizyt dla ekip"]
        ANALIZA --> MAPA
        ANALIZA --> WIZYTY
    end
    TX -->|"Wireless M-Bus · 868,95 MHz"| RX
    LOG -->|"Po powrocie: plik NDJSON przez USB lub lokalne Wi-Fi"| ANALIZA
```

**Co robią narzędzia w wozie?** `rtl_sdr` pobiera z odbiornika próbki sygnału (I/Q). `rtl_wmbus` odtwarza z nich telegram Wireless M-Bus. `wmbusmeters` używa sterownika `apatorna1` i klucza licznika, żeby odczytać stan wodomierza. Aplikacja dostaje już odczyt w JSON, nie sygnał radiowy.

**Co dzieje się w bazie?** Sztab przypisuje odczyty do lokali i porównuje zużycie w czasie. Na mapie rozróżnia m.in. aktywność, możliwy wyciek i brak danych. Przy ustalaniu kolejności wizyt uwzględnia strefę ewakuacji i listę MOPS. Gdy telefon ekipy wraca w zasięg lokalnego Wi-Fi, przez `POST /api/sync` pobiera zadania i odsyła wyniki wizyt. W demo wóz i sztab korzystają z tego samego dziennika – nie trzeba przenosić pliku.

To projektowany tor sprzętowy; dokumentacja nie potwierdza testu na fizycznym RTL-SDR. W planie wóz ma też GPS do oznaczania miejsca odczytu; obecny kod symuluje pozycję. [Inne warianty sprzętu opisuje plan (§3)](PLAN-PROJEKTU.md).

## 2. Demo: dwa komputery i telefon, bez radia

Strzałki pokazują kierunek **danych**. Połączenie `/air` nawiązuje B, `/ui` – przeglądarka sztabu, a każde żądanie synchronizacji – telefon. A i B mogą też działać na jednym laptopie.

```mermaid
flowchart TB
    subgraph A["Komputer A · osiedle"]
        P["Panel reżysera / CLI"]
        S["Symulator: zegar i 480 wodomierzy<br/>koder @hb/wmbus"]
        E["Eter: zasięg, RSSI, straty i kolizje"]
        P -->|"WS :8080/panel · ctl"| S
        S -->|"WS :8080/panel · stan i potwierdzenie"| P
        S -->|"lokalnie: telegram T1 zaszyfrowany AES-128-CBC"| E
    end
    subgraph B["Komputer B · wóz i sztab"]
        G["GPS symulowany z trasa.geojson<br/>pozycja i numer przejazdu"]
        R["Odbiornik Node.js<br/>dekodowanie i normalizacja do Reading"]
        K["Analiza i kolejka wizyt<br/>API :3000"]
        U["Przeglądarka sztabu<br/>mapa offline, przekrój bloku, lista wizyt"]
        G -->|"pozycja i przejazd"| R
        R -->|"Reading · lokalnie w procesie"| K
        K -->|"WS /ui · snapshot, statusy, pozycja, zadania"| U
        U -->|"HTTP POST /api/* · kryzys, przejazd, rozstrzygnięcie"| K
    end
    E -->|"WS :8080/air · frame: hex bez CRC, RSSI, simTime; clock"| R
    R -->|"ten sam WS /air · hello, pos"| E
    F["Telefon ekipy · PWA<br/>zadania i niewysłane raporty w IndexedDB"]
    F -->|"HTTP POST /api/sync · cursor i zdarzenia"| K
    K -->|"odpowiedź JSON · accepted, zmiany zadań i zdarzeń, nowy cursor"| F
```

`/panel` pokazuje prowadzącemu rzeczywisty stan symulacji. Odbiornik korzysta tylko z `/air`: nie dostaje modelu zużycia, adresu ani gotowego statusu. Wysyła własną pozycję, żeby A mógł zasymulować zasięg – **nie jest to odpowiedź radiowa do wodomierza**. Wszystkie komunikaty WS są w JSON; hex to zapis telegramu wewnątrz `frame`.

Panel reżysera ładuje się z `http://A:8080/`. W demo sztab otwiera `http://B:5173/`, a telefon `http://B:5173/ekipa/`. Vite przekazuje `/ui` (WS) i `/api` (HTTP) do backendu `B:3000`; w trybie podglądu buildu portem frontendu jest `4173`. Mapa ma lokalne warstwy GeoJSON, bez zewnętrznego serwera kafelków.

W demo wóz i sztab współdzielą proces i dziennik. W planowanym wdrożeniu wóz po powrocie przekazuje do osobnego sztabu plik NDJSON przez USB lub lokalne Wi-Fi; plan nie określa protokołu transferu pliku.

## 3. Wewnątrz backendu: od telegramu do zadania

```mermaid
flowchart LR
    KEY["meters.json<br/>ID, lokal, klucz AES"] --> DEC["Dekoder B<br/>odbiornik/src/wmbus.ts"]
    HEX["Surowy telegram<br/>WS lub stdin"] --> DEC
    DEC --> ING["Ingest<br/>Reading + deduplikacja"]
    JSONIN["JSON wmbusmeters<br/>stdin"] --> ING
    CTX["GPS, zegar, przejazdy"] --> ING
    DEC -->|"nierozpoznana ramka"| UNK["unknown · tylko statystyki"]
    UNK --> J[("Dziennik NDJSON")]
    ING -->|"zapis"| J
    ING -->|"Reading w pamięci"| AN["Analiza lokalu, pionu i budynku"]
    J -->|"odtworzenie stanu po restarcie"| AN
    DATA["Baza lokali, MOPS, strefa GeoJSON"] --> AN
    AN -->|"status i priorytet"| Q["Kolejka zadań i historia wizyt"]
    Q -->|"zmiany zadań"| API["API sztabu i ekip"]
    API -->|"zdarzenia wizyt z synchronizacji"| Q
    Q -->|"zadania i zdarzenia"| J
```

- `osiedle/` zależy od `shared/wmbus/` (pakiet `@hb/wmbus`) do kodowania telegramów. Backend `odbiornik/` używa **własnego** `src/wmbus.ts` zgodnego z tym samym kontraktem. To wspólny format, a nie wspólny dekoder w obu procesach.
- `data/` to pliki wgrane lokalnie: `meters.json` wiąże licznik z lokalem i kluczem; `mops.json` dostarcza kategorii do priorytetów; `osiedle`, `strefa`, `trasa` i `warszawa-osm` w GeoJSON dostarczają geometrii. Klucze nie są wysyłane przez `/air`; klucze demo są jawne w lokalnym pliku. B dekoduje surową ramkę tylko w aktywnym trybie kryzysowym.
- `odbiornik/src/receiver.ts` łączy dekoder, ingest, dziennik, analizę i zadania. Na żywo analiza korzysta z odczytów w pamięci, nie odpytuje pliku po każdym telegramie. `odbiornik/data/dziennik.ndjson` umożliwia odtworzenie stanu po restarcie; `unknown` nie staje się odczytem zużycia.
- `ui/src/sztab/` odbiera początkowy `snapshot` i późniejsze zdarzenia przez `/ui`. Polecenia wysyła osobno: `POST /api/crisis`, `/api/crisis/end`, `/api/pass/start`; rozstrzygnięcie sporu jest zdarzeniem `SZTAB` przez `/api/sync`.
- `ui/src/ekipa/` nie tworzy zadań. Zapisuje wynik wizyty najpierw w IndexedDB, a po odzyskaniu LAN wysyła go do sztabu. Serwer przyjmuje zdarzenia idempotentnie według `eventId`; telefon usuwa z kolejki wysyłkowej tylko pozycje z `accepted`. Ekipy nie synchronizują się ze sobą bezpośrednio.
- **Narzędzia zastępcze, nie kolejne usługi:** `osiedle/src/listen.ts` to odbiornik testowy; `odbiornik/tools/mock-eter.ts` zastępuje A, a `ui/mock-server/` zastępuje B. Nie są wymagane równocześnie z zastępowanym modułem.

### Dwie różnice istotne przy podłączaniu sprzętu

1. W trybie JSON most A wypisuje już `Reading` (`meterId`, `totalL`). Wejście JSON B oczekuje pól **`id`, `total_m3`**, więc nie należy łączyć tych dwóch etapów szeregowo. Do B przekazuje się wyjście `wmbusmeters` bezpośrednio; wariant `inject` mostu służy surowym telegramom.
2. Eter oznacza telegram z mostu jako `source: "radio"`, zgodnie z kontraktem. Klient B obecnie nie przekazuje tego pola dalej i zapisuje rozpoznany odczyt z `/air` jako `source: "eter"`. Sam wpis w dzienniku nie rozróżni tych dwóch źródeł.

**Podstawa diagramów:** [plan, zwłaszcza §3–4](PLAN-PROJEKTU.md), [projekt prezentacji, slajdy 2–3](prezentacja/PROMPT-CLAUDE-DESIGN.md), [kontrakt §1–6](KONTRAKT.md), [tor sprzętowy](instrukcja-wmbusmeters-apator.md) i [UI](UI.md). Połączenia sprawdzono w implementacji [serwera A](../osiedle/src/server.ts), [mostu](../osiedle/src/bridge.ts), [wejść B](../odbiornik/src/main.ts), [ingestu](../odbiornik/src/ingest.ts), [API](../odbiornik/src/server.ts) oraz [proxy UI](../ui/vite.config.ts).
