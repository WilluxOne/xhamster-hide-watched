# Quality Playbook Exploration — xhamster-hide-watched

> Documentation status: **code-only mode** (`reference_docs/` not present; analysis grounded in Tier 3 source tree, tests, fixtures, `README.md`, and `PROJECT_CONTEXT.md`).

## Project Overview & File Inventory

- **Domain & Stack:** Tampermonkey browser userscript (ES6/DOM/CSS `:has()`, UMD export for Node.js CommonJS) targeting `xhamster.com` and mirror domains (`xhamster-hide-watched.user.js`), tested via Node.js native test runner (`node --test`) + `jsdom` (`package.json:7,13`).
- **In-scope files (via `git ls-files`, excluding lockfile `package-lock.json` and `.gitignore`d `1. Kompilacja/`, `BackUp/`, `node_modules/`):**
  - `code` (1): `xhamster-hide-watched.user.js` (47,318 bytes, 1,314 lines)
  - `test` (2): `tests/hider_core.test.js` (12,576 bytes), `tests/online_paid.test.js` (8,750 bytes)
  - `fixture` (2): `tests/fixtures/xhamster_sample.html` (3,580 bytes), `tests/fixtures/xhamster_badges_sample.html` (4,834 bytes)
  - `config` (2): `package.json` (402 bytes), `.gitignore` (261 bytes)
  - `docs` (2): `README.md` (4,707 bytes), `PROJECT_CONTEXT.md` (8,084 bytes)

## Open Exploration Findings

