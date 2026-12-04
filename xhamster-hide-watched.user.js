// ==UserScript==
// @name         xHamster - Hide Watched, Online & Paid Videos
// @namespace    https://github.com/WilluxOne/xhamster-hide-watched
// @version      1.6.0
// @description  Automatycznie ukrywa obejrzane filmy ('Watched'), kamerki ('Online'), płatne treści ('Paid') oraz krótkie filmy (domyślnie < 2,5 min) na xhamster.com, otwiera propozycje wideo i linki PPM w nowej karcie w tle bez przechodzenia do niej, zawiera pływający panel ustawień i aktualizacje z GitHuba.
// @author       WilluxOne
// @match        *://*.xhamster.com/*
// @match        *://xhamster.com/*
// @match        *://*.xhamster.desi/*
// @match        *://*.xhwide.com/*
// @icon         https://xhamster.com/favicon.ico
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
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

  const CARD_SELECTORS = [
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

  const TOP_CARD_SELECTOR = [
    '.thumb-list__item',
    '.video-thumb',
    '.cam-thumb',
    '.live-cam-thumb',
    '.model-thumb',
    '[data-video-id]',
    '[data-model-id]',
    '[data-cam-id]',
    '.thumb-item'
  ].join(', ');

  const BADGE_TEXT_SELECTOR = [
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

  const INFO_EXCLUDE_SELECTOR = '.video-thumb__info, .video-thumb__title, .cam-thumb__info, .cam-thumb__title';
  const INTERACTIVE_EXCLUDE_SELECTOR = [
    'button',
    'input',
    'select',
    'textarea',
    '[role="button"]',
    '[data-role*="action"]',
    '[data-role*="favorite"]',
    '[data-role*="playlist"]',
    '[data-role*="watch-later"]',
    '[data-role*="info"]',
    '.video-thumb__actions',
    '.thumb-image-container__action'
  ].join(', ');

  const NON_VIDEO_LINK_RE = /\/(?:channels|creators|users|pornstars|categories|tags|search)(?:\/|\?|$)/i;
  const VIDEO_OR_CAM_LINK_RE = /\/(?:videos|cams)\//i;

  const DEFAULT_MIN_DURATION_MINUTES = 2.5;
  const MAX_DURATION_MINUTES = 600;
  const DURATION_SELECTORS = [
    '[data-role="video-duration"]',
    '.thumb-image-container__duration',
    '[class*="thumb-image-container__duration"]',
    '.video-thumb__duration',
    '.duration',
    '[class*="__duration"]'
  ].join(', ');
  const DURATION_TIME_RE = /(?:(\d{1,2}):)?(\d{1,3}):(\d{2})/;

  // --- Storage Helper (Tampermonkey GM storage with window-scoped localStorage fallback) ---
  const Storage = {
    _resolveLocalStorage(targetWindow) {
      try {
        if (targetWindow && targetWindow.localStorage) {
          return targetWindow.localStorage;
        }
      } catch (e) {}
      try {
        if (typeof localStorage !== 'undefined') {
          return localStorage;
        }
      } catch (e) {}
      return null;
    },
    get(key, defaultValue, targetWindow = null) {
      try {
        if (typeof GM_getValue === 'function') {
          return GM_getValue(key, defaultValue);
        }
      } catch (e) {}
      try {
        const ls = this._resolveLocalStorage(targetWindow);
        if (ls) {
          const val = ls.getItem(`xh_hider_${key}`);
          return val !== null ? JSON.parse(val) : defaultValue;
        }
      } catch (e) {}
      return defaultValue;
    },
    set(key, value, targetWindow = null) {
      try {
        if (typeof GM_setValue === 'function') {
          GM_setValue(key, value);
          return;
        }
      } catch (e) {}
      try {
        const ls = this._resolveLocalStorage(targetWindow);
        if (ls) {
          ls.setItem(`xh_hider_${key}`, JSON.stringify(value));
        }
      } catch (e) {}
    },
    getArray(key, targetWindow = null) {
      const val = this.get(key, [], targetWindow);
      return Array.isArray(val) ? val : [];
    }
  };

  class XHamsterWatchedHider {
    constructor(options = {}) {
      this.window = options.window || (typeof window !== 'undefined' ? window : null);
      this.document = options.document || (this.window ? this.window.document : null);
      this.autoStart = options.autoStart !== false;

      this.enabled = Boolean(Storage.get('enabled', true, this.window));
      this.mode = Storage.get('mode', 'hide', this.window) === 'dim' ? 'dim' : 'hide';
      this.hideWatched = Boolean(Storage.get('hide_watched', true, this.window));
      this.hideOnline = Boolean(Storage.get('hide_online', true, this.window));
      this.hidePaid = Boolean(Storage.get('hide_paid', true, this.window));
      this.hideShortVideos = Boolean(Storage.get('hide_short', true, this.window));
      const storedMinutes = Storage.get('min_duration_min', DEFAULT_MIN_DURATION_MINUTES, this.window);
      const parsedMinutes = this.parseMinutesInput(storedMinutes);
      this.minDurationMinutes = parsedMinutes !== null ? parsedMinutes : DEFAULT_MIN_DURATION_MINUTES;
      this.openCardsInBackground = Boolean(Storage.get('open_cards_bg', true, this.window));
      this.openContextInBackground = Boolean(Storage.get('open_context_bg', true, this.window));
      this.manualWatched = new Set(Storage.getArray('manual_watched', this.window));
      this.manualUnwatched = new Set(Storage.getArray('manual_unwatched', this.window));

      this.stats = {
        totalVideos: 0,
        watchedCount: 0,
        onlineCount: 0,
        paidCount: 0,
        shortCount: 0,
        hiddenCount: 0,
        visibleCount: 0,
        unwatchedCount: 0
      };

      this.observer = null;
      this.scanDebounceTimer = null;
      this.urlChangeTimer = null;
      this.widgetElement = null;
      this.contextMenuElement = null;
      this.activeContextCard = null;
      this._cleanupFns = [];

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
      this.initCardClickHandler();
      this.renderWidget();
      this.initContextMenu();
      this.registerTampermonkeyMenu();
    }

    saveManualLists() {
      Storage.set('manual_watched', Array.from(this.manualWatched), this.window);
      Storage.set('manual_unwatched', Array.from(this.manualUnwatched), this.window);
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
        return this.normalizeUrl(card.getAttribute('href') || card.href);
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

      // 3. Fallback: konstrukcja URL z atrybutów ID
      const origin = (this.window && this.window.location && this.window.location.origin) ? this.window.location.origin : 'https://xhamster.com';
      const videoId = card.getAttribute('data-video-id');
      if (videoId) {
        return `${origin}/videos/${videoId}`;
      }
      const camId = card.getAttribute('data-model-id') || card.getAttribute('data-cam-id');
      if (camId) {
        return `${origin}/cams/${camId}`;
      }

      return '';
    }

    normalizeUrl(rawHref) {
      if (!rawHref) return '';
      const trimmed = String(rawHref).trim();
      if (!trimmed || trimmed.startsWith('#') || /^javascript:/i.test(trimmed)) {
        return '';
      }
      if (/^https?:\/\//i.test(trimmed)) {
        return trimmed;
      }
      const origin = (this.window && this.window.location && this.window.location.origin) ? this.window.location.origin : 'https://xhamster.com';
      if (trimmed.startsWith('//')) {
        const proto = (this.window && this.window.location && this.window.location.protocol) ? this.window.location.protocol : 'https:';
        return `${proto}${trimmed}`;
      }
      if (trimmed.startsWith('/')) {
        return origin + trimmed;
      }
      return `${origin}/${trimmed}`;
    }

    openInNewTab(url, inBackground = false) {
      if (!url || !/^https?:\/\//i.test(url)) return;

      // 1. Priorytet: GM_openInTab z Tampermonkey (pewne otwieranie w tle lub na pierwszym planie bez blokad popup)
      try {
        if (typeof GM_openInTab === 'function') {
          GM_openInTab(url, { active: !inBackground, insert: true, setParent: true });
          return;
        }
      } catch (e) {}

      // 2. Standardowy window.open z bezpiecznym wywołaniem blur/focus
      if (this.window && typeof this.window.open === 'function') {
        try {
          const win = this.window.open(url, '_blank', 'noopener,noreferrer');
          if (win) {
            if (inBackground) {
              if (typeof win.blur === 'function') win.blur();
              if (typeof this.window.focus === 'function') this.window.focus();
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
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide [data-xh-watched="true"]:not([data-xh-unwatched="true"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide .thumb-list__item:not([data-xh-unwatched="true"]):has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide .thumb-list__item:not([data-xh-unwatched="true"]):has(.thumb-image-container__watched),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide .video-thumb:not([data-xh-unwatched="true"]):has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide .video-thumb:not([data-xh-unwatched="true"]):has(.thumb-image-container__watched),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide [data-video-id]:not([data-xh-unwatched="true"]):has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-hide [data-video-id]:not([data-xh-unwatched="true"]):has(.thumb-image-container__watched),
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
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-hide .thumb-list__item:has(a[href*="faphouse.com"]),
        body.xh-hide-watched-active.xh-filter-short.xh-mode-hide [data-xh-short="true"] {
          display: none !important;
        }

        /* --- Tryb półprzezroczysty (Dim) z pełnym parytetem selektorów --- */
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim [data-xh-watched="true"]:not([data-xh-unwatched="true"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim .thumb-list__item:not([data-xh-unwatched="true"]):has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim .thumb-list__item:not([data-xh-unwatched="true"]):has(.thumb-image-container__watched),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim .video-thumb:not([data-xh-unwatched="true"]):has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim .video-thumb:not([data-xh-unwatched="true"]):has(.thumb-image-container__watched),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim [data-video-id]:not([data-xh-unwatched="true"]):has([data-role="video-watched"]),
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim [data-video-id]:not([data-xh-unwatched="true"]):has(.thumb-image-container__watched),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim [data-xh-online="true"],
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim .thumb-list__item:has([data-role="cam-online"]),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim .thumb-list__item:has(.thumb-image-container__online),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim .cam-thumb:has([data-role="cam-online"]),
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim .cam-thumb:has(.thumb-image-container__online),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim [data-xh-paid="true"],
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim .thumb-list__item:has([data-role="video-paid"]),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim .thumb-list__item:has(.thumb-image-container__paid),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim .video-thumb:has([data-role="video-paid"]),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim .video-thumb:has(.thumb-image-container__paid),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim [data-video-id]:has([data-role="video-paid"]),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim [data-video-id]:has(.thumb-image-container__paid),
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim .thumb-list__item:has(a[href*="faphouse.com"]),
        body.xh-hide-watched-active.xh-filter-short.xh-mode-dim [data-xh-short="true"] {
          opacity: 0.18 !important;
          filter: grayscale(100%) !important;
          transform: scale(0.97) !important;
          transition: opacity 0.2s ease, filter 0.2s ease !important;
        }
        body.xh-hide-watched-active.xh-filter-watched.xh-mode-dim [data-xh-watched="true"]:not([data-xh-unwatched="true"]):hover,
        body.xh-hide-watched-active.xh-filter-online.xh-mode-dim [data-xh-online="true"]:hover,
        body.xh-hide-watched-active.xh-filter-paid.xh-mode-dim [data-xh-paid="true"]:hover,
        body.xh-hide-watched-active.xh-filter-short.xh-mode-dim [data-xh-short="true"]:hover {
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
          width: 310px;
          max-height: 80vh;
          overflow-y: auto;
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
          gap: 8px;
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
          flex-shrink: 0;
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
        }
        .xh-select:focus-visible {
          outline: 2px solid #007aff;
          outline-offset: 2px;
        }
        .xh-duration-input-wrap {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
        .xh-number-input {
          width: 58px;
          background: #252525;
          color: #fff;
          border: 1px solid #444;
          border-radius: 6px;
          padding: 4px 6px;
          font-size: 12px;
          text-align: right;
        }
        .xh-number-input:focus-visible {
          outline: 2px solid #007aff;
          outline-offset: 2px;
        }
        .xh-number-input[aria-invalid="true"] {
          border-color: #ff3b30;
        }
        .xh-duration-unit {
          color: #bbb;
          font-size: 11px;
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
          min-width: 230px;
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
      body.classList.toggle('xh-filter-short', !!this.hideShortVideos);

      body.classList.remove('xh-mode-hide', 'xh-mode-dim');
      body.classList.add(`xh-mode-${this.mode}`);
    }

    setEnabled(value) {
      this.enabled = !!value;
      Storage.set('enabled', this.enabled, this.window);
      this.applyClasses();
      this.updateWidgetUI();
    }

    setHideWatched(value) {
      this.hideWatched = !!value;
      Storage.set('hide_watched', this.hideWatched, this.window);
      this.applyClasses();
      this.scan();
    }

    setHideOnline(value) {
      this.hideOnline = !!value;
      Storage.set('hide_online', this.hideOnline, this.window);
      this.applyClasses();
      this.scan();
    }

    setHidePaid(value) {
      this.hidePaid = !!value;
      Storage.set('hide_paid', this.hidePaid, this.window);
      this.applyClasses();
      this.scan();
    }

    setHideShortVideos(value) {
      this.hideShortVideos = !!value;
      Storage.set('hide_short', this.hideShortVideos, this.window);
      this.applyClasses();
      this.scan();
    }

    setMinDurationMinutes(value) {
      const parsed = this.parseMinutesInput(value);
      if (parsed === null) {
        this.updateWidgetUI();
        return false;
      }
      this.minDurationMinutes = parsed;
      Storage.set('min_duration_min', this.minDurationMinutes, this.window);
      this.scan();
      return true;
    }

    setOpenCardsInBackground(value) {
      this.openCardsInBackground = !!value;
      Storage.set('open_cards_bg', this.openCardsInBackground, this.window);
      this.updateWidgetUI();
    }

    setOpenContextInBackground(value) {
      this.openContextInBackground = !!value;
      Storage.set('open_context_bg', this.openContextInBackground, this.window);
      this.updateWidgetUI();
    }

    setMode(newMode) {
      this.mode = newMode === 'dim' ? 'dim' : 'hide';
      Storage.set('mode', this.mode, this.window);
      this.applyClasses();
      this.updateWidgetUI();
    }

    _syncCardAttribute(card, attrName, className, active) {
      const hasAttr = card.hasAttribute(attrName);
      const hasClass = card.classList.contains(className);
      if (active) {
        if (!hasAttr) card.setAttribute(attrName, 'true');
        if (!hasClass) card.classList.add(className);
      } else {
        if (hasAttr) card.removeAttribute(attrName);
        if (hasClass) card.classList.remove(className);
      }
    }

    // --- DOM Scanner: Jednoprzebiegowa identyfikacja kart Watched, Online i Paid ---
    scan() {
      if (!this.document) return this.stats;

      const allCards = this.document.querySelectorAll(CARD_SELECTORS);
      const uniqueCards = new Set();
      for (let i = 0; i < allCards.length; i++) {
        const el = allCards[i];
        const topCard = el.closest(TOP_CARD_SELECTOR) || el;
        uniqueCards.add(topCard);
      }

      let watched = 0;
      let online = 0;
      let paid = 0;
      let shortVideos = 0;
      let hidden = 0;
      let total = 0;

      uniqueCards.forEach(card => {
        total++;
        const { isWatched, isOnline, isPaid, isShort, isExplicitlyUnwatched } = this.classifyCard(card);

        this._syncCardAttribute(card, 'data-xh-watched', 'xh-watched-item', isWatched);
        this._syncCardAttribute(card, 'data-xh-online', 'xh-online-item', isOnline);
        this._syncCardAttribute(card, 'data-xh-paid', 'xh-paid-item', isPaid);
        this._syncCardAttribute(card, 'data-xh-short', 'xh-short-item', isShort);

        if (isExplicitlyUnwatched) {
          if (!card.hasAttribute('data-xh-unwatched')) card.setAttribute('data-xh-unwatched', 'true');
        } else if (card.hasAttribute('data-xh-unwatched')) {
          card.removeAttribute('data-xh-unwatched');
        }

        if (isWatched) watched++;
        if (isOnline) online++;
        if (isPaid) paid++;
        if (isShort) shortVideos++;

        if (
          (this.hideWatched && isWatched) ||
          (this.hideOnline && isOnline) ||
          (this.hidePaid && isPaid) ||
          (this.hideShortVideos && isShort)
        ) {
          hidden++;
        }
      });

      this.stats.totalVideos = total;
      this.stats.watchedCount = watched;
      this.stats.onlineCount = online;
      this.stats.paidCount = paid;
      this.stats.shortCount = shortVideos;
      this.stats.hiddenCount = hidden;
      this.stats.visibleCount = Math.max(0, total - hidden);
      this.stats.unwatchedCount = Math.max(0, total - watched);

      this.updateWidgetUI();
      return this.stats;
    }

    parseMinutesInput(rawValue) {
      if (rawValue === null || rawValue === undefined || rawValue === '') return null;
      const normalized = String(rawValue).trim().replace(',', '.');
      if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
      const num = Number(normalized);
      if (!Number.isFinite(num) || num < 0 || num > MAX_DURATION_MINUTES) return null;
      return Math.round(num * 100) / 100;
    }

    parseDurationText(rawText) {
      if (!rawText) return null;
      const match = String(rawText).match(DURATION_TIME_RE);
      if (!match) return null;
      const hours = match[1] ? Number(match[1]) : 0;
      const minutes = Number(match[2]);
      const seconds = Number(match[3]);
      if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds >= 60) {
        return null;
      }
      return hours * 3600 + minutes * 60 + seconds;
    }

    getCardDurationSeconds(card) {
      if (!card) return null;
      const durationNodes = card.querySelectorAll(DURATION_SELECTORS);
      for (let i = 0; i < durationNodes.length; i++) {
        const el = durationNodes[i];
        if (el.closest(INFO_EXCLUDE_SELECTOR)) continue;
        const parsed = this.parseDurationText(this.getBadgeText(el));
        if (parsed !== null) {
          return parsed;
        }
      }

      const rawAttr = card.getAttribute('data-duration');
      if (rawAttr !== null && rawAttr !== '') {
        const sec = Number(rawAttr);
        if (Number.isFinite(sec) && sec >= 0) {
          return Math.floor(sec);
        }
      }
      return null;
    }

    isShortVideoCard(card) {
      if (!card) return false;
      const thresholdSeconds = this.minDurationMinutes * 60;
      if (thresholdSeconds <= 0) return false;
      const durationSec = this.getCardDurationSeconds(card);
      return durationSec !== null && durationSec < thresholdSeconds;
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

    getCardBadgeTexts(card) {
      if (!card) return new Set();
      const texts = new Set();
      const badges = card.querySelectorAll(BADGE_TEXT_SELECTOR);
      for (let i = 0; i < badges.length; i++) {
        const el = badges[i];
        if (el.closest(INFO_EXCLUDE_SELECTOR)) {
          continue;
        }
        const txt = this.getBadgeText(el);
        if (txt) texts.add(txt);
      }
      return texts;
    }

    hasBadgeWithText(card, acceptedTexts) {
      if (!card) return false;
      const texts = this.getCardBadgeTexts(card);
      for (let i = 0; i < acceptedTexts.length; i++) {
        if (texts.has(acceptedTexts[i])) return true;
      }
      return false;
    }

    _matchesWatchedDom(card) {
      return Boolean(
        card.querySelector('[data-role="video-watched"], .thumb-image-container__watched, [class*="thumb-image-container__watched"], [class*="video-watched"], .video-thumb__watched')
      );
    }

    _matchesOnlineDom(card) {
      return Boolean(
        card.getAttribute('data-is-online') === 'true' ||
        card.querySelector('[data-role="cam-online"], [data-role="online-badge"], [data-role="live-badge"], [data-role="model-online"], [data-is-online="true"], .thumb-image-container__online, [class*="thumb-image-container__online"], .cam-thumb__online, .online-badge, .badge-online, .badge--online, [class*="__online"]')
      );
    }

    _matchesPaidDom(card) {
      return Boolean(
        card.getAttribute('data-is-paid') === 'true' ||
        card.matches('.video-thumb--type-faphouse, .video-thumb--paid, [data-role="faphouse-thumb"]') ||
        card.querySelector('[data-role="video-paid"], [data-role="paid"], [data-role="paid-badge"], [data-role="faphouse"], [data-is-paid="true"], .thumb-image-container__paid, [class*="thumb-image-container__paid"], .video-thumb__paid, .paid-badge, .badge-paid, .badge--paid, [class*="__paid"], [class*="faphouse"], a[href*="faphouse.com"], a[href*="//faphouse."]')
      );
    }

    classifyCard(card) {
      if (!card) {
        return { isWatched: false, isOnline: false, isPaid: false, isShort: false, isExplicitlyUnwatched: false };
      }

      const id = this.getVideoIdentifier(card);
      const isExplicitlyUnwatched = Boolean(id && this.manualUnwatched.has(id));

      let isWatched = false;
      if (!isExplicitlyUnwatched) {
        isWatched = Boolean((id && this.manualWatched.has(id)) || this._matchesWatchedDom(card));
      }

      let isOnline = this._matchesOnlineDom(card);
      let isPaid = this._matchesPaidDom(card);

      // Pojedyncze skanowanie tekstów badge'ów tylko wtedy, gdy co najmniej jedna kategoria jeszcze nie dopasowana
      if ((!isWatched && !isExplicitlyUnwatched) || !isOnline || !isPaid) {
        const badgeTexts = this.getCardBadgeTexts(card);
        if (!isWatched && !isExplicitlyUnwatched && (badgeTexts.has('watched') || badgeTexts.has('obejrzane'))) {
          isWatched = true;
        }
        if (!isOnline && badgeTexts.has('online')) {
          isOnline = true;
        }
        if (!isPaid && (badgeTexts.has('paid') || badgeTexts.has('płatne') || badgeTexts.has('płatny'))) {
          isPaid = true;
        }
      }

      const isShort = this.isShortVideoCard(card);
      return { isWatched, isOnline, isPaid, isShort, isExplicitlyUnwatched };
    }

    isWatchedCard(card) {
      if (!card) return false;
      const id = this.getVideoIdentifier(card);
      if (id && this.manualUnwatched.has(id)) return false;
      if (id && this.manualWatched.has(id)) return true;
      if (this._matchesWatchedDom(card)) return true;
      return this.hasBadgeWithText(card, ['watched', 'obejrzane']);
    }

    isOnlineCard(card) {
      if (!card) return false;
      if (this._matchesOnlineDom(card)) return true;
      return this.hasBadgeWithText(card, ['online']);
    }

    isPaidCard(card) {
      if (!card) return false;
      if (this._matchesPaidDom(card)) return true;
      return this.hasBadgeWithText(card, ['paid', 'płatne', 'płatny']);
    }

    markAsWatched(card) {
      if (!card) return;
      const id = this.getVideoIdentifier(card);
      if (id) {
        this.manualUnwatched.delete(id);
        this.manualWatched.add(id);
        this.saveManualLists();
      }

      card.removeAttribute('data-xh-unwatched');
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
      }

      card.removeAttribute('data-xh-watched');
      card.removeAttribute('data-xh-manual-watched');
      card.classList.remove('xh-watched-item');

      const manualBadge = card.querySelector('.xh-manual-badge');
      if (manualBadge) {
        manualBadge.remove();
      }

      // Jeśli na karcie pozostał natywny znacznik serwisu, zapamiętujemy wykluczenie
      if (id && (this._matchesWatchedDom(card) || this.hasBadgeWithText(card, ['watched', 'obejrzane']))) {
        this.manualUnwatched.add(id);
        card.setAttribute('data-xh-unwatched', 'true');
      } else if (id) {
        this.manualUnwatched.delete(id);
        card.removeAttribute('data-xh-unwatched');
      }

      if (id) {
        this.saveManualLists();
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
        let hasRelevantAdditions = false;
        for (let i = 0; i < mutations.length; i++) {
          const added = mutations[i].addedNodes;
          if (!added || added.length === 0) continue;

          const target = mutations[i].target;
          if (target && (target.id === 'xh-hider-widget' || target.id === 'xh-context-menu' || (target.closest && target.closest('#xh-hider-widget, #xh-context-menu')))) {
            continue;
          }

          for (let j = 0; j < added.length; j++) {
            const node = added[j];
            if (node.nodeType === 1 && node.id !== 'xh-hider-widget' && node.id !== 'xh-context-menu' && !node.classList.contains('xh-manual-badge')) {
              hasRelevantAdditions = true;
              break;
            }
          }
          if (hasRelevantAdditions) break;
        }

        if (hasRelevantAdditions) {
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
        this.scanDebounceTimer = null;
        this.scan();
      }, 100);
    }

    // --- Obsługa przejść SPA (pushState, replaceState, popstate, hashchange) ---
    initHistoryHooks() {
      if (!this.window) return;

      const triggerUrlChange = () => {
        if (this.urlChangeTimer) clearTimeout(this.urlChangeTimer);
        this.urlChangeTimer = setTimeout(() => {
          this.urlChangeTimer = null;
          this.scan();
        }, 300);
      };

      this.window.addEventListener('popstate', triggerUrlChange);
      this.window.addEventListener('hashchange', triggerUrlChange);
      this._cleanupFns.push(() => {
        this.window.removeEventListener('popstate', triggerUrlChange);
        this.window.removeEventListener('hashchange', triggerUrlChange);
      });

      if (this.window.history) {
        const history = this.window.history;
        const origPush = history.pushState;
        const origReplace = history.replaceState;

        if (origPush) {
          history.pushState = function () {
            const res = origPush.apply(this, arguments);
            triggerUrlChange();
            return res;
          };
        }
        if (origReplace) {
          history.replaceState = function () {
            const res = origReplace.apply(this, arguments);
            triggerUrlChange();
            return res;
          };
        }

        this._cleanupFns.push(() => {
          if (origPush) history.pushState = origPush;
          if (origReplace) history.replaceState = origReplace;
        });
      }
    }

    // --- Opcja 1: Otwieranie klikniętej propozycji wideo w nowej karcie w tle ---
    initCardClickHandler() {
      if (!this.document) return;

      const onCardClick = (e) => {
        if (!this.openCardsInBackground) return;
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;

        const target = e.target;
        if (!target || typeof target.closest !== 'function') return;
        if (target.closest('#xh-hider-widget, #xh-context-menu')) return;
        if (target.closest(INTERACTIVE_EXCLUDE_SELECTOR)) return;

        const card = target.closest(CARD_SELECTORS);
        if (!card) return;

        const clickedLink = target.closest('a[href]');
        let targetUrl = '';
        if (clickedLink) {
          const rawHref = clickedLink.getAttribute('href') || clickedLink.href || '';
          if (NON_VIDEO_LINK_RE.test(rawHref) && !VIDEO_OR_CAM_LINK_RE.test(rawHref)) {
            return;
          }
          targetUrl = this.normalizeUrl(rawHref);
        } else {
          targetUrl = this.getVideoUrl(card);
        }

        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return;

        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') {
          e.stopImmediatePropagation();
        }
        this.openInNewTab(targetUrl, true);
      };

      this.document.addEventListener('click', onCardClick, true);
      this._cleanupFns.push(() => {
        this.document.removeEventListener('click', onCardClick, true);
      });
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

      const onContextMenu = (e) => {
        // Shift + Prawy klik zachowuje standardowe menu przeglądarki
        if (e.shiftKey) {
          this.hideContextMenu();
          return;
        }

        const target = e.target;
        if (!target || typeof target.closest !== 'function') {
          this.hideContextMenu();
          return;
        }

        const card = target.closest(CARD_SELECTORS);
        if (!card) {
          this.hideContextMenu();
          return;
        }

        e.preventDefault();
        this.showContextMenu(card, e.clientX, e.clientY);
      };

      const onDocumentClick = (e) => {
        if (!menu.contains(e.target)) {
          this.hideContextMenu();
        }
      };

      const onHide = () => this.hideContextMenu();

      this.document.addEventListener('contextmenu', onContextMenu);
      this.document.addEventListener('click', onDocumentClick);
      this._cleanupFns.push(() => {
        this.document.removeEventListener('contextmenu', onContextMenu);
        this.document.removeEventListener('click', onDocumentClick);
      });

      if (this.window) {
        this.window.addEventListener('scroll', onHide, { passive: true });
        this.window.addEventListener('resize', onHide, { passive: true });
        this._cleanupFns.push(() => {
          this.window.removeEventListener('scroll', onHide);
          this.window.removeEventListener('resize', onHide);
        });
      }
    }

    showContextMenu(card, x, y) {
      if (!this.contextMenuElement) return;

      this.activeContextCard = card;
      const isWatched = this.isWatchedCard(card);
      const videoUrl = this.getVideoUrl(card);
      const openLabel = this.openContextInBackground ? 'Otwórz w nowej karcie (w tle)' : 'Otwórz w nowej karcie';

      // Skonstruuj menu: "Otwórz w nowej karcie" ZAWSZE na pierwszym miejscu
      this.contextMenuElement.innerHTML = `
        <div class="xh-cm-item" id="xh-cm-open-tab" title="Otwiera wideo w nowej karcie przeglądarki">
          <span class="xh-cm-icon">🔗</span>
          <span><strong>${openLabel}</strong></span>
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
      const menuWidth = 240;
      const menuHeight = videoUrl ? 136 : 92;
      const winWidth = this.window ? this.window.innerWidth : 1200;
      const winHeight = this.window ? this.window.innerHeight : 800;

      let posX = x;
      let posY = y;
      if (posX + menuWidth > winWidth) posX = Math.max(10, winWidth - menuWidth - 15);
      if (posY + menuHeight > winHeight) posY = Math.max(10, winHeight - menuHeight - 15);

      this.contextMenuElement.style.left = `${posX}px`;
      this.contextMenuElement.style.top = `${posY}px`;
      this.contextMenuElement.classList.add('active');

      const openTabOption = this.contextMenuElement.querySelector('#xh-cm-open-tab');
      if (openTabOption) {
        openTabOption.addEventListener('click', (e) => {
          e.stopPropagation();
          const targetUrl = this.getVideoUrl(this.activeContextCard) || videoUrl;
          if (targetUrl) {
            this.openInNewTab(targetUrl, this.openContextInBackground);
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
            <label class="xh-setting-label" for="xh-toggle-paid">Ukrywaj Paid (Płatne):</label>
            <label class="xh-switch">
              <input type="checkbox" id="xh-toggle-paid" ${this.hidePaid ? 'checked' : ''} />
              <span class="xh-slider"></span>
            </label>
          </div>

          <div class="xh-setting-row">
            <label class="xh-setting-label" for="xh-toggle-short">Ukrywaj krótkie wideo:</label>
            <label class="xh-switch">
              <input type="checkbox" id="xh-toggle-short" ${this.hideShortVideos ? 'checked' : ''} />
              <span class="xh-slider"></span>
            </label>
          </div>

          <div class="xh-setting-row">
            <label class="xh-setting-label" for="xh-min-duration-input">Próg długości (krótsze niż):</label>
            <div class="xh-duration-input-wrap">
              <input type="text" inputmode="decimal" class="xh-number-input" id="xh-min-duration-input" value="${this.minDurationMinutes}" aria-label="Maksymalna długość ukrywanego filmu w minutach" aria-invalid="false" />
              <span class="xh-duration-unit">min</span>
            </div>
          </div>

          <div class="xh-section-divider"></div>

          <div class="xh-setting-row">
            <label class="xh-setting-label" for="xh-toggle-cards-bg">Klik w wideo otwiera w tle:</label>
            <label class="xh-switch">
              <input type="checkbox" id="xh-toggle-cards-bg" ${this.openCardsInBackground ? 'checked' : ''} />
              <span class="xh-slider"></span>
            </label>
          </div>

          <div class="xh-setting-row">
            <label class="xh-setting-label" for="xh-toggle-context-bg">PPM „Otwórz w nowej karcie” w tle:</label>
            <label class="xh-switch">
              <input type="checkbox" id="xh-toggle-context-bg" ${this.openContextInBackground ? 'checked' : ''} />
              <span class="xh-slider"></span>
            </label>
          </div>

          <div class="xh-section-divider"></div>

          <div class="xh-setting-row">
            <label class="xh-setting-label" for="xh-mode-select">Tryb wizualny:</label>
            <select class="xh-select" id="xh-mode-select">
              <option value="hide" ${this.mode === 'hide' ? 'selected' : ''}>Ukryj całkowicie</option>
              <option value="dim" ${this.mode === 'dim' ? 'selected' : ''}>Wyszarz (Dim)</option>
            </select>
          </div>

          <div class="xh-stats-box">
            <div><span>Obejrzane (Watched):</span> <span class="xh-stats-val" id="xh-stat-watched">${this.stats.watchedCount}</span></div>
            <div><span>Kamerki (Online):</span> <span class="xh-stats-val" id="xh-stat-online">${this.stats.onlineCount}</span></div>
            <div><span>Płatne (Paid):</span> <span class="xh-stats-val" id="xh-stat-paid">${this.stats.paidCount}</span></div>
            <div><span>Krótkie (&lt; <span id="xh-stat-min-dur">${this.minDurationMinutes}</span> min):</span> <span class="xh-stats-val" id="xh-stat-short">${this.stats.shortCount}</span></div>
            <div><span>Ukryte łącznie:</span> <span class="xh-stats-val" id="xh-stat-hidden">${this.stats.hiddenCount}</span></div>
            <div><span>Pozostałe widoczne:</span> <span class="xh-stats-val" id="xh-stat-unwatched">${this.stats.visibleCount}</span></div>
            <div><span>Wszystkie karty:</span> <span class="xh-stats-val" id="xh-stat-total">${this.stats.totalVideos}</span></div>
            <div><span>Ręcznie oznaczone:</span> <span class="xh-stats-val" id="xh-stat-manual">${this.manualWatched.size}</span></div>
          </div>

          <div class="xh-actions">
            <button type="button" class="xh-btn" id="xh-rescan-btn">Odśwież skan</button>
            <button type="button" class="xh-btn" id="xh-clear-manual-btn" title="Czyści pamięć ręcznie oznaczonych filmów">Reset ręcznych</button>
          </div>
          <div class="xh-actions">
            <a href="https://github.com/WilluxOne/xhamster-hide-watched" target="_blank" rel="noopener noreferrer" class="xh-btn xh-btn-primary" title="Sprawdź aktualizacje lub kod na GitHub">GitHub (v1.6.0)</a>
          </div>
        </div>
      `;

      (this.document.body || this.document.documentElement).appendChild(widget);
      this.widgetElement = widget;

      const bindChange = (selector, handler) => {
        const el = widget.querySelector(selector);
        if (el) {
          el.addEventListener('change', (e) => handler(e.target.checked, e));
        }
      };

      const pillBtn = widget.querySelector('#xh-toggle-pill');
      if (pillBtn) {
        pillBtn.addEventListener('click', () => this.setEnabled(!this.enabled));
      }

      const scrollTopBtn = widget.querySelector('#xh-scroll-top-btn');
      if (scrollTopBtn) {
        scrollTopBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.scrollToTop();
        });
      }

      const gearBtn = widget.querySelector('#xh-open-settings');
      const closeBtn = widget.querySelector('#xh-close-settings');
      const modal = widget.querySelector('#xh-settings-modal');

      if (gearBtn && modal) {
        gearBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          modal.classList.toggle('active');
        });
      }
      if (closeBtn && modal) {
        closeBtn.addEventListener('click', () => modal.classList.remove('active'));
      }

      bindChange('#xh-toggle-enabled', (checked) => this.setEnabled(checked));
      bindChange('#xh-toggle-watched', (checked) => this.setHideWatched(checked));
      bindChange('#xh-toggle-online', (checked) => this.setHideOnline(checked));
      bindChange('#xh-toggle-paid', (checked) => this.setHidePaid(checked));
      bindChange('#xh-toggle-short', (checked) => this.setHideShortVideos(checked));
      bindChange('#xh-toggle-cards-bg', (checked) => this.setOpenCardsInBackground(checked));
      bindChange('#xh-toggle-context-bg', (checked) => this.setOpenContextInBackground(checked));

      const minDurInput = widget.querySelector('#xh-min-duration-input');
      if (minDurInput) {
        minDurInput.addEventListener('change', (e) => {
          const ok = this.setMinDurationMinutes(e.target.value);
          e.target.setAttribute('aria-invalid', ok ? 'false' : 'true');
          if (!ok) {
            e.target.value = String(this.minDurationMinutes);
          }
        });
        minDurInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            minDurInput.dispatchEvent(new this.window.Event('change'));
          }
        });
      }

      const modeSelect = widget.querySelector('#xh-mode-select');
      if (modeSelect) {
        modeSelect.addEventListener('change', (e) => this.setMode(e.target.value));
      }

      const rescanBtn = widget.querySelector('#xh-rescan-btn');
      if (rescanBtn) {
        rescanBtn.addEventListener('click', () => this.scan());
      }

      const clearManualBtn = widget.querySelector('#xh-clear-manual-btn');
      if (clearManualBtn) {
        clearManualBtn.addEventListener('click', () => {
          const ask = (this.window && typeof this.window.confirm === 'function')
            ? this.window.confirm('Czy na pewno chcesz wyczyścić historię ręcznie oznaczonych pozycji?')
            : true;
          if (ask) {
            this.manualWatched.clear();
            this.manualUnwatched.clear();
            this.saveManualLists();
            this.scan();
          }
        });
      }
    }

    updateWidgetUI() {
      if (!this.document) return;

      const dot = this.document.getElementById('xh-pill-dot');
      const count = this.document.getElementById('xh-pill-count');
      if (dot) dot.classList.toggle('off', !this.enabled);
      if (count) count.textContent = String(this.stats.hiddenCount);

      const checkboxes = [
        ['xh-toggle-enabled', this.enabled],
        ['xh-toggle-watched', this.hideWatched],
        ['xh-toggle-online', this.hideOnline],
        ['xh-toggle-paid', this.hidePaid],
        ['xh-toggle-short', this.hideShortVideos],
        ['xh-toggle-cards-bg', this.openCardsInBackground],
        ['xh-toggle-context-bg', this.openContextInBackground]
      ];
      for (let i = 0; i < checkboxes.length; i++) {
        const el = this.document.getElementById(checkboxes[i][0]);
        if (el) el.checked = checkboxes[i][1];
      }

      const minDurInput = this.document.getElementById('xh-min-duration-input');
      if (minDurInput && this.document.activeElement !== minDurInput) {
        minDurInput.value = String(this.minDurationMinutes);
        minDurInput.setAttribute('aria-invalid', 'false');
      }

      const modeSelect = this.document.getElementById('xh-mode-select');
      if (modeSelect) modeSelect.value = this.mode;

      const statsMap = [
        ['xh-stat-watched', this.stats.watchedCount],
        ['xh-stat-online', this.stats.onlineCount],
        ['xh-stat-paid', this.stats.paidCount],
        ['xh-stat-short', this.stats.shortCount],
        ['xh-stat-min-dur', this.minDurationMinutes],
        ['xh-stat-hidden', this.stats.hiddenCount],
        ['xh-stat-unwatched', this.stats.visibleCount],
        ['xh-stat-total', this.stats.totalVideos],
        ['xh-stat-manual', this.manualWatched.size]
      ];
      for (let i = 0; i < statsMap.length; i++) {
        const el = this.document.getElementById(statsMap[i][0]);
        if (el) el.textContent = String(statsMap[i][1]);
      }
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
          GM_registerMenuCommand('⏱️ Przełącz filtr: Krótkie wideo', () => {
            this.setHideShortVideos(!this.hideShortVideos);
          });
          GM_registerMenuCommand(`⏱️ Ustaw próg długości (obecnie: ${this.minDurationMinutes} min)`, () => {
            if (this.window && typeof this.window.prompt === 'function') {
              const val = this.window.prompt('Ukrywaj filmy krótsze niż (w minutach, np. 2.5):', String(this.minDurationMinutes));
              if (val !== null) {
                this.setMinDurationMinutes(val);
              }
            }
          });
          GM_registerMenuCommand('🖱️ Przełącz: Klik w wideo otwiera w tle', () => {
            this.setOpenCardsInBackground(!this.openCardsInBackground);
          });
          GM_registerMenuCommand('🔗 Przełącz: PPM „Otwórz w nowej karcie” w tle', () => {
            this.setOpenContextInBackground(!this.openContextInBackground);
          });
          GM_registerMenuCommand('🔄 Skanuj stronę ponownie', () => {
            this.scan();
          });
          GM_registerMenuCommand('⚙️ Przełącz tryb (Ukryj / Wyszarz)', () => {
            this.setMode(this.mode === 'hide' ? 'dim' : 'hide');
          });
          GM_registerMenuCommand('🌐 GitHub - Sprawdź aktualizacje', () => {
            this.openInNewTab('https://github.com/WilluxOne/xhamster-hide-watched', false);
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
      if (this.urlChangeTimer) {
        clearTimeout(this.urlChangeTimer);
        this.urlChangeTimer = null;
      }
      for (let i = 0; i < this._cleanupFns.length; i++) {
        try {
          this._cleanupFns[i]();
        } catch (e) {}
      }
      this._cleanupFns = [];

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
