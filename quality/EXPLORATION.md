# Quality Playbook Exploration — xhamster-hide-watched (v1.5.0)

> Documentation status: **code-only mode** (`reference_docs/` not present; analysis grounded in Tier 3 source tree, 4 test suites totaling 31 tests, fixtures, `README.md`, and `PROJECT_CONTEXT.md`).
> Note: Prior v1.3.0 candidates `BUG-CAND-001`..`BUG-CAND-006` (native unmark override, `dim` mode CSS parity, `destroy()` listener/history cleanup, window-scoped `Storage` + `getArray` guard, `article[data-role="video-thumb"]` targeting, `confirm()`/`openInNewTab` surface parity) were resolved in v1.5.0 and verified in `tests/background_open.test.js`. Below is the refreshed Phase 1 exploration on v1.5.0.

## Project Overview & File Inventory

- **Domain & Stack:** Tampermonkey browser userscript (ES6/DOM/CSS `:has()`, UMD export for Node.js CommonJS) targeting `xhamster.com` and mirror domains (`xhamster-hide-watched.user.js`), tested via `node --test` + `jsdom` (`package.json:7,13`).
- **In-scope files (11 files, excluding `package-lock.json` and `.gitignore`d `1. Kompilacja/`, `BackUp/`, `node_modules/`):**
  - `code` (1): `xhamster-hide-watched.user.js` (58,875 bytes)
  - `test` (4): `tests/hider_core.test.js` (12,576 bytes), `tests/online_paid.test.js` (8,750 bytes), `tests/scroll_top.test.js` (6,908 bytes), `tests/background_open.test.js` (10,139 bytes)
  - `fixture` (2): `tests/fixtures/xhamster_sample.html` (3,580 bytes), `tests/fixtures/xhamster_badges_sample.html` (4,834 bytes)
  - `config` (2): `package.json` (420 bytes), `.gitignore` (261 bytes)
  - `docs` (2): `README.md` (7,460 bytes), `PROJECT_CONTEXT.md` (10,941 bytes)

## Open Exploration Findings

1. **Divergence risk between `classifyCard()` and individual `isWatchedCard`/`isOnlineCard`/`isPaidCard` methods** (`xhamster-hide-watched.user.js:861-891` -> `xhamster-hide-watched.user.js:894-911`): `scan()` (`764`) classifies cards via `classifyCard(card)` (`861-891`), while `toggleManualWatched()` (`974-981`) and `showContextMenu()` (`1187`) call `isWatchedCard(card)` (`894-901`). Both currently inspect `_matchesWatchedDom()` + `getCardBadgeTexts()`, but maintaining two parallel branches creates a drift risk if future selectors are added to only one method.
2. **`getVideoIdentifier()` misses anchor-root cards lacking `data-video-id`** (`xhamster-hide-watched.user.js:194-208` -> `xhamster-hide-watched.user.js:210-217`): `getVideoUrl(card)` (`214-216`) handles cards where `card.tagName === 'A'`, whereas `getVideoIdentifier(card)` (`201-206`) only calls `card.querySelector('a[href*="/videos/"], a[href*="/cams/"]')` and does not check `card.tagName === 'A'` itself. An anchor-root card without `data-video-id` cannot be persisted in `manualWatched` or `manualUnwatched`.
3. **Out-of-order `history.pushState`/`replaceState` restoration across concurrent instances** (`xhamster-hide-watched.user.js:1051-1076` -> `xhamster-hide-watched.user.js:1548-1567`): `initHistoryHooks()` closes over `origPush` and `origReplace` at instantiation time. If two instances attach to the same `window` and are destroyed in FIFO order, the second `destroy()` restores the first instance's wrapper instead of the native `History.prototype` method.
4. **Settings modal remains open on outside document click** (`xhamster-hide-watched.user.js:1429-1437` -> `xhamster-hide-watched.user.js:1160-1164`): Unlike `#xh-context-menu`, which closes on any outside click (`1160-1164`), `#xh-settings-modal` only toggles via `#xh-open-settings` (`1429-1434`) and `#xh-close-settings` (`1435-1437`). Clicking elsewhere on the page leaves the modal floating open.
5. **Lack of idempotency guard in `init()` / `initCardClickHandler()` / `initContextMenu()`** (`xhamster-hide-watched.user.js:177-187` -> `xhamster-hide-watched.user.js:1080-1179`): `injectStyles()` (`310`) and `renderWidget()` (`1294`) guard against duplicate DOM insertion by element ID, whereas `initCardClickHandler()`, `initContextMenu()`, and `initHistoryHooks()` do not guard against repeated calls without an intervening `destroy()`.
6. **Non-video card sub-links outside `NON_VIDEO_LINK_RE` may open in background tab** (`xhamster-hide-watched.user.js:82-83` -> `xhamster-hide-watched.user.js:1098-1102`): `initCardClickHandler()` checks `NON_VIDEO_LINK_RE` (`/channels|creators|users|pornstars|categories|tags|search/`) before opening in background. Links inside card overlays pointing to `/moments/`, `/photos/`, or `/login` will be treated as video links unless explicitly excluded.
7. **`initObserver()` still triggers full `document.querySelectorAll(CARD_SELECTORS)` on each mutation batch** (`xhamster-hide-watched.user.js:745-755` -> `xhamster-hide-watched.user.js:988-1021`): Although `scan()` now avoids redundant DOM attribute writes via `_syncCardAttribute()` (`731-742`) and uses single-pass `classifyCard()` (`861-891`), `scan()` still re-queries and re-evaluates existing cards on infinite scroll pages with 500+ cards instead of skipping cards already in a `WeakSet` when filters haven't changed.
8. **Fallback `window.open(..., inBackground)` in modern browsers without `GM_openInTab`** (`xhamster-hide-watched.user.js:268-306`): When `GM_openInTab` is unavailable, `openInNewTab()` relies on `win.blur()` + `this.window.focus()` (`287-288`), which browsers ignore under popup-focus restrictions, and `<a>.click()` fallback (`295-305`) opens a foreground tab.