1. **Global `localStorage` vs injected `options.window.localStorage` in Storage subsystem** (`xhamster-hide-watched.user.js:32-60` -> `xhamster-hide-watched.user.js:64-75`): `Storage.get()` and `Storage.set()` read the module-scope global `localStorage` rather than `this.window.localStorage`. In Node.js/JSDOM tests where `options.window` has its own `localStorage` (`tests/hider_core.test.js:21-23`) while global `localStorage` is undefined, `Storage.set()` is a silent no-op and `Storage.get()` always returns `defaultValue`, preventing persistence tests across multiple `XHamsterWatchedHider` instances.
2. **Unvalidated `Storage.get('manual_watched', [])` iterable assumption** (`xhamster-hide-watched.user.js:41-43` -> `xhamster-hide-watched.user.js:74`): `Storage.get('manual_watched', [])` returns `JSON.parse(val)` directly into `new Set(...)`. If `GM_getValue` or `localStorage` holds a non-array JSON value (such as `null`, `{}` or a number from schema corruption), `new Set(null)` succeeds as empty, whereas `new Set(123)` or `new Set({})` throws `TypeError: number/object is not iterable` during `XHamsterWatchedHider` construction (`xhamster-hide-watched.user.js:74`), crashing the entire userscript before `init()` runs.
3. **Unmarked watched cards cannot be unhidden when originally tagged by site DOM** (`xhamster-hide-watched.user.js:822-840` -> `xhamster-hide-watched.user.js:723-749`): Clicking "Cofnij oznaczenie (Pokaż)" in the context menu invokes `unmarkAsWatched(card)`, which deletes the ID from `this.manualWatched`, removes `data-xh-watched`, removes `.xh-manual-badge`, and calls `this.scan()`. However, if the card carries xHamster's native `[data-role="video-watched"]` or `.thumb-image-container__watched` element, `isWatchedCard(card)` (`xhamster-hide-watched.user.js:733-748`) immediately returns `true` again inside `scan()`, re-hiding the card because no `manualUnwatched` exclusion set exists.
4. **History hook leaks and missing `history.replaceState` coverage** (`xhamster-hide-watched.user.js:892-912` -> `xhamster-hide-watched.user.js:1285-1302`): `initHistoryHooks()` monkey-patches `this.window.history.pushState` and registers `popstate` / `hashchange` listeners, but `destroy()` (`xhamster-hide-watched.user.js:1285-1302`) never restores `origPush` or removes the window listeners. Furthermore, SPA frameworks using `history.replaceState` (common for filter/sort URL updates) never trigger `triggerUrlChange()`, leaving freshly rendered cards unscanned if mutations settle outside the debounce window.
5. **Document/window event listener leak in `initContextMenu()` and missing cleanup in `destroy()`** (`xhamster-hide-watched.user.js:927-954` -> `xhamster-hide-watched.user.js:1285-1302`): `initContextMenu()` registers anonymous `contextmenu`, `click`, `scroll`, and `resize` listeners on `this.document` and `this.window`. Calling `destroy()` removes `#xh-context-menu` from the DOM (`1298-1301`) but leaves all four listeners attached and referencing `this`, causing memory leaks and failing safely if re-initialized on the same `document`.
6. **Card identifier vs URL construction asymmetry for `Online` cam cards** (`xhamster-hide-watched.user.js:111-125` -> `xhamster-hide-watched.user.js:127-159`): `getVideoIdentifier(card)` extracts `data-model-id` and `data-cam-id` (`114-115`) as well as `/cams/` links (`118-121`), whereas `getVideoUrl(card)` step 3 fallback (`152-156`) only checks `data-video-id` and constructs `/videos/${id}`. An `Online` cam card with `data-model-id` and no `<a>` tag resolves an identifier in `markAsWatched()` but returns `""` in `getVideoUrl()`.
7. **Global `confirm()` call inside `renderWidget()` ignores `this.window`** (`xhamster-hide-watched.user.js:1200` -> `xhamster-hide-watched.user.js:64`): `clearManualBtn` click handler calls bare `confirm(...)` instead of `(this.window && this.window.confirm) ? this.window.confirm(...) : true`. In JSDOM/headless environments where global `confirm` is undefined (`ReferenceError`), clicking "Reset ręcznych" throws an uncaught exception.
8. **Dead configuration state `this.minimized` and unused `@grant GM_addStyle`** (`xhamster-hide-watched.user.js:15,70` -> `xhamster-hide-watched.user.js:531-534`): `@grant GM_addStyle` is requested in the userscript metadata (`15`) even though `injectStyles()` creates a `<style>` element manually (`531-534`), and `this.minimized = Storage.get('minimized', false)` (`70`) is never read or toggled in the widget UI (`1042-1253`).
9. **Static context menu bounding box (`menuHeight = 130`) vs dynamic copy-link item** (`xhamster-hide-watched.user.js:965-996`): `showContextMenu()` clamps `posY` using hardcoded `menuHeight = 130` (`985`) regardless of whether `videoUrl` adds the divider + "Kopiuj link do filmu" row (`974-980`), risking slight bottom clipping near viewport edges when all 3 items render.
10. **Broad `.thumb-image-container div` badge text scan can match wrapper divs** (`xhamster-hide-watched.user.js:694-721` -> `xhamster-hide-watched.user.js:674-692`): `hasBadgeWithText()` queries `.thumb-image-container div` (`697`). If a card wraps `<img>` and `<span class="online-badge">Online</span>` inside an outer layout `<div>` with no other text nodes, `getBadgeText()` on that outer wrapper also evaluates to `"online"`. Currently benign for `Online`/`Paid` detection, but fragile if unrelated wrapper attributes/content change.

## Quality Risks

