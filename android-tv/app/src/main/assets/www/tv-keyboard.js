/* ==========================================================================
   TV Pro Smart TV — Built-in Dual-Language On-Screen Remote Keyboard
   Designed for effortless 10-foot D-pad typing in Arabic, English, Numbers,
   and IPTV URL shortcuts (http://, :8080, .com, .m3u) without TV OS lag.
   ========================================================================== */
(function (global) {
  'use strict';

  const LAYOUTS = {
    ar: [
      'ا','ب','ت','ث','ج','ح','خ',
      'د','ذ','ر','ز','س','ش','ص',
      'ض','ط','ظ','ع','غ','ف','ق',
      'ك','ل','م','ن','ه','و','ي',
      'أ','إ','آ','ة','ى','ئ','ء',
    ],
    en: [
      'a','b','c','d','e','f',
      'g','h','i','j','k','l',
      'm','n','o','p','q','r',
      's','t','u','v','w','x',
      'y','z','0','1','2','3',
      '4','5','6','7','8','9',
    ],
    EN: [
      'A','B','C','D','E','F',
      'G','H','I','J','K','L',
      'M','N','O','P','Q','R',
      'S','T','U','V','W','X',
      'Y','Z','0','1','2','3',
      '4','5','6','7','8','9',
    ],
    sym: [
      '1','2','3','4','5','6',
      '7','8','9','0','.','/',
      ':','-','_','?','&','=',
      '@','+','#','%','!','~',
      '*','$','(',')','[',']',
    ],
  };

  const URL_SHORTCUTS = ['http://', 'https://', ':8080', '.com', '.net', '.tv', '.m3u'];

  function mount(container, opts) {
    const options = opts || {};
    let mode = options.initialMode || (document.documentElement.lang === 'ar' ? 'ar' : 'en');
    let value = String(options.value || '');
    const isUrl = !!options.urlHelpers;
    const ar = () => document.documentElement.lang === 'ar';
    const tr = (a, e) => (ar() ? a : e);

    const root = document.createElement('div');
    root.className = 'tv-kbd';

    function updateValue(next) {
      value = next;
      if (options.onChange) options.onChange(value);
    }

    function render() {
      root.replaceChildren();

      // Toolbar row: Language/Mode switches + Backspace
      const bar = document.createElement('div');
      bar.className = 'tv-kbd__toolbar';

      const makeBtn = (label, cls, onClick) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tv-kbd__key ' + cls;
        b.setAttribute('data-focusable', 'true');
        b.textContent = label;
        b.addEventListener('click', onClick);
        return b;
      };

      bar.append(
        makeBtn(mode === 'ar' ? 'EN' : 'عربي', 'tv-kbd__key--action', () => {
          mode = mode === 'ar' ? 'en' : 'ar';
          render();
          global.TvSpatial?.focus(root.querySelector('.tv-kbd__grid .tv-kbd__key'));
        }),
        makeBtn(mode === 'sym' ? 'ABC' : '123 / .:', 'tv-kbd__key--action', () => {
          mode = mode === 'sym' ? (ar() ? 'ar' : 'en') : 'sym';
          render();
          global.TvSpatial?.focus(root.querySelector('.tv-kbd__grid .tv-kbd__key'));
        }),
        makeBtn(mode === 'en' ? 'CAPS' : mode === 'EN' ? 'abc' : tr('مسافة', 'Space'), 'tv-kbd__key--action', () => {
          if (mode === 'en') { mode = 'EN'; render(); return; }
          if (mode === 'EN') { mode = 'en'; render(); return; }
          updateValue(value + ' ');
        }),
        makeBtn('⌫ ' + tr('حذف', 'Del'), 'tv-kbd__key--action', () => {
          updateValue(value.slice(0, -1));
        })
      );
      root.appendChild(bar);

      // Optional URL helper bar for Xtream / M3U settings fields
      if (isUrl) {
        const ubar = document.createElement('div');
        ubar.className = 'tv-quick-chips';
        URL_SHORTCUTS.forEach((tok) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'tv-chip';
          b.dir = 'ltr';
          b.setAttribute('data-focusable', 'true');
          b.textContent = tok;
          b.addEventListener('click', () => updateValue(value + tok));
          ubar.appendChild(b);
        });
        root.appendChild(ubar);
      }

      // Main symmetrical character grid (7×5 for Arabic, 6×6 for EN/Digits, 6×5 for Symbols)
      const grid = document.createElement('div');
      grid.className = 'tv-kbd__grid' + (mode === 'ar' ? ' is-ar' : '');
      const chars = LAYOUTS[mode] || LAYOUTS.en;
      chars.forEach((ch) => {
        const b = makeBtn(ch, '', () => updateValue(value + ch));
        grid.appendChild(b);
      });
      root.appendChild(grid);

      // Dedicated bottom utility bar: Space | Clear | Done/Search
      const footer = document.createElement('div');
      footer.className = 'tv-kbd__footer';
      footer.append(
        makeBtn(tr('مسافة', 'Space'), 'tv-kbd__key--action', () => updateValue(value + ' ')),
        makeBtn(tr('مسح الكل', 'Clear'), 'tv-kbd__key--action', () => updateValue('')),
        makeBtn(options.submitLabel || tr('تم ✓', 'Done ✓'), 'tv-kbd__key--submit', () => {
          if (options.onSubmit) options.onSubmit(value);
        })
      );
      root.appendChild(footer);
    }

    render();
    container.replaceChildren(root);

    return {
      setValue(v) { value = String(v || ''); },
      getValue() { return value; },
      focusFirst() {
        const first = root.querySelector('.tv-kbd__grid .tv-kbd__key');
        if (first) global.TvSpatial?.focus(first);
      },
    };
  }

  /** Opens a modal TV keyboard for editing a Settings input (Server URL, Username, Password, etc.) */
  function openModal(opts) {
    const modal = document.getElementById('tvKeyboardModal');
    if (!modal) return;
    const prevFocus = global.TvSpatial?.getCurrent();
    const ar = document.documentElement.lang === 'ar';
    const tr = (a, e) => (ar ? a : e);
    let current = String(opts.value || '');

    modal.replaceChildren();
    const box = document.createElement('div');
    box.className = 'tv-kbd-modal-box';

    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.alignItems = 'center';
    head.style.justifyContent = 'space-between';
    head.style.gap = '12px';

    const title = document.createElement('h2');
    title.style.margin = '0';
    title.style.fontSize = '21px';
    title.style.fontWeight = '850';
    title.textContent = opts.title || tr('إدخال النص', 'Enter text');

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'tv-btn';
    cancelBtn.setAttribute('data-focusable', 'true');
    cancelBtn.textContent = tr('إلغاء', 'Cancel');
    cancelBtn.addEventListener('click', close);

    head.append(title, cancelBtn);

    const display = document.createElement('div');
    display.className = 'tv-search-display';
    const input = document.createElement('input');
    input.className = 'tv-search-input';
    input.type = opts.secret ? 'text' : 'text';
    input.dir = opts.dir || 'auto';
    input.value = current;
    input.placeholder = opts.placeholder || '';
    input.addEventListener('input', () => {
      current = input.value;
      kbd.setValue(current);
    });
    display.append(input);

    const kbdHost = document.createElement('div');
    box.append(head, display, kbdHost);
    modal.appendChild(box);
    modal.hidden = false;

    function close() {
      modal.hidden = true;
      modal.replaceChildren();
      unsub();
      if (prevFocus && prevFocus.isConnected) global.TvSpatial?.focus(prevFocus);
      else global.TvSpatial?.ensureFocus();
    }

    const kbd = mount(kbdHost, {
      initialMode: opts.initialMode || (opts.dir === 'ltr' ? 'en' : ar ? 'ar' : 'en'),
      value: current,
      urlHelpers: !!opts.urlHelpers,
      submitLabel: tr('حفظ ✓', 'Save ✓'),
      onChange: (v) => {
        current = v;
        input.value = v;
      },
      onSubmit: (v) => {
        close();
        if (opts.onSubmit) opts.onSubmit(v);
      },
    });

    const unsub = global.TvSpatial.onAction((action) => {
      if (action === 'back') {
        close();
        return true;
      }
      return false;
    });

    kbd.focusFirst();
  }

  global.TvKeyboard = { mount, openModal };
})(window);
