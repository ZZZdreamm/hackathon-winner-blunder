# Odbiór wodomierzy Apator przez RTL-SDR i wmbusmeters

Instrukcja dla zespołu: instalacja toru odbiorczego na Linuksie (Ubuntu / Debian / Raspberry Pi OS), weryfikacja odbioru i odczyt wodomierzy Apator, w tym modułu **AT-WMBUS-04**.

> **Zasada:** odszyfrowujemy wyłącznie urządzenia, do których mamy klucz i zgodę właściciela (nasze testowe liczniki albo liczniki przekazane w ramach porozumienia). Do pomiaru zasięgu wystarczają jawne nagłówki ramek, których nie trzeba odszyfrowywać.

---

## 1. Tor odbiorczy

```
wodomierz ──868,95 MHz──▶ antena ─▶ RTL-SDR ─▶ rtl_sdr ─▶ rtl_wmbus ─▶ wmbusmeters ─▶ JSON ─▶ nasza aplikacja
                                                 (próbki)   (ramki)      (deszyfrowanie,
                                                                          dekodowanie)
```

| Składnik | Rola | Źródło |
|---|---|---|
| `rtl-sdr` (Osmocom) | sterownik i `rtl_sdr` / `rtl_test` | https://projects.osmocom.org/projects/rtl-sdr/wiki |
| `rtl-wmbus` | demodulacja wM-Bus (tryby T1 i C1) z próbek RTL-SDR | https://github.com/weetmuts/rtl-wmbus |
| `wmbusmeters` | deszyfrowanie (AES) i dekodowanie ramek sterownikami | https://github.com/wmbusmeters/wmbusmeters |

## 2. Instalacja

### 2.1. Pakiety systemowe i sterownik RTL-SDR

```bash
sudo apt update
sudo apt install -y git build-essential pkg-config cmake \
                    rtl-sdr librtlsdr-dev libusb-1.0-0-dev libncurses-dev
```

Linux domyślnie traktuje RTL-SDR jako tuner telewizyjny DVB-T. Trzeba zablokować ten moduł jądra:

```bash
echo 'blacklist dvb_usb_rtl28xxu' | sudo tee /etc/modprobe.d/blacklist-rtl-sdr.conf
sudo modprobe -r dvb_usb_rtl28xxu 2>/dev/null || true
# wyjmij i włóż ponownie odbiornik do USB
```

Test odbiornika:

```bash
rtl_test -t
```

Oczekiwane: wykryte urządzenie oraz tuner (np. `Rafael Micro R820T` / `R828D`). Jeśli pojawia się `usb_claim_interface error`, moduł DVB nadal jest załadowany: sprawdź blokadę i włóż odbiornik ponownie.

> **WSL2:** RTL-SDR wymaga przekazania urządzenia USB do WSL (`usbipd`). Prościej i pewniej jest uruchamiać tor odbiorczy na natywnym Linuksie albo na Raspberry Pi.

### 2.2. rtl-wmbus

```bash
cd ~/src            # dowolny katalog roboczy
git clone https://github.com/weetmuts/rtl-wmbus.git
cd rtl-wmbus
make release
sudo make install   # jeśli target install nie istnieje: sudo cp build/rtl_wmbus /usr/local/bin/
which rtl_wmbus     # musi zwrócić ścieżkę
```

W Debianie (unstable, trixie-backports) jest też pakiet `rtl-wmbus`.

### 2.3. wmbusmeters

Wariant A, ze źródeł (zalecany, najnowsze sterowniki):

```bash
cd ~/src
git clone https://github.com/wmbusmeters/wmbusmeters.git
cd wmbusmeters
./configure
make
sudo make install   # instaluje też usługę systemd i katalogi /etc/wmbusmeters*
wmbusmeters --version
```

Jeśli `./configure` zgłosi brak biblioteki, doinstaluj odpowiedni pakiet `-dev` i powtórz.

Wariant B, snap: `sudo snap install wmbusmeters`. Snap może wymagać ręcznego podłączenia dostępu do USB, więc w razie problemów użyj wariantu A.

## 3. Weryfikacja odbioru (bez kluczy)

Nasłuch wszystkich ramek w okolicy:

```bash
wmbusmeters --logtelegrams --verbose rtlwmbus
```

Domyślna częstotliwość to 868,95 MHz. Przy słabym odbiorze można przestroić lekko w dół: `rtlwmbus:868.9M`.

W wyjściu szukaj ramek z kodem producenta Apatora: **`APA`** lub **`APT`**. Zapisz:
- **id** (8 cyfr): identyfikator nadajnika,
- **kod producenta, wersję i typ** (np. `APA,14,07`): po nich wmbusmeters dobiera sterownik,
- **surową ramkę szesnastkową** (`telegram=|...|`): przyda się do analizy.