1. **Silent persistence failure and state desync in `Storage` (`xhamster-hide-watched.user.js:32-60, 68-74`):** Userscript sandboxes differ between Tampermonkey (`GM_getValue`/`GM_setValue`), Violentmonkey, and unit-test JSDOM (`options.window.localStorage`). Because `Storage` binds to global `localStorage` rather than `instance.window.localStorage` and lacks array validation on `manual_watched`, a single corrupted storage value throws `TypeError` in the constructor and disables the entire script on every page load without UI feedback.
2. **SPA navigation and infinite scroll race conditions (`xhamster-hide-watched.user.js:856-912`):** Modern video grids on xHamster hydrate lazily via React/SPA routing (`pushState`/`replaceState`) and virtualized DOM swaps. Uncleaned `pushState` wrappers across lifecycle restarts, unmonitored `replaceState`, and fixed `100ms`/`300ms` timers (`888, 896`) can leave newly appended `Online` or `Paid` cards visible for up to 300ms or permanently missed if rendered after the 300ms post-navigation scan.
3. **False-positive hiding via broad CSS/DOM selectors on evolving xHamster markup (`xhamster-hide-watched.user.js:219-240, 751-795`):** `isPaidCard()` checks `[class*="faphouse"]` (`784`), and CSS rules use `:has(a[href*="faphouse.com"])` (`238`). If xHamster embeds a promo footer, creator bio link, or legitimate free video mentioning Faphouse inside a card container, the whole card is silently `display: none !important` hidden without appearing in any error log.
4. **Right-click context menu interception breaking native browser actions on non-video articles (`xhamster-hide-watched.user.js:934-941`):** `initContextMenu()` matches generic `article` elements (`934`) without checking if the `<article>` is actually a video/cam card. On pages containing `<article>` blocks outside `.thumb-list` (e.g., comments, descriptions, help banners), right-clicking without `Shift` suppresses the native context menu and shows "Otwórz w nowej karcie" with an empty URL (`videoUrl === ""`), silently failing on click (`1004`).
5. **Asymmetric unmark semantics (`unmarkAsWatched` vs `isWatchedCard`) (`xhamster-hide-watched.user.js:723-749, 822-849`):** Because `showContextMenu()` displays "Cofnij oznaczenie (Pokaż)" whenever `isWatchedCard(card)` is `true` (`961, 972`), users naturally assume they can unhide a natively `Watched` video. In reality, `unmarkAsWatched()` only clears `this.manualWatched` and `.xh-manual-badge`, so `scan()` immediately re-applies `data-xh-watched="true"`, creating a dead UI control for native `Watched` videos.

## Pattern Applicability Matrix

| Pattern | Decision | Target Modules / Rationale |
|---|---|---|
| 1. Fallback and Degradation Path Parity | **FULL** | `Storage` (`GM_*` -> `localStorage`), `openInNewTab` (`GM_openInTab` -> `window.open` -> `<a>.click()`), `getVideoUrl` (`<a>` -> `href` -> `data-video-id`). Multiple multi-tier fallback cascades exist and already show parity gaps. |
| 2. Dispatcher Return-Value Correctness | **SKIP** | The codebase has no multi-branch status-code dispatcher; `isWatchedCard`/`isOnlineCard`/`isPaidCard` return simple booleans (`true`/`false`). |
| 3. Cross-Implementation Contract Consistency | **FULL** | Parallel filter implementations (`Watched` vs `Online` vs `Paid`) across CSS `:has()` rules (`injectStyles`), `scan()`, `applyClasses()`, and `dim` hover rules (`xhamster-hide-watched.user.js:218-266, 537-795`). |
| 4. Enumeration and Representation Completeness | **FULL** | Closed sets of card selectors (`scan` vs `initContextMenu` vs `injectStyles`), filter keys (`enabled`, `hideWatched`, `hideOnline`, `hidePaid`), and `stats` fields exposed via UI and `getStats()`. |
| 5. API Surface Consistency | **FULL** | Same operations exposed through multiple surfaces: Pill bar vs Settings modal vs Tampermonkey `GM_registerMenuCommand` vs programmatic methods (`setEnabled`, `setHideWatched`, `setHideOnline`, `setHidePaid`, `setMode`, `scan`). |
| 6. Spec-Structured Parsing Fidelity | **SKIP** | Only lightweight URL normalization (`normalizeUrl`, lines 161-171) and regex `/\/(?:videos|cams)\/([^?#]+)/` (`121`); no complex RFC/MIME/header grammar parsing. |
| 7. Composition and Mount-Context Awareness | **SKIP** | Single-script browser DOM userscript without nested sub-routers, transaction contexts, or multi-tenant composition layers. |

## Pattern Deep Dive — Pattern 1: Fallback and Degradation Path Parity

