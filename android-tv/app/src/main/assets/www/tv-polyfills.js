/* Polyfills for older Samsung Smart TV (Tizen 4.0–6.0) Chromium WebEngines */
(function (g) {
  'use strict';

  function installReplaceChildren(proto) {
    if (!proto || typeof proto.replaceChildren === 'function') return;
    proto.replaceChildren = function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      for (var i = 0; i < arguments.length; i++) {
        var node = arguments[i];
        this.appendChild(typeof node === 'string' ? document.createTextNode(node) : node);
      }
    };
  }
  if (typeof Element !== 'undefined') installReplaceChildren(Element.prototype);
  if (typeof Document !== 'undefined') installReplaceChildren(Document.prototype);
  if (typeof DocumentFragment !== 'undefined') installReplaceChildren(DocumentFragment.prototype);

  if (!Array.prototype.at) {
    Array.prototype.at = function (n) {
      n = Math.trunc(n) || 0;
      if (n < 0) n += this.length;
      if (n < 0 || n >= this.length) return undefined;
      return this[n];
    };
  }

  if (!Array.prototype.flatMap) {
    Array.prototype.flatMap = function (fn, thisArg) {
      var out = [];
      for (var i = 0; i < this.length; i++) {
        if (i in this) {
          var res = fn.call(thisArg, this[i], i, this);
          if (Array.isArray(res)) {
            for (var j = 0; j < res.length; j++) out.push(res[j]);
          } else {
            out.push(res);
          }
        }
      }
      return out;
    };
  }

  if (!Object.fromEntries) {
    Object.fromEntries = function (entries) {
      var obj = {};
      if (!entries) return obj;
      var arr = Array.from(entries);
      for (var i = 0; i < arr.length; i++) {
        var pair = arr[i];
        if (pair && pair.length >= 2) obj[pair[0]] = pair[1];
      }
      return obj;
    };
  }

  if (!String.prototype.replaceAll) {
    String.prototype.replaceAll = function (search, replacement) {
      if (search instanceof RegExp) return this.replace(search, replacement);
      return this.split(String(search)).join(String(replacement));
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
