# Slajdy osoby A: protokół i sprzęt

Grafiki 1920×1080 (PNG do Google Slides, SVG do PowerPoint/Keynote). Generator: `python3 tools/gen_slajdy_a.py`, a bajty pochodzą z wektora testowego, więc slajd zgadza się z kodem.

---

## Slajd A1: „Co nadaje wodomierz”

![Ramka wM-Bus](a-ramka-wmbus.png)

**Notatki prelegenta (ok. 30 s):**
- Każdy radiowy wodomierz co kilkanaście sekund sam nadaje taką ramkę: 63 bajty, ok. 8 ms w eterze, na baterii wystarczającej na 10–12 lat. Nadaje więc także w blackoucie.
- Część jawna (niebieska) mówi tylko, który licznik nadaje. Numer licznika zamieniamy na adres dzięki bazie wodociągów.
- Stan licznika jest zaszyfrowany AES-128. Klucze ma wodociąg, a w naszym systemie odblokowuje je dopiero tryb kryzysowy.
- Po odszyfrowaniu mamy stan w litrach, a część liczników podaje też stan o północy. Wtedy jeden przejazd wystarcza, żeby wiedzieć, czy dziś ktoś odkręcał wodę.
- Przyrost stanu między przejazdami oznacza, że w mieszkaniu prawdopodobnie ktoś jest (sprawdza to ekipa).

## Slajd A2: „Tor odbiorczy”

![Tor odbiorczy](a-tor-odbiorczy.png)

**Notatki prelegenta (ok. 20 s):**
- Wszystko jest z półki: antena, RTL-SDR za ok. 100–250 zł, Raspberry Pi z GPS i otwarte oprogramowanie (rtl_wmbus, wmbusmeters).
- Odbiór jest pasywny: wóz nic nie nadaje, a całość pobiera ok. 5 W z gniazda 12 V.
- Wodociągi już dziś tak odczytują liczniki (Apator APT-VERTI-1 i Inkasent). Zmieniamy tylko cel: z rozliczeń na ratowanie ludzi.
- Na demo nie potrzebujemy sprzętu: symulator nadaje identyczne ramki, a odbiornik działa bez zmian.

---

## Przygotowane odpowiedzi na pytania jury

| Pytanie | Odpowiedź |
|---|---|
| Skąd wiecie, że ramka tak wygląda? | Format jest z norm EN 13757-3/-4/-7. Nasz koder i niezależna implementacja w Pythonie dają identyczny hex, a CRC sprawdzamy wartością katalogową. Prawdziwe Apatory mają częściowo własny format danych, który wmbusmeters obsługuje osobnymi sterownikami (`apatorna1`, `apator162`). |
| Czy liczniki nadają całą dobę? | Zależy od konfiguracji. Część nadaje tylko w dni robocze 8–20, co pokazujemy w demo (F m.7 i F m.58 w niedzielę dają BRAK DANYCH, a nie „wszystko OK”). Wodociąg zna konfigurację, więc przejazdy planujemy w oknach. |
| Co z kolizjami, gdy nadają setki liczników? | To ALOHA: ramka trwa ok. 8 ms, więc przy 160 licznikach w zasięgu przeżywa ok. 85% ramek. Wóz jest w zasięgu budynku ok. 70 s, czyli odbiera kilka ramek od każdego licznika. Symulator to modeluje, a w demo odbieramy 477–478 z 480 liczników w przejeździe. |
| Jak daleko sięga? | Do ok. 300 m w terenie otwartym (dane Apatora). W zabudowie mniej: przyjmujemy 150 m, dlatego pętla wjeżdża na podwórka bloków, a wóz jedzie 20 km/h. |

## Do sprawdzenia przed prezentacją

- Interwał nadawania „co 10–120 s” to typowy zakres, a nie dana Apatora (u Tauron AMI jest to 10–1800 s). Lepiej mówić „co kilkanaście sekund do kilku minut, zależnie od konfiguracji”.
- Ceny są orientacyjne (grudzień 2026).

Źródła: strony produktów Apator (AT-WMBUS-04, AT-WMBUS-16-2, IN-WMBUS, APT-VERTI-1), wmbusmeters.org/drivers, EN 13757-4, katalog CRC (CRC-16/EN-13757, wartość kontrolna 0xC2B7).