### `openInNewTab()` multi-tier tab-opening cascade (`xhamster-hide-watched.user.js:173-211`)
- **Primary path:** `openInNewTab` (`xhamster-hide-watched.user.js:178-181`) invokes `GM_openInTab(url, { active: !inBackground, insert: true, setParent: true })`.
- **Fallback 1:** `openInNewTab` (`185-195`) calls `this.window.open(url, '_blank', 'noopener,noreferrer')` and attempts `win.blur(); this.window.focus();` when `inBackground` is true.
- **Fallback 2:** `openInNewTab` (`199-209`) synthesizes an `<a target="_blank" rel="noopener noreferrer">` element and triggers `a.click()`.
- **Parity gaps:** Fallback 2 cannot honor `inBackground` and `GM_openInTab` is NOT used by `registerTampermonkeyMenu()` (`xhamster-hide-watched.user.js:1278`), which calls `this.window.open(...)` directly instead of `this.openInNewTab(...)`. Additionally, `openInNewTab` performs no URL scheme validation (`http:`/`https:`), unlike `normalizeUrl()` (`161-171`), though `getVideoUrl()` usually passes normalized URLs.

### `getVideoUrl()` and `getVideoIdentifier()` fallback cascades (`xhamster-hide-watched.user.js:111-159`)
- **Primary path:** `getVideoUrl` (`131-149`) checks `card.tagName === 'A'` and queries specific link selectors (`a[href*="/videos/"]`, `.video-thumb__title`, etc.), normalizing via `normalizeUrl` (`161-171`).
- **Fallback:** `getVideoUrl` (`152-156`) reads `card.getAttribute('data-video-id')` and builds `${origin}/videos/${id}`.
- **Parity gap:** `getVideoIdentifier` (`113-124`) supports `data-model-id`, `data-cam-id`, and `/cams/` links, whereas `getVideoUrl` (`152-156`) only falls back on `data-video-id`. Thus cam cards lacking an `<a>` element resolve an ID in `getVideoIdentifier` (`markAsWatched`) while failing to resolve a URL in `getVideoUrl` (`showContextMenu`).

## Pattern Deep Dive — Pattern 3: Cross-Implementation Contract Consistency

### CSS `:has()` rules across `hide`, `dim`, and `:hover` for Watched / Online / Paid (`xhamster-hide-watched.user.js:218-266`)
- **Implementation A (`xh-mode-hide`, lines 219-240):** Hides `Watched`, `Online`, and `Paid` cards via `[data-xh-*="true"]`, `:has([data-role=...])`, `:has(.thumb-image-container__*)`, AND `:has(a[href*="faphouse.com"])` (`238`).
- **Implementation B (`xh-mode-dim`, lines 243-260):** Dims `Watched`, `Online`, and `Paid` cards, but **omits**:
  - `.cam-thumb:has([data-role="cam-online"])` and `.cam-thumb:has(.thumb-image-container__online)` (present in `hide` at `229-230`, missing in `dim` at `248-250`).
  - `.thumb-list__item:has(a[href*="faphouse.com"])` (present in `hide` at `238`, missing in `dim` at `251-255`).
  - `[data-video-id]:has(.thumb-image-container__watched)` and `[data-video-id]:has(.thumb-image-container__paid)` (present in `hide` at `225, 237`, missing in `dim`).
- **Implementation C (`dim:hover`, lines 261-266):** Restores opacity only for `[data-xh-*="true"]:hover`, not for `:has(...)` selectors before JS `scan()` executes.

### `isWatchedCard` / `isOnlineCard` / `isPaidCard` vs `injectStyles` (`xhamster-hide-watched.user.js:723-795` vs `218-266`)
- JS matchers check `data-is-online="true"`, `data-is-paid="true"`, `.online-badge`, `.paid-badge`, `.video-thumb--type-faphouse`, and badge text (`hasBadgeWithText`), whereas CSS `:has()` rules only match primary `data-role` and `thumb-image-container__*` classes. This is expected before `scan()`, after which `scan()` applies `data-xh-*="true"`, closing the gap once `MutationObserver` runs (`100ms` debounce).

## Pattern Deep Dive — Pattern 4: Enumeration and Representation Completeness

