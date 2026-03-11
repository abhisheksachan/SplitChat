/**
 * scroll-lock.js – runs in the MAIN world (declared in manifest.json).
 *
 * This file patches Element.prototype directly inside ChatGPT's JS context.
 * Content scripts run in an isolated world and cannot patch ChatGPT's code.
 * By declaring this file with "world": "MAIN" in manifest.json, Chrome
 * injects it as a real page script — no CSP issues.
 *
 * Lock state is communicated via a DOM attribute on the thread element:
 *   data-csv-locked="true"  → block all programmatic scrolls
 *   (attribute absent)      → allow scrolls normally
 */
(function () {
  'use strict';

  function threadIsLocked(el) {
    let cur = el;
    while (cur) {
      if (cur.dataset &&
          cur.dataset.csvRole === 'thread' &&
          cur.dataset.csvLocked === 'true') {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  /* 1. scrollIntoView — ChatGPT's primary auto-scroll mechanism */
  const _siv = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (arg) {
    if (threadIsLocked(this)) return;
    return _siv.call(this, arg);
  };

  /* 2. scrollTop setter — catches direct `el.scrollTop = x` assignments */
  const _desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
  if (_desc && _desc.set) {
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get: _desc.get,
      set(val) {
        if (this.dataset &&
            this.dataset.csvRole === 'thread' &&
            this.dataset.csvLocked === 'true') {
          return; // silently dropped
        }
        _desc.set.call(this, val);
      },
    });
  }

  /* 3. scrollTo / scrollBy on Element.prototype */
  const _sto = Element.prototype.scrollTo;
  const _sby = Element.prototype.scrollBy;

  Element.prototype.scrollTo = function (...args) {
    if (threadIsLocked(this)) return;
    return _sto.apply(this, args);
  };

  Element.prototype.scrollBy = function (...args) {
    if (threadIsLocked(this)) return;
    return _sby.apply(this, args);
  };

})();
