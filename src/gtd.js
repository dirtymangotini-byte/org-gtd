/*
 * gtd.js - the GTD views, built on the parsed org tree.
 * Views are pure functions so they can be tested without a browser.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./org.js'));
  else root.GTD = factory(root.Org);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Org) {
  'use strict';

  const VIEWS = ['inbox', 'next', 'today', 'waiting', 'someday', 'agenda', 'projects', 'done', 'all'];

  const isDone = (node) => node.keyword === 'DONE';

  function stats(node) {
    let open = 0;
    let done = 0;
    for (const child of node.children) {
      if (isDone(child)) done++;
      else open++;
      const sub = stats(child);
      open += sub.open;
      done += sub.done;
    }
    return { open, done, total: open + done };
  }

  function ownStats(node) {
    let open = 0;
    let done = 0;
    for (const child of node.children) {
      if (isDone(child)) done++;
      else open++;
    }
    return { open, done, total: open + done };
  }

  /** Earliest date that matters for a view, or null. */
  function sortKey(node, today, windowEnd) {
    const d = Org.dates(node);
    const dates = [d.scheduled, d.deadline].filter(Boolean);
    if (!dates.length) return null;
    let use = dates;
    if (windowEnd) {
      use = dates.filter((x) => x >= today && x <= windowEnd);
      if (!use.length) return null;
    }
    return use.sort()[0];
  }

  function inWindow(node, today, days) {
    const d = Org.dates(node);
    const end = Org.addDays(today, days);
    return [d.scheduled, d.deadline].some((x) => x && x >= today && x <= end);
  }

  function dueTodayOrOverdue(node, today) {
    const d = Org.dates(node);
    return [d.scheduled, d.deadline].some((x) => x && x <= today);
  }

  function isSomeday(node) {
    return node.keyword === 'SOMEDAY' || node.tags.indexOf('someday') >= 0;
  }

  /** Does this view contain the node? Ignore hide-done here; the views decide. */
  function matches(node, view, today) {
    if (view === 'all') return true;
    if (view === 'done') return isDone(node);
    if (isDone(node)) return false;
    switch (view) {
      case 'inbox':
        return !node.keyword;
      case 'next':
        return node.keyword === 'NEXT';
      case 'waiting':
        return node.keyword === 'WAITING';
      case 'someday':
        return isSomeday(node);
      case 'today':
        return dueTodayOrOverdue(node, today);
      case 'agenda':
        return inWindow(node, today, 7);
      case 'projects':
        return stats(node).open > 0;
      default:
        return false;
    }
  }

  function sortRows(nodes, today, windowEnd) {
    const decorated = nodes.map((node, i) => ({
      node,
      i,
      key: sortKey(node, today, windowEnd)
    }));
    decorated.sort((a, b) => {
      if (a.key && b.key && a.key !== b.key) return a.key < b.key ? -1 : 1;
      if (a.key && !b.key) return -1;
      if (!a.key && b.key) return 1;
      return a.i - b.i;
    });
    return decorated.map((x) => x.node);
  }

  /** Headings for one view, in display order. */
  function list(doc, view, opts) {
    opts = opts || {};
    const today = opts.today || Org.todayISO();
    let nodes = Org.walk(doc).filter((n) => matches(n, view, today));
    if (view === 'today') nodes = sortRows(nodes, today, null);
    else if (view === 'agenda') nodes = sortRows(nodes, today, Org.addDays(today, 7));
    return nodes;
  }

  /** Counts for the sidebar. One walk of the tree. */
  function counts(doc, opts) {
    opts = opts || {};
    const today = opts.today || Org.todayISO();
    const out = { all: 0, inbox: 0, next: 0, today: 0, waiting: 0, someday: 0, agenda: 0, projects: 0, done: 0 };
    for (const node of Org.walk(doc)) {
      out.all++;
      for (const view of ['inbox', 'next', 'today', 'waiting', 'someday', 'agenda', 'projects', 'done']) {
        if (matches(node, view, today)) out[view]++;
      }
    }
    return out;
  }

  /**
   * Rows for the full tree: [{node, depth}], honoring folds and hide-done.
   */
  function flat(doc, opts) {
    opts = opts || {};
    const hideDone = opts.hideDone !== false;
    const collapsed = opts.collapsed || {};
    const rows = [];
    (function visit(nodes, depth) {
      for (const node of nodes) {
        if (hideDone && isDone(node)) continue;
        rows.push({ node, depth });
        if (!collapsed[node.id]) visit(node.children, depth + 1);
      }
    })(doc.nodes, 0);
    return rows;
  }

  /** Search titles, tags, body text and property values. */
  function search(doc, query) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return [];
    return Org.walk(doc).filter((node) => {
      const props = node.properties.map((p) => p.key + ' ' + p.value).join(' ');
      const haystack = [node.title, node.tags.join(' '), node.body.join(' '), props].join(' ').toLowerCase();
      return haystack.indexOf(needle) >= 0;
    });
  }

  /** Ancestors from the root down to the parent. */
  function path(node) {
    const out = [];
    let p = node.parent;
    while (p) {
      out.unshift(p);
      p = p.parent;
    }
    return out;
  }

  return {
    VIEWS,
    isDone,
    stats,
    ownStats,
    matches,
    list,
    counts,
    flat,
    search,
    path,
    isSomeday,
    inWindow,
    dueTodayOrOverdue
  };
});