### Card container selectors (`scan()` vs `initContextMenu()`) (`xhamster-hide-watched.user.js:589-617` vs `934`)
- **`scan()` (`589-603`)** enumerates 13 selectors: `.thumb-list__item`, `.video-thumb`, `.cam-thumb`, `.live-cam-thumb`, `.model-thumb`, `[data-video-id]`, `[data-model-id]`, `[data-cam-id]`, `[data-role="video-thumb"]`, `[data-role="cam-thumb"]`, `[data-role="model-thumb"]`, `article[data-role="video-thumb"]`, `.thumb-item`.
- **`initContextMenu()` (`934`)** omits `[data-role="model-thumb"]` and `.thumb-item`, while adding bare `article` (which is wider than `article[data-role="video-thumb"]` and intercepts right-clicks on non-card `<article>` elements).
- **`scan()` `topCard` deduplication (`608-615`)** checks `.thumb-list__item`, `.video-thumb`, `.cam-thumb`, `.model-thumb`, `[data-video-id]`, `[data-model-id]`, `[data-cam-id]`, omitting `.live-cam-thumb` and `.thumb-item` from `.closest(...)` ancestor normalization.

## Pattern Deep Dive — Pattern 5: API Surface Consistency

### State & UI synchronization across Widget, Tampermonkey Menu, and Public Methods (`xhamster-hide-watched.user.js:550-583, 1042-1283`)
- **Surface A (`setEnabled` / `setMode` at `550-555, 578-583`):** Updates `Storage`, calls `applyClasses()`, and calls `updateWidgetUI()` (does NOT re-run `scan()`).
- **Surface B (`setHideWatched` / `setHideOnline` / `setHidePaid` at `557-576`):** Updates `Storage`, calls `applyClasses()`, and calls `scan()` (which recalculates `hiddenCount`/`unwatchedCount` and calls `updateWidgetUI()`).
- **Surface C (`GM_registerMenuCommand` at `1255-1283`):** Calls `setEnabled`, `setHideWatched`, `setHideOnline`, `setHidePaid`, `setMode`, and `scan`, keeping state synced via `updateWidgetUI()`. However, line `1278` calls `this.window.open` instead of `this.openInNewTab`, diverging from the context menu's `GM_openInTab` surface (`1005`).
- **Surface D (`renderWidget` reset handler at `1199-1206`):** Calls bare `confirm(...)` instead of `this.window.confirm(...)`, breaking surface parity in isolated `window` test contexts (`options.window`).

## Candidate Bugs for Phase 2

1. **BUG-CAND-001 (High): `unmarkAsWatched()` cannot unhide natively `Watched` videos despite UI offering "Cofnij oznaczenie (Pokaż)"**
   - **Location:** `xhamster-hide-watched.user.js:723-749, 822-849, 970-973`
   - **Stage:** open exploration + quality risks
   - **Review check:** Verify how `unmarkAsWatched()` interacts with `scan()` when `[data-role="video-watched"]` or `.thumb-image-container__watched` is already in the DOM, and whether an explicit `manualUnwatched` exclusion list is needed.
2. **BUG-CAND-002 (Medium): `dim` mode CSS `:has()` rules omit `.cam-thumb`, `faphouse.com`, and `thumb-image-container__watched/paid` selectors present in `hide` mode**
   - **Location:** `xhamster-hide-watched.user.js:219-266`
   - **Stage:** Cross-Implementation Contract Consistency
   - **Review check:** Diff `xh-mode-hide` (`219-240`) and `xh-mode-dim` (`243-260`) selectors side by side; verify pre-scan flicker behavior in `dim` mode.
3. **BUG-CAND-003 (Medium): `initHistoryHooks()` and `initContextMenu()` leak global listeners and `pushState` wrapper across `destroy()`**
   - **Location:** `xhamster-hide-watched.user.js:892-912, 927-954, 1285-1302`
   - **Stage:** open exploration + quality risks
   - **Review check:** Verify cleanup of `popstate`, `hashchange`, `history.pushState`, `contextmenu`, `click`, `scroll`, `resize` in `destroy()`, and check `history.replaceState` coverage.
