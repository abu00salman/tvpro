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
  let lastRailFocus = null;
  const keyListeners = [];

  function isRtl() {
    return document.documentElement.dir === 'rtl';
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.hidden || el.disabled) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function activeScope() {
    const ids = ['tvExitModal', 'tvKeyboardModal', 'tvPickerOverlay', 'tvPlayerLayer', 'tvDetailOverlay'];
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

  function scrollElementIntoView(el) {
    if (!el) return;
    try {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    } catch (_) {
      try { el.scrollIntoView(false); } catch (__) {}
    }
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
      if (inMain) lastMainFocus = el;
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
    const main = document.getElementById('tvMain');
    const onShell = scope.id === 'tvApp';
    const inRail = onShell && rail && rail.contains(currentFocus);
    const enterRailDir = isRtl() ? 'right' : 'left';
    const leaveRailDir = isRtl() ? 'left' : 'right';

    // Inside Rail: Up/Down stays in Rail; leaving rail restores last main element
    if (inRail) {
      if (dir === leaveRailDir) {
        const mainTarget = (lastMainFocus && main && main.contains(lastMainFocus) && isVisible(lastMainFocus))
          ? lastMainFocus
          : focusablesIn(main)[0];
        if (mainTarget) return focusEl(mainTarget);
        return false;
      }
      if (dir === 'up' || dir === 'down') {
        const railItems = focusablesIn(rail);
        const idx = railItems.indexOf(currentFocus);
        const nextIdx = dir === 'down' ? idx + 1 : idx - 1;
        if (nextIdx >= 0 && nextIdx < railItems.length) return focusEl(railItems[nextIdx]);
        return false;
      }
      return false;
    }

    // If inside a horizontal scrolling row (.tv-rail-row), handle left/right within the row first
    const row = currentFocus.closest('.tv-rail-row');
    if (row && (dir === 'left' || dir === 'right')) {
      const items = focusablesIn(row);
      const nextInRow = findNextInDirection(currentFocus, dir, items);
      if (nextInRow) return focusEl(nextInRow);
      // At the edge nearest the sidebar rail -> enter rail!
      if (onShell && dir === enterRailDir) {
        const railTarget = (lastRailFocus && isVisible(lastRailFocus))
          ? lastRailFocus
          : rail.querySelector('.tv-nav-item.is-active') || focusablesIn(rail)[0];
        if (railTarget) return focusEl(railTarget);
      }
      return false;
    }

    // Search within current scope (excluding sidebar rail first when inside main)
    const searchPool = onShell ? focusablesIn(main) : focusablesIn(scope);
    const next = findNextInDirection(currentFocus, dir, searchPool);
    if (next) return focusEl(next);

    // If moving toward the sidebar rail and nothing else is there in main, enter rail!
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

  document.addEventListener('keydown', (e) => {
    const action = mapKeyEvent(e);
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    dispatchRemoteAction(action);
  }, true);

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
