const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

describe('XHamster Watched/Online/Paid Hider - Rozszerzone testy filtrów', () => {
  let dom;
  let document;
  let window;
  let XHamsterWatchedHider;

  beforeEach(() => {
    const htmlFixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'xhamster_badges_sample.html'), 'utf-8');
    dom = new JSDOM(htmlFixture, {
      url: 'https://xhamster.com/search/test',
      runScripts: 'dangerously'
    });
    window = dom.window;
    document = window.document;
    if (window.localStorage) {
      window.localStorage.clear();
    }

    delete require.cache[require.resolve('../xhamster-hide-watched.user.js')];
    XHamsterWatchedHider = require('../xhamster-hide-watched.user.js').XHamsterWatchedHider;
  });

  test('Powinien wykryć karty Online, Paid oraz Watched bez podwójnego zliczania i bez false-positive w tytule', () => {
    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: false
    });

    const stats = hider.scan();
    assert.equal(stats.totalVideos, 8, 'Łączna liczba kart powinna wynosić 8');
    assert.equal(stats.watchedCount, 1, 'Liczba Watched powinna wynosić 1');
    assert.equal(stats.onlineCount, 2, 'Liczba Online powinna wynosić 2');
    assert.equal(stats.paidCount, 4, 'Liczba Paid powinna wynosić 4 (3 czyste Paid + 1 Watched&Paid)');
    assert.equal(stats.hiddenCount, 6, 'Łączna liczba unikalnych ukrytych kart powinna wynosić 6');
    assert.equal(stats.unwatchedCount, 2, 'Liczba pozostałych widocznych darmowych kart powinna wynosić 2');

    // Atrybuty na kartach
    assert.equal(document.querySelector('[data-model-id="m-201"]').getAttribute('data-xh-online'), 'true');
    assert.equal(document.querySelector('[data-cam-id="c-202"]').getAttribute('data-xh-online'), 'true');
    assert.equal(document.querySelector('[data-video-id="p-301"]').getAttribute('data-xh-paid'), 'true');
    assert.equal(document.querySelector('[data-video-id="p-302"]').getAttribute('data-xh-paid'), 'true');
    assert.equal(document.querySelector('[data-video-id="p-303"]').getAttribute('data-xh-paid'), 'true');

    const combined = document.querySelector('[data-video-id="wp-401"]');
    assert.equal(combined.getAttribute('data-xh-watched'), 'true');
    assert.equal(combined.getAttribute('data-xh-paid'), 'true');

    // Ochrona przed false positive na słowach "Online" i "Paid" w tytule/URL
    const freeWithKeywords = document.querySelector('[data-video-id="free-501"]');
    assert.equal(freeWithKeywords.getAttribute('data-xh-online'), null, 'Słowo Online w tytule/URL nie może oznaczać karty jako Online');
    assert.equal(freeWithKeywords.getAttribute('data-xh-paid'), null, 'Słowo Paid w tytule/URL nie może oznaczać karty jako Paid');
    assert.equal(freeWithKeywords.getAttribute('data-xh-watched'), null);
  });

  test('Wykrywanie karty Online nawet gdy badge zawiera SVG z wewnętrznym <title> oraz tekst Online', () => {
    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: false
    });

    const container = document.querySelector('.thumb-list');
    const customOnline = document.createElement('div');
    customOnline.className = 'thumb-list__item';
    customOnline.setAttribute('data-video-id', 'cam-svg-999');
    customOnline.innerHTML = `
      <div class="thumb-image-container">
        <div class="some-pill"><svg><title>LiveCam</title></svg> Online</div>
      </div>
      <div class="video-thumb__info"><a href="https://xhamsterlive.com/Model">Model</a></div>
    `;
    container.appendChild(customOnline);

    assert.equal(hider.isOnlineCard(customOnline), true, 'Badge z <svg><title>...</title></svg> Online powinien zostać wykryty');
  });

  test('Niezależne przełączanie filtrów hideWatched, hideOnline i hidePaid aktualizuje klasy body i hiddenCount', () => {
    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    assert.equal(document.body.classList.contains('xh-filter-watched'), true);
    assert.equal(document.body.classList.contains('xh-filter-online'), true);
    assert.equal(document.body.classList.contains('xh-filter-paid'), true);
    assert.equal(hider.getStats().hiddenCount, 6);

    // Wyłączamy ukrywanie Online
    hider.setHideOnline(false);
    assert.equal(document.body.classList.contains('xh-filter-online'), false);
    assert.equal(hider.getStats().hiddenCount, 4, 'Po wyłączeniu Online powinno pozostać 4 ukrytych (Paid + Watched)');
    assert.equal(hider.getStats().unwatchedCount, 4);

    // Wyłączamy ukrywanie Paid (wp-401 nadal jest Watched, więc zostaje 1 ukryty)
    hider.setHidePaid(false);
    assert.equal(document.body.classList.contains('xh-filter-paid'), false);
    assert.equal(hider.getStats().hiddenCount, 1, 'Gdy tylko Watched jest aktywne, ukryta zostaje 1 karta (wp-401)');

    // Wyłączamy także Watched
    hider.setHideWatched(false);
    assert.equal(document.body.classList.contains('xh-filter-watched'), false);
    assert.equal(hider.getStats().hiddenCount, 0);
    assert.equal(hider.getStats().unwatchedCount, 8);

    hider.destroy();
  });

  test('Kontrolki UI w panelu ustawień pozwalają przełączać filtry Watched, Online i Paid oraz aktualizują statystyki', () => {
    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const toggleOnline = document.getElementById('xh-toggle-online');
    const togglePaid = document.getElementById('xh-toggle-paid');
    const toggleWatched = document.getElementById('xh-toggle-watched');

    assert.ok(toggleOnline, 'Przełącznik Online powinien istnieć w panelu ustawień');
    assert.ok(togglePaid, 'Przełącznik Paid powinien istnieć w panelu ustawień');
    assert.ok(toggleWatched, 'Przełącznik Watched powinien istnieć w panelu ustawień');

    assert.equal(document.getElementById('xh-stat-online').textContent, '2');
    assert.equal(document.getElementById('xh-stat-paid').textContent, '4');
    assert.equal(document.getElementById('xh-pill-count').textContent, '6');

    toggleOnline.checked = false;
    toggleOnline.dispatchEvent(new window.Event('change'));
    assert.equal(hider.hideOnline, false);
    assert.equal(document.getElementById('xh-pill-count').textContent, '4');

    togglePaid.checked = false;
    togglePaid.dispatchEvent(new window.Event('change'));
    assert.equal(hider.hidePaid, false);
    assert.equal(document.getElementById('xh-pill-count').textContent, '1');

    hider.destroy();
  });

  test('Wykrywanie dynamicznie doładowanych kart Online i Paid przez MutationObserver', async () => {
    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const container = document.querySelector('.thumb-list');
    const newPaid = document.createElement('div');
    newPaid.className = 'thumb-list__item video-thumb';
    newPaid.setAttribute('data-video-id', 'dyn-paid-1');
    newPaid.innerHTML = `
      <div class="thumb-image-container">
        <div class="thumb-image-container__paid">Paid</div>
      </div>
    `;
    container.appendChild(newPaid);

    const newOnline = document.createElement('div');
    newOnline.className = 'thumb-list__item cam-thumb';
    newOnline.setAttribute('data-model-id', 'dyn-online-1');
    newOnline.innerHTML = `
      <div class="thumb-image-container">
        <span class="badge">Online</span>
      </div>
    `;
    container.appendChild(newOnline);

    await new Promise(resolve => setTimeout(resolve, 160));

    assert.equal(newPaid.getAttribute('data-xh-paid'), 'true');
    assert.equal(newOnline.getAttribute('data-xh-online'), 'true');
    assert.equal(hider.getStats().hiddenCount, 8);

    hider.destroy();
  });

  test('CSS injectStyles zawiera reguły ukrywania i trybu dim dla Online oraz Paid', () => {
    const hider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const styleEl = document.getElementById('xh-hider-styles');
    assert.ok(styleEl);
    assert.ok(styleEl.textContent.includes('data-xh-online="true"'), 'CSS musi obsługiwać data-xh-online');
    assert.ok(styleEl.textContent.includes('data-xh-paid="true"'), 'CSS musi obsługiwać data-xh-paid');
    assert.ok(styleEl.textContent.includes('.xh-filter-online'), 'CSS musi respektować klasę xh-filter-online');
    assert.ok(styleEl.textContent.includes('.xh-filter-paid'), 'CSS musi respektować klasę xh-filter-paid');

    hider.destroy();
  });
});