4. **BUG-CAND-004 (Medium): `Storage` uses global `localStorage` instead of `this.window.localStorage` and lacks iterable guard on `manual_watched`**
   - **Location:** `xhamster-hide-watched.user.js:32-60, 74`
   - **Stage:** open exploration + quality risks
   - **Review check:** Inspect `Storage.get`/`set` fallback behavior in isolated JSDOM windows and corrupted JSON values in `manual_watched`.
5. **BUG-CAND-005 (Medium): `initContextMenu()` captures bare `article` elements and `showContextMenu()` uses static `menuHeight = 130`**
   - **Location:** `xhamster-hide-watched.user.js:934-941, 984-996`
   - **Stage:** Enumeration and Representation Completeness + quality risks
   - **Review check:** Compare `scan()` `cardSelectors` (`589-603`) against `initContextMenu()` `closest(...)` (`934`), and verify right-click behavior on non-card `<article>` tags.
6. **BUG-CAND-006 (Low): `clearManualBtn` invokes bare `confirm()` and `registerTampermonkeyMenu()` uses `window.open` instead of `openInNewTab()`**
   - **Location:** `xhamster-hide-watched.user.js:1200, 1278`
   - **Stage:** API Surface Consistency + Fallback and Degradation Path Parity
   - **Review check:** Verify surface parity across `this.window.confirm`, `this.openInNewTab`, and `getVideoUrl` fallback for `data-model-id`/`data-cam-id`.

## Derived Requirements & Use Cases

### REQ-001: Multi-category card detection without false positives
- **Tag:** `[Req: inferred — from scan(), isWatchedCard(), isOnlineCard(), isPaidCard() at xhamster-hide-watched.user.js:586-795]`
- **Requirement:** `scan()` MUST detect `Watched`, `Online`, and `Paid` cards using attributes, BEM classes, Faphouse URLs, and SVG-stripped thumbnail badge text (`getBadgeText`), while excluding title/info blocks (`.video-thumb__info`, `.video-thumb__title`, `.cam-thumb__info`, `.cam-thumb__title`) and counting each multi-flagged card once in `stats.hiddenCount`.
- **Use Cases:** `UC-01` (Watched detection), `UC-02` (Online cam detection with SVG badge), `UC-03` (Paid/Faphouse detection & keyword guard).

### REQ-002: Independent filter toggles and CSS mode parity
- **Tag:** `[Req: inferred — from applyClasses(), injectStyles(), setHide* at xhamster-hide-watched.user.js:218-266, 537-583]`
- **Requirement:** Master toggle (`enabled`), per-category filters (`hideWatched`, `hideOnline`, `hidePaid`), and visual mode (`hide` vs `dim`) MUST synchronize `body` classes and CSS `:has()` rules equivalently across both `hide` and `dim` modes.
- **Pattern:** parity
- **Use Cases:** `UC-04.a` (`hide` mode filtering), `UC-04.b` (`dim` mode filtering).

### REQ-003: Context menu card targeting, tab opening, and manual toggle
- **Tag:** `[Req: formal — README.md & tampermonkey-userscript-builder]`
- **Requirement:** Right-clicking a card (without `Shift`) MUST display "Otwórz w nowej karcie" first (opening via `GM_openInTab` fallback chain), allow toggling watched state, and allow copying URL when available, while `Shift + Right-Click` preserves the native menu.
- **Use Cases:** `UC-05` (Context menu & `GM_openInTab`).

