// ==UserScript==
// @name         xHamster - Hide Watched, Online & Paid Videos
// @namespace    https://github.com/WilluxOne/xhamster-hide-watched
// @version      1.4.0
// @description  Automatycznie ukrywa obejrzane filmy ('Watched'), kamerki ('Online') oraz płatne treści ('Paid') na xhamster.com i wszystkich podstronach. Zawiera menu kontekstowe pod prawym przyciskiem myszy (otwórz w nowej karcie, oznacz jako obejrzane), konfigurację filtrów w pływającym interfejsie i aktualizacje z GitHuba.
// @author       WilluxOne
// @match        *://*.xhamster.com/*
// @match        *://xhamster.com/*
// @match        *://*.xhamster.desi/*
// @match        *://*.xhwide.com/*
// @icon         https://xhamster.com/favicon.ico
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_addStyle
// @grant        GM_openInTab
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/WilluxOne/xhamster-hide-watched/main/xhamster-hide-watched.user.js
// @downloadURL  https://raw.githubusercontent.com/WilluxOne/xhamster-hide-watched/main/xhamster-hide-watched.user.js
// ==/UserScript==

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // --- Storage Helper (Tampermonkey GM storage with localStorage fallback) ---
  const Storage = {
    get(key, defaultValue) {
      try {
        if (typeof GM_getValue === 'function') {
          return GM_getValue(key, defaultValue);
        }
      } catch (e) {}
      try {
        if (typeof localStorage !== 'undefined') {
          const val = localStorage.getItem(`xh_hider_${key}`);
          return val !== null ? JSON.parse(val) : defaultValue;
        }
      } catch (e) {}
      return defaultValue;
    },
    set(key, value) {
      try {
        if (typeof GM_setValue === 'function') {
          GM_setValue(key, value);
          return;
        }
      } catch (e) {}
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(`xh_hider_${key}`, JSON.stringify(value));
        }
      } catch (e) {}
    }
  };

  class XHamsterWatchedHider {
    constructor(options = {}) {
      this.window = options.window || (typeof window !== 'undefined' ? window : null);
      this.document = options.document || (this.window ? this.window.document : null);
      this.autoStart = options.autoStart !== false;

      this.enabled = Storage.get('enabled', true);
      this.mode = Storage.get('mode', 'hide'); // 'hide' (display:none) lub 'dim' (grayscale+opacity)
      this.minimized = Storage.get('minimized', false);
      this.hideWatched = Storage.get('hide_watched', true);
      this.hideOnline = Storage.get('hide_online', true);
      this.hidePaid = Storage.get('hide_paid', true);
      this.manualWatched = new Set(Storage.get('manual_watched', []));

      this.stats = {
        totalVideos: 0,
        watchedCount: 0,
        onlineCount: 0,
        paidCount: 0,
        hiddenCount: 0,
        unwatchedCount: 0
      };

      this.observer = null;
      this.scanDebounceTimer = null;
      this.widgetElement = null;
      this.contextMenuElement = null;
      this.activeContextCard = null;

      if (this.autoStart && this.document) {
        this.init();
      }
    }

    init() {
      this.injectStyles();
      this.applyClasses();
      this.scan();
      this.initObserver();
      this.initHistoryHooks();
      this.renderWidget();
      this.initContextMenu();
      this.registerTampermonkeyMenu();
    }

    saveManualWatched() {
      Storage.set('manual_watched', Array.from(this.manualWatched));
    }

    getVideoIdentifier(card) {
      if (!card) return null;
      const id = card.getAttribute('data-video-id') ||
                 card.getAttribute('data-model-id') ||
                 card.getAttribute('data-cam-id');
      if (id) return String(id).trim();

      const link = card.querySelector('a[href*="/videos/"], a[href*="/cams/"]');
      if (link) {
        const href = link.getAttribute('href') || link.href || '';
        const match = href.match(/\/(?:videos|cams)\/([^?#]+)/);
        if (match) return match[1].trim();
      }
      return null;
    }

    getVideoUrl(card) {
      if (!card) return '';

      // 1. Jeśli sama karta to element <a>
      if (card.tagName === 'A' && (card.href || card.getAttribute('href'))) {
        return this.normalizeUrl(card.href || card.getAttribute('href'));
      }

      // 2. Wyszukanie linku wewnątrz karty
      const link = card.querySelector('a[href*="/videos/"]') ||
                   card.querySelector('a.video-thumb__title') ||
                   card.querySelector('a.video-thumb__name') ||
                   card.querySelector('a.thumb-image-container__link') ||
                   card.querySelector('a[data-role="video-link"]') ||
                   card.querySelector('a[data-role="thumb-link"]') ||
                   card.querySelector('a[href]');

      if (link) {
        const rawHref = link.getAttribute('href') || link.href || '';
        if (rawHref) {
          return this.normalizeUrl(rawHref);
        }
      }

      // 3. Fallback: konstrukcja URL z atrybutu data-video-id
      const id = card.getAttribute('data-video-id');
      if (id) {
        const origin = (this.window && this.window.location && this.window.location.origin) ? this.window.location.origin : 'https://xhamster.com';
        return `${origin}/videos/${id}`;
      }

      return '';
    }

    normalizeUrl(rawHref) {
      if (!rawHref) return '';
      if (rawHref.startsWith('http://') || rawHref.startsWith('https://')) {
        return rawHref;
      }
      const origin = (this.window && this.window.location && this.window.location.origin) ? this.window.location.origin : 'https://xhamster.com';
      if (rawHref.startsWith('/')) {
        return origin + rawHref;
      }
      return `${origin}/${rawHref}`;
    }

    openInNewTab(url, inBackground = false) {
      if (!url) return;

      // 1. Priorytet: GM_openInTab z Tampermonkey (bypasuje blokady wyskakujących okienek)
      try {
        if (typeof GM_openInTab === 'function') {
          GM_openInTab(url, { active: !inBackground, insert: true, setParent: true });
          return;
        }
      } catch (e) {}

      // 2. Standardowy window.open
      if (this.window) {
        try {
          const win = this.window.open(url, '_blank', 'noopener,noreferrer');
          if (win) {
            if (inBackground) {
              win.blur();
              this.window.focus();
            }
            return;
          }
        } catch (e) {}
      }

      // 3. Fallback przez syntetyczny klik w element <a>
      if (this.document) {
        try {
          const a = this.document.createElement('a');
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.style.display = 'none';
          (this.document.body || this.document.documentElement).appendChild(a);
          a.click();
          a.remove();
        } catch (e) {}
      }
    }

    injectStyles() {
      if (!this.document) return;
      if (this.document.getElementById('xh-hider-styles')) return;

      const css = `
        /* --- Style ukrywania kart Watched, Online i Paid na xHamster --- */
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide [data-xh-watched="true"],
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide .thumb-list__item:has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide .thumb-list__item:has(.thumb-image-container__watched),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide .video-thumb:has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide .video-thumb:has(.thumb-image-container__watched),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide [data-video-id]:has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide [data-video-id]:has(.thumb-image-container__watched),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-hide [data-xh-online="true"],
        body.xh-hide-watched-active.xh-filter-online.xh-mode-hide .thumb-list__item:has([data-role="cam-online"]),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-hide .thumb-list__item:has(.thumb-image-container__online),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-hide .cam-thumb:has([data-role="cam-online"]),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-hide .cam-thumb:has(.thumb-image-container__online),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-hide [data-xh-paid="true"],
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-hide .thumb-list__item:has([data-role="video-paid"]),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-hide .thumb-list__item:has(.thumb-image-container__paid),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-hide .video-thumb:has([data-role="video-paid"]),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-hide .video-thumb:has(.thumb-image-container__paid),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-hide [data-video-id]:has([data-role="video-paid"]),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-hide [data-video-id]:has(.thumb-image-container__paid),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-hide .thumb-list__item:has(a[href*="faphouse.com"]) {
          display: none !important;
        }

        /* --- Tryb półprzezroczysty (Dim) --- */
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim [data-xh-watched="true"],
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim .thumb-list__item:has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim .thumb-list__item:has(.thumb-image-container__watched),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim .video-thumb:has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim [data-video-id]:has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim [data-xh-online="true"],
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim .thumb-list__item:has([data-role="cam-online"]),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim .thumb-list__item:has(.thumb-image-container__online),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim [data-xh-paid="true"],
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim .thumb-list__item:has([data-role="video-paid"]),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim .thumb-list__item:has(.thumb-image-container__paid),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim .video-thumb:has([data-role="video-paid"]),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim [data-video-id]:has([data-role="video-paid"]) {
          opacity: 0.18 !important;
          filter: grayscale(100%) !important;
          transform: scale(0.97) !important;
          transition: opacity 0.2s ease, filter 0.2s ease !important;
        }
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim [data-xh-watched="true"]:hover,
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim [data-xh-online="true"]:hover,
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim [data-xh-paid="true"]:hover {
          opacity: 0.85 !important;
          filter: grayscale(0%) !important;
        }

        /* --- Pływający widget UI skryptu --- */
        #xh-hider-widget {
          position: fixed;
          bottom: 24px;
          right: 24px;
          z-index: 99999999;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          font-size: 13px;
          line-height: 1.4;
          color: #f1f1f1;
          user-select: none;
        }

        .xh-widget-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .xh-pill-bar {
          display: flex;
          align-items: center;
          gap: 8px;
          background: rgba(26, 26, 26, 0.94);
          backdrop-filter: blur(10px);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 30px;
          padding: 6px 14px;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
          transition: all 0.2s ease;
        }
        .xh-pill-bar:hover {
          border-color: rgba(255, 255, 255, 0.28);
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.6);
        }

        .xh-scroll-top-btn {
          width: 34px;
          height: 34px;
          padding: 0;
          background: rgba(26, 26, 26, 0.94);
          backdrop-filter: blur(10px);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 50%;
          color: #f1f1f1;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.2s ease;
        }
        .xh-scroll-top-btn:hover {
          border-color: rgba(255, 255, 255, 0.28);
          color: #fff;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.6);
          transform: translateY(-2px);
        }

        .xh-toggle-btn {
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 6px;
          font-weight: 600;
          color: #fff;
          background: none;
          border: none;
          padding: 2px 4px;
          outline: none;
        }
        .xh-indicator-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #4cd964;
          box-shadow: 0 0 6px #4cd964;
          transition: background 0.2s;
        }
        .xh-indicator-dot.off {
          background: #ff3b30;
          box-shadow: 0 0 6px #ff3b30;
        }

        .xh-badge-count {
          background: #ff3b30;
          color: #fff;
          padding: 1px 7px;
          border-radius: 12px;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.3px;
        }

        .xh-gear-btn {
          background: none;
          border: none;
          cursor: pointer;
          padding: 3px;
          color: #a0a0a0;
          font-size: 14px;
          line-height: 1;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: color 0.2s, transform 0.2s;
        }
        .xh-gear-btn:hover {
          color: #fff;
          transform: rotate(30deg);
        }

        /* --- Panel Ustawień --- */
        #xh-settings-modal {
          display: none;
          position: absolute;
          bottom: 48px;
          right: 0;
          width: 290px;
          background: #181818;
          border: 1px solid #333;
          border-radius: 12px;
          padding: 16px;
          box-shadow: 0 12px 32px rgba(0,0,0,0.7);
        }
        #xh-settings-modal.active {
          display: block;
          animation: xhFadeIn 0.15s ease-out;
        }

        @keyframes xhFadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .xh-modal-title {
          font-size: 14px;
          font-weight: 700;
          margin-bottom: 12px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 1px solid #2a2a2a;
          padding-bottom: 8px;
        }
        .xh-close-modal {
          cursor: pointer;
          color: #888;
          font-size: 16px;
        }
        .xh-close-modal:hover { color: #fff; }

        .xh-setting-row {
          margin-bottom: 10px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .xh-section-divider {
          height: 1px;
          background: #2a2a2a;
          margin: 10px 0;
        }
        .xh-setting-label {
          color: #ddd;
          font-size: 12px;
        }

        .xh-switch {
          position: relative;
          display: inline-block;
          width: 36px;
          height: 20px;
        }
        .xh-switch input { opacity: 0; width: 0; height: 0; }
        .xh-slider {
          position: absolute;
          cursor: pointer;
          top: 0; left: 0; right: 0; bottom: 0;
          background-color: #444;
          transition: .3s;
          border-radius: 20px;
        }
        .xh-slider:before {
          position: absolute;
          content: "";
          height: 14px;
          width: 14px;
          left: 3px;
          bottom: 3px;
          background-color: white;
          transition: .3s;
          border-radius: 50%;
        }
        input:checked + .xh-slider { background-color: #007aff; }
        input:checked + .xh-slider:before { transform: translateX(16px); }

        .xh-select {
          background: #252525;
          color: #fff;
          border: 1px solid #444;
          border-radius: 6px;
          padding: 4px 8px;
          font-size: 12px;
          outline: none;
        }

        .xh-stats-box {
          background: #222;
          border-radius: 8px;
          padding: 10px;
          margin-bottom: 12px;
          font-size: 12px;
          color: #bbb;
        }
        .xh-stats-box div {
          display: flex;
          justify-content: space-between;
          margin-bottom: 3px;
        }
        .xh-stats-box div:last-child { margin-bottom: 0; }
        .xh-stats-val { font-weight: 700; color: #fff; }

        .xh-actions {
          display: flex;
          gap: 8px;
          margin-bottom: 8px;
        }
        .xh-btn {
          flex: 1;
          background: #2a2a2a;
          border: 1px solid #444;
          color: #eee;
          padding: 6px 10px;
          border-radius: 6px;
          cursor: pointer;
          font-size: 11px;
          font-weight: 600;
          text-align: center;
          text-decoration: none;
          transition: background 0.2s;
        }
        .xh-btn:hover { background: #383838; color: #fff; }
        .xh-btn-primary { background: #007aff; border-color: #007aff; color: #fff; }
        .xh-btn-primary:hover { background: #0066d6; }

        /* --- Menu Kontekstowe Prawego Przycisku Myszy --- */
        #xh-context-menu {
          display: none;
          position: fixed;
          z-index: 100000000;
          background: #1c1c1e;
          border: 1px solid #38383a;
          border-radius: 10px;
          box-shadow: 0 12px 36px rgba(0, 0, 0, 0.8);
          padding: 6px 0;
          min-width: 220px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 13px;
          user-select: none;
        }
        #xh-context-menu.active {
          display: block;
          animation: xhFadeIn 0.12s ease-out;
        }
        .xh-cm-item {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 9px 16px;
          color: #f2f2f7;
          cursor: pointer;
          text-decoration: none;
          transition: background 0.15s, color 0.15s;
        }
        .xh-cm-item:hover {
          background: #007aff;
          color: #ffffff;
        }
        .xh-cm-divider {
          height: 1px;
          background: #2c2c2e;
          margin: 5px 0;
        }
        .xh-cm-icon {
          font-size: 15px;
          width: 18px;
          text-align: center;
        }
      `;

      const style = this.document.createElement('style');
      style.id = 'xh-hider-styles';
      style.textContent = css;
      (this.document.head || this.document.documentElement).appendChild(style);
    }

    applyClasses() {
      if (!this.document || !this.document.body) return;
      const body = this.document.body;

      body.classList.toggle('xh-hide-watched-active', !!this.enabled);
      body.classList.toggle('xh-filter-watched', !!this.hideWatched);
      body.classList.toggle('xh-filter-online', !!this.hideOnline);
      body.classList.toggle('xh-filter-paid', !!this.hidePaid);

      body.classList.remove('xh-mode-hide', 'xh-mode-dim');
      body.classList.add(`xh-mode-${this.mode}`);
    }

    setEnabled(value) {
      this.enabled = !!value;
      Storage.set('enabled', this.enabled);
      this.applyClasses();
      this.updateWidgetUI();
    }

    setHideWatched(value) {
      this.hideWatched = !!value;
      Storage.set('hide_watched', this.hideWatched);
      this.applyClasses();
      this.scan();
    }

    setHideOnline(value) {
      this.hideOnline = !!value;
      Storage.set('hide_online', this.hideOnline);
      this.applyClasses();
      this.scan();
    }

    setHidePaid(value) {
      this.hidePaid = !!value;
      Storage.set('hide_paid', this.hidePaid);
      this.applyClasses();
      this.scan();
    }

    setMode(newMode) {
      this.mode = newMode === 'dim' ? 'dim' : 'hide';
      Storage.set('mode', this.mode);
      this.applyClasses();
      this.updateWidgetUI();
    }

    // --- DOM Scanner: Identyfikacja kart Watched, Online i Paid oraz tagowanie węzłów ---
    scan() {
      if (!this.document) return this.stats;

      const cardSelectors = [
        '.thumb-list__item',
        '.video-thumb',
        '.cam-thumb',
        '.live-cam-thumb',
        '.model-thumb',
        '[data-video-id]',
        '[data-model-id]',
        '[data-cam-id]',
        '[data-role="video-thumb"]',
        '[data-role="cam-thumb"]',
        '[data-role="model-thumb"]',
        'article[data-role="video-thumb"]',
        '.thumb-item'
      ].join(', ');

      const allCards = Array.from(this.document.querySelectorAll(cardSelectors));
      const uniqueCards = new Set();
      allCards.forEach(el => {
        const topCard = el.closest('.thumb-list__item') ||
                        el.closest('.video-thumb') ||
                        el.closest('.cam-thumb') ||
                        el.closest('.model-thumb') ||
                        el.closest('[data-video-id]') ||
                        el.closest('[data-model-id]') ||
                        el.closest('[data-cam-id]') ||
                        el;
        uniqueCards.add(topCard);
      });

      let watched = 0;
      let online = 0;
      let paid = 0;
      let hidden = 0;
      let total = 0;

      uniqueCards.forEach(card => {
        total++;
        const isWatched = this.isWatchedCard(card);
        const isOnline = this.isOnlineCard(card);
        const isPaid = this.isPaidCard(card);

        if (isWatched) {
          card.setAttribute('data-xh-watched', 'true');
          card.classList.add('xh-watched-item');
          watched++;
        } else {
          card.removeAttribute('data-xh-watched');
          card.classList.remove('xh-watched-item');
        }

        if (isOnline) {
          card.setAttribute('data-xh-online', 'true');
          card.classList.add('xh-online-item');
          online++;
        } else {
          card.removeAttribute('data-xh-online');
          card.classList.remove('xh-online-item');
        }

        if (isPaid) {
          card.setAttribute('data-xh-paid', 'true');
          card.classList.add('xh-paid-item');
          paid++;
        } else {
          card.removeAttribute('data-xh-paid');
          card.classList.remove('xh-paid-item');
        }

        if ((this.hideWatched && isWatched) || (this.hideOnline && isOnline) || (this.hidePaid && isPaid)) {
          hidden++;
        }
      });

      this.stats.totalVideos = total;
      this.stats.watchedCount = watched;
      this.stats.onlineCount = online;
      this.stats.paidCount = paid;
      this.stats.hiddenCount = hidden;
      this.stats.unwatchedCount = Math.max(0, total - hidden);

      this.updateWidgetUI();
      return this.stats;
    }

    getBadgeText(el) {
      if (!el) return '';
      if (!el.querySelector || !el.querySelector('svg')) {
        return (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      }
      // Pomijamy węzły wewnątrz SVG (np. <title>), aby uniknąć zniekształcenia etykiety
      let text = '';
      const walk = (node) => {
        if (node.nodeType === 3) {
          text += node.nodeValue || '';
        } else if (node.nodeType === 1 && node.tagName && node.tagName.toLowerCase() !== 'svg') {
          for (let i = 0; i < node.childNodes.length; i++) {
            walk(node.childNodes[i]);
          }
        }
      };
      walk(el);
      return text.replace(/\s+/g, ' ').trim().toLowerCase();
    }

    hasBadgeWithText(card, acceptedTexts) {
      if (!card) return false;
      const badgeSelectors = [
        '.thumb-image-container div',
        '.thumb-image-container span',
        '.thumb-image-container a',
        '[class*="thumb-image"] div',
        '[class*="thumb-image"] span',
        '.video-thumb__badge',
        '.cam-thumb__badge',
        '[class*="badge"]',
        '[class*="status"]'
      ].join(', ');

      const badges = card.querySelectorAll(badgeSelectors);
      for (let i = 0; i < badges.length; i++) {
        const el = badges[i];
        // Wykluczamy kontenery tytułów i opisów pod miniaturą (ochrona przed false-positive)
        if (el.closest('.video-thumb__info, .video-thumb__title, .cam-thumb__info, .cam-thumb__title')) {
          continue;
        }
        const txt = this.getBadgeText(el);
        if (acceptedTexts.includes(txt)) {
          return true;
        }
      }
      return false;
    }

    isWatchedCard(card) {
      if (!card) return false;

      // 0. Sprawdzenie ręcznie oznaczonej listy użytkownika
      const id = this.getVideoIdentifier(card);
      if (id && this.manualWatched.has(id)) {
        return true;
      }

      // 1. Sprawdzenie atrybutu data-role="video-watched"
      if (card.querySelector('[data-role="video-watched"]')) {
        return true;
      }

      // 2. Sprawdzenie klasy thumb-image-container__watched
      if (card.querySelector('.thumb-image-container__watched, [class*="thumb-image-container__watched"]')) {
        return true;
      }

      // 3. Sprawdzenie innych klas z watched
      if (card.querySelector('[class*="video-watched"], .video-thumb__watched')) {
        return true;
      }

      // 4. Badanie etykiet tekstowych (np. "Watched", "Obejrzane") w badge'ach
      return this.hasBadgeWithText(card, ['watched', 'obejrzane']);
    }

    isOnlineCard(card) {
      if (!card) return false;

      // 1. Atrybuty data wskazujące status Online
      if (card.getAttribute('data-is-online') === 'true' ||
          card.querySelector('[data-role="cam-online"], [data-role="online-badge"], [data-role="live-badge"], [data-role="model-online"], [data-is-online="true"]')) {
        return true;
      }

      // 2. Klasy BEM / badge'y Online
      if (card.querySelector('.thumb-image-container__online, [class*="thumb-image-container__online"], .cam-thumb__online, .online-badge, .badge-online, .badge--online, [class*="__online"]')) {
        return true;
      }

      // 3. Etykieta tekstowa "Online" wewnątrz kontenera miniatury (ignoruje <svg>)
      return this.hasBadgeWithText(card, ['online']);
    }

    isPaidCard(card) {
      if (!card) return false;

      // 1. Atrybuty i klasy na samej karcie
      if (card.getAttribute('data-is-paid') === 'true' ||
          card.matches('.video-thumb--type-faphouse, .video-thumb--paid, [data-role="faphouse-thumb"]')) {
        return true;
      }

      // 2. Atrybuty data wewnątrz karty
      if (card.querySelector('[data-role="video-paid"], [data-role="paid"], [data-role="paid-badge"], [data-role="faphouse"], [data-is-paid="true"]')) {
        return true;
      }

      // 3. Klasy BEM / badge'y Paid i Faphouse
      if (card.querySelector('.thumb-image-container__paid, [class*="thumb-image-container__paid"], .video-thumb__paid, .paid-badge, .badge-paid, .badge--paid, [class*="__paid"], [class*="faphouse"]')) {
        return true;
      }

      // 4. Bezpośredni link do platformy płatnej Faphouse
      if (card.querySelector('a[href*="faphouse.com"], a[href*="//faphouse."]')) {
        return true;
      }

      // 5. Etykieta tekstowa "Paid" / "Płatne" / "Płatny" wewnątrz badge'a
      return this.hasBadgeWithText(card, ['paid', 'płatne', 'płatny']);
    }

    markAsWatched(card) {
      if (!card) return;
      const id = this.getVideoIdentifier(card);
      if (id) {
        this.manualWatched.add(id);
        this.saveManualWatched();
      }

      card.setAttribute('data-xh-watched', 'true');
      card.setAttribute('data-xh-manual-watched', 'true');
      card.classList.add('xh-watched-item');

      let badge = card.querySelector('.thumb-image-container__watched');
      if (!badge) {
        const thumbContainer = card.querySelector('.thumb-image-container') || card;
        badge = this.document.createElement('div');
        badge.className = 'thumb-image-container__watched xh-manual-badge';
        badge.setAttribute('data-role', 'video-watched');
        badge.textContent = 'Watched';
        thumbContainer.appendChild(badge);
      }

      this.scan();
    }

    unmarkAsWatched(card) {
      if (!card) return;
      const id = this.getVideoIdentifier(card);
      if (id) {
        this.manualWatched.delete(id);
        this.saveManualWatched();
      }

      card.removeAttribute('data-xh-watched');
      card.removeAttribute('data-xh-manual-watched');
      card.classList.remove('xh-watched-item');

      const manualBadge = card.querySelector('.xh-manual-badge');
      if (manualBadge) {
        manualBadge.remove();
      }

      this.scan();
    }

    toggleManualWatched(card) {
      if (!card) return;
      if (this.isWatchedCard(card)) {
        this.unmarkAsWatched(card);
      } else {
        this.markAsWatched(card);
      }
    }

    getStats() {
      return { ...this.stats };
    }

    // --- Dynamic DOM Mutation Observer (infinite scroll & SPA) ---
    initObserver() {
      if (!this.document || !this.window || typeof this.window.MutationObserver === 'undefined') return;

      this.observer = new this.window.MutationObserver((mutations) => {
        let hasNewNodes = false;
        for (let i = 0; i < mutations.length; i++) {
          if (mutations[i].addedNodes && mutations[i].addedNodes.length > 0) {
            const target = mutations[i].target;
            if (target && (target.id === 'xh-hider-widget' || target.id === 'xh-context-menu')) continue;

            hasNewNodes = true;
            break;
          }
        }

        if (hasNewNodes) {
          this.scheduleScan();
        }
      });

      this.observer.observe(this.document.body || this.document.documentElement, {
        childList: true,
        subtree: true
      });
    }

    scheduleScan() {
      if (this.scanDebounceTimer) {
        clearTimeout(this.scanDebounceTimer);
      }
      this.scanDebounceTimer = setTimeout(() => {
        this.scan();
      }, 100);
    }

    // --- Obsługa przejść SPA (pushState, popstate) ---
    initHistoryHooks() {
      if (!this.window) return;

      const triggerUrlChange = () => {
        setTimeout(() => this.scan(), 300);
      };

      this.window.addEventListener('popstate', triggerUrlChange);
      this.window.addEventListener('hashchange', triggerUrlChange);

      if (this.window.history) {
        const origPush = this.window.history.pushState;
        if (origPush) {
          const self = this;
          this.window.history.pushState = function () {
            origPush.apply(this, arguments);
            triggerUrlChange();
          };
        }
      }
    }

    // --- Obsługa Menu Kontekstowego Prawego Przycisku Myszy ---
    initContextMenu() {
      if (!this.document) return;

      let menu = this.document.getElementById('xh-context-menu');
      if (!menu) {
        menu = this.document.createElement('div');
        menu.id = 'xh-context-menu';
        (this.document.body || this.document.documentElement).appendChild(menu);
      }
      this.contextMenuElement = menu;

      // Globalne przechwytywanie zdarzenia prawego kliku (contextmenu)
      this.document.addEventListener('contextmenu', (e) => {
        // Shift + Prawy klik zachowuje standardowe menu przeglądarki
        if (e.shiftKey) {
          this.hideContextMenu();
          return;
        }

        const card = e.target.closest('.thumb-list__item, .video-thumb, .cam-thumb, .live-cam-thumb, .model-thumb, [data-video-id], [data-model-id], [data-cam-id], [data-role="video-thumb"], [data-role="cam-thumb"], article');
        if (!card) {
          this.hideContextMenu();
          return;
        }

        e.preventDefault();
        this.showContextMenu(card, e.clientX, e.clientY);
      });

      // Zamknięcie menu po kliknięciu poza obszarem
      this.document.addEventListener('click', (e) => {
        if (!menu.contains(e.target)) {
          this.hideContextMenu();
        }
      });

      if (this.window) {
        this.window.addEventListener('scroll', () => this.hideContextMenu(), { passive: true });
        this.window.addEventListener('resize', () => this.hideContextMenu(), { passive: true });
      }
    }

    showContextMenu(card, x, y) {
      if (!this.contextMenuElement) return;

      this.activeContextCard = card;
      const isWatched = this.isWatchedCard(card);
      const videoUrl = this.getVideoUrl(card);

      // Skonstruuj menu: "Otwórz w nowej karcie" ZAWSZE na pierwszym miejscu
      this.contextMenuElement.innerHTML = `
        <div class="xh-cm-item" id="xh-cm-open-tab" title="Otwiera wideo w nowej karcie przeglądarki">
          <span class="xh-cm-icon">🔗</span>
          <span><strong>Otwórz w nowej karcie</strong></span>
        </div>
        <div class="xh-cm-item" id="xh-cm-toggle-watched" title="Ukrywa lub przywraca widoczność tego filmu">
          <span class="xh-cm-icon">${isWatched ? '↩️' : '👁️'}</span>
          <span>${isWatched ? 'Cofnij oznaczenie (Pokaż)' : 'Oznacz jako obejrzane (Ukryj)'}</span>
        </div>
        ${videoUrl ? `
        <div class="xh-cm-divider"></div>
        <div class="xh-cm-item" id="xh-cm-copy-link" title="Kopiuje pełny adres URL filmu do schowka">
          <span class="xh-cm-icon">📋</span>
          <span>Kopiuj link do filmu</span>
        </div>
        ` : ''}
      `;

      // Inteligentne pozycjonowanie w granicach okna
      const menuWidth = 230;
      const menuHeight = 130;
      const winWidth = this.window ? this.window.innerWidth : 1200;
      const winHeight = this.window ? this.window.innerHeight : 800;

      let posX = x;
      let posY = y;
      if (posX + menuWidth > winWidth) posX = Math.max(10, winWidth - menuWidth - 15);
      if (posY + menuHeight > winHeight) posY = Math.max(10, winHeight - menuHeight - 15);

      this.contextMenuElement.style.left = `${posX}px`;
      this.contextMenuElement.style.top = `${posY}px`;
      this.contextMenuElement.classList.add('active');

      // Obsługa kliknięć
      const openTabOption = this.contextMenuElement.querySelector('#xh-cm-open-tab');
      if (openTabOption) {
        openTabOption.addEventListener('click', (e) => {
          e.stopPropagation();
          const targetUrl = this.getVideoUrl(this.activeContextCard) || videoUrl;
          if (targetUrl) {
            this.openInNewTab(targetUrl, false);
          }
          this.hideContextMenu();
        });
      }

      const toggleOption = this.contextMenuElement.querySelector('#xh-cm-toggle-watched');
      if (toggleOption) {
        toggleOption.addEventListener('click', (e) => {
          e.stopPropagation();
          this.toggleManualWatched(this.activeContextCard);
          this.hideContextMenu();
        });
      }

      const copyLinkOption = this.contextMenuElement.querySelector('#xh-cm-copy-link');
      if (copyLinkOption && videoUrl) {
        copyLinkOption.addEventListener('click', (e) => {
          e.stopPropagation();
          try {
            if (this.window && this.window.navigator && this.window.navigator.clipboard) {
              this.window.navigator.clipboard.writeText(videoUrl);
            }
          } catch (err) {}
          this.hideContextMenu();
        });
      }
    }

    hideContextMenu() {
      if (this.contextMenuElement) {
        this.contextMenuElement.classList.remove('active');
      }
      this.activeContextCard = null;
    }

    // --- Przewijanie na górę strony ---
    scrollToTop() {
      if (this.window && typeof this.window.scrollTo === 'function') {
        try {
          this.window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        } catch (e) {
          try {
            this.window.scrollTo(0, 0);
          } catch (err) {}
        }
      }

      if (this.document) {
        try {
          if (this.document.documentElement) {
            this.document.documentElement.scrollTop = 0;
          }
          if (this.document.body) {
            this.document.body.scrollTop = 0;
          }
        } catch (e) {}
      }
    }

    // --- Pływający interfejs UI ---
    renderWidget() {
      if (!this.document || this.document.getElementById('xh-hider-widget')) return;

      const widget = this.document.createElement('div');
      widget.id = 'xh-hider-widget';

      widget.innerHTML = `
        <div class="xh-widget-row">
          <div class="xh-pill-bar">
            <button type="button" class="xh-toggle-btn" id="xh-toggle-pill" title="Kliknij, aby włączyć/wyłączyć ukrywanie kart">
              <span class="xh-indicator-dot ${this.enabled ? '' : 'off'}" id="xh-pill-dot"></span>
              <span>Ukryte:</span>
              <span class="xh-badge-count" id="xh-pill-count">${this.stats.hiddenCount}</span>
            </button>
            <button type="button" class="xh-gear-btn" id="xh-open-settings" title="Opcje i aktualizacje">&#9881;</button>
          </div>
          <button type="button" class="xh-scroll-top-btn" id="xh-scroll-top-btn" title="Przewiń na górę strony" aria-label="Przewiń na górę strony">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 19V5"></path>
              <polyline points="5 12 12 5 19 12"></polyline>
            </svg>
          </button>
        </div>

        <div id="xh-settings-modal">
          <div class="xh-modal-title">
            <span>xHamster Content Hider</span>
            <span class="xh-close-modal" id="xh-close-settings">&times;</span>
          </div>

          <div class="xh-setting-row">
            <span class="xh-setting-label">Ukrywanie aktywne:</span>
            <label class="xh-switch">
              <input type="checkbox" id="xh-toggle-enabled" ${this.enabled ? 'checked' : ''} />
              <span class="xh-slider"></span>
            </label>
          </div>

          <div class="xh-section-divider"></div>

          <div class="xh-setting-row">
            <span class="xh-setting-label">Ukrywaj Watched (Obejrzane):</span>
            <label class="xh-switch">
              <input type="checkbox" id="xh-toggle-watched" ${this.hideWatched ? 'checked' : ''} />
              <span class="xh-slider"></span>
            </label>
          </div>

          <div class="xh-setting-row">
            <span class="xh-setting-label">Ukrywaj Online (Kamerki):</span>
            <label class="xh-switch">
              <input type="checkbox" id="xh-toggle-online" ${this.hideOnline ? 'checked' : ''} />
              <span class="xh-slider"></span>
            </label>
          </div>

          <div class="xh-setting-row">
            <span class="xh-setting-label">Ukrywaj Paid (Płatne):</span>
            <label class="xh-switch">
              <input type="checkbox" id="xh-toggle-paid" ${this.hidePaid ? 'checked' : ''} />
              <span class="xh-slider"></span>
            </label>
          </div>

          <div class="xh-section-divider"></div>

          <div class="xh-setting-row">
            <span class="xh-setting-label">Tryb wizualny:</span>
            <select class="xh-select" id="xh-mode-select">
              <option value="hide" ${this.mode === 'hide' ? 'selected' : ''}>Ukryj całkowicie</option>
              <option value="dim" ${this.mode === 'dim' ? 'selected' : ''}>Wyszarz (Dim)</option>
            </select>
          </div>

          <div class="xh-stats-box">
            <div><span>Obejrzane (Watched):</span> <span class="xh-stats-val" id="xh-stat-watched">${this.stats.watchedCount}</span></div>
            <div><span>Kamerki (Online):</span> <span class="xh-stats-val" id="xh-stat-online">${this.stats.onlineCount}</span></div>
            <div><span>Płatne (Paid):</span> <span class="xh-stats-val" id="xh-stat-paid">${this.stats.paidCount}</span></div>
            <div><span>Ukryte łącznie:</span> <span class="xh-stats-val" id="xh-stat-hidden">${this.stats.hiddenCount}</span></div>
            <div><span>Pozostałe widoczne:</span> <span class="xh-stats-val" id="xh-stat-unwatched">${this.stats.unwatchedCount}</span></div>
            <div><span>Wszystkie karty:</span> <span class="xh-stats-val" id="xh-stat-total">${this.stats.totalVideos}</span></div>
            <div><span>Ręcznie oznaczone:</span> <span class="xh-stats-val" id="xh-stat-manual">${this.manualWatched.size}</span></div>
          </div>

          <div class="xh-actions">
            <button type="button" class="xh-btn" id="xh-rescan-btn">Odśwież skan</button>
            <button type="button" class="xh-btn" id="xh-clear-manual-btn" title="Czyści pamięć ręcznie oznaczonych filmów">Reset ręcznych</button>
          </div>
          <div class="xh-actions">
            <a href="https://github.com/WilluxOne/xhamster-hide-watched" target="_blank" rel="noopener noreferrer" class="xh-btn xh-btn-primary" title="Sprawdź aktualizacje lub kod na GitHub">GitHub (v1.4.0)</a>
          </div>
        </div>
      `;

      (this.document.body || this.document.documentElement).appendChild(widget);
      this.widgetElement = widget;

      const pillBtn = widget.querySelector('#xh-toggle-pill');
      const gearBtn = widget.querySelector('#xh-open-settings');
      const scrollTopBtn = widget.querySelector('#xh-scroll-top-btn');
      const closeBtn = widget.querySelector('#xh-close-settings');
      const modal = widget.querySelector('#xh-settings-modal');
      const toggleCheckbox = widget.querySelector('#xh-toggle-enabled');
      const toggleWatched = widget.querySelector('#xh-toggle-watched');
      const toggleOnline = widget.querySelector('#xh-toggle-online');
      const togglePaid = widget.querySelector('#xh-toggle-paid');
      const modeSelect = widget.querySelector('#xh-mode-select');
      const rescanBtn = widget.querySelector('#xh-rescan-btn');
      const clearManualBtn = widget.querySelector('#xh-clear-manual-btn');

      if (pillBtn) {
        pillBtn.addEventListener('click', () => {
          this.setEnabled(!this.enabled);
        });
      }

      if (scrollTopBtn) {
        scrollTopBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.scrollToTop();
        });
      }

      if (gearBtn) {
        gearBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          modal.classList.toggle('active');
        });
      }

      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          modal.classList.remove('active');
        });
      }

      if (toggleCheckbox) {
        toggleCheckbox.addEventListener('change', (e) => {
          this.setEnabled(e.target.checked);
        });
      }

      if (toggleWatched) {
        toggleWatched.addEventListener('change', (e) => {
          this.setHideWatched(e.target.checked);
        });
      }

      if (toggleOnline) {
        toggleOnline.addEventListener('change', (e) => {
          this.setHideOnline(e.target.checked);
        });
      }

      if (togglePaid) {
        togglePaid.addEventListener('change', (e) => {
          this.setHidePaid(e.target.checked);
        });
      }

      if (modeSelect) {
        modeSelect.addEventListener('change', (e) => {
          this.setMode(e.target.value);
        });
      }

      if (rescanBtn) {
        rescanBtn.addEventListener('click', () => {
          this.scan();
        });
      }

      if (clearManualBtn) {
        clearManualBtn.addEventListener('click', () => {
          if (confirm('Czy na pewno chcesz wyczyścić historię ręcznie oznaczonych pozycji?')) {
            this.manualWatched.clear();
            this.saveManualWatched();
            this.scan();
          }
        });
      }
    }

    updateWidgetUI() {
      if (!this.document) return;

      const dot = this.document.getElementById('xh-pill-dot');
      const count = this.document.getElementById('xh-pill-count');
      const toggle = this.document.getElementById('xh-toggle-enabled');
      const toggleWatched = this.document.getElementById('xh-toggle-watched');
      const toggleOnline = this.document.getElementById('xh-toggle-online');
      const togglePaid = this.document.getElementById('xh-toggle-paid');
      const modeSelect = this.document.getElementById('xh-mode-select');

      const statWatched = this.document.getElementById('xh-stat-watched');
      const statOnline = this.document.getElementById('xh-stat-online');
      const statPaid = this.document.getElementById('xh-stat-paid');
      const statHidden = this.document.getElementById('xh-stat-hidden');
      const statUnwatched = this.document.getElementById('xh-stat-unwatched');
      const statTotal = this.document.getElementById('xh-stat-total');
      const statManual = this.document.getElementById('xh-stat-manual');

      if (dot) {
        if (this.enabled) dot.classList.remove('off');
        else dot.classList.add('off');
      }

      if (count) {
        count.textContent = String(this.stats.hiddenCount);
      }

      if (toggle) toggle.checked = this.enabled;
      if (toggleWatched) toggleWatched.checked = this.hideWatched;
      if (toggleOnline) toggleOnline.checked = this.hideOnline;
      if (togglePaid) togglePaid.checked = this.hidePaid;

      if (modeSelect) {
        modeSelect.value = this.mode;
      }

      if (statWatched) statWatched.textContent = String(this.stats.watchedCount);
      if (statOnline) statOnline.textContent = String(this.stats.onlineCount);
      if (statPaid) statPaid.textContent = String(this.stats.paidCount);
      if (statHidden) statHidden.textContent = String(this.stats.hiddenCount);
      if (statUnwatched) statUnwatched.textContent = String(this.stats.unwatchedCount);
      if (statTotal) statTotal.textContent = String(this.stats.totalVideos);
      if (statManual) statManual.textContent = String(this.manualWatched.size);
    }

    registerTampermonkeyMenu() {
      if (typeof GM_registerMenuCommand === 'function') {
        try {
          GM_registerMenuCommand('👁️ Przełącz ukrywanie (Włącz / Wyłącz)', () => {
            this.setEnabled(!this.enabled);
          });
          GM_registerMenuCommand('🔴 Przełącz filtr: Watched (Obejrzane)', () => {
            this.setHideWatched(!this.hideWatched);
          });
          GM_registerMenuCommand('🟣 Przełącz filtr: Online (Kamerki)', () => {
            this.setHideOnline(!this.hideOnline);
          });
          GM_registerMenuCommand('🟡 Przełącz filtr: Paid (Płatne)', () => {
            this.setHidePaid(!this.hidePaid);
          });
          GM_registerMenuCommand('🔄 Skanuj stronę ponownie', () => {
            this.scan();
          });
          GM_registerMenuCommand('⚙️ Przełącz tryb (Ukryj / Wyszarz)', () => {
            this.setMode(this.mode === 'hide' ? 'dim' : 'hide');
          });
          GM_registerMenuCommand('🌐 GitHub - Sprawdź aktualizacje', () => {
            if (this.window) {
              this.window.open('https://github.com/WilluxOne/xhamster-hide-watched', '_blank');
            }
          });
        } catch (e) {}
      }
    }

    destroy() {
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      if (this.scanDebounceTimer) {
        clearTimeout(this.scanDebounceTimer);
        this.scanDebounceTimer = null;
      }
      if (this.widgetElement && this.widgetElement.parentNode) {
        this.widgetElement.parentNode.removeChild(this.widgetElement);
        this.widgetElement = null;
      }
      if (this.contextMenuElement && this.contextMenuElement.parentNode) {
        this.contextMenuElement.parentNode.removeChild(this.contextMenuElement);
        this.contextMenuElement = null;
      }
    }
  }

  let instance = null;
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    instance = new XHamsterWatchedHider();
  }

  return {
    XHamsterWatchedHider,
    getInstance: () => instance
  };
});
