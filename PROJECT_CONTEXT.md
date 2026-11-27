# PROJECT_CONTEXT: xHamster Watched Video Hider (Tampermonkey Userscript)

**Data utworzenia:** 2026-11-17  
**Autor:** WilluxOne  
**Środowisko:** Windows 11 x64, Node.js v24.20.0, Tampermonkey (Brave/Chromium/Firefox)  
**Stan projektu:** Zakończony pomyślnie (Etap v1.4.0 – dodano przycisk przewijania do góry strony #xh-scroll-top-btn obok paska .xh-pill-bar)

---

## 1. Cel Projektu
Stworzenie zaawansowanego, a zarazem prostego w obsłudze skryptu Tampermonkey przeznaczonego dla serwisu `https://xhamster.com` oraz wszystkich jego podstron (kategorie, tagi, wyniki wyszukiwania, kanały, podgląd wideo, subdomeny).
Skrypt identyfikuje pozycje oznaczone jako już obejrzane (**Watched**) oraz oferuje dedykowane menu kontekstowe pod prawym przyciskiem myszy (otwarcie filmu w nowej karcie bez blokad popup, ręczne oznaczanie filmu jako obejrzany/nieobejrzany, kopiowanie linku). Automatycznie ukrywa je lub wyszarza, zapobiegając zaśmiecaniu katalogu treściami, które użytkownik już widział. Posiada nowoczesny pływający interfejs UI ze statystykami na żywo oraz obsługę automatycznych aktualizacji z GitHuba (`@updateURL`, `@downloadURL`).

---

## 2. Architektura i Przepływ Danych

1. **Storage Manager:**
   - Dwuwarstwowy mechanizm trwałości konfiguracji: `GM_getValue` / `GM_setValue` z automatycznym fallbackiem na `localStorage`.
   - Zapamiętywane stany: `enabled` (boolean), `mode` ('hide' | 'dim'), `minimized` (boolean), `hide_watched` (boolean), `hide_online` (boolean), `hide_paid` (boolean), `manual_watched` (string[]).

2. **Detekcja i Selektory DOM:**
   - Identyfikacja kontenerów wideo i kamerek: `.thumb-list__item`, `.video-thumb`, `.cam-thumb`, `.live-cam-thumb`, `.model-thumb`, `[data-video-id]`, `[data-model-id]`, `[data-cam-id]`, `[data-role="video-thumb"]`, `[data-role="cam-thumb"]`, `[data-role="model-thumb"]`, `article[data-role="video-thumb"]`, `.thumb-item`.
   - Wykrywanie wskaźników Watched (`data-xh-watched="true"`), Online (`data-xh-online="true"`) i Paid (`data-xh-paid="true"`):
     - Atrybuty `data-role` (`video-watched`, `cam-online`, `online-badge`, `video-paid`, `paid`, `faphouse`), `data-is-online="true"`, `data-is-paid="true"`.
     - Klasy BEM i badge (`thumb-image-container__watched`, `thumb-image-container__online`, `thumb-image-container__paid`, `online-badge`, `paid-badge`, `faphouse`), linki `faphouse.com`.
     - Analiza tekstu badge'ów w kontenerze miniatury (`hasBadgeWithText` + `getBadgeText` ignorujące węzły `<svg>` i wykluczające kontenery tytułów `.video-thumb__info` / `.video-thumb__title` przed false-positive).

3. **Silnik Ukrywania CSS (Flicker-Free):**
   - Wstrzyknięcie dedykowanego arkusza stylów wykorzystującego selektory `:has()`, co eliminuje opóźnienia i migotanie kafelków przed wykonaniem pętli JavaScript.
   - Dynamiczne klasy na `<body>`: `xh-hide-watched-active`, `xh-filter-watched`, `xh-filter-online`, `xh-filter-paid`, `xh-mode-hide`, `xh-mode-dim`.

4. **Dynamiczny Obserwator (MutationObserver & SPA Routing):**
   - `MutationObserver` monitorujący zmiany struktury DOM z mechanizmem debouncingu (`100ms`).
   - Przechwytywanie zdarzeń `popstate`, `hashchange` oraz nadpisanie `history.pushState` dla natychmiastowego skanowania przy przejściach wewnątrz aplikacji SPA.

5. **Interfejs Użytkownika (Floating Widget UI):**
   - Dyskretny kontener `.xh-widget-row` (`display: flex; align-items: center; gap: 8px`) w prawym dolnym rogu (`bottom: 24px; right: 24px; z-index: 99999999`), mieszczący pasek `.xh-pill-bar` ze wskaźnikiem stanu (zielona/czerwona dioda) oraz licznikiem ukrytych pozycji.
   - Okrągły przycisk/ikona przewijania do góry (`#xh-scroll-top-btn` / `.xh-scroll-top-btn`) umieszczony bezpośrednio obok `.xh-pill-bar` w prawym dolnym rogu, z ikoną SVG strzałki w górę, wywołujący metodę `scrollToTop()` (płynne przewijanie `window.scrollTo({ top: 0, behavior: 'smooth' })` z bezpiecznym fallbackiem `scrollTo(0, 0)` i zerowaniem `scrollTop`).
   - Rozwijany modal opcji (trybik ⚙️): przełącznik ON/OFF, wybór trybu (Ukrycie / Dim), licznik na żywo (ukryte / nowe / suma), przycisk odświeżenia skanu oraz link do aktualizacji na GitHubie.
   - Rejestracja natywnych poleceń w menu Tampermonkey (`GM_registerMenuCommand`).

---

## 3. Instrukcje Budowania, Testowania i Publikacji

### Uruchomienie testów jednostkowych:
Wymagane środowisko: Node.js >= 18 (zainstalowane v24.20.0).
```powershell
cd D:\Projekty\xhamster-hide-watched
npm test
```
Zestaw testów weryfikuje:
- 100% poprawność detekcji filmów z etykietą Watched na rzeczywistym wycinku HTML serwisu.
- Poprawne nadawanie atrybutów `data-xh-watched`.
- Przełączanie klas na `body` przy zmianie stanu (aktywny / nieaktywny) oraz trybu (`hide` vs `dim`).
- Reakcję `MutationObserver` na dynamicznie dołączane karty wideo.
- Poprawność generowania i zdarzeń wstrzykiwanego widżetu UI (w tym `.xh-widget-row`, `#xh-scroll-top-btn`, płynne przewijanie `scrollToTop()` oraz bezpieczny fallback w `tests/scroll_top.test.js`).
- Przypadki brzegowe: 0 obejrzanych filmów oraz alternatywne wersje językowe ("Obejrzane").

### Publikacja:
Plik gotowy do instalacji w Tampermonkey znajduje się w folderze:
`D:\Projekty\xhamster-hide-watched\1. Kompilacja\xhamster-hide-watched.user.js`
Na Pulpicie utworzono skrót:
`C:\Users\Willux\Desktop\Projekty\xHamster Watched Hider.lnk`

---

## 4. Repozytorium Git i Aktualizacje z GitHub

- **Ścieżka zdalna:** `https://github.com/WilluxOne/xhamster-hide-watched` (Repozytorium Publiczne – autoryzowane przez użytkownika)
- **Bezpośredni link instalacyjny:** `https://raw.githubusercontent.com/WilluxOne/xhamster-hide-watched/main/xhamster-hide-watched.user.js`
- **Konfiguracja aktualizacji Tampermonkey:**
  - `@updateURL`: `https://raw.githubusercontent.com/WilluxOne/xhamster-hide-watched/main/xhamster-hide-watched.user.js`
  - `@downloadURL`: `https://raw.githubusercontent.com/WilluxOne/xhamster-hide-watched/main/xhamster-hide-watched.user.js`
- **Działanie aktualizacji:** Dzięki widoczności publicznej Tampermonkey automatycznie i natywnie pobiera aktualizacje przy zmianie wersji w nagłówku skryptu bez konieczności podawania tokenów.

---

## 5. Historia Wersji i Zrealizowane Zadania

- **v1.4.0 (2026-11-27):**
  - Dodano przycisk/ikonę przewijania na górę strony (`#xh-scroll-top-btn` / `.xh-scroll-top-btn`) z ikoną SVG strzałki w górę, umieszczony w kontenerze `.xh-widget-row` obok pływającego paska UI (`.xh-pill-bar`) w prawym dolnym rogu ekranu.
  - Zaimplementowano metodę `scrollToTop()` w `XHamsterWatchedHider` obsługującą płynne przewijanie na górę strony (`window.scrollTo({ top: 0, behavior: 'smooth' })`) oraz bezpieczny fallback (`scrollTo(0, 0)` i zerowanie `scrollTop`).
  - Zaktualizowano wersję do `1.4.0` w nagłówku `@version`, przycisku GitHub w widżecie, `package.json` oraz w wydaniu `1. Kompilacja/xhamster-hide-watched.user.js`.
  - Rozszerzono testy automatyczne o `tests/scroll_top.test.js` (weryfikacja DOM `.xh-widget-row` i `#xh-scroll-top-btn`, reguł CSS, płynnego przewijania i fallbacku przy wyjątku).
- **v1.3.0 (2026-11-27):**
  - Dodano automatyczne wykrywanie i ukrywanie kart ze znacznikiem **Online** (kamerki na żywo, `data-xh-online="true"`) oraz **Paid** (płatne / Faphouse, `data-xh-paid="true"`).
  - Dodano niezależne przełączniki filtrów (`hideWatched`, `hideOnline`, `hidePaid`) w panelu ustawień oraz w menu Tampermonkey (`GM_registerMenuCommand`) wraz z oddzielnymi statystykami na żywo i licznikiem `hiddenCount`.
  - Wprowadzono `getBadgeText()` (odfiltrowujące węzły `<svg>`) oraz ochronę przed false-positive dla słów kluczowych `"Online"`/`"Paid"` występujących w tytułach i URL-ach filmów.
  - Rozszerzono testy jednostkowe (`tests/online_paid.test.js` + `tests/fixtures/xhamster_badges_sample.html`) do 19 przypadków testowych (100% pass).
- **v1.2.0 (2026-11-17):**
  - Dodanie i wyeksponowanie opcji „Otwórz w nowej karcie” na pierwszym miejscu menu kontekstowego PPM.
  - Implementacja odpornego mechanizmu ekstrakcji URL (`getVideoUrl`) obsługującego karty będące tagami `<a>`, linki zagnieżdżone, relatywne ścieżki i fallbacki `data-video-id`.
  - Integracja z `@grant GM_openInTab` gwarantująca bezproblemowe otwieranie kart z ominięciem blokad wyskakujących okienek (popup blocker) przeglądarki Brave/Chromium.
  - Rozszerzenie zestawu testów do 13 przypadków (100% pass).
- **v1.1.0 (2026-11-17):**
  - Dodanie obsługi zdarzenia `contextmenu` (prawy przycisk myszy) na kafelkach wideo.
  - Implementacja dedykowanego ciemnego menu kontekstowego z opcją „Oznacz jako obejrzane (Ukryj)” oraz „Cofnij oznaczenie”.
  - Trwały zapis ręcznie oznaczonych pozycji w `Storage` (Set ID / slugów).
  - Dodanie do panelu ustawień licznika ręcznie oznaczonych pozycji i przycisku resetu.
  - Przepustka `Shift + Prawy klik` dla zachowania standardowego menu przeglądarki.
  - Rozszerzenie zestawu testów do 12 przypadków testowych (100% pass).
- **v1.0.0 (2026-11-17):**
  - Implementacja rdzenia detekcji (atrybuty, BEM, tekst).
  - Implementacja silnika stylów CSS `:has()`.
  - Stworzenie eleganckiego pływającego interfejsu użytkownika w stylu dark-mode / glassmorphism.
  - Implementacja obsługi `MutationObserver` i SPA.
  - Opracowanie zestawu 8 testów automatycznych w Node.js (wszystkie zaliczone sukcesem).
  - Zbudowanie wydania w `1. Kompilacja/` i utworzenie skrótu na Pulpicie.
