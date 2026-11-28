const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

describe('XHamster Hider v1.5.0 - Otwieranie w nowej karcie w tle i optymalizacje', () => {
  let dom;
  let document;
  let window;
  let XHamsterWatchedHider;
  let origGmOpenInTab;

  beforeEach(() => {
    const htmlFixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'xhamster_sample.html'), 'utf-8');
    dom = new JSDOM(htmlFixture, {
      url: 'https://xhamster.com/search/test',
      runScripts: 'dangerously'
    });
    window = dom.window;
    document = window.document;
    if (window.localStorage) {
      window.localStorage.clear();
    }
    origGmOpenInTab = global.GM_openInTab;
    delete global.GM_openInTab;

    delete require.cache[require.resolve('../xhamster-hide-watched.user.js')];
    XHamsterWatchedHider = require('../xhamster-hide-watched.user.js').XHamsterWatchedHider;
  });

  afterEach(() => {
    if (origGmOpenInTab !== undefined) {
      global.GM_openInTab = origGmOpenInTab;
    } else {
      delete global.GM_openInTab;
    }
  });

  test('Opcja 1: Lewy klik na propozycję wideo otwiera ją w nowej karcie w tle (active: false) i blokuje nawigację bieżącej karty', () => {
    const gmCalls = [];
    global.GM_openInTab = (url, opts) => { gmCalls.push({ url, opts }); };

    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const titleLink = document.querySelector('[data-video-id="103"] a.video-thumb__title');
    const clickEvent = new window.MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0
    });

    const notCanceled = titleLink.dispatchEvent(clickEvent);
    assert.equal(notCanceled, false, 'Domyślna nawigacja <a> powinna zostać anulowana (preventDefault)');
    assert.equal(gmCalls.length, 1, 'Powinno wywołać GM_openInTab dokładnie raz');
    assert.ok(gmCalls[0].url.includes('/videos/video-103'));
    assert.equal(gmCalls[0].opts.active, false, 'Karta musi zostać otwarta w tle (active: false)');

    hider.destroy();
  });

  test('Opcja 1: Kliknięcie miniatury (<img>) bez bezpośredniego <a> także otwiera wideo w tle', () => {
    const gmCalls = [];
    global.GM_openInTab = (url, opts) => { gmCalls.push({ url, opts }); };

    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const img = document.querySelector('[data-video-id="105"] img');
    const clickEvent = new window.MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0
    });

    img.dispatchEvent(clickEvent);
    assert.equal(gmCalls.length, 1);
    assert.ok(gmCalls[0].url.includes('/videos/video-105'));
    assert.equal(gmCalls[0].opts.active, false);

    hider.destroy();
  });

  test('Opcja 1 - Ochrona: klawisze modyfikujące, przyciski akcji i linki do kanałów nie są przechwytywane', () => {
    const gmCalls = [];
    global.GM_openInTab = (url, opts) => { gmCalls.push({ url, opts }); };

    const item3 = document.querySelector('[data-video-id="103"]');
    const watchLaterBtn = document.createElement('button');
    watchLaterBtn.type = 'button';
    watchLaterBtn.textContent = 'Watch Later';
    item3.querySelector('.thumb-image-container').appendChild(watchLaterBtn);

    const creatorLink = document.createElement('a');
    creatorLink.href = '/creators/test-author';
    creatorLink.textContent = 'TestAuthor';
    item3.querySelector('.video-thumb__info').appendChild(creatorLink);

    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    // 1. Ctrl+Click na tytule
    const titleLink = item3.querySelector('a.video-thumb__title');
    titleLink.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    assert.equal(gmCalls.length, 0, 'Ctrl+Click nie powinien być przechwytywany');

    // 2. Przycisk akcji wewnątrz karty
    watchLaterBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    assert.equal(gmCalls.length, 0, 'Klik w <button> wewnątrz karty nie powinien otwierać nowej karty');

    // 3. Link do autora/kanału
    creatorLink.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    assert.equal(gmCalls.length, 0, 'Klik w link /creators/ nie powinien otwierać wideo');

    // 4. Wyłączenie opcji w UI
    const toggleCardsBg = document.getElementById('xh-toggle-cards-bg');
    assert.ok(toggleCardsBg, 'Przełącznik #xh-toggle-cards-bg powinien istnieć w ustawieniach');
    toggleCardsBg.checked = false;
    toggleCardsBg.dispatchEvent(new window.Event('change'));
    assert.equal(hider.openCardsInBackground, false);

    titleLink.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    assert.equal(gmCalls.length, 0, 'Po wyłączeniu opcji klik nie powinien być przechwytywany');

    hider.destroy();
  });

  test('Opcja 2: Prawy klik -> Otwórz w nowej karcie otwiera w tle (active: false) i reaguje na przełącznik opcji', () => {
    const gmCalls = [];
    global.GM_openInTab = (url, opts) => { gmCalls.push({ url, opts }); };

    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const item3 = document.querySelector('[data-video-id="103"]');
    const toggleContextBg = document.getElementById('xh-toggle-context-bg');
    assert.ok(toggleContextBg, 'Przełącznik #xh-toggle-context-bg powinien istnieć w ustawieniach');
    assert.equal(hider.openContextInBackground, true);

    // Otwarcie PPM przy włączonym trybie w tle
    item3.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }));
    document.getElementById('xh-cm-open-tab').click();

    assert.equal(gmCalls.length, 1);
    assert.ok(gmCalls[0].url.includes('/videos/video-103'));
    assert.equal(gmCalls[0].opts.active, false, 'PPM Otwórz w nowej karcie powinno otwierać kartę w tle (active: false)');

    // Wyłączenie trybu w tle dla PPM
    toggleContextBg.checked = false;
    toggleContextBg.dispatchEvent(new window.Event('change'));
    assert.equal(hider.openContextInBackground, false);

    item3.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }));
    document.getElementById('xh-cm-open-tab').click();

    assert.equal(gmCalls.length, 2);
    assert.equal(gmCalls[1].opts.active, true, 'Po wyłączeniu opcji w tle PPM powinno otwierać kartę aktywną (active: true)');

    hider.destroy();
  });

  test('Fallback window.open w tle bezpiecznie obsługuje mock bez .blur() i nie uruchamia duplikatu <a>', () => {
    const opened = [];
    window.open = (url, target, features) => {
      opened.push({ url, target, features });
      return {}; // celowy mock bez metody .blur()
    };

    let anchorClicks = 0;
    const origCreateElement = document.createElement.bind(document);
    document.createElement = (tag) => {
      const el = origCreateElement(tag);
      if (tag.toLowerCase() === 'a') {
        el.click = () => { anchorClicks++; };
      }
      return el;
    };

    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: false
    });

    hider.openInNewTab('https://xhamster.com/videos/video-103', true);
    assert.equal(opened.length, 1, 'window.open powinien zostać wywołany raz');
    assert.equal(anchorClicks, 0, 'Nie wolno wywoływać fallbacku <a>.click() gdy window.open się powiódł');
  });

  test('Optymalizacja i poprawki: unmarkAsWatched odznacza także natywnie obejrzane wideo i przetrwa scan()', () => {
    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const item1 = document.querySelector('[data-video-id="101"]');
    assert.equal(item1.getAttribute('data-xh-watched'), 'true');

    hider.unmarkAsWatched(item1);
    assert.equal(item1.getAttribute('data-xh-watched'), null);
    assert.equal(item1.getAttribute('data-xh-unwatched'), 'true');
    assert.equal(hider.getStats().watchedCount, 3, 'Po odznaczeniu natywnie obejrzanego filmu liczba watched powinna spaść do 3');

    hider.destroy();
  });

  test('Optymalizacja i bezpieczeństwo: uszkodzony JSON w manual_watched, Storage per window oraz sprzątanie w destroy()', () => {
    window.localStorage.setItem('xh_hider_manual_watched', '12345');
    window.localStorage.setItem('xh_hider_open_cards_bg', 'false');

    const origPushState = window.history.pushState;
    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    assert.equal(hider.openCardsInBackground, false, 'Storage powinien odczytać ustawienia z window.localStorage');
    assert.equal(hider.manualWatched.size, 0, 'Nieprawidłowy typ w manual_watched nie może zawiesić konstruktora');

    hider.setOpenContextInBackground(false);
    hider.destroy();

    assert.equal(window.history.pushState, origPushState, 'destroy() musi przywrócić oryginalne history.pushState');

    // Druga instancja powinna odczytać zapisane wartości z window.localStorage
    const hider2 = new XHamsterWatchedHider({
      window,
      document,
      autoStart: false
    });
    assert.equal(hider2.openContextInBackground, false);

    // Non-card <article> nie powinien aktywować menu kontekstowego
    const plainArticle = document.createElement('article');
    plainArticle.textContent = 'Komentarz użytkownika';
    document.body.appendChild(plainArticle);

    const hider3 = new XHamsterWatchedHider({ window, document, autoStart: true });
    plainArticle.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    assert.equal(document.getElementById('xh-context-menu').classList.contains('active'), false);
    hider3.destroy();
  });
});