## Quality Risks

1. **Duplicate classification logic drift (`classifyCard` vs `isWatchedCard`/`isOnlineCard`/`isPaidCard`, `xhamster-hide-watched.user.js:861-911`):** Adding a new badge selector to `isOnlineCard()` or `isPaidCard()` without mirroring it in `classifyCard()` causes `scan()` counts and CSS tagging to diverge from `isWatchedCard()` checks in the context menu.
2. **SPA click-handler interception conflict with non-video sub-routes (`initCardClickHandler`, `xhamster-hide-watched.user.js:1080-1121`):** Because `onCardClick` runs in the DOM capture phase (`1117`) and calls `stopImmediatePropagation()`, any unexcluded utility link inside a card container (such as `/report`, `/moments/`, or promo badges) opens a background tab instead of triggering the site's action.
3. **Unmarked anchor-root cards failing persistence (`getVideoIdentifier`, `xhamster-hide-watched.user.js:194-208`):** Anchor-root `<a class="video-thumb" href="/videos/xyz">` cards lacking `data-video-id` return `null` from `getVideoIdentifier()`, causing `manualWatched` and `manualUnwatched` actions to apply only until page reload.
4. **Modal overlay persistence across clicks (`renderWidget`, `xhamster-hide-watched.user.js:1429-1437`):** Users opening `#xh-settings-modal` and clicking a video card to open it in the background still see the settings modal covering the bottom-right corner until they explicitly click `&times;` or the gear icon.
5. **Re-entrant `init()` listener duplication (`init`, `xhamster-hide-watched.user.js:177-187`):** Calling `init()` twice on the same instance registers duplicate capture-phase `click` listeners, opening two background tabs per card click.

## Pattern Applicability Matrix

