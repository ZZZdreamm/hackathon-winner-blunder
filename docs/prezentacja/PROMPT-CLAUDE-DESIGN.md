# Prezentacja finałowa: opis i prompt dla Claude Design

**Cel:** 6 slajdów na 5–6 minut przed jury BHL. Slajd 5 zawiera nagranie demo. Prezentację wysyłamy mailem do **niedzieli 6.12, 11:45** na katarzyna.kowalska@best.pw.edu.pl.

## 1. Plan wystąpienia

| # | Slajd | Czas | Jedno zdanie, które ma zostać w głowie jury |
|---|---|---|---|
| 1 | Problem | 0:40 | W kryzysie najbardziej zagrożeni są ci, którzy nie zadzwonią po pomoc. |
| 2 | Rozwiązanie | 1:00 | Wodomierz radiowy nadaje sam, także w blackoucie. Przyrost zużycia oznacza, że ktoś jest w mieszkaniu. |
| 3 | Sprzęt i kontrakt | 0:50 | Wszystko z półki za mniej niż 700 zł na pojazd, w otwartym standardzie Wireless M-Bus. |
| 4 | Dlaczego to działa w kryzysie | 0:40 | Odsiew fałszywych alarmów, zero chmury, prywatność wbudowana w projekt. |
| 5 | Demo (film) | 1:40 | 4 godziny kryzysu w 90 sekund. |
| 6 | Zakończenie | 0:20 | Liczniki już wiszą w każdym bloku. Wystarczy przejechać. |
| | **Razem** | **ok. 5:10** | zapas na oddech i przejścia |

**Jeśli musi być dokładnie 5 slajdów:** przenieś trzy kolumny ze slajdu 4 na slajd zakończenia jako „Dlaczego to zadziała” i usuń slajd 4. Czas się nie zmienia.

## 2. Prompt do wklejenia w Claude Design

Przed wklejeniem dołącz do rozmowy pliki:
- `docs/slajdy/a-ramka-wmbus.png` i `docs/slajdy/a-tor-odbiorczy.png`: materiał źródłowy do slajdu 3;
- nagranie demo (MP4), jeśli jest już gotowe; jeśli nie, zostanie miejsce na wideo.

