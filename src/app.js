/* Org GTD - full page app. */
(function () {
  'use strict';

  const Org = window.Org;
  const GTD = window.GTD;
  const Store = window.Store;

  const $ = (sel) => document.querySelector(sel);
  const rowsEl = $('#rows');
  const detailEl = $('#detail');
  const viewsEl = $('#views');
  const searchEl = $('#search');
  const hideDoneEl = $('#hideDone');
  const emptyEl = $('#empty');
  const helpOverlay = $('#helpOverlay');
  const refileOverlay = $('#refileOverlay');
  const refileInput = $('#refileInput');
  const refileListEl = $('#refileList');
  const promptEl = $('#prompt');
  const promptForm = $('#promptForm');
  const promptInput = $('#promptInput');
  const promptLabel = $('#promptLabel');
  const toastEl = $('#toast');

  const VIEW_LABELS = {
    today: 'Today',
    inbox: 'Inbox',
    next: 'Next actions',
    waiting: 'Waiting',
    agenda: 'Agenda',
    projects: 'Projects',
    someday: 'Someday',
    done: 'Done',
    all: 'All headings'
  };

  const VIEW_ORDER = ['today', 'inbox', 'next', 'waiting', 'agenda', 'projects', 'someday', 'done', 'all'];

  const EMPTY_TEXT = {
    today: 'Nothing scheduled or due today. Press <strong>s</strong> or <strong>d</strong> on a heading to give it a date.',
    inbox: 'No headings without a keyword. Capture with the toolbar popup, or press <strong>c</strong> to add one.',
    next: 'No NEXT actions. Press <strong>t</strong> on a heading to cycle its keyword.',
    waiting: 'Nothing is waiting.',
    agenda: 'No dates in the next 7 days.',
    projects: 'No heading has unfinished children yet.',
    someday: 'No SOMEDAY headings and no <strong>:someday:</strong> tags.',
    done: 'No DONE headings yet. Press <strong>x</strong> to finish one.',
    all: 'The file is empty. Import an .org file or capture a heading.'
  };

  const state = {
    doc: null,
    text: '',
    filename: 'todo.org',
    view: 'today',
    query: '',
    hideDone: true,
    rows: [],
    sel: 0,
    selId: null,
    detailFocus: false,
    collapsed: {},
    editing: null,
    prompt: null,
    refile: null,
    pendingDelete: null,
    undo: []
  };

  let saveTimer = null;
  let toastTimer = null;
  let deleteTimer = null;
  let lastSaved = '';

  /* ------------------------------ helpers ----------------------------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function today() {
    return Org.todayISO();
  }

  function byId(id) {
    if (!state.doc) return null;
    return Org.walk(state.doc).find((n) => n.id === id) || null;
  }

  function current() {
    const row = state.rows[state.sel];
    return row ? row.node : null;
  }

  function shortDate(iso) {
    return iso ? iso.slice(5) : '';
  }

  function toast(message, ms) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms || 2600);
  }

  function seedText() {
    const t = today();
    const closed = Org.addDays(t, -1);
    const waiting = Org.addDays(t, -2);
    const deadline = Org.addDays(t, 2);
    return [
      '#+TITLE: My GTD file',
      '#+FILETAGS: :inbox:',
      '',
      '* NEXT Call the plumber about the leak :home:phone:',
      '  SCHEDULED: ' + Org.formatStamp(t, { active: true }),
      '  :PROPERTIES:',
      '  :CREATED: ' + Org.formatStamp(closed, { active: false }),
      '  :END:',
      '  Ask about the valve under the sink.',
      '',
      '* TODO Write the quarterly review :work:',
      '  DEADLINE: ' + Org.formatStamp(deadline, { active: true }),
      '  Outline first, then the numbers.',
      '',
      '* WAITING Reply from the landlord :home:',
      '  SCHEDULED: ' + Org.formatStamp(waiting, { active: true }),
      '',
      '* SOMEDAY Learn Org mode clocking :study:',
      '',
      '* Renovate the kitchen :home:project:',
      '** TODO Order new taps :errand:',
      '** NEXT Ask for a quote',
      '** DONE Clear the cupboard',
      '   CLOSED: ' + Org.formatStamp(closed, { active: false, time: '18:20' }),
      '',
      '* Inbox note with no keyword',
      '  A heading without a TODO keyword is an Inbox item.',
      ''
    ].join('\n');
  }

  /* ------------------------------ storage ----------------------------- */

  function flushSave() {
    if (!state.doc || state.text === lastSaved) return;
    lastSaved = state.text;
    Store.save(state.text, state.filename).catch((err) => {
      toast('Could not save: ' + err.message);
    });
  }

  function scheduleSave() {
    state.text = Org.serialize(state.doc);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 120);
  }

  function mutate(fn) {
    if (!state.doc) return;
    const before = Org.serialize(state.doc);
    fn();
    state.undo.push(before);
    if (state.undo.length > 100) state.undo.shift();
    state.pendingDelete = null;
    scheduleSave();
    render();
  }

  function undo() {
    if (!state.undo.length) {
      toast('Nothing to undo');
      return;
    }
    const text = state.undo.pop();
    state.text = text;
    state.doc = Org.parse(text);
    state.collapsed = {};
    state.selId = null;
    state.sel = 0;
    scheduleSave();
    render();
    toast('Undone');
  }

  function loadText(text, filename) {
    state.text = text;
    state.doc = Org.parse(text);
    state.collapsed = {};
    state.undo = [];
    state.editing = null;
    state.selId = null;
    state.sel = 0;
    state.detailFocus = false;
    if (filename) state.filename = filename;
    render();
  }

  /* ------------------------------ render ------------------------------ */

  function computeRows() {
    if (!state.doc) return [];
    if (state.query.trim()) {
      return GTD.search(state.doc, state.query)
        .filter((node) => !(state.hideDone && GTD.isDone(node)))
        .map((node) => ({ node, depth: 0 }));
    }
    if (state.view === 'all') {
      return GTD.flat(state.doc, { hideDone: state.hideDone, collapsed: state.collapsed });
    }
    const nodes = GTD.list(state.doc, state.view, { today: today() });
    return nodes.map((node) => ({ node, depth: 0 }));
  }

  function highlight(text, q) {
    const query = q.trim();
    if (!query) return esc(text);
    const i = text.toLowerCase().indexOf(query.toLowerCase());
    if (i < 0) return esc(text);
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + query.length)) + '</mark>' + esc(text.slice(i + query.length));
  }

  function rowEl(row) {
    const node = row.node;
    const el = document.createElement('div');
    el.className = 'row' + (GTD.isDone(node) ? ' done' : '') + (state.selId === node.id ? ' sel' : '');
    el.dataset.id = node.id;
    el.setAttribute('role', 'option');
    el.setAttribute('aria-selected', state.selId === node.id ? 'true' : 'false');
    if (state.view === 'all' && !state.query) el.style.paddingLeft = 8 + (row.depth || 0) * 16 + 'px';

    const fold = document.createElement('span');
    fold.className = 'fold' + (node.children.length ? ' has-kids' : '');
    fold.textContent = node.children.length ? (state.collapsed[node.id] ? '▸' : '▾') : '·';
    if (node.children.length) {
      fold.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFold(node.id);
      });
    }
    el.appendChild(fold);

    if (state.view === 'all' && !state.query) {
      const stars = document.createElement('span');
      stars.className = 'stars';
      stars.textContent = '*'.repeat(node.level);
      el.appendChild(stars);
    }

    if (node.keyword) {
      const kw = document.createElement('span');
      kw.className = 'kw kw-' + node.keyword;
      kw.textContent = node.keyword;
      el.appendChild(kw);
    }

    if (node.priority) {
      const pri = document.createElement('span');
      pri.className = 'pri pri-' + node.priority;
      pri.textContent = node.priority;
      pri.title = 'Priority [# ' + node.priority + ']';
      el.appendChild(pri);
    }

    const title = document.createElement('span');
    title.className = 'title';
    title.innerHTML = highlight(node.title || '(untitled)', state.query);
    title.title = node.title;
    el.appendChild(title);

    if (state.view === 'projects' && !state.query) {
      const st = GTD.stats(node);
      const pc = document.createElement('span');
      pc.className = 'project-count';
      pc.textContent = st.open + ' open / ' + st.total;
      el.appendChild(pc);
    }

    if (node.tags.length) {
      const tags = document.createElement('span');
      tags.className = 'tags';
      node.tags.slice(0, 3).forEach((t) => {
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = t;
        tags.appendChild(tag);
      });
      if (node.tags.length > 3) {
        const more = document.createElement('span');
        more.className = 'tag';
        more.textContent = '+' + (node.tags.length - 3);
        tags.appendChild(more);
      }
      el.appendChild(tags);
    }

    const d = Org.dates(node);
    if (d.scheduled || d.deadline) {
      const dates = document.createElement('span');
      dates.className = 'dates';
      if (d.scheduled) {
        const s = document.createElement('span');
        s.className = 'date-s' + (d.scheduled <= today() ? ' date-overdue' : '');
        s.textContent = 'S ' + shortDate(d.scheduled);
        s.title = 'SCHEDULED: ' + d.scheduled;
        dates.appendChild(s);
      }
      if (d.deadline) {
        const dl = document.createElement('span');
        dl.className = 'date-d' + (d.deadline <= today() ? ' date-overdue' : '');
        dl.textContent = 'D ' + shortDate(d.deadline);
        dl.title = 'DEADLINE: ' + d.deadline;
        dates.appendChild(dl);
      }
      el.appendChild(dates);
    }

    el.addEventListener('click', () => selectById(node.id));
    el.addEventListener('dblclick', (e) => {
      if (e.target.closest('.title')) startEdit(node.id);
    });

    return el;
  }

  function selectById(id) {
    const i = state.rows.findIndex((r) => r.node.id === id);
    if (i >= 0) setSel(i);
  }

  function setSel(i, opts) {
    const rows = state.rows;
    if (!rows.length) {
      state.sel = 0;
      state.selId = null;
      renderDetail();
      return;
    }
    i = Math.max(0, Math.min(rows.length - 1, i));
    const prev = rowsEl.querySelector('.row.sel');
    if (prev) {
      prev.classList.remove('sel');
      prev.setAttribute('aria-selected', 'false');
    }
    state.sel = i;
    state.selId = rows[i].node.id;
    const el = rowsEl.querySelector('.row[data-id="' + state.selId + '"]');
    if (el) {
      el.classList.add('sel');
      el.setAttribute('aria-selected', 'true');
      el.scrollIntoView({ block: 'nearest' });
    }
    if (!opts || opts.detail !== false) renderDetail();
  }

  function toggleFold(id) {
    if (state.collapsed[id]) delete state.collapsed[id];
    else state.collapsed[id] = true;
    render();
  }

  function setFoldAll(collapse) {
    if (!state.doc) return;
    state.collapsed = {};
    if (collapse) Org.walk(state.doc).forEach((n) => {
      if (n.children.length) state.collapsed[n.id] = true;
    });
    render();
  }

  function renderEmpty() {
    const q = state.query.trim();
    if (q) {
      emptyEl.innerHTML = 'No heading matches <strong>' + esc(q) + '</strong>.';
      emptyEl.hidden = false;
      return;
    }
    emptyEl.innerHTML = EMPTY_TEXT[state.view] || 'Nothing here.';
    emptyEl.hidden = false;
  }

  function renderNav(counts) {
    viewsEl.textContent = '';
    VIEW_ORDER.forEach((id) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'view-btn' + (state.view === id && !state.query.trim() ? ' active' : '');
      btn.dataset.view = id;
      btn.innerHTML = '<span class="view-name">' + esc(VIEW_LABELS[id]) + '</span>' +
        '<span class="view-count">' + (counts[id] || 0) + '</span>';
      btn.addEventListener('click', () => {
        state.view = id;
        state.query = '';
        searchEl.value = '';
        state.selId = null;
        state.sel = 0;
        state.detailFocus = false;
        render();
        rowsEl.focus();
      });
      viewsEl.appendChild(btn);
    });

    const foot = document.createElement('div');
    foot.className = 'sidebar-foot';
    const total = Org.walk(state.doc).length;
    foot.textContent = total + ' heading' + (total === 1 ? '' : 's') + ' in ' + state.filename + '. One plain .org file, stored locally.';
    viewsEl.appendChild(foot);
  }

  function renderTitle(count) {
    $('#viewTitle').textContent = state.query.trim() ? 'Search' : VIEW_LABELS[state.view];
    $('#viewCount').textContent = count + (count === 1 ? ' heading' : ' headings');
    $('#todayLabel').textContent = Org.dayName(today()) + ' ' + today();
    $('#fileName').textContent = state.filename;
    document.title = (state.query.trim() ? 'Search' : VIEW_LABELS[state.view]) + ' - Org GTD';
  }

  function render() {
    if (!state.doc) return;
    const counts = GTD.counts(state.doc, { today: today() });
    counts.all = GTD.flat(state.doc, { hideDone: state.hideDone, collapsed: {} }).length;
    renderNav(counts);

    state.rows = computeRows();
    let idx = state.selId ? state.rows.findIndex((r) => r.node.id === state.selId) : -1;
    if (idx < 0) {
      idx = Math.min(state.sel, Math.max(0, state.rows.length - 1));
      state.sel = state.rows.length ? idx : 0;
      state.selId = state.rows.length ? state.rows[idx].node.id : null;
    } else {
      state.sel = idx;
    }

    const frag = document.createDocumentFragment();
    state.rows.forEach((row) => frag.appendChild(rowEl(row)));
    rowsEl.textContent = '';
    rowsEl.appendChild(frag);

    emptyEl.hidden = state.rows.length > 0;
    if (!state.rows.length) renderEmpty();

    renderTitle(state.rows.length);
    renderDetail();
  }

  /* ------------------------------ detail ------------------------------ */

  function detailPropHtml(node) {
    if (!Org.hasPropertiesDrawer(node)) return '';
    const rows = node.properties.length
      ? node.properties.map((p) => '<tr><td>' + esc(p.key) + '</td><td>' + esc(p.value) + '</td></tr>').join('')
      : '<tr><td colspan="2">Empty drawer</td></tr>';
    return '<div class="detail-section"><h3>Properties (read only)</h3><table class="props">' + rows + '</table></div>';
  }

  function stateButtons(node) {
    const options = [null].concat(Org.ALL_KEYWORDS);
    return options.map((kw) => {
      const label = kw || 'none';
      const on = node.keyword === kw;
      return '<button type="button" class="state-btn' + (on ? ' on' : '') + '" data-act="kw" data-value="' + (kw || '') + '">' + esc(label) + '</button>';
    }).join('');
  }

  function renderDetail() {
    if (!state.doc) return;
    const node = state.selId ? byId(state.selId) : null;
    if (!node) {
      detailEl.classList.remove('open');
      detailEl.innerHTML = '<div class="detail-empty"><h2>No heading selected</h2>' +
        '<p>Move with <kbd>j</kbd> and <kbd>k</kbd>. Press <kbd>Enter</kbd> to open a heading here, ' +
        '<kbd>e</kbd> to edit its title, <kbd>t</kbd> to change its state, <kbd>s</kbd> or <kbd>d</kbd> for dates, ' +
        '<kbd>c</kbd> for a child, <kbd>r</kbd> to refile.</p>' +
        '<p><kbd>?</kbd> lists every key. <kbd>Esc</kbd> closes this panel.</p></div>';
      return;
    }

    detailEl.classList.toggle('open', state.detailFocus);
    const path = GTD.path(node).map((p) => p.title || '(untitled)').join(' / ');
    const d = Org.dates(node);
    const st = GTD.stats(node);
    const tags = node.tags.map((t) => '<span class="tag">' + esc(t) + '</span>').join('');

    const dateRow = (label, value, act, clearAct) => {
      const overdue = value && value <= today();
      const shown = value
        ? '<span class="value' + (overdue ? ' date-overdue' : '') + '">' + esc(value) + ' ' + esc(Org.dayName(value)) + '</span>'
        : '<span class="value none">not set</span>';
      return '<div class="date-row"><span class="label">' + label + '</span>' + shown +
        '<button type="button" class="btn" data-act="' + act + '">Set</button>' +
        (value ? '<button type="button" class="btn" data-act="' + clearAct + '">Clear</button>' : '') +
        '</div>';
    };

    detailEl.innerHTML =
      (path ? '<div class="detail-path">' + esc(path) + '</div>' : '') +
      '<h2 class="detail-title' + (GTD.isDone(node) ? ' is-done' : '') + '">' + esc(node.title || '(untitled)') + '</h2>' +
      '<div class="chip-row">' +
        '<span class="chip">' + '*'.repeat(node.level) + ' level ' + node.level + '</span>' +
        (node.priority ? '<span class="chip">priority ' + esc(node.priority) + '</span>' : '') +
        (node.children.length ? '<span class="chip">' + st.open + ' open / ' + st.total + ' children</span>' : '') +
        tags +
      '</div>' +
      '<div class="detail-section"><h3>State</h3><div class="state-grid">' + stateButtons(node) + '</div></div>' +
      '<div class="detail-section"><h3>Priority</h3><div class="state-grid">' +
        ['A', 'B', 'C'].map((p) => '<button type="button" class="state-btn' + (node.priority === p ? ' on' : '') + '" data-act="pri" data-value="' + p + '">' + p + '</button>').join('') +
        '<button type="button" class="state-btn' + (!node.priority ? ' on' : '') + '" data-act="pri" data-value="">none</button>' +
      '</div></div>' +
      '<div class="detail-section"><h3>Dates</h3>' +
        dateRow('SCHEDULED', d.scheduled, 'sched', 'clear-sched') +
        dateRow('DEADLINE', d.deadline, 'dead', 'clear-dead') +
        '<div class="date-row"><span class="label">CLOSED</span>' +
          (d.closed
            ? '<span class="value">' + esc(d.closed) + ' ' + esc(Org.dayName(d.closed)) + '</span>'
            : '<span class="value none">not set</span>') +
        '</div>' +
      '</div>' +
      '<div class="detail-section"><h3>Body</h3>' +
        '<textarea class="body-edit" id="bodyEdit" spellcheck="false" placeholder="Body text. The properties drawer is kept separately.">' + esc(Org.bodyTextForEditing(node)) + '</textarea>' +
        '<p class="hint-inline">Ctrl+Enter or the button saves. The properties drawer stays out of this text and is kept unchanged.</p>' +
        '<div class="detail-actions"><button type="button" class="btn" data-act="save-body">Save body</button></div>' +
      '</div>' +
      detailPropHtml(node) +
      '<div class="detail-section"><h3>Actions</h3><div class="detail-actions">' +
        '<button type="button" class="btn" data-act="child">Add child (c)</button>' +
        '<button type="button" class="btn" data-act="sibling">Add sibling (a)</button>' +
        '<button type="button" class="btn" data-act="refile">Refile (r)</button>' +
        '<button type="button" class="btn btn-danger" data-act="delete">Delete</button>' +
      '</div></div>';

    const body = $('#bodyEdit');
    if (body) {
      body.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          saveBody();
        }
        e.stopPropagation();
      });
    }
  }

  function saveBody() {
    const node = byId(state.selId);
    const body = $('#bodyEdit');
    if (!node || !body) return;
    if (body.value === Org.bodyTextForEditing(node)) {
      toast('Body unchanged');
      return;
    }
    mutate(() => Org.setBodyText(node, body.value));
    toast('Body saved');
  }

  /* ------------------------------ actions ----------------------------- */

  function actCycleTodo() {
    const node = current();
    if (!node) return;
    mutate(() => Org.cycleTodo(node));
    const after = byId(node.id);
    toast('State: ' + (after && after.keyword ? after.keyword : 'none'));
  }

  function actMarkDone() {
    const node = current();
    if (!node) return;
    mutate(() => Org.markDone(node));
    toast('Done, with a CLOSED: timestamp');
  }

  function actPriority(p) {
    const node = current();
    if (!node) return;
    mutate(() => Org.setPriority(node, node.priority === p ? null : p));
  }

  function actKeyword(kw) {
    const node = current();
    if (!node) return;
    mutate(() => {
      if (kw) Org.setKeyword(node, kw);
      else Org.setKeyword(node, null);
    });
  }

  function revealNode(id) {
    const node = byId(id);
    if (!node) return false;
    let p = node.parent;
    while (p) {
      delete state.collapsed[p.id];
      p = p.parent;
    }
    if (!state.rows.some((r) => r.node.id === id)) {
      state.view = 'all';
      state.query = '';
      searchEl.value = '';
      render();
    }
    selectById(id);
    return state.rows.some((r) => r.node.id === id);
  }

  function actAddChild() {
    const parent = current();
    let created = null;
    mutate(() => {
      created = Org.addChild(state.doc, parent, 'New heading');
      if (parent) delete state.collapsed[parent.id];
      state.selId = created.id;
    });
    if (revealNode(created.id)) startEdit(created.id);
  }

  function actAddSibling() {
    const node = current();
    let created = null;
    mutate(() => {
      created = Org.addSibling(state.doc, node, 'New heading');
      state.selId = created.id;
    });
    if (revealNode(created.id)) startEdit(created.id);
  }

  function startEdit(id) {
    const node = byId(id);
    if (!node) return;
    const row = rowsEl.querySelector('.row[data-id="' + id + '"]');
    if (!row) return;
    const titleEl = row.querySelector('.title');
    if (!titleEl) return;
    state.editing = id;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'title-edit';
    input.value = node.title;
    input.setAttribute('aria-label', 'Edit heading title');
    titleEl.replaceWith(input);
    input.focus();
    input.select();

    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      state.editing = null;
      const value = input.value.trim();
      if (commit && value !== node.title) {
        const live = byId(id);
        mutate(() => Org.setTitle(live, value));
      } else {
        render();
      }
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
  }

  function actDelete() {
    const node = current();
    if (!node) return;
    if (state.pendingDelete !== node.id) {
      state.pendingDelete = node.id;
      const kids = node.children.length;
      toast('Press Backspace again to delete "' + (node.title || 'untitled') + '"' +
        (kids ? ' and its ' + kids + ' child heading(s)' : '') + '.', 4000);
      clearTimeout(deleteTimer);
      deleteTimer = setTimeout(() => {
        state.pendingDelete = null;
        toastEl.hidden = true;
      }, 4200);
      return;
    }
    state.pendingDelete = null;
    mutate(() => {
      Org.removeNode(state.doc, node);
      state.selId = null;
    });
    toast('Deleted. Ctrl+Z undoes it.', 3500);
  }

  function openPrompt(kind) {
    const node = current();
    if (!node) return;
    const d = Org.dates(node);
    state.prompt = { kind, id: node.id };
    promptLabel.textContent = kind === 'scheduled' ? 'SCHEDULED' : 'DEADLINE';
    promptInput.value = (kind === 'scheduled' ? d.scheduled : d.deadline) || today();
    promptEl.hidden = false;
    promptInput.focus();
  }

  function closePrompt() {
    state.prompt = null;
    promptEl.hidden = true;
    rowsEl.focus();
  }

  function applyPrompt(value) {
    const p = state.prompt;
    if (!p) return;
    const node = byId(p.id);
    const iso = value || null;
    closePrompt();
    if (!node) return;
    mutate(() => {
      if (p.kind === 'scheduled') Org.setScheduled(node, iso);
      else Org.setDeadline(node, iso);
    });
    toast(iso ? p.kind.toUpperCase() + ': ' + iso : 'Date cleared');
  }

  function pickRefile() {
    if (!state.refile) return;
    const item = state.refile.items[state.refile.sel];
    if (!item) return;
    const node = state.refile.node;
    const target = item.node;
    closeRefile();
    let ok = false;
    mutate(() => {
      ok = Org.refile(state.doc, node, target);
      if (ok) {
        if (target) delete state.collapsed[target.id];
        state.selId = node.id;
      }
    });
    if (!ok) {
      toast('Cannot refile a heading under itself');
      return;
    }
    revealNode(node.id);
    toast(target ? 'Refiled under "' + (target.title || 'untitled') + '"' : 'Moved to top level');
  }

  /* ------------------------------ refile UI --------------------------- */

  function refileCandidates() {
    const node = state.refile.node;
    const out = [{ node: null, depth: 0 }];
    Org.walk(state.doc).forEach((candidate) => {
      if (candidate === node || Org.isDescendantOf(candidate, node)) return;
      out.push({ node: candidate, depth: Math.max(0, candidate.level - 1) });
    });
    return out;
  }

  function updateRefileList() {
    const r = state.refile;
    if (!r) return;
    const q = r.filter.trim().toLowerCase();
    r.items = refileCandidates().filter((item) => {
      if (!q) return true;
      const label = item.node ? item.node.title + ' ' + item.node.tags.join(' ') : 'top level';
      return label.toLowerCase().indexOf(q) >= 0;
    });
    if (r.sel >= r.items.length) r.sel = Math.max(0, r.items.length - 1);
    refileListEl.textContent = '';
    r.items.forEach((item, i) => {
      const el = document.createElement('div');
      el.className = 'refile-item' + (i === r.sel ? ' sel' : '');
      el.style.paddingLeft = 8 + item.depth * 12 + 'px';
      if (item.node) {
        el.innerHTML = (item.node.keyword ? '<span class="kw kw-' + item.node.keyword + '">' + esc(item.node.keyword) + '</span>' : '') +
          '<span class="title">' + esc(item.node.title || '(untitled)') + '</span>' +
          (item.node.tags.length ? '<span class="tags">' + item.node.tags.map((t) => '<span class="tag">' + esc(t) + '</span>').join('') + '</span>' : '');
        el.addEventListener('click', () => {
          r.sel = i;
          pickRefile();
        });
      } else {
        el.innerHTML = '<span class="title">Top level</span>';
        el.addEventListener('click', () => {
          r.sel = i;
          pickRefile();
        });
      }
      refileListEl.appendChild(el);
    });
    const selEl = refileListEl.querySelector('.refile-item.sel');
    if (selEl) selEl.scrollIntoView({ block: 'nearest' });
  }

  function openRefile() {
    const node = current();
    if (!node) return;
    state.refile = { node, filter: '', sel: 0, items: [] };
    refileOverlay.hidden = false;
    refileInput.value = '';
    updateRefileList();
    refileInput.focus();
  }

  function closeRefile() {
    state.refile = null;
    refileOverlay.hidden = true;
    refileListEl.textContent = '';
    rowsEl.focus();
  }

  /* ------------------------------ help -------------------------------- */

  function openHelp() {
    helpOverlay.hidden = false;
    $('#helpClose').focus();
  }

  function closeHelp() {
    helpOverlay.hidden = true;
    rowsEl.focus();
  }

  function onEscape(e) {
    if (state.prompt) {
      closePrompt();
      e.preventDefault();
      return;
    }
    if (state.refile) {
      closeRefile();
      e.preventDefault();
      return;
    }
    if (!helpOverlay.hidden) {
      closeHelp();
      e.preventDefault();
      return;
    }
    const t = e.target;
    if (t && t.id === 'search') {
      searchEl.value = '';
      state.query = '';
      render();
      t.blur();
      e.preventDefault();
      return;
    }
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
      t.blur();
      e.preventDefault();
      return;
    }
    if (state.detailFocus) {
      state.detailFocus = false;
      renderDetail();
      e.preventDefault();
      return;
    }
    if (state.query) {
      searchEl.value = '';
      state.query = '';
      render();
      e.preventDefault();
    }
  }

  /* ------------------------------ keyboard ---------------------------- */

  function isTyping(el) {
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      onEscape(e);
      return;
    }

    if (!helpOverlay.hidden) {
      if (e.key === '?' || e.key === 'q') {
        closeHelp();
        e.preventDefault();
      }
      return;
    }

    if (state.refile) return; // the refile input handles its keys

    if (isTyping(e.target)) {
      if (e.target === searchEl && (e.key === 'ArrowDown' || e.key === 'Enter')) {
        e.preventDefault();
        setSel(0);
        rowsEl.focus();
      }
      return;
    }

    if (state.prompt) return;

    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      }
      return;
    }
    if (e.altKey) return;

    const key = e.key;
    if (key === 'j' || key === 'ArrowDown') {
      e.preventDefault();
      setSel(state.sel + 1);
    } else if (key === 'k' || key === 'ArrowUp') {
      e.preventDefault();
      setSel(state.sel - 1);
    } else if (key === 'g') {
      e.preventDefault();
      setSel(0);
    } else if (key === 'G') {
      e.preventDefault();
      setSel(state.rows.length - 1);
    } else if (key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) setFoldAll(Object.keys(state.collapsed).length === 0);
      else {
        const node = current();
        if (node && node.children.length) toggleFold(node.id);
      }
    } else if (key === 'ArrowRight') {
      e.preventDefault();
      const node = current();
      if (node) {
        delete state.collapsed[node.id];
        if (state.view === 'all') render();
      }
    } else if (key === 'ArrowLeft') {
      e.preventDefault();
      const node = current();
      if (node && node.children.length) {
        state.collapsed[node.id] = true;
        if (state.view === 'all') render();
      }
    } else if (key === 'Enter') {
      e.preventDefault();
      const node = current();
      if (!node) return;
      if (node.children.length) delete state.collapsed[node.id];
      state.detailFocus = true;
      if (state.view === 'all') render();
      else renderDetail();
    } else if (key === 'q') {
      state.detailFocus = false;
      renderDetail();
    } else if (key === 'e') {
      e.preventDefault();
      if (state.selId) startEdit(state.selId);
    } else if (key === 'c') {
      e.preventDefault();
      actAddChild();
    } else if (key === 'a') {
      e.preventDefault();
      actAddSibling();
    } else if (key === 't') {
      e.preventDefault();
      actCycleTodo();
    } else if (key === 'x') {
      e.preventDefault();
      actMarkDone();
    } else if (key === 'A' || key === 'B' || key === 'C') {
      e.preventDefault();
      actPriority(key);
    } else if (key === '0') {
      e.preventDefault();
      const node = current();
      if (node) mutate(() => Org.setPriority(node, null));
    } else if (key === 's') {
      e.preventDefault();
      openPrompt('scheduled');
    } else if (key === 'd') {
      e.preventDefault();
      openPrompt('deadline');
    } else if (key === 'r') {
      e.preventDefault();
      openRefile();
    } else if (key === 'H') {
      e.preventDefault();
      state.hideDone = !state.hideDone;
      hideDoneEl.checked = state.hideDone;
      render();
    } else if (key === 'Backspace' || key === 'Delete') {
      e.preventDefault();
      actDelete();
    } else if (key === '/') {
      e.preventDefault();
      searchEl.focus();
      searchEl.select();
    } else if (key === '?') {
      e.preventDefault();
      openHelp();
    }
  }

  /* ------------------------------- wiring ----------------------------- */

  function refresh() {
    searchEl.value = state.query;
    hideDoneEl.checked = state.hideDone;
    render();
  }

  function bind() {
    document.addEventListener('keydown', onKeyDown);

    searchEl.addEventListener('input', () => {
      state.query = searchEl.value;
      state.selId = null;
      state.sel = 0;
      render();
    });

    hideDoneEl.addEventListener('change', () => {
      state.hideDone = hideDoneEl.checked;
      render();
    });

    rowsEl.addEventListener('focus', () => {
      if (!rowsEl.querySelector('.row.sel') && state.rows.length) setSel(0);
    });

    detailEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      const value = btn.dataset.value;
      if (act === 'kw') actKeyword(value || null);
      else if (act === 'pri') actPriority(value);
      else if (act === 'sched') openPrompt('scheduled');
      else if (act === 'dead') openPrompt('deadline');
      else if (act === 'clear-sched') applyPromptTo('scheduled', null);
      else if (act === 'clear-dead') applyPromptTo('deadline', null);
      else if (act === 'save-body') saveBody();
      else if (act === 'child') actAddChild();
      else if (act === 'sibling') actAddSibling();
      else if (act === 'refile') openRefile();
      else if (act === 'delete') actDelete();
    });

    $('#keyBubble').addEventListener('click', openHelp);
    $('#btnHelp').addEventListener('click', openHelp);
    $('#helpClose').addEventListener('click', closeHelp);
    helpOverlay.addEventListener('click', (e) => {
      if (e.target === helpOverlay) closeHelp();
    });

    $('#btnExport').addEventListener('click', exportFile);
    $('#btnImport').addEventListener('click', () => $('#file').click());
    $('#file').addEventListener('change', importFile);

    $('#refileClose').addEventListener('click', closeRefile);
    refileOverlay.addEventListener('click', (e) => {
      if (e.target === refileOverlay) closeRefile();
    });
    refileInput.addEventListener('input', () => {
      if (state.refile) {
        state.refile.filter = refileInput.value;
        state.refile.sel = 0;
        updateRefileList();
      }
    });
    refileInput.addEventListener('keydown', (e) => {
      if (!state.refile) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRefile();
      } else if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        state.refile.sel = Math.max(0, state.refile.sel - 1);
        updateRefileList();
      } else if (e.key === 'ArrowDown' || e.key === 'Tab') {
        e.preventDefault();
        state.refile.sel = Math.min(state.refile.items.length - 1, state.refile.sel + 1);
        updateRefileList();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.refile.sel = Math.max(0, state.refile.sel - 1);
        updateRefileList();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        pickRefile();
      }
    });

    promptForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (promptInput.value) applyPrompt(promptInput.value);
      else toast('Pick a date, or press Clear');
    });
    promptInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePrompt();
      }
      e.stopPropagation();
    });
    $('#promptCancel').addEventListener('click', closePrompt);
    $('#promptClear').addEventListener('click', () => applyPrompt(null));

    window.addEventListener('pagehide', flushSave);

    Store.onChange((text) => {
      if (!state.doc || text === state.text) return;
      state.text = text;
      lastSaved = text;
      const doc = Org.parse(text);
      state.doc = doc;
      state.collapsed = {};
      state.selId = null;
      render();
      toast('File changed in another tab');
    });
  }

  function applyPromptTo(kind, value) {
    const node = byId(state.selId);
    if (!node) return;
    mutate(() => {
      if (kind === 'scheduled') Org.setScheduled(node, value);
      else Org.setDeadline(node, value);
    });
    toast(value ? kind.toUpperCase() + ': ' + value : 'Date cleared');
  }

  function exportFile() {
    if (!state.doc) return;
    const text = Org.serialize(state.doc);
    state.text = text;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = state.filename || 'todo.org';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    const headings = Org.walk(state.doc).length;
    toast('Exported ' + a.download + ' (' + headings + ' headings)');
  }

  function importFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const headings = Org.walk(Org.parse(text)).length;
      if (!window.confirm('Replace the current file with "' + file.name + '" (' + headings + ' headings)? Export first if you need a copy.')) return;
      loadText(text, file.name || 'todo.org');
      scheduleSave();
      toast('Imported ' + file.name + ' (' + headings + ' headings)');
    };
    reader.onerror = () => toast('Could not read that file');
    reader.readAsText(file);
  }

  /* -------------------------------- init ------------------------------ */

  Store.load()
    .then((res) => {
      const text = res.text && res.text.trim() ? res.text : seedText();
      state.filename = res.filename || 'todo.org';
      if (!res.text || !res.text.trim()) {
        state.text = text;
        lastSaved = text;
        state.doc = Org.parse(text);
        return Store.save(text, state.filename).then(() => {
          state.sel = 0;
          render();
        });
      }
      state.text = text;
      lastSaved = text;
      state.doc = Org.parse(text);
      if (!state.doc.nodes.length) state.sel = 0;
      return null;
    })
    .then(() => {
      bind();
      refresh();
      rowsEl.focus();
    })
    .catch((err) => {
      document.body.innerHTML = '<pre style="padding:20px">Could not load the org file: ' + esc(err.message) + '</pre>';
    });
})();