Pomiar zasięgu: dla każdego miejsca pomiaru zanotuj liczbę unikalnych id i siłę sygnału (RSSI w logu `--verbose`). To dane na slajd.

## 4. Dobór sterownika dla urządzeń Apator

Sterowniki Apatora dostępne w wmbusmeters (lista: https://wmbusmeters.org/drivers/):

| Sterownik | Typ | Wykrywanie (producent, wersja, typ) | Uwagi |
|---|---|---|---|
| `apatorna1` | wodomierz | `APA,14,07` | nakładka **APT-WMBUS-NA-1**, wymaga indywidualnego klucza |
| `apator162` | wodomierz | `APA,05,06`, `APA,05,07` | **AT-WMBUS-16-2** |
| `apator172` | wodomierz | `APT,04,11` | **AT-WMBUS-17-2** (m.in. JS-02 Smart+) |
| `apator08` | wodomierz / gazomierz | `APT,03,03`, `APT,0F,0F` | **AT-WMBUS-08** |
| `apatoreitn` | podzielnik ciepła | `APA,04,08`, `APT,04,08` | E-ITN 30.x |
| `apatoreitn40` | podzielnik ciepła | `APA,09,08` i warianty | E-ITN 40 |

Przypisania modeli w ostatniej kolumnie pochodzą częściowo z zewnętrznej listy zgodności (https://meterradiobridge.pl/en/compatibility), a nie z dokumentacji wmbusmeters. Należy je potwierdzić na prawdziwej ramce.

### 4.1. AT-WMBUS-04: stan wiedzy

- **AT-WMBUS-04** to moduł radiowy **z wejściem impulsowym**: kontaktron w module zlicza obroty magnesu w liczydle wodomierza. Nadaje w paśmie **868,95 MHz** protokołem **Wireless M-Bus**, jednokierunkowo.
- **Nie znaleźliśmy dedykowanego sterownika** dla AT-WMBUS-04 ani w wmbusmeters, ani na zewnętrznej liście zgodności. Wsparcie trzeba **sprawdzić empirycznie** (sekcja 4.2).
- Ponieważ moduł liczy impulsy, odczytana wartość to **liczba impulsów** albo stan przeliczony przez moduł. Do przeliczenia na m³ może być potrzebna **waga impulsu** i **stan początkowy** z protokołu montażu.
- Dokumentacja: strona produktu https://www.apator.com/en/products-and-services/water-and-heat/devices-remote-reading-systems/devices-wireless-system/wmbus-04. Instrukcja (EN) jest dostępna w serwisach z instrukcjami (np. manualshive.com). Należy z niej potwierdzić tryb (T1/C1), interwał nadawania i szyfrowanie.

### 4.2. Procedura dla nieznanego modelu (np. AT-WMBUS-04)

1. Złap ramkę (sekcja 3) i odczytaj trójkę producent/wersja/typ.
2. Jeśli trójka pasuje do sterownika z tabeli, użyj go.
3. Jeśli nie pasuje, uruchom analizę, która próbuje wszystkich sterowników (`--analyze`; dokładną składnię potwierdź w `wmbusmeters --help`):

   ```bash
   wmbusmeters --analyze <TELEGRAM_HEX>
   wmbusmeters --analyze=<KLUCZ_AES_HEX> <TELEGRAM_HEX>   # gdy ramka jest szyfrowana
   ```

4. Jeśli żaden sterownik nie dekoduje poprawnie, napisz **własny sterownik w formacie XMQ** i umieść go w `/etc/wmbusmeters.drivers.d/` (bez rekompilacji). Wzorem może być `apator162.xmq` lub `apatorna1.xmq` z repozytorium.
5. Plan awaryjny na hackathon: logujemy surowe ramki (`--logtelegrams`), a deszyfrowanie (AES-128-CBC, tryb 5) i parsowanie pola licznika robimy we własnym kodzie.

## 5. Odczyt konkretnego licznika

### 5.1. Jednorazowo z linii poleceń

```bash
# składnia: wmbusmeters [opcje] <urządzenie> <nazwa> <sterownik> <id> <klucz>
wmbusmeters --format=json rtlwmbus Lipowa5_m12 apatorna1 12345678 00112233445566778899AABBCCDDEEFF
```

Dla niezaszyfrowanych ramek zamiast klucza podaj `NOKEY`. Każda odebrana ramka daje jedną linię JSON, np. (pola zależą od sterownika):

```json
{"media":"water","meter":"apatorna1","name":"Lipowa5_m12","id":"12345678","total_m3":123.456,"timestamp":"2026-12-05T15:42:11Z"}
```

### 5.2. Jako usługa (wiele liczników)

`/etc/wmbusmeters.conf`:

```ini
loglevel=normal
device=rtlwmbus
logtelegrams=false
format=json
meterfiles=/var/lib/wmbusmeters/meter_readings
meterfilesaction=append
# przekazanie każdego odczytu do naszej aplikacji:
shell=/usr/local/bin/znak-zycia-ingest "$METER_JSON"
```

Jeden plik na licznik w `/etc/wmbusmeters.d/`, generowany skryptem z CSV od zarządcy (format: `docs/porozumienie-wzor.md`, Załącznik nr 1):

```ini
# /etc/wmbusmeters.d/Lipowa5_B_m12_zimna
name=Lipowa5_B_m12_zimna
driver=apatorna1
id=12345678
key=00112233445566778899AABBCCDDEEFF
```

Uruchomienie usługi:

```bash
sudo systemctl restart wmbusmeters
journalctl -u wmbusmeters -f
```

### 5.3. Generator plików liczników z CSV (szkic)

```python
#!/usr/bin/env python3
"""Tworzy pliki /etc/wmbusmeters.d/<nazwa> z pliku CSV zarządcy."""
import csv, sys, pathlib

DRIVER_BY_TYPE = {            # uzupełnić po weryfikacji sterowników na prawdziwych ramkach
    ("APA", "woda_zimna"): "apatorna1",
    ("APA", "woda_ciepla"): "apatorna1",
    ("APA", "podzielnik"): "apatoreitn",
}

src, out_dir = sys.argv[1], pathlib.Path(sys.argv[2])
out_dir.mkdir(parents=True, exist_ok=True)
with open(src, encoding="utf-8") as f:
    for r in csv.DictReader(f, delimiter=";"):
        name = f"{r['adres']}_{r['klatka']}_m{r['lokal']}_{r['typ']}".replace(" ", "").replace(".", "")
        driver = DRIVER_BY_TYPE.get((r["producent"], r["typ"]), "auto")
        key = r["klucz_aes"] or "NOKEY"
        (out_dir / name).write_text(
            f"name={name}\ndriver={driver}\nid={r['id_urzadzenia']}\nkey={key}\n", encoding="utf-8")
```

Użycie: `sudo python3 generuj_liczniki.py dane_zarzadcy.csv /etc/wmbusmeters.d`. Wygenerowane pliki zawierają klucze: uprawnienia `600`, właściciel `root`.

## 6. Przejazd z odbiornikiem

- Antena 868 MHz na magnesie na dachu pojazdu. W zestawie z dipolem ustaw ramiona na ok. 8 cm.
- Prędkość dobierz do interwału nadawania liczników w rejonie (np. nadajnik co 8 s pozwala na szybszy przejazd niż co 30 s). Interwał trzeba potwierdzić w dokumentacji danego modelu.
- Każdy odczyt łącz z pozycją GPS pojazdu i czasem: to podstawa do mapy pokrycia (które budynki zostały odczytane).

## 7. Rozwiązywanie problemów

| Objaw | Przyczyna / rozwiązanie |
|---|---|
| `usb_claim_interface error -6` | załadowany moduł DVB, patrz 2.1 |
| brak jakichkolwiek ramek | antena, częstotliwość (`rtlwmbus:868.9M`), sprawdź `which rtl_wmbus` |
| ramki są, ale `decryption failed` | zły klucz albo zły sterownik, użyj `--analyze` |
| ramka rozpoznana, wartości bez sensu | zły sterownik albo moduł impulsowy (waga impulsu), patrz 4.1 |

## Źródła

- wmbusmeters: https://github.com/wmbusmeters/wmbusmeters, sterowniki: https://wmbusmeters.org/drivers/
- wmbusmeters, manual: https://www.mankier.com/1/wmbusmeters
- rtl-wmbus: https://github.com/weetmuts/rtl-wmbus
- Osmocom rtl-sdr: https://projects.osmocom.org/projects/rtl-sdr/wiki
- Lista zgodności urządzeń (zewnętrzna): https://meterradiobridge.pl/en/compatibility
- Apator AT-WMBUS-04: https://www.apator.com/en/products-and-services/water-and-heat/devices-remote-reading-systems/devices-wireless-system/wmbus-04
- Apator APT-WMBUS-NA-1, instrukcja: https://www.apator.com/sites/default/files/apt-wmbus-na-1-instrukcja-obslugi.pdf
