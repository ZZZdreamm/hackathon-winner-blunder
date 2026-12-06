# Slajdy B7: algorytm i odsiew fałszywych alarmów

## Slajd 1: Jak z licznika wody robimy „znak życia”

**Tytuł:** Dwa przejazdy wystarczą, a czasem nawet jeden

Diagram (lewo → prawo):

```
przejazd 1 (08:00)        przejazd 2 (10:00)            werdykt
stan 1 000 l       ──Δ──▶  stan 1 038 l, przepływ 0/360   ● PRAWDOPODOBNIE KTOŚ JEST (Δ = 38 l w 2 h)
stan 4 210 l       ──Δ──▶  stan 4 210 l                   ■ CISZA od 10 h (od północy)
```

- **Δ = przyrost objętości między przejazdami.** Δ ≥ 3 l oznacza, że ktoś odkręcił wodę.
- **Rekord o północy:** połowa liczników pamięta stan z 00:00, więc status jest znany już po 1. przejeździe.
- **Cisza liczy się z całej historii:** „brak zużycia od 10 h”, a nie tylko „od ostatniego przejazdu”.
- **Brak odbioru to nigdy nie „wszystko OK”:** licznik nieodebrany dostaje ✕ BRAK_DANYCH („przejedź bliżej”).

Stopka: dekodujemy ramki sami (AES-128, EN 13757), kluczami wodociągu, tylko w trybie kryzysowym.

## Slajd 2: Odsiew fałszywych alarmów

**Tytuł:** 480 mieszkań, 6 wizyt, zero fałszywych alarmów

| Co widzi licznik | Naiwny system | HeartBeat Waterdown |
|---|---|---|
| Stały przepływ 12 l/h, Δ/Δt = przepływ, flaga wycieku | „ktoś jest w domu” | ▲ **WYCIEK**: cieknąca spłuczka, informacja dla wodociągów |
| Cały blok F bez zużycia | 80 alarmów „zasłabnięcie” | ▨ **BUDYNEK BEZ WODY**: jeden komunikat, zero wizyt |
| Cały pion bez zużycia | 10 alarmów | pewność obniżona: pewnie zakręcony zawór na pionie |
| Ewakuowany blok cały cichy | „brak wody” | oczekiwane: ewakuacja się udała |
| Ekipa zabrała osobę, a licznik pokazuje zużycie sprzed wizyty | znowu czerwona kropka | ✓ **zabrany**: liczymy tylko zużycie po wizycie |
| Ekipa: „NIKOGO”, potem woda dalej leci | sprawa zamknięta | nowe zadanie **AKTYWNOŚĆ PO WIZYCIE** |

**Kolejka wizyt:** P1 = ktoś mógł zostać w strefie ewakuacji (przyrost zużycia po nakazie); P3 = wyciek w strefie. Cisza i brak danych nie wysyłają ekipy.

**Dwie ekipy offline, sprzeczne raporty** (NIKOGO i KARETKA): wygrywa KARETKA, oba raporty zostają w historii, sztab widzi „sprzeczne raporty”.

Liczby z naszego testu na 480 licznikach: 3 osoby w strefie wykryte, 1 wyciek odsiany, 79 cichych liczników w bloku bez wody zamienione w 1 komunikat, 2 liczniki bez odbioru oznaczone, kolejka 6 wizyt.
