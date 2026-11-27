const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

describe('XHamster Watched Video Hider - Przycisk przewijania do góry (v1.4.0)', () => {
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

  test('Wewnątrz #xh-hider-widget istnieje kontener .xh-widget-row z .xh-pill-bar oraz przyciskiem #xh-scroll-top-btn z ikoną SVG, title i aria-label', () => {
    activeHider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const widget = document.getElementById('xh-hider-widget');
    assert.ok(widget, 'Widget #xh-hider-widget powinien istnieć w DOM');

    const row = widget.querySelector('.xh-widget-row');
    assert.ok(row, 'Kontener .xh-widget-row powinien istnieć wewnątrz #xh-hider-widget');

    const pillBar = row.querySelector('.xh-pill-bar');
    assert.ok(pillBar, 'Pasek .xh-pill-bar powinien znajdować się wewnątrz .xh-widget-row');

    const scrollBtn = row.querySelector('button#xh-scroll-top-btn.xh-scroll-top-btn');
    assert.ok(scrollBtn, 'Przycisk <button id="xh-scroll-top-btn" class="xh-scroll-top-btn"> powinien istnieć w .xh-widget-row obok .xh-pill-bar');
    assert.equal(scrollBtn.getAttribute('type'), 'button', 'Przycisk powinien mieć type="button"');

    const title = scrollBtn.getAttribute('title');
    assert.ok(title && title.trim().length > 0, 'Przycisk #xh-scroll-top-btn powinien posiadać niepusty atrybut title');

    const ariaLabel = scrollBtn.getAttribute('aria-label');
    assert.ok(ariaLabel && ariaLabel.trim().length > 0, 'Przycisk #xh-scroll-top-btn powinien posiadać niepusty atrybut aria-label');

    const svg = scrollBtn.querySelector('svg');
    assert.ok(svg, 'Przycisk #xh-scroll-top-btn powinien zawierać ikonę SVG');
    const hasArrowGeometry = svg.querySelector('path, polyline, line, polygon');
    assert.ok(hasArrowGeometry, 'Ikona SVG powinna zawierać element rysujący strzałkę w górę (path/polyline/line/polygon)');
  });

  test('Wstrzyknięty arkusz stylów #xh-hider-styles zawiera reguły dla .xh-widget-row oraz .xh-scroll-top-btn', () => {
    activeHider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    const styleEl = document.getElementById('xh-hider-styles');
    assert.ok(styleEl, 'Arkusz stylów #xh-hider-styles powinien zostać wstrzyknięty');

    const css = styleEl.textContent || '';
    assert.match(css, /\.xh-widget-row\s*\{/, 'CSS powinien definiować regułę dla .xh-widget-row');
    assert.match(css, /\.xh-scroll-top-btn\s*\{/, 'CSS powinien definiować regułę dla .xh-scroll-top-btn');
    assert.match(css, /\.xh-scroll-top-btn:hover\s*\{/, 'CSS powinien definiować stan :hover dla .xh-scroll-top-btn');
  });

  test('Klasa XHamsterWatchedHider udostępnia scrollToTop(), a kliknięcie #xh-scroll-top-btn wywołuje window.scrollTo({ top: 0, behavior: "smooth" })', () => {
    const scrollCalls = [];
    window.scrollTo = (...args) => {
      scrollCalls.push(args);
    };

    activeHider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: true
    });

    assert.equal(typeof activeHider.scrollToTop, 'function', 'XHamsterWatchedHider powinien udostępniać metodę scrollToTop()');

    activeHider.scrollToTop();
    assert.equal(scrollCalls.length, 1, 'Bezpośrednie wywołanie scrollToTop() powinno wywołać window.scrollTo');
    assert.deepEqual(scrollCalls[0][0], { top: 0, behavior: 'smooth' }, 'scrollToTop() powinno przekazać { top: 0, behavior: "smooth" }');

    const scrollBtn = document.getElementById('xh-scroll-top-btn');
    assert.ok(scrollBtn, 'Przycisk #xh-scroll-top-btn powinien istnieć');
    scrollBtn.click();

    assert.equal(scrollCalls.length, 2, 'Kliknięcie #xh-scroll-top-btn powinno wywołać window.scrollTo');
    assert.deepEqual(scrollCalls[1][0], { top: 0, behavior: 'smooth' }, 'Kliknięcie powinno wywołać płynne przewijanie do top: 0');
  });

  test('Przypadek brzegowy: gdy window.scrollTo z opcjami rzuca wyjątek, scrollToTop() wykonuje bezpieczny fallback do scrollTo(0, 0) i zeruje scrollTop', () => {
    const scrollCalls = [];
    window.scrollTo = (arg1, arg2) => {
      scrollCalls.push([arg1, arg2]);
      if (typeof arg1 === 'object' && arg1 !== null) {
        throw new TypeError('ScrollOptions not supported');
      }
    };

    document.documentElement.scrollTop = 640;
    document.body.scrollTop = 320;

    activeHider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: false
    });

    assert.equal(typeof activeHider.scrollToTop, 'function', 'XHamsterWatchedHider powinien udostępniać metodę scrollToTop()');

    assert.doesNotThrow(() => {
      activeHider.scrollToTop();
    }, 'scrollToTop() nie może rzucać wyjątku przy braku obsługi opcji smooth');

    assert.equal(scrollCalls.length, 2, 'Powinna zostać podjęta próba wywołania fallbacku scrollTo(0, 0)');
    assert.deepEqual(scrollCalls[1], [0, 0], 'Fallback powinien wywołać window.scrollTo(0, 0)');
  });

  test('Przypadek brzegowy: gdy window.scrollTo zawsze rzuca wyjątek, scrollToTop() zeruje scrollTop bez rzucania wyjątku', () => {
    window.scrollTo = () => {
      throw new Error('scrollTo unavailable');
    };

    document.documentElement.scrollTop = 1200;
    document.body.scrollTop = 450;

    activeHider = new XHamsterWatchedHider({
      window,
      document,
      autoStart: false
    });

    assert.equal(typeof activeHider.scrollToTop, 'function', 'XHamsterWatchedHider powinien udostępniać metodę scrollToTop()');

    assert.doesNotThrow(() => {
      activeHider.scrollToTop();
    }, 'scrollToTop() musi obsłużyć błąd nawet gdy każde wywołanie window.scrollTo zawiedzie');

    assert.equal(document.documentElement.scrollTop, 0, 'document.documentElement.scrollTop powinien zostać wyzerowany');
    assert.equal(document.body.scrollTop, 0, 'document.body.scrollTop powinien zostać wyzerowany');
  });
});
