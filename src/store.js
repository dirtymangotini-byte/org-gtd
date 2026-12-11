/*
 * store.js - one text document in chrome.storage.local.
 * Falls back to localStorage so the app page can be opened outside Chrome.
 */
(function (root) {
  'use strict';

  const TEXT_KEY = 'orgdoc';
  const NAME_KEY = 'orgfilename';
  const DEFAULT_NAME = 'todo.org';

  const hasChromeStorage = () =>
    typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

  const Store = {
    async load() {
      if (hasChromeStorage()) {
        const res = await chrome.storage.local.get([TEXT_KEY, NAME_KEY]);
        return {
          text: typeof res[TEXT_KEY] === 'string' ? res[TEXT_KEY] : '',
          filename: res[NAME_KEY] || DEFAULT_NAME
        };
      }
      return {
        text: localStorage.getItem(TEXT_KEY) || '',
        filename: localStorage.getItem(NAME_KEY) || DEFAULT_NAME
      };
    },

    async save(text, filename) {
      const name = filename || DEFAULT_NAME;
      if (hasChromeStorage()) {
        const data = {};
        data[TEXT_KEY] = String(text);
        data[NAME_KEY] = name;
        await chrome.storage.local.set(data);
        return;
      }
      localStorage.setItem(TEXT_KEY, String(text));
      localStorage.setItem(NAME_KEY, name);
    },

    /** Call cb(text) when another page changes the file. */
    onChange(cb) {
      if (hasChromeStorage() && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area === 'local' && changes[TEXT_KEY] && typeof changes[TEXT_KEY].newValue === 'string') {
            cb(changes[TEXT_KEY].newValue);
          }
        });
        return;
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('storage', (e) => {
          if (e.key === TEXT_KEY && typeof e.newValue === 'string') cb(e.newValue);
        });
      }
    }
  };

  if (typeof module === 'object' && module.exports) module.exports = Store;
  else root.Store = Store;
})(typeof globalThis !== 'undefined' ? globalThis : this);
