# xHamster Watched, Online & Paid Video Hider (Tampermonkey Userscript)

Skrypt Tampermonkey do automatycznego wykrywania i ukrywania filmów oznaczonych etykietą **Watched** (Obejrzane), kart kamerek na żywo ze znacznikiem **Online** oraz płatnych treści **Paid** (Faphouse / Płatne) na stronie `https://xhamster.com` oraz wszystkich jej podstronach (strona główna, wyszukiwarka, kategorie, tagi, kanały twórców, podgląd wideo i subdomeny regionalne).

## Główne Funkcje

- **Trzy niezależne filtry treści (z osobnymi przełącznikami w ustawieniach i menu Tampermonkey):**
  - **Watched (Obejrzane):** atrybuty `[data-role="video-watched"]`, klasy `.thumb-image-container__watched` / `[class*="video-watched"]`, tekst `"Watched"` / `"Obejrzane"` oraz ręcznie oznaczone pozycje.
  - **Online (Kamerki na żywo):** atrybuty `[data-role="cam-online"]` / `[data-role="online-badge"]` / `[data-is-online="true"]`, klasy `.thumb-image-container__online` / `.online-badge` oraz tekst `"Online"` w kontenerze miniatury (z pominięciem `<svg>` i tytułu karty).
  - **Paid (Płatne / Faphouse):** atrybuty `[data-role="video-paid"]` / `[data-is-paid="true"]`, klasy `.thumb-image-container__paid` / `[class*="faphouse"]`, linki do `faphouse.com` oraz tekst `"Paid"` / `"Płatne"` / `"Płatny"` w badge'u miniatury.
- **Otwieranie w nowej karcie w tle (bez przechodzenia do niej):**
  - **Klik w propozycję wideo (`openCardsInBackground`):** lewy klik na miniaturę, tytuł lub kartę wideo otwiera film w nowej karcie w tle (`GM_openInTab(..., { active: false })`), z zachowaniem natywnego działania `Ctrl/Shift/Alt+Klik`, przycisków akcji oraz linków do twórców/kanałów/tagów.
  - **Menu kontekstowe PPM (`openContextInBackground`):** kliknięcie **🔗 Otwórz w nowej karcie (w tle)** otwiera link w nowej karcie bez przełączania fokusu (oba zachowania mają niezależne przełączniki w ustawieniach ⚙️ oraz w menu Tampermonkey).
- **Ręczne oznaczanie prawym przyciskiem myszy (Context Menu):**
  - Kliknięcie prawym przyciskiem myszy (PPM) na dowolnym kafelku wideo lub kamerki otwiera dedykowane menu kontekstowe z opcją **🔗 Otwórz w nowej karcie (w tle)**, **👁️ Oznacz jako obejrzane (Ukryj)** / **↩️ Cofnij oznaczenie (Pokaż)** (działa także dla kart natywnie oznaczonych przez serwis) oraz **📋 Kopiuj link do filmu**.
  - Skrót `Shift + Prawy klik` pozwala w każdej chwili otworzyć standardowe, domyślne menu przeglądarki.
  - Ręcznie oznaczone filmy są trwale zapamiętywane w pamięci rozszerzenia (`Storage / GM_setValue`).
- **Błyskawiczne ukrywanie bez migotania:** Wykorzystanie selektorów CSS `:has()` w silniku przeglądarki Chromium / Brave z niezależnym sterowaniem klasami filtrów na `body`.
- **Wsparcie dla SPA i Infinite Scroll:** Monitorowanie doładowywania kolejnych kafelków przez zoptymalizowany `MutationObserver` z debouncingiem (`100ms`).
- **Pływający interfejs (Floating UI Widget):**
  - Kompaktowy pasek (`.xh-pill-bar`) w prawym dolnym rogu ekranu z licznikiem ukrytych filmów w czasie rzeczywistym, umieszczony w układzie `.xh-widget-row`.
  - Okrągły przycisk/ikona przewijania do góry (`#xh-scroll-top-btn`) umieszczony bezpośrednio obok pływającego paska UI (`.xh-pill-bar`) w prawym dolnym rogu, zapewniający płynne przewinięcie strony na samą górę (z bezpiecznym fallbackiem przy braku obsługi płynnego przewijania).
  - Szybkie przełączanie ON/OFF jednym kliknięciem.
  - Rozwijany panel ustawień (trybik ⚙️):
    - Wybór trybu: **Ukryj całkowicie** (`display: none`) lub **Wyszarz/Półprzezroczysty** (Dim).
    - Statystyki na żywo: liczba ukrytych filmów, nowych filmów i łączna liczba na stronie.
    - Przycisk wymuszenia ponownego skanowania.
    - Bezpośredni link do aktualizacji na GitHubie.