| Pattern | Decision | Target Modules / Rationale |
|---|---|---|
| 1. Fallback and Degradation Path Parity | **FULL** | `Storage` (`GM_*` -> `this.window.localStorage`), `openInNewTab` (`GM_openInTab` -> `window.open` -> `<a>.click()`), `scrollToTop` (`scrollTo({behavior:'smooth'})` -> `scrollTo(0,0)` -> `scrollTop=0`), `getVideoUrl` (`<a>` -> `href` -> `data-video-id` / `data-model-id`). |
| 2. Dispatcher Return-Value Correctness | **SKIP** | No multi-code status dispatcher; card classifiers return structured booleans and UI callbacks return `void`. |
| 3. Cross-Implementation Contract Consistency | **FULL** | `classifyCard()` vs `isWatchedCard()`/`isOnlineCard()`/`isPaidCard()`, `getVideoIdentifier()` vs `getVideoUrl()`, CSS `xh-mode-hide` vs `xh-mode-dim` rules (`316-367`). |
| 4. Enumeration and Representation Completeness | **FULL** | `CARD_SELECTORS` vs `TOP_CARD_SELECTOR` (`30-60`), `NON_VIDEO_LINK_RE` exclusions (`82`), and UI checkbox/stat mappings in `renderWidget()` vs `updateWidgetUI()`. |
| 5. API Surface Consistency | **FULL** | Sync across `setEnabled`/`setHide*`/`setOpen*InBackground`, Settings Modal `#xh-settings-modal`, `GM_registerMenuCommand`, and `updateWidgetUI()`. |
| 6. Spec-Structured Parsing Fidelity | **SKIP** | Only lightweight URL normalization (`normalizeUrl`, `252-266`) and path regexes (`82-83, 204`). |
| 7. Composition and Mount-Context Awareness | **SKIP** | Standalone single-page browser DOM userscript without mounted sub-apps or nested execution contexts. |

## Pattern Deep Dive — Pattern 1: Fallback and Degradation Path Parity

### `openInNewTab()` & `scrollToTop()` fallback cascades (`xhamster-hide-watched.user.js:268-306, 1268-1290`)
- **Primary path:** `openInNewTab()` (`273-277`) invokes `GM_openInTab(url, { active: !inBackground, insert: true, setParent: true })`; `scrollToTop()` (`1269-1274`) invokes `this.window.scrollTo({ top: 0, behavior: 'smooth' })`.
- **Fallbacks:** `openInNewTab` falls back to `this.window.open` (`281-291`) and `<a>.click()` (`295-305`). `scrollToTop` falls back to `this.window.scrollTo(0, 0)` (`1276-1278`) and zeroing `documentElement.scrollTop` / `body.scrollTop` (`1281-1289`).
- **Status:** `window.open` fallback was hardened in v1.5.0 with `typeof win.blur === 'function'` checks; `scrollToTop` fallbacks have full test coverage (`tests/scroll_top.test.js:112-162`). Remaining limitation: `<a>.click()` cannot open in background in browsers without `GM_openInTab`.

## Pattern Deep Dive — Pattern 3: Cross-Implementation Contract Consistency

### `classifyCard()` vs `isWatchedCard()`/`isOnlineCard()`/`isPaidCard()` (`xhamster-hide-watched.user.js:861-911`)
- **Implementation A (`classifyCard`, `861-891`):** Evaluates `manualUnwatched`, `manualWatched`, `_matchesWatchedDom`, `_matchesOnlineDom`, `_matchesPaidDom`, and runs `getCardBadgeTexts()` once.
- **Implementation B (`isWatchedCard`, `isOnlineCard`, `isPaidCard`, `894-911`):** Run the same helper primitives individually.
- **Gap:** `toggleManualWatched()` (`974-981`) and `showContextMenu()` (`1187`) call `isWatchedCard()`, whereas `scan()` (`764`) calls `classifyCard()`. Refactoring `isWatchedCard`/`isOnlineCard`/`isPaidCard` or sharing a single helper removes future divergence risk.

### `getVideoIdentifier()` vs `getVideoUrl()` anchor-root handling (`xhamster-hide-watched.user.js:194-217`)
- **Implementation A (`getVideoUrl`, `214-216`):** Checks `if (card.tagName === 'A' ...)` before querying descendants.
- **Implementation B (`getVideoIdentifier`, `201-206`):** Only queries descendant `a[href*="/videos/"], a[href*="/cams/"]`, missing `card` when `card.tagName === 'A'`.

## Pattern Deep Dive — Pattern 4: Enumeration and Representation Completeness