```text
Zrób prezentację 16:9 po polsku: 6 slajdów na 5–6-minutowe wystąpienie w finale hackathonu
BEST Hacking League 2026 (temat: „Cyfrowa Tarcza: systemy odporne na kryzys”). Słuchacze to jury
techniczne i publiczność. Projekt: HeartBeat Waterdown, drużyna: Blunder Squad.

ZASADY
- Mało tekstu: na slajdzie tytuł plus najwyżej 3 krótkie punkty albo jeden prosty diagram.
  Wszystko, co prelegent mówi, idzie do notatek prelegenta (podaję je niżej przy każdym slajdzie).
- Nie wymyślaj liczb, statystyk, cytatów ani logo firm. Używaj tylko faktów z tego opisu.
- Styl: ciemne tło #0b0f14, tekst #f2f5f8, akcent #4cc2ff. Kolory znaczeniowe, te same co w naszej
  aplikacji: czerwony #ff5a5f = „ktoś został w strefie ewakuacji”, fioletowy #c77dff = „lista MOPS”,
  bursztynowy #ffb020 = „wyciek”, zielony #2fbf71 = „aktywność / OK”, szary #6f7f99 = „brak danych”.
- Wysoki kontrast i duże fonty (tytuły ≥ 40 pt, tekst ≥ 24 pt): ma być czytelne z końca sali.
  Proste ikony liniowe, bez zdjęć stockowych. Spójny układ: tytuł zawsze w tym samym miejscu.
- W stopce każdego slajdu mały napis: „HeartBeat Waterdown · Blunder Squad” i numer slajdu.

SLAJD 1: PROBLEM (40 s)
Tytuł: „Kto nie zadzwoni po pomoc?”
Na slajdzie:
- Blackout, powódź, nakaz ewakuacji: sieć i aplikacje padają razem z prądem.
- Najbardziej zagrożeni to nieprzytomni, osoby po upadku, z demencją i samotni seniorzy.
- Sztab nie wie, kto został w budynku.
Grafika: sylwetka ciemnego bloku mieszkalnego nocą; jedno okno wyróżnione znakiem zapytania.
Notatki prelegenta: „Wszystkie systemy alarmowe zakładają, że człowiek sam poprosi o pomoc:
zadzwoni, kliknie, wyśle SMS. A w blackoucie albo w zalanej dzielnicy najbardziej potrzebują
pomocy ci, którzy tego nie zrobią. Po nakazie ewakuacji sztab nie wie, kto został w mieszkaniach.
Szukaliśmy sygnału, który daje człowiek, nic nie robiąc.”

SLAJD 2: ROZWIĄZANIE (60 s)
Tytuł: „Wodomierz jako znak życia”
Diagram: 3 kroki poziomo ze strzałkami:
 1. „Licznik nadaje sam”: wodomierz radiowy nadaje stan na własnej baterii (10–12 lat),
    także w blackoucie.
 2. „Wóz przejeżdża”: straż, patrol albo autobus miejski z tanim odbiornikiem radiowym.
 3. „Przyrost = ktoś jest”: mapa znaków życia i kolejka wizyt; osoby z listy MOPS na górze.
Pasek na dole slajdu: „Mieszkaniec nic nie musi robić. Od 1.01.2027 zdalny odczyt jest obowiązkowy
dla wodomierzy ciepłej wody i podzielników ciepła w blokach.”
Notatki prelegenta: „Wodomierze radiowe co kilkanaście sekund do kilku minut nadają swój stan.
Mają baterię na ponad 10 lat, więc nadają dalej, gdy nie ma prądu. Wodociągi już dziś odczytują je,
przejeżdżając samochodem. My robimy to samo w kryzysie, tylko w innym celu. Dwa zastosowania.
Pierwsze: weryfikacja ewakuacji. Strefa zalewowa, wszyscy mieli wyjść, a w mieszkaniu 5 ktoś
odkręca wodę, więc wracamy po niego. Drugie: samotny senior z listy MOPS nie zużył wody od 14 godzin,
więc ekipa jedzie do niego jako pierwsza. Od stycznia 2027 takie urządzenie będzie praktycznie
w każdym mieszkaniu w bloku.”

SLAJD 3: SPRZĘT I KONTRAKT (50 s)
Tytuł: „Sprzęt z półki, otwarty standard”
Lewa połowa: tor odbiorczy jako 4 kafelki połączone strzałkami:
 „Wodomierz Apator + nakładka IN-WMBUS” (868,95 MHz, Wireless M-Bus, zasięg do ok. 300 m)
 → „Antena 868 MHz na dachu”
 → „Odbiornik RTL-SDR Blog V4”
 → „Raspberry Pi 5 + GPS” (otwarte oprogramowanie rtl_wmbus i wmbusmeters + nasz system).
 Pod kafelkami duży napis: „poniżej 700 zł na pojazd”.
Prawa połowa: uproszczona ramka radiowa jako dwa prostokąty obok siebie:
 [Numer licznika: jawny] [Stan w litrach: zaszyfrowany AES-128 🔒]
 Podpis: „63 bajty, ok. 8 ms w eterze. Klucze ma wodociąg; używamy ich tylko w trybie kryzysowym.”
Jeśli dołączono obrazy a-ramka-wmbus.png i a-tor-odbiorczy.png, czerp z nich treść, ale narysuj
wersję uproszczoną, pasującą do reszty prezentacji.
Notatki prelegenta: „Niczego nie wymyślamy od zera. Licznik nadaje w normie Wireless M-Bus.
Jawny jest tylko numer licznika, a stan jest zaszyfrowany i klucze ma wodociąg. Odbiornik to
RTL-SDR za około 100–250 zł, a dekodowanie robią otwarte programy. Cały zestaw na wóz kosztuje
mniej niż 700 zł. Dalej system działa jak łańcuch kontraktów: wóz zapisuje odczyty, sztab
liczy statusy, ekipa dostaje jedno zadanie na ekranie. Wszystko synchronizuje się bez internetu,
a przy sprzecznych raportach dwóch ekip wygrywa ważniejszy, na przykład karetka.”

SLAJD 4: DLACZEGO TO DZIAŁA W KRYZYSIE (40 s)
Tytuł: „Bez fałszywych alarmów, bez chmury, z prywatnością”
Trzy kolumny z ikonami:
 1. „Odsiew fałszywych alarmów”: stały przepływ 12 l/h to cieknąca spłuczka, nie człowiek;
    cały budynek bez zużycia to brak wody, a nie 80 zasłabnięć; brak odbioru to „brak danych”,
    nigdy „OK”.
 2. „Odporność”: zero chmury i internetu; odbiornik tylko słucha; ok. 5 W z gniazda w wozie.
 3. „Prywatność”: tryb kryzysowy włącza szef sztabu i wygasa sam; po kryzysie dane są kasowane;
    lista MOPS bez nazwisk; podstawa: ustawa o ochronie ludności z 2024 r.
Notatki prelegenta: „Najtrudniejsze nie jest odebranie sygnału, tylko niewysłanie ekipy
na darmo. Cieknąca spłuczka daje równy przepływ, a człowiek zużywa wodę nierówno, więc system to
rozróżnia. Jeśli w całym bloku nikt nie zużywa wody, to znaczy, że nie ma wody, a nie że wszyscy
zasłabli. Wiemy też, że pytanie o prywatność padnie: dane są używane tylko w trybie kryzysowym,
lokalnie, i kasowane po kryzysie.”

SLAJD 5: DEMO (100 s)
Tytuł: „Demo: 4 godziny kryzysu w 90 sekund”
Duże pole wideo 16:9 zajmujące ok. 80% slajdu. Wstaw dołączony plik MP4 (odtwarzanie po
kliknięciu, bez automatycznego startu). Jeśli pliku nie ma, zostaw wyraźnie oznaczone miejsce
„WIDEO DEMO” w tym samym rozmiarze.
Pod wideo jedna linia legendy w kolorach znaczeniowych:
 ● ktoś został w strefie  ● cisza u osoby z listy MOPS  ● wyciek (odsiany)  ● brak danych
Notatki prelegenta: „Komputer po lewej to osiedle: 480 symulowanych wodomierzy nadających
prawdziwe, szyfrowane ramki. Komputer po prawej to wóz ratowniczy, który zna tylko to, co odbierze
radiem. Pierwszy przejazd o 8:00: budynki zapalają się w miarę przejazdu, a senior z listy MOPS jest
fioletowy od razu, bo jego licznik pamięta stan o północy. Teraz w zalanym bloku A ktoś odkręca
wodę. Drugi przejazd o 10:00: trzy czerwone kropki, czyli ludzie, którzy zostali mimo ewakuacji.
Wyciek jest żółty, więc nie wysyłamy po niego ekipy. Dwa liczniki są szare: nadają tylko w dni
robocze, więc system mówi uczciwie, że nie wie. Ekipa dostaje zadanie i jednym kliknięciem
zgłasza wynik.”

SLAJD 6: ZAKOŃCZENIE (20 s)
Tytuł (duży, na środku): „Liczniki już wiszą w każdym bloku. Wystarczy przejechać.”
Pod spodem: „HeartBeat Waterdown · Blunder Squad”
Trzy krótkie punkty „Następny krok”: porozumienie z miejską spółką wodną o kluczach;
pilotaż na jednym osiedlu; zestawy do wozów straży i autobusów.
Na dole: „Kod: [LINK DO REPOZYTORIUM]” oraz „Dziękujemy, pytania?”
Notatki prelegenta: „Infrastruktura już istnieje i działa w blackoucie. Potrzebne jest porozumienie
z wodociągiem i pilotaż na jednym osiedlu. Dziękujemy.”

Na końcu sprawdź: 6 slajdów, na żadnym nie więcej niż ok. 30 słów poza tytułem, wszystkie notatki
prelegenta są uzupełnione, a kolory znaczeniowe są takie same na slajdach 4 i 5.
```

