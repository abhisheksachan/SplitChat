/**
 * ChatGPT Split View – content script
 *
 * Strategy (CSS-first, React-safe):
 *   We never move or clone React-owned DOM nodes.
 *   Instead we walk up from known stable anchors
 *   (#prompt-textarea, <main>) to find the flex-col
 *   layout container, tag it with a data attribute,
 *   then let content.css do all the visual work.
 *
 * Layout when active:
 *   ┌─────────────────────┬──────────────────────┐
 *   │  CONVERSATION       │  INPUT PANEL         │
 *   │  (left, scrollable) │  (right, fixed)      │
 *   │                     │  ┌─ Last response ─┐ │
 *   │  msg 1              │  │  (reference)    │ │
 *   │  msg 2              │  └─────────────────┘ │
 *   │  ...                │   [textarea]         │
 *   │  msg N              │   [Send]             │
 *   └─────────────────────┴──────────────────────┘
 */

(function () {
  'use strict';

  /* ---------------------------------------------------------- */
  /*  Constants                                                  */
  /* ---------------------------------------------------------- */
  const DATA_ATTR       = 'data-csv-role';   // tagging attribute
  const CLASS_ACTIVE    = 'csv-active';       // applied to <html>
  const STORAGE_KEY     = 'csv_enabled';
  const BTN_ID          = 'csv-fab';          // floating toggle button
  const MIRROR_ID       = 'csv-response-mirror';
  const DEBOUNCE_MS     = 250;
  const MAX_RETRIES     = 20;
  const RETRY_INTERVAL  = 500;

  /* ---------------------------------------------------------- */
  /*  State                                                      */
  /* ---------------------------------------------------------- */
  let enabled   = false;
  let retries   = 0;
  let layoutSet = false;
  let mirrorMO  = null;   // MutationObserver for right-panel response mirror

  /* ---------------------------------------------------------- */
  /*  Storage helpers (chrome.storage with localStorage fallback)*/
  /* ---------------------------------------------------------- */
  function loadEnabled(cb) {
    try {
      chrome.storage.local.get([STORAGE_KEY], (res) => {
        cb(!!res[STORAGE_KEY]);
      });
    } catch (_) {
      cb(localStorage.getItem(STORAGE_KEY) === 'true');
    }
  }

  function saveEnabled(val) {
    try {
      chrome.storage.local.set({ [STORAGE_KEY]: val });
    } catch (_) {
      try { localStorage.setItem(STORAGE_KEY, String(val)); } catch (__) {}
    }
  }

  /* ---------------------------------------------------------- */
  /*  DOM discovery                                              */
  /* ---------------------------------------------------------- */

  /**
   * Returns the key layout nodes plus the ancestor chain between
   * document.body and the container (exclusive of body itself).
   *
   *   container  – the common parent of thread + composer
   *   thread     – the scrollable conversation area
   *   composer   – the input / composer area
   *   ancestors  – array of elements between body and container
   *
   * Strategy: walk UP from #prompt-textarea. At each level, check whether
   * the current candidate's parent has a tall sibling (the message thread).
   * This is agnostic of tagNames/classNames and survives ChatGPT DOM updates.
   */
  function discoverNodes() {
    const textarea = document.querySelector('#prompt-textarea');
    if (!textarea) return null;

    const STOP_TAGS  = new Set(['BODY', 'HTML']);
    const MIN_THREAD_HEIGHT = 150; // px
    const MAX_DEPTH  = 16;

    let composerCandidate = textarea.parentElement;

    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      if (!composerCandidate) break;
      const parent = composerCandidate.parentElement;
      if (!parent || STOP_TAGS.has(parent.tagName)) break;

      // Look for a sibling with significant rendered height → that's the thread
      for (const child of parent.children) {
        if (child === composerCandidate) continue;
        const rect = child.getBoundingClientRect();
        if (rect.height >= MIN_THREAD_HEIGHT && composerCandidate.contains(textarea)) {
          return {
            container : parent,
            thread    : child,
            composer  : composerCandidate,
            ancestors : collectAncestors(parent),
          };
        }
      }

      composerCandidate = parent;
    }

    // Last resort: walk up from the form
    const form = textarea.closest('form');
    if (form) {
      const formParent = form.parentElement;
      if (formParent && formParent.parentElement) {
        for (const sib of formParent.parentElement.children) {
          if (sib !== formParent && sib.getBoundingClientRect().height >= MIN_THREAD_HEIGHT) {
            const container = formParent.parentElement;
            return {
              container,
              thread   : sib,
              composer : formParent,
              ancestors: collectAncestors(container),
            };
          }
        }
      }
    }

    return null;
  }

  /**
   * Walk from el up to (but not including) body and return every
   * element in between — these need height:100% for the split to fill the screen.
   */
  function collectAncestors(el) {
    const list = [];
    let cur = el.parentElement;
    while (cur && cur !== document.body && cur.tagName !== 'HTML') {
      list.push(cur);
      cur = cur.parentElement;
    }
    return list;
  }

  /* ---------------------------------------------------------- */
  /*  Layout application                                         */
  /* ---------------------------------------------------------- */
  function tagNodes(nodes) {
    const { container, thread, composer, ancestors } = nodes;
    container.setAttribute(DATA_ATTR, 'container');
    thread.setAttribute(DATA_ATTR, 'thread');
    composer.setAttribute(DATA_ATTR, 'composer');
    ancestors.forEach(a => a.setAttribute(DATA_ATTR, 'ancestor'));
  }

  function untagNodes() {
    document.querySelectorAll(`[${DATA_ATTR}]`).forEach(el => {
      el.removeAttribute(DATA_ATTR);
    });
  }

  /* ---------------------------------------------------------- */
  /*  Scroll lock — attribute bridge to main-world scroll-lock.js */
  /* ---------------------------------------------------------- */
  /*
   *  scroll-lock.js runs in the MAIN world (via manifest.json world:"MAIN").
   *  It patches Element.prototype directly inside ChatGPT's JS context.
   *  This content script just manages the data-csv-locked attribute
   *  which scroll-lock.js reads to decide whether to allow a scroll.
   */
  function setupScrollLock(threadEl) {
    threadEl.addEventListener('scroll', () => {
      const atBottom =
        threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 80;
      if (atBottom) {
        delete threadEl.dataset.csvLocked;
      } else {
        threadEl.dataset.csvLocked = 'true';
      }
    }, { passive: true });
  }

  /* ---------------------------------------------------------- */
  /*  Response mirror — live answer preview in right panel      */
  /* ---------------------------------------------------------- */
  function setupResponseMirror(composerEl, threadEl) {
    // Remove any stale mirror
    const old = document.getElementById(MIRROR_ID);
    if (old) old.remove();
    if (mirrorMO) { mirrorMO.disconnect(); mirrorMO = null; }

    const mirror = document.createElement('div');
    mirror.id = MIRROR_ID;
    mirror.innerHTML =
      '<div class="csv-mirror-header"><span class="csv-mirror-dot"></span>Latest response</div>' +
      '<div class="csv-mirror-body"><span class="csv-mirror-empty">Your next answer will stream here…</span></div>';

    // Insert above the composer content (textarea area)
    composerEl.insertBefore(mirror, composerEl.firstChild);

    syncMirror();

    mirrorMO = new MutationObserver(() => syncMirror());
    mirrorMO.observe(threadEl, { childList: true, subtree: true, characterData: true });
  }

  function syncMirror() {
    const body = document.querySelector('#' + MIRROR_ID + ' .csv-mirror-body');
    if (!body) return;

    // Find the last assistant message
    const msgs = document.querySelectorAll('[data-message-author-role="assistant"]');
    if (!msgs.length) return;
    const lastMsg = msgs[msgs.length - 1];

    // Prefer the rendered markdown/prose container; fall back to the full message
    const prose =
      lastMsg.querySelector('.markdown, .prose, [class*="prose"], [class*="markdown"]') ||
      lastMsg;

    // Clone content — keep all visual elements including code-block copy buttons
    // (innerHTML rendering strips event listeners so buttons are visual-only)
    const clone = prose.cloneNode(true);
    clone.querySelectorAll('form').forEach(el => el.remove());

    // Fix images: ChatGPT uses loading="lazy" and Next.js <Image> which stores
    // the real URL in `src` but also uses srcset. When cloned off-screen the
    // browser skips loading them. We resolve each image to its best available URL
    // and force eager loading.
    clone.querySelectorAll('img').forEach(clonedImg => {
      // Find the matching live img in the original prose element to get currentSrc
      const liveImgs = prose.querySelectorAll('img');
      for (const liveImg of liveImgs) {
        // Match by original src/alt
        if (liveImg.alt === clonedImg.alt || liveImg.src === clonedImg.src) {
          // Use currentSrc (the URL the browser actually loaded) if available
          const resolvedSrc = liveImg.currentSrc || liveImg.src || liveImg.dataset.src || '';
          if (resolvedSrc) clonedImg.src = resolvedSrc;
          break;
        }
      }
      // Force eager so browser doesn't skip it
      clonedImg.loading  = 'eager';
      clonedImg.decoding = 'async';
      // Remove srcset — we've already picked the best single URL above;
      // a stale srcset can override src and point to wrong-sized images
      clonedImg.removeAttribute('srcset');
      clonedImg.removeAttribute('data-src');
    });

    // Render into the mirror body — append the clone directly to avoid
    // re-parsing HTML via innerHTML (which could propagate injected content).
    body.replaceChildren(clone);

    // Wire up copy buttons — cloned nodes have no event listeners, so we
    // find each button that looks like a copy control and attach a handler
    // that copies the nearest <code> block's text to the clipboard.
    body.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        // Walk up to find the code block container, then grab the <code> inside it
        let target = btn;
        let code = null;
        for (let i = 0; i < 6; i++) {
          target = target.parentElement;
          if (!target) break;
          code = target.querySelector('code');
          if (code) break;
        }
        const text = code ? (code.innerText || code.textContent || '') : '';
        if (!text) return;
        // Save original child nodes (SVG icon etc.) before replacing with feedback text
        const origNodes = [...btn.childNodes].map(n => n.cloneNode(true));
        navigator.clipboard.writeText(text).then(() => {
          btn.textContent = '✓ Copied';
          setTimeout(() => {
            btn.textContent = '';
            origNodes.forEach(n => btn.appendChild(n));
          }, 1500);
        }).catch(() => {
          // Fallback for browsers that deny clipboard API
          try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            btn.textContent = '✓ Copied';
            setTimeout(() => {
              btn.textContent = '';
              origNodes.forEach(n => btn.appendChild(n));
            }, 1500);
          } catch (_) {}
        });
      });
    });

    // Auto-scroll the mirror body to bottom so latest content is visible
    body.scrollTop = body.scrollHeight;
  }

  function applyLayout() {
    const nodes = discoverNodes();
    if (!nodes) {
      console.debug('[CSV] discoverNodes() returned null — will retry');
      return false;
    }
    console.debug('[CSV] Nodes found:', nodes.container, nodes.thread, nodes.composer);
    tagNodes(nodes);
    setupScrollLock(nodes.thread);
    setupResponseMirror(nodes.composer, nodes.thread);
    return true;
  }

  function removeLayout() {
    // Release scroll lock so main-world patches let scrolls through again
    const threadEl = document.querySelector(`[${DATA_ATTR}="thread"]`);
    if (threadEl) delete threadEl.dataset.csvLocked;
    untagNodes();
    const mirror = document.getElementById(MIRROR_ID);
    if (mirror) mirror.remove();
    if (mirrorMO) { mirrorMO.disconnect(); mirrorMO = null; }
  }

  /* ---------------------------------------------------------- */
  /*  Enable / Disable                                           */
  /* ---------------------------------------------------------- */
  function activate() {
    if (applyLayout()) {
      document.documentElement.classList.add(CLASS_ACTIVE);
      layoutSet = true;
      console.debug('[CSV] Split view activated ✓');
    } else {
      // ChatGPT hasn't rendered yet – retry
      if (retries < MAX_RETRIES) {
        retries++;
        setTimeout(activate, RETRY_INTERVAL);
      } else {
        console.warn('[CSV] Could not discover ChatGPT layout nodes after', MAX_RETRIES, 'retries.');
      }
    }
  }

  function deactivate() {
    document.documentElement.classList.remove(CLASS_ACTIVE);
    removeLayout();
    layoutSet = false;
  }

  function toggle(forceState) {
    enabled = forceState !== undefined ? forceState : !enabled;
    saveEnabled(enabled);
    updateFAB();
    if (enabled) {
      retries = 0;
      activate();
    } else {
      deactivate();
    }
    // Notify popup if open
    try {
      chrome.runtime.sendMessage({ type: 'STATE_CHANGED', enabled });
    } catch (_) {}
  }

  /* ---------------------------------------------------------- */
  /*  Floating Action Button (FAB)                              */
  /* ---------------------------------------------------------- */
  function addFAB() {
    if (document.getElementById(BTN_ID)) return;

    const btn = document.createElement('button');
    btn.id          = BTN_ID;
    btn.title       = 'Toggle ChatGPT Split View';
    btn.setAttribute('aria-label', 'Toggle Split View');
    btn.innerHTML   = iconSVG();
    btn.addEventListener('click', () => toggle());
    document.body.appendChild(btn);
    updateFAB();
  }

  function updateFAB() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;
    btn.classList.toggle('csv-fab--active', enabled);
    btn.title = enabled ? 'Split View ON – click to disable' : 'Split View OFF – click to enable';
  }

  function iconSVG() {
    // Two-panel split icon
    return `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2"/>
              <line x1="12" y1="3" x2="12" y2="21"/>
            </svg>`;
  }

  /* ---------------------------------------------------------- */
  /*  SPA navigation & DOM mutation handling                     */
  /* ---------------------------------------------------------- */
  let debounceTimer = null;

  function onDomChange() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      addFAB();
      // Re-apply layout if active but nodes got wiped (SPA navigate)
      if (enabled) {
        const stillTagged = document.querySelector(`[${DATA_ATTR}="container"]`);
        if (!stillTagged || !document.body.contains(stillTagged)) {
          layoutSet = false;
          retries = 0;
          activate();
        }
      }
    }, DEBOUNCE_MS);
  }

  const observer = new MutationObserver(onDomChange);
  observer.observe(document.body, { childList: true, subtree: true });

  // Also re-check on popstate / pushstate (SPA routing)
  window.addEventListener('popstate', onDomChange);
  const _push = history.pushState.bind(history);
  history.pushState = function (...args) {
    _push(...args);
    onDomChange();
  };

  /* ---------------------------------------------------------- */
  /*  Message listener (from popup)                              */
  /* ---------------------------------------------------------- */
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'GET_STATE') {
      sendResponse({ enabled });
    } else if (msg.type === 'SET_STATE') {
      toggle(msg.enabled);
      sendResponse({ ok: true });
    }
  });

  /* ---------------------------------------------------------- */
  /*  Initialise                                                  */
  /* ---------------------------------------------------------- */
  loadEnabled((saved) => {
    enabled = saved;
    addFAB();
    if (enabled) {
      retries = 0;
      activate();
    }
  });

})();