### `CARD_SELECTORS` vs `TOP_CARD_SELECTOR` (`xhamster-hide-watched.user.js:30-60`)
- `CARD_SELECTORS` (`30-44`) includes `[data-role="video-thumb"]`, `[data-role="cam-thumb"]`, `[data-role="model-thumb"]`, and `article[data-role="video-thumb"]`, whereas `TOP_CARD_SELECTOR` (`46-57`) omits `[data-role="video-thumb"]`, `[data-role="cam-thumb"]`, `[data-role="model-thumb"]`. Usually benign because those elements also carry `.thumb-list__item` or `[data-video-id]`, but adding `[data-role="video-thumb"], [data-role="cam-thumb"], [data-role="model-thumb"]` to `TOP_CARD_SELECTOR` ensures uniform ancestor normalization.

## Pattern Deep Dive — Pattern 5: API Surface Consistency

### Configuration toggles across Widget, Tampermonkey Menu, and Class API (`xhamster-hide-watched.user.js:685-730, 1410-1546`)
- `setEnabled`, `setHideWatched`, `setHideOnline`, `setHidePaid`, `setOpenCardsInBackground`, `setOpenContextInBackground`, and `setMode` all persist via `Storage.set(..., this.window)` and synchronize `#xh-hider-widget` via `updateWidgetUI()` (`1476-1512`).
- `registerTampermonkeyMenu()` (`1514-1546`) exposes matching menu commands for every boolean toggle and uses `this.openInNewTab(..., false)` (`1542`).

## Candidate Bugs for Phase 2

1. **BUG-CAND-101 (Medium): `getVideoIdentifier()` misses `card.tagName === 'A'` when `data-video-id` is absent**
   - **Location:** `xhamster-hide-watched.user.js:194-208` vs `214-216`
   - **Stage:** Cross-Implementation Contract Consistency + open exploration
   - **Review check:** Verify anchor-root card manual watch/unwatch persistence without `data-video-id`.
2. **BUG-CAND-102 (Low): `init()` lacks re-entrancy guard against duplicate `click` / `contextmenu` listener registration**
   - **Location:** `xhamster-hide-watched.user.js:177-187, 1080-1179`
   - **Stage:** open exploration + quality risks
   - **Review check:** Call `init()` twice or re-bind `initCardClickHandler()` and assert single tab open per click.
3. **BUG-CAND-103 (Low): `classifyCard()` duplicates `isWatchedCard`/`isOnlineCard`/`isPaidCard` conditional logic**
   - **Location:** `xhamster-hide-watched.user.js:861-911`
   - **Stage:** Cross-Implementation Contract Consistency
   - **Review check:** Ensure single-source-of-truth classification logic between `scan()` and `isWatchedCard()`.
4. **BUG-CAND-104 (Low): `#xh-settings-modal` does not close on outside document click**
   - **Location:** `xhamster-hide-watched.user.js:1429-1437, 1160-1164`
   - **Stage:** open exploration + quality risks
   - **Review check:** Verify UX consistency between `#xh-context-menu` and `#xh-settings-modal`.
5. **BUG-CAND-105 (Low): `NON_VIDEO_LINK_RE` may not cover `/moments/` or `/photos/` sub-links inside cards**
   - **Location:** `xhamster-hide-watched.user.js:82-83, 1098-1102`
   - **Stage:** Enumeration and Representation Completeness
   - **Review check:** Inspect card overlay link URLs on xHamster for non-video routes.

## Derived Requirements & Use Cases

### REQ-001: Multi-category card detection without false positives
- **Tag:** `[Req: inferred — from scan(), classifyCard(), isWatchedCard(), isOnlineCard(), isPaidCard() at xhamster-hide-watched.user.js:745-911]`
- **Requirement:** `scan()` MUST detect `Watched`, `Online`, and `Paid` cards via single-pass `classifyCard()`, honor `manualUnwatched` overrides, exclude title/info containers (`INFO_EXCLUDE_SELECTOR`), and deduplicate `stats.hiddenCount`.
- **Use Cases:** `UC-01` (Watched), `UC-02` (Online), `UC-03` (Paid), `UC-06` (Native Watched unmark).