## 3. Scenariusz nagrania demo (ok. 90 s)

Nagrywamy ekran 1920×1080 bez dźwięku (prelegent mówi na żywo). Przejazdy przyspieszamy w montażu. Każdy moment opisujemy krótkim napisem na filmie, żeby był zrozumiały bez głosu.

| Czas | Co widać | Napis na filmie |
|---|---|---|
| 0:00–0:08 | sztab: mapa osiedla, baner trybu kryzysowego, wóz w bazie | „06:00 nakaz ewakuacji bloków A–C” |
| 0:08–0:30 | przejazd 1 (przyspieszony): budynki zapalają się w miarę odbioru; E m.12 od razu fioletowy | „Przejazd 1 · 08:00” |
| 0:30–0:38 | panel osiedla: klik „Odkręć wodę: blok A, m. 5” | „Ktoś w zalanym bloku odkręca wodę” |
| 0:38–0:62 | przejazd 2: 3 czerwone kropki (A m.5, B m.22, C m.63), żółty wyciek B m.17, szare F m.7 i F m.58 | „Przejazd 2 · 10:00” |
| 0:62–0:80 | kolejka wizyt: na górze MOPS i strefa; ekipa na telefonie klika „POMOC” | „Ekipa: jedno zadanie, jedno kliknięcie” |
| 0:80–0:90 | (jeśli jest) dwie ekipy offline, po synchronizacji „KARETKA” i znacznik „sprzeczne raporty” | „Konflikt: wygrywa ważniejsze zgłoszenie” |

Jak nagrać część osiedla: `npm run osiedle`, panel `http://localhost:8080/`, a dalej kroki z [osiedle/README.md](../../osiedle/README.md) („Prowadzenie demo”). Nagrywać np. w OBS. Pokazujemy tylko to, co faktycznie działa: jeśli widoku ekipy albo synchronizacji nie będzie gotowe, wycinamy te wiersze, a slajd 5 i notatki skracamy.

## 4. Lista kontrolna przed wysłaniem (do 11:45)

- [ ] Wideo działa po kliknięciu, także offline (plik osadzony, a nie link do internetu).
- [ ] Link do repozytorium na slajdzie 6 jest prawdziwy.
- [ ] Notatki zgadzają się z tym, co widać na filmie (np. numery mieszkań).
- [ ] Próba na czas: całość poniżej 6 minut, demo poniżej 2 minut.
- [ ] Zapasowy eksport do PDF z kadrem z filmu na slajdzie 5 (gdyby wideo nie ruszyło).
- [ ] Mail: temat `[BHL][SW][Blunder Squad]`.
- [ ] Odpowiedzi na pytania jury przećwiczone: [docs/slajdy/A-protokol-i-sprzet.md](../slajdy/A-protokol-i-sprzet.md) i PLAN-PROJEKTU §9.
