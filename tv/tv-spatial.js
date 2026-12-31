/* ==========================================================================
   TV Pro Smart TV — 2D Spatial D-Pad Navigation & Remote Key Normalizer
   Supports Samsung Tizen TV remotes, Android TV / Google TV D-pads,
   media keys, color keys, numeric channel jump, and pointer fallback.
   ========================================================================== */
(function (global) {
  'use strict';

  const FOCUS_CLASS = 'tv-focused';
  const FOCUS_SELECTOR = '[data-focusable="true"]:not([disabled]):not([hidden])';

  let currentFocus = null;
  let lastMainFocus = null;
  let lastMainKey = null;
  let lastRailFocus = null;
  const keyListeners = [];

  function isRtl() {
    return document.documentElement.dir === 'rtl';
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.hidden || el.disabled) return false;
    // offsetParent is null for display:none subtrees (and for position:fixed, so fall back to rect)
    if (el.offsetParent === null && el.getClientRects().length === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function activeScope() {
    const ids = ['tvExitModal', 'tvPairModal', 'tvKeyboardModal', 'tvPickerOverlay', 'tvPlayerLayer', 'tvDetailOverlay'];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el && !el.hidden) return el;
    }
    return document.getElementById('tvApp') || document.body;
  }

  function focusablesIn(container) {
    if (!container) return [];
    return Array.from(container.querySelectorAll(FOCUS_SELECTOR)).filter(isVisible);
  }

  function setRailExpanded(expanded) {
    const rail = document.getElementById('tvRail');
    if (rail) rail.classList.toggle('is-expanded', !!expanded);
  }

  // Never let the page itself scroll: overflow:hidden boxes can still be scrolled
  // programmatically, which on Samsung TVs pushed the whole UI (and the sidebar) off-screen.
  function pinShell() {
    const roots = [document.scrollingElement, document.documentElement, document.body,
      document.getElementById('tvApp'), document.querySelector('.tv-stage')];
    for (const r of roots) {
      if (r && (r.scrollLeft || r.scrollTop)) { r.scrollLeft = 0; r.scrollTop = 0; }
    }
  }

  function scrollableAncestor(el, axis) {
    let p = el.parentElement;
    while (p && p !== document.body) {
      if (axis === 'x' ? p.scrollWidth > p.clientWidth + 2 : p.scrollHeight > p.clientHeight + 2) {
        const st = window.getComputedStyle(p);
        const ov = axis === 'x' ? st.overflowX : st.overflowY;
        const isRow = axis === 'y' && (st.overflowX === 'auto' || st.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2;
        if ((ov === 'auto' || ov === 'scroll') && !isRow) return p;
      }
      p = p.parentElement;
    }
    return null;
  }

  const anims = new Map();
  function animateScroll(box, prop, target) {
    if (prop === 'scrollTop') target = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, target));
    // scrollLeft is left to the browser to clamp: old Tizen Chromium and modern Chromium
    // use different RTL scrollLeft models, but relative deltas behave the same in both.
    const from = box[prop];
    if (Math.abs(target - from) < 2) return;
    const prev = anims.get(box);
    if (prev) cancelAnimationFrame(prev);
    const dur = 140;
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      box[prop] = from + (target - from) * e;
      if (k < 1) anims.set(box, requestAnimationFrame(step));
      else anims.delete(box);
    };
    anims.set(box, requestAnimationFrame(step));
  }

  function scrollElementIntoView(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();

    // Horizontal rails: keep the focused card comfortably inside the row
    const hx = scrollableAncestor(el, 'x');
    if (hx) {
      const br = hx.getBoundingClientRect();
      const pad = Math.min(120, br.width * 0.12);
      if (r.left < br.left + pad) animateScroll(hx, 'scrollLeft', hx.scrollLeft - (br.left + pad - r.left));
      else if (r.right > br.right - pad) animateScroll(hx, 'scrollLeft', hx.scrollLeft + (r.right - (br.right - pad)));
    }

    // Vertical: keep focus in the calm middle band of the screen (RaM-style)
    const vy = scrollableAncestor(el, 'y');
    if (vy) {
      const br = vy.getBoundingClientRect();
      const topBand = br.top + br.height * 0.18;
      const botBand = br.bottom - br.height * 0.18;
      if (r.top < topBand || r.bottom > botBand) {
        const delta = (r.top + r.height / 2) - (br.top + br.height * 0.45);
        animateScroll(vy, 'scrollTop', vy.scrollTop + delta);
      }
    }
    pinShell();
  }

  function focusEl(el, opts) {
    if (!el || !isVisible(el)) return false;
    if (currentFocus && currentFocus !== el) {
      currentFocus.classList.remove(FOCUS_CLASS);
    }
    currentFocus = el;
    el.classList.add(FOCUS_CLASS);
    try { el.focus({ preventScroll: true }); } catch (_) { try { el.focus(); } catch (__) {} }

    const rail = document.getElementById('tvRail');
    const inRail = !!(rail && rail.contains(el));
    const inMain = !inRail && document.getElementById('tvMain')?.contains(el);
    if (inRail) {
      lastRailFocus = el;
      setRailExpanded(true);
    } else {
      if (inMain) {
        lastMainFocus = el;
        lastMainKey = el.getAttribute('data-focus-key') || el.id || null;
      }
      setRailExpanded(false);
    }

    if (!opts || opts.scroll !== false) scrollElementIntoView(el);
    el.dispatchEvent(new CustomEvent('tv:focus', { bubbles: true, detail: { element: el } }));
    return true;
  }

  function ensureFocus(preferred) {
    if (preferred && isVisible(preferred)) return focusEl(preferred);
    const scope = activeScope();
    if (currentFocus && scope.contains(currentFocus) && isVisible(currentFocus)) {
      return focusEl(currentFocus, { scroll: false });
    }
    const list = focusablesIn(scope);
    if (!list.length) return false;
    // Prefer an element inside main content before rail when on base shell
    if (scope.id === 'tvApp') {
      const mainList = focusablesIn(document.getElementById('tvMain'));
      if (lastMainKey) {
        const remembered = mainList.find((el) => (el.getAttribute('data-focus-key') || el.id || null) === lastMainKey);
        if (remembered) return focusEl(remembered);
      }
      if (mainList.length) return focusEl(mainList[0]);
    }
    return focusEl(list[0]);
  }

  function findNextInDirection(fromEl, dir, candidates) {
    const r = fromEl.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let best = null;
    let bestScore = Infinity;

    for (const cand of candidates) {
      if (cand === fromEl) continue;
      const cr = cand.getBoundingClientRect();
      const ccx = cr.left + cr.width / 2;
      const ccy = cr.top + cr.height / 2;
      const dx = ccx - cx;
      const dy = ccy - cy;

      let primary = 0;
      let orthogonal = 0;
      let overlap = false;

      if (dir === 'right') {
        if (dx <= 4) continue;
        primary = dx;
        orthogonal = Math.abs(dy);
        overlap = cr.bottom > r.top + 4 && cr.top < r.bottom - 4;
        if (!overlap && orthogonal > Math.max(r.height, cr.height) * 0.9) continue;
      } else if (dir === 'left') {
        if (dx >= -4) continue;
        primary = -dx;
        orthogonal = Math.abs(dy);
        overlap = cr.bottom > r.top + 4 && cr.top < r.bottom - 4;
        if (!overlap && orthogonal > Math.max(r.height, cr.height) * 0.9) continue;
      } else if (dir === 'down') {
        if (dy <= 4) continue;
        primary = dy;
        orthogonal = Math.abs(dx);
        overlap = cr.right > r.left + 4 && cr.left < r.right - 4;
      } else if (dir === 'up') {
        if (dy >= -4) continue;
        primary = -dy;
        orthogonal = Math.abs(dx);
        overlap = cr.right > r.left + 4 && cr.left < r.right - 4;
      }

      // Strongly reward elements sharing the same row/column band
      const weight = overlap ? 1.4 : 4.2;
      const score = primary + orthogonal * weight;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    return best;
  }

  function move(dir) {
    const scope = activeScope();
    if (!currentFocus || !scope.contains(currentFocus) || !isVisible(currentFocus)) {
      return ensureFocus();
    }

    const rail = document.getElementById('tvRail');
    const stage = document.querySelector('.tv-stage');
    const onShell = scope.id === 'tvApp';
    const inRail = onShell && rail && rail.contains(currentFocus);
    const navStyle = document.documentElement.getAttribute('data-nav-style') || 'sidebar';
    const enterRailDir = navStyle === 'topbar' ? 'up' : navStyle === 'dock' ? 'down' : (isRtl() ? 'right' : 'left');
    const leaveRailDir = navStyle === 'topbar' ? 'down' : navStyle === 'dock' ? 'up' : (isRtl() ? 'left' : 'right');

    if (inRail) {
      if (dir === leaveRailDir) {
        const target = (lastMainFocus && stage && stage.contains(lastMainFocus) && isVisible(lastMainFocus))
          ? lastMainFocus
          : focusablesIn(document.getElementById('tvMain'))[0] || focusablesIn(stage)[0];
        if (target) return focusEl(target);
        return false;
      }
      const railItems = focusablesIn(rail);
      const nextRail = findNextInDirection(currentFocus, dir, railItems);
      if (nextRail) return focusEl(nextRail);
      return false;
    }

    const row = currentFocus.closest('.tv-rail-row');
    if (row && (dir === 'left' || dir === 'right')) {
      const items = focusablesIn(row);
      const nextInRow = findNextInDirection(currentFocus, dir, items);
      if (nextInRow) return focusEl(nextInRow);
      if (onShell && dir === enterRailDir) {
        const railTarget = (lastRailFocus && isVisible(lastRailFocus))
          ? lastRailFocus
          : rail.querySelector('.tv-nav-item.is-active') || focusablesIn(rail)[0];
        if (railTarget) return focusEl(railTarget);
      }
      return false;
    }

    const searchPool = onShell ? focusablesIn(stage) : focusablesIn(scope);
    const next = findNextInDirection(currentFocus, dir, searchPool);
    if (next) return focusEl(next);

    if (onShell && dir === enterRailDir) {
      const railTarget = (lastRailFocus && isVisible(lastRailFocus))
        ? lastRailFocus
        : rail.querySelector('.tv-nav-item.is-active') || focusablesIn(rail)[0];
      if (railTarget) return focusEl(railTarget);
    }
    return false;
  }

  function mapKeyEvent(e) {
    const code = e.keyCode || e.which || 0;
    const key = e.key || '';

    // Samsung Tizen / Android TV / Standard keys
    if (code === 38 || key === 'ArrowUp') return 'up';
    if (code === 40 || key === 'ArrowDown') return 'down';
    if (code === 37 || key === 'ArrowLeft') return 'left';
    if (code === 39 || key === 'ArrowRight') return 'right';
    if (code === 13 || key === 'Enter') return 'ok';
    if (code === 10009 || code === 27 || code === 461 || key === 'Escape' || key === 'XF86Back' || key === 'GoBack') return 'back';
    if (code === 8 || key === 'Backspace') {
      // Allow real input backspace if user is typing in a focused text input
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return null;
      return 'back';
    }
    if (code === 427 || key === 'ChannelUp' || key === 'PageUp') return 'ch_up';
    if (code === 428 || key === 'ChannelDown' || key === 'PageDown') return 'ch_down';
    if (code === 415 || key === 'MediaPlay') return 'play';
    if (code === 19 || key === 'MediaPause') return 'pause';
    if (code === 10252 || key === 'MediaPlayPause' || (key === ' ' && !(e.target && e.target.tagName === 'INPUT'))) return 'playpause';
    if (code === 413 || key === 'MediaStop') return 'stop';
    if (code === 412 || key === 'MediaRewind') return 'rewind';
    if (code === 417 || key === 'MediaFastForward') return 'fastforward';
    if (code === 403 || key === 'ColorF0Red') return 'red';
    if (code === 404 || key === 'ColorF1Green') return 'green';
    if (code === 405 || key === 'ColorF2Yellow') return 'yellow';
    if (code === 406 || key === 'ColorF3Blue') return 'blue';
    if (code === 457 || key === 'Info' || key === 'i') return 'info';
    if (code === 458 || key === 'Guide') return 'guide';
    if (key === '/' || code === 84 /* Android Search */) return 'search';

    // Numeric digits 0-9 (only when not typing in an input)
    if (!(e.target && e.target.tagName === 'INPUT') && code >= 48 && code <= 57 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      return 'digit:' + String(code - 48);
    }
    return null;
  }

  function dispatchRemoteAction(action) {
    if (!action) return false;
    for (let i = keyListeners.length - 1; i >= 0; i--) {
      if (keyListeners[i](action) === true) return true;
    }

    if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
      move(action);
      return true;
    }
    if (action === 'ok') {
      const target = currentFocus && isVisible(currentFocus) ? currentFocus : null;
      if (target) {
        target.click();
        return true;
      }
      ensureFocus();
      return true;
    }
    return false;
  }

  let lastMoveAt = 0;
  document.addEventListener('keydown', (e) => {
    const action = mapKeyEvent(e);
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
      const now = Date.now();
      // Held-down D-pad: steady ~11 moves/sec, smooth on low-power TV SoCs
      if (e.repeat && now - lastMoveAt < 90) return;
      lastMoveAt = now;
    }
    dispatchRemoteAction(action);
  }, true);

  function bindShellPin() {
    [window, document.body, document.getElementById('tvApp'), document.querySelector('.tv-stage')].forEach((t) => {
      if (t) t.addEventListener('scroll', pinShell, { passive: true });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindShellPin);
  else bindShellPin();

  // Pointer / Magic Remote sync
  document.addEventListener('pointerover', (e) => {
    const f = e.target && e.target.closest && e.target.closest(FOCUS_SELECTOR);
    if (f && activeScope().contains(f) && isVisible(f)) {
      focusEl(f, { scroll: false });
    }
  });

  function onAction(fn) {
    keyListeners.push(fn);
    return () => {
      const idx = keyListeners.indexOf(fn);
      if (idx >= 0) keyListeners.splice(idx, 1);
    };
  }

  function clearMainMemory() {
    lastMainFocus = null;
    lastMainKey = null;
  }

  global.TvSpatial = {
    focus: focusEl,
    ensureFocus,
    move,
    dispatchRemoteAction,
    onAction,
    getCurrent: () => currentFocus,
    activeScope,
    clearMainMemory,
    setRailExpanded,
  };
})(window);