### REQ-002: Independent filter toggles, scroll-to-top, and CSS mode parity
- **Tag:** `[Req: inferred — from applyClasses(), injectStyles(), scrollToTop() at xhamster-hide-watched.user.js:308-683, 1268-1290]`
- **Requirement:** Master toggle, category filters, and visual mode (`hide` vs `dim`) MUST maintain identical selector coverage across both modes, exclude `[data-xh-unwatched="true"]`, and provide `#xh-scroll-top-btn` -> `scrollToTop()`.
- **Pattern:** parity
- **Use Cases:** `UC-04.a` (`hide`), `UC-04.b` (`dim`), `UC-07` (`scrollToTop`).

### REQ-003: Background-tab opening for card clicks and right-click context menu
- **Tag:** `[Req: user-confirmed — README.md & v1.5.0 feature request]`
- **Requirement:** Left-clicking a video card (when `openCardsInBackground` is enabled, without modifier keys, outside interactive controls and non-video links) MUST prevent default navigation and open the video URL in a background tab (`inBackground = true`). Right-clicking a card (without `Shift`) MUST display "Otwórz w nowej karcie" first and honor `openContextInBackground`.
- **Use Cases:** `UC-05` (Context menu), `UC-08` (Card click in background tab).

## Cartesian UC rule confirmation

1. Checked all REQs with ≥2 references: `REQ-002` covers parallel CSS rule blocks `xh-mode-hide` (`317-337`) and `xh-mode-dim` (`340-367`).
2. Gate 1 & Gate 2 matched for `REQ-002`, emitting `UC-04.a` and `UC-04.b` with `Pattern: parity`.
3. `REQ-001` and `REQ-003` remain single umbrella UCs (`UC-01..UC-03`, `UC-05..UC-08`).

## Gate Self-Check

| Check | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | `quality/EXPLORATION.md` exists and ≥120 lines | PASS | Written to disk (>140 lines) |
| 2 | `quality/PROGRESS.md` exists and marks Phase 1 `[x]` | PASS | `quality/PROGRESS.md` contains `- [x] Phase 1 - Explore` |
| 3 | Derived requirements contain ≥1 `REQ-NNN` with file & function names | PASS | `REQ-001`..`REQ-003` cite `xhamster-hide-watched.user.js` functions & lines |
| 4 | Exact heading `## Open Exploration Findings` with ≥8 citations across ≥4 subsystems | PASS | 8 findings across Scanner, URL/ID, History, Widget, Lifecycle, ClickHandler, Observer, TabOpener |
| 5 | ≥3 findings in Open Exploration trace across 2+ locations | PASS | Findings 1–6 each cite 2 distinct `file:line` locations |
| 6 | Exact heading `## Quality Risks` with ≥5 ranked failure scenarios (file, line, function) | PASS | 5 ranked scenarios citing specific functions & lines |
| 7 | Exact heading `## Pattern Applicability Matrix` evaluating all 7 patterns (`FULL`/`SKIP`) | PASS | All 7 patterns from `exploration_patterns.md` evaluated with rationale |
| 8 | Between 3 and 4 patterns marked `FULL` | PASS | 4 patterns marked `FULL` (Patterns 1, 3, 4, 5) |
| 9 | 3–4 `## Pattern Deep Dive — <name>` sections matching `FULL` count | PASS | 4 `## Pattern Deep Dive — ...` sections with concrete `file:line` citations |
| 10 | ≥2 Pattern Deep Dive sections trace code across 2+ functions/identifiers | PASS | Deep Dives 1, 3, 4, 5 trace across 2+ functions/identifiers |
| 11 | Exact heading `## Candidate Bugs for Phase 2` with ≥4 prioritized hypotheses | PASS | 5 prioritized candidates (`BUG-CAND-101`..`BUG-CAND-105`) with `Stage:` labels |
| 12 | Source mix: ≥2 from open exploration/quality risks AND ≥1 from pattern deep dive | PASS | `BUG-CAND-102, 104` from exploration/risks; `101, 103, 105` from patterns |