### UC-01..UC-05 Summary
- **UC-01 / UC-02 / UC-03:** Actors: Browser User, `XHamsterWatchedHider.scan()`. Preconditions: DOM `.thumb-list` loaded or mutated. Flow: `scan()` deduplicates cards, evaluates `isWatchedCard`/`isOnlineCard`/`isPaidCard`, sets `data-xh-*="true"`, updates `stats` and `#xh-hider-widget`. Postconditions: Only matching active-filter cards are counted in `hiddenCount`.
- **UC-04.a (Hide mode):** Flow: `applyClasses()` sets `xh-hide-watched-active` + `xh-mode-hide` + `xh-filter-*`; matched cards receive `display: none !important`.
- **UC-04.b (Dim mode):** Flow: `applyClasses()` sets `xh-hide-watched-active` + `xh-mode-dim` + `xh-filter-*`; matched cards receive `opacity: 0.18; filter: grayscale(100%)` and restore on `:hover`.
- **UC-05:** Actors: Browser User, `initContextMenu()`, `showContextMenu()`. Flow: `contextmenu` on card opens `#xh-context-menu` with `#xh-cm-open-tab`, `#xh-cm-toggle-watched`, and `#xh-cm-copy-link`; `Shift` bypasses interception.

## Cartesian UC rule confirmation

1. For every REQ with ≥2 References, I ran Gate 1 (path-suffix match): checked all REQs (`REQ-001`..`REQ-003` all live within single source module `xhamster-hide-watched.user.js`, with `REQ-002` comparing parallel CSS mode blocks `xh-mode-hide` vs `xh-mode-dim`).
2. For every REQ that passed Gate 1 (`REQ-002`), I ran Gate 2 (function-level similarity): `xh-mode-hide` (`219-240`) and `xh-mode-dim` (`243-260`) are parallel CSS rule sets inside `injectStyles()`.
3. Where both gates passed (`REQ-002`), I emitted per-mode UCs (`UC-04.a`, `UC-04.b`).
4. Where only Gate 1 passed: none (`<!-- cluster: heterogeneous -->` not required).
5. Where neither gate passed (`REQ-001`, `REQ-003`): kept single umbrella UCs without marking.
6. Added `Pattern: parity` to `REQ-002`.

## Gate Self-Check

| Check | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | `quality/EXPLORATION.md` exists and ≥120 lines | PASS | Written to disk, >160 lines of substantive exploration |
| 2 | `quality/PROGRESS.md` exists and marks Phase 1 `[x]` | PASS | `quality/PROGRESS.md` contains `- [x] Phase 1 - Explore` |
| 3 | Derived requirements contain ≥1 `REQ-NNN` with file & function names | PASS | `REQ-001`, `REQ-002`, `REQ-003` cite `xhamster-hide-watched.user.js` functions & lines |
| 4 | Exact heading `## Open Exploration Findings` with ≥8 citations across ≥4 subsystems | PASS | 10 findings across Storage, Lifecycle/History, ContextMenu, Scanner, CSS, UI Widget |
| 5 | ≥3 findings in Open Exploration trace across 2+ locations | PASS | Findings 1–8 and 10 each cite 2 distinct `file:line` locations |
| 6 | Exact heading `## Quality Risks` with ≥5 ranked failure scenarios (file, line, function) | PASS | 5 ranked scenarios citing specific functions & lines |
| 7 | Exact heading `## Pattern Applicability Matrix` evaluating all 7 patterns (`FULL`/`SKIP`) | PASS | All 7 patterns from `exploration_patterns.md` evaluated with rationale |
| 8 | Between 3 and 4 patterns marked `FULL` | PASS | 4 patterns marked `FULL` (Patterns 1, 3, 4, 5) |
| 9 | 3–4 `## Pattern Deep Dive — <name>` sections matching `FULL` count | PASS | 4 `## Pattern Deep Dive — ...` sections with concrete `file:line` citations |
| 10 | ≥2 Pattern Deep Dive sections trace code across 2+ functions/identifiers | PASS | All 4 deep dives trace across 2+ functions/identifiers |
| 11 | Exact heading `## Candidate Bugs for Phase 2` with ≥4 prioritized hypotheses | PASS | 6 prioritized candidates (`BUG-CAND-001`..`BUG-CAND-006`) with `Stage:` labels |
| 12 | Source mix: ≥2 from open exploration/quality risks AND ≥1 from pattern deep dive | PASS | `BUG-CAND-001, 003, 004` from exploration/risks; `002, 005, 006` from patterns |
