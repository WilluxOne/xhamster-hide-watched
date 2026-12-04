const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

describe('XHamster Hider v1.6.0 - Filtr długości wideo (domyślnie 2,5 min)', () => {
  let dom;
  let document;
  let window;
  let XHamsterWatchedHider;
  let activeHider;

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

    delete require.cache[require.resolve('../xhamster-hide-watched.user.js')];
    XHamsterWatchedHider = require('../xhamster-hide-watched.user.js').XHamsterWatchedHider;
    activeHider = null;
  });

  afterEach(() => {
    if (activeHider && typeof activeHider.destroy === 'function') {
      activeHider.destroy();
      activeHider = null;
    }
  });

  test('Etap 1: parseDurationText i parseMinutesInput poprawnie parsują formaty czasu i polskie przecinki', () => {
    activeHider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: false
    });

    assert.equal(activeHider.minDurationMinutes, 2.5, 'Domyślny próg długości powinien wynosić 2.5 min');
    assert.equal(activeHider.hideShortVideos, true, 'Filtr krótkich wideo powinien być domyślnie włączony');

    assert.equal(activeHider.parseDurationText('00:48'), 48);
    assert.equal(activeHider.parseDurationText('02:29'), 149);
    assert.equal(activeHider.parseDurationText('2:30'), 150);
    assert.equal(activeHider.parseDurationText('HD 26:35'), 1595);
    assert.equal(activeHider.parseDurationText('4K 01:05:20'), 3920);
    assert.equal(activeHider.parseDurationText('HD'), null);
    assert.equal(activeHider.parseDurationText('Online'), null);
    assert.equal(activeHider.parseDurationText(''), null);

    assert.equal(activeHider.parseMinutesInput('2,5'), 2.5);
    assert.equal(activeHider.parseMinutesInput(' 2.5 '), 2.5);
    assert.equal(activeHider.parseMinutesInput('0'), 0);
    assert.equal(activeHider.parseMinutesInput('10,25'), 10.25);
    assert.equal(activeHider.parseMinutesInput('-3'), null);
    assert.equal(activeHider.parseMinutesInput('abc'), null);
    assert.equal(activeHider.parseMinutesInput('999'), null);
  });

  test('Etap 1: Domyślny próg 2,5 min (150s) ukrywa filmy < 2:30, zachowuje >= 2:30, ignoruje brak czasu i tytuł', () => {
    const container = document.querySelector('.thumb-list');

    const makeCard = (id, durationHtml, titleText = 'Sample Video') => {
      const card = document.createElement('div');
      card.className = 'thumb-list__item video-thumb';
      card.setAttribute('data-video-id', id);
      card.innerHTML = `
        <div class="thumb-image-container">
          <img src="t.jpg" alt="t" />
          ${durationHtml}
        </div>
        <div class="video-thumb__info">
          <a href="/videos/${id}" class="video-thumb__title">${titleText}</a>
        </div>
      `;
      container.appendChild(card);
      return card;
    };

    const short1 = makeCard('d-short-1', '<div class="thumb-image-container__duration">01:59</div>');
    const short2 = makeCard('d-short-2', '<div class="thumb-image-container__duration">HD 02:29</div>');
    const exactBoundary = makeCard('d-exact-150', '<div class="thumb-image-container__duration">02:30</div>');
    const longer = makeCard('d-long-1', '<div class="thumb-image-container__duration">04:15</div>');
    const noDurationCam = makeCard('d-cam-no-dur', '');
    const titleWithTime = makeCard('d-title-time', '<div class="thumb-image-container__duration">08:00</div>', '00:45 Quick Preview Clip');

    activeHider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    assert.equal(short1.getAttribute('data-xh-short'), 'true');
    assert.equal(short2.getAttribute('data-xh-short'), 'true');
    assert.equal(exactBoundary.getAttribute('data-xh-short'), null, 'Film równy 02:30 (150s) nie jest krótszy niż 2,5 min');
    assert.equal(longer.getAttribute('data-xh-short'), null);
    assert.equal(noDurationCam.getAttribute('data-xh-short'), null, 'Karta bez czasu trwania nie może być oznaczona jako krótka');
    assert.equal(titleWithTime.getAttribute('data-xh-short'), null, 'Czas w tytule (00:45) nie może nadpisywać właściwej długości (08:00)');

    // W bazowej próbce xhamster_sample.html film 101 (00:48) jest jednocześnie Watched i Short
    const stats = activeHider.getStats();
    assert.equal(stats.shortCount, 3, 'Łącznie 3 krótkie filmy (101, d-short-1, d-short-2)');
    assert.equal(stats.hiddenCount, 6, 'Unikalnych ukrytych: 4 Watched (w tym 101) + 2 nowe krótkie = 6');
  });

  test('Etap 1 & 2: Zmiana progu długości z polskim przecinkiem (np. 5,0) i przełącznik #xh-toggle-short działają i zapisują się w Storage', () => {
    const container = document.querySelector('.thumb-list');
    const mediumCard = document.createElement('div');
    mediumCard.className = 'thumb-list__item video-thumb';
    mediumCard.setAttribute('data-video-id', 'd-med-410');
    mediumCard.innerHTML = `
      <div class="thumb-image-container">
        <div class="thumb-image-container__duration">04:10</div>
      </div>
      <div class="video-thumb__info"><a href="/videos/d-med-410" class="video-thumb__title">Medium</a></div>
    `;
    container.appendChild(mediumCard);

    activeHider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    assert.equal(mediumCard.getAttribute('data-xh-short'), null, 'Przy 2,5 min film 04:10 nie jest ukryty');
    assert.equal(document.body.classList.contains('xh-filter-short'), true);

    const input = document.getElementById('xh-min-duration-input');
    const toggle = document.getElementById('xh-toggle-short');
    assert.ok(input, 'Pole #xh-min-duration-input powinno istnieć w panelu ustawień');
    assert.ok(toggle, 'Przełącznik #xh-toggle-short powinien istnieć w panelu ustawień');
    assert.equal(input.value, '2.5');

    // Wpisujemy wartość z polskim przecinkiem
    input.value = '5,0';
    input.dispatchEvent(new window.Event('change'));

    assert.equal(activeHider.minDurationMinutes, 5);
    assert.equal(mediumCard.getAttribute('data-xh-short'), 'true', 'Po zmianie progu na 5 min film 04:10 musi zostać oznaczony jako krótki');
    assert.equal(document.getElementById('xh-stat-min-dur').textContent, '5');

    // Nieprawidłowa wartość nie psuje stanu i przywraca poprzednią wartość w polu
    input.value = 'abc';
    input.dispatchEvent(new window.Event('change'));
    assert.equal(activeHider.minDurationMinutes, 5);
    assert.equal(input.value, '5');

    // Wyłączenie filtra krótkich wideo
    toggle.checked = false;
    toggle.dispatchEvent(new window.Event('change'));
    assert.equal(activeHider.hideShortVideos, false);
    assert.equal(document.body.classList.contains('xh-filter-short'), false);

    // Persystencja w localStorage
    activeHider.destroy();
    const hider2 = new XHamsterWatchedHider({ window, document, autoStart: false });
    assert.equal(hider2.minDurationMinutes, 5);
    assert.equal(hider2.hideShortVideos, false);
  });

  test('Etap 2: CSS injectStyles zawiera reguły ukrywania i dim dla data-xh-short oraz xh-filter-short', () => {
    activeHider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const styleEl = document.getElementById('xh-hider-styles');
    const css = styleEl ? styleEl.textContent : '';
    assert.ok(css.includes('xh-filter-short'), 'CSS musi obsługiwać klasę xh-filter-short');
    assert.ok(css.includes('data-xh-short="true"'), 'CSS musi obsługiwać data-xh-short="true"');
    assert.ok(css.includes('.xh-number-input:focus-visible'), 'Pole liczbowe musi mieć widoczny stan focus-visible');
  });
});