- **Integracja z menu Tampermonkey:** Skróty szybkiego przełączania i wymuszenia skanowania w menu rozszerzenia (`GM_registerMenuCommand`).
- **Aktualizacje z GitHuba:** Wbudowane nagłówki `@updateURL` oraz `@downloadURL` umożliwiające Tampermonkey automatyczne sprawdzanie i pobieranie nowych wydań z repozytorium GitHub.

---

## Instalacja w Tampermonkey

1. Upewnij się, że masz zainstalowane rozszerzenie **Tampermonkey** w swojej przeglądarce (Brave, Chrome, Firefox, Edge).
2. Otwórz panel Tampermonkey -> **Utwórz nowy skrypt**.
3. Wklej zawartość pliku `xhamster-hide-watched.user.js` (lub otwórz plik bezpośrednio w przeglądarce).
4. Kliknij **Plik -> Zapisz** (lub `Ctrl + S`).
5. Wejdź na `https://xhamster.com` – w prawym dolnym rogu pojawi się dyskretny panel z licznikiem obejrzanych pozycji.

---

## Aktualizacje z GitHuba

W nagłówku skryptu skonfigurowano:
```javascript
// @updateURL    https://raw.githubusercontent.com/WilluxOne/xhamster-hide-watched/main/xhamster-hide-watched.user.js
// @downloadURL  https://raw.githubusercontent.com/WilluxOne/xhamster-hide-watched/main/xhamster-hide-watched.user.js
```

### Tryb repozytorium prywatnego (Domyślny dla WilluxOne):
W przypadku repozytorium prywatnego na GitHubie, aby Tampermonkey mógł pobierać aktualizacje:
- W Tampermonkey przejdź do: **Ustawienia** -> **Tryb konfiguracji: Zaawansowany** -> sekcja **Pobieranie / Aktualizacje**.
- Dodaj swój token GitHub (Personal Access Token) z uprawnieniem do odczytu repozytoriów (`repo` / `contents:read`).

---

## Struktura Projektu

- `xhamster-hide-watched.user.js` – Główny kod produkcyjny skryptu userscript.
- `1. Kompilacja/` – Gotowy do bezpośredniego użycia plik instalacyjny.
- `tests/` – Zestaw testów jednostkowych i symulacji DOM w Node.js (`npm test`, w tym `tests/hider_core.test.js`, `tests/online_paid.test.js`, `tests/scroll_top.test.js`, `tests/background_open.test.js`).
- `PROJECT_CONTEXT.md` – Pełny stan techniczny i dokumentacja cyklu życia projektu.

---

## Wersje i Historia Zmian

- **v1.5.0 (2026-11-28):**
  - Dodano dwie niezależne opcje otwierania w nowej karcie w tle (bez przechodzenia do niej): kliknięcie na propozycję wideo (`openCardsInBackground`) oraz akcja **Otwórz w nowej karcie** w menu PPM (`openContextInBackground`).
  - Przeprowadzono kompleksową optymalizację projektu: jednoprzebiegową klasyfikację kart (`classifyCard`), różnicowe aktualizacje atrybutów/klas DOM, bezpieczny `Storage` per-`window`, wsparcie odznaczania natywnych kart `Watched` (`manualUnwatched`), pełne sprzątanie listenerów/wrapperów `history` (`pushState` i `replaceState`) w `destroy()`, parytet CSS trybu `dim` oraz rozszerzenie testów do `31` przypadków (`tests/background_open.test.js`).
- **v1.4.0 (2026-11-27):**
  - Dodano przycisk/ikonę przewijania na górę strony (`#xh-scroll-top-btn`) obok pływającego paska UI (`.xh-pill-bar`) w prawym dolnym rogu z płynnym przewijaniem (`smooth`) i fallbackiem.
  - Rozszerzono pakiet testów automatycznych o `tests/scroll_top.test.js`.
- **v1.3.0 (2026-11-27):**
  - Dodano niezależne filtrowanie kart ze znacznikami **Online** (kamerki na żywo) oraz **Paid** (płatne / Faphouse).
- **v1.2.0 (2026-11-17):**
  - Dodano opcję „Otwórz w nowej karcie” w menu kontekstowym PPM (`GM_openInTab`).
- **v1.1.0 (2026-11-17):**
  - Dodano ręczne oznaczanie filmów pod prawym przyciskiem myszy (Context Menu) oraz trwały zapis.
- **v1.0.0 (2026-11-17):**
  - Pierwsze wydanie: wykrywanie Watched, silnik CSS `:has()`, pływający interfejs UI oraz obserwator SPA.
