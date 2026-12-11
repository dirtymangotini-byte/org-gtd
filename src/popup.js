/* Org GTD - toolbar capture popup. */
(function () {
  'use strict';

  const Org = window.Org;
  const Store = window.Store;

  const input = document.getElementById('capture');
  const form = document.getElementById('captureForm');
  const status = document.getElementById('status');
  const countEl = document.getElementById('count');
  const fullApp = document.getElementById('openApp');

  let doc = null;
  let filename = 'todo.org';
  let saving = false;

  function setStatus(text, kind) {
    status.textContent = text;
    status.dataset.kind = kind || '';
  }

  Store.load().then((res) => {
    if (res.text && res.text.trim()) {
      doc = Org.parse(res.text);
      filename = res.filename || 'todo.org';
      const total = Org.walk(doc).length;
      countEl.textContent = total + ' heading' + (total === 1 ? '' : 's') + ' in ' + filename;
      setStatus('Enter saves. Shift+Enter adds a line.');
    } else {
      doc = Org.parse('');
      countEl.textContent = 'New file: ' + filename;
      setStatus('Enter saves the first heading.');
    }
    input.focus();
  }).catch((err) => {
    setStatus('Could not load the file: ' + err.message, 'error');
  });

  async function save() {
    if (saving || !doc) return;
    const raw = input.value.trim();
    if (!raw) {
      setStatus('Type a heading first.', 'error');
      input.focus();
      return;
    }
    saving = true;
    const added = Org.appendCapture(doc, raw);
    const text = Org.serialize(doc);
    try {
      await Store.save(text, filename);
      const total = Org.walk(doc).length;
      setStatus('Saved ' + added.length + ' heading' + (added.length === 1 ? '' : 's') + '.', 'ok');
      countEl.textContent = total + ' heading' + (total === 1 ? '' : 's') + ' in ' + filename;
      input.value = '';
      setTimeout(() => window.close(), 550);
    } catch (err) {
      saving = false;
      setStatus('Could not save: ' + err.message, 'error');
      input.focus();
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    save();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      window.close();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      window.close();
    }
  });

  fullApp.addEventListener('click', (e) => {
    e.preventDefault();
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.runtime) {
      chrome.tabs.create({ url: chrome.runtime.getURL('src/app.html') });
      window.close();
    } else {
      window.open('app.html', '_blank');
    }
  });
})();
