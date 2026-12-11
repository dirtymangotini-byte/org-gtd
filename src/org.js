/*
 * org.js - parse and write Org mode text, and edit its tree.
 *
 * The text is the source of truth. The parser keeps the raw heading line,
 * the raw planning line and every body line, so an untouched document
 * writes back byte for byte. Lines the parser does not understand stay in
 * the body verbatim.
 *
 * Works as a classic browser script (window.Org) and as a CommonJS module.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Org = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TODO_KEYWORDS = ['TODO', 'NEXT', 'WAITING', 'SOMEDAY'];
  const DONE_KEYWORDS = ['DONE'];
  const ALL_KEYWORDS = TODO_KEYWORDS.concat(DONE_KEYWORDS);
  // Order used by the `t` key. null means "no keyword".
  const TODO_CYCLE = ['TODO', 'NEXT', 'WAITING', 'SOMEDAY', 'DONE', null];
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const HEADING_RE = /^(\*+)(?:[ \t]+(.*))?$/;
  const TAGS_RE = /(?:^|[ \t])(:[\w@#%]+(?::[\w@#%]+)*:)[ \t]*$/;
  const PLANNING_RE = /(?:^|[ \t])(SCHEDULED|DEADLINE|CLOSED):[ \t]*(<[^<>\n]+>|\[[^\[\]\n]+\])[ \t]*$/;
  const PLANNING_ALL_RE = /(SCHEDULED|DEADLINE|CLOSED):[ \t]*(<[^<>\n]+>|\[[^\[\]\n]+\])/g;
  const KEYWORD_RE = new RegExp('^(' + ALL_KEYWORDS.join('|') + ')(?=[ \\t]|$)');
  const PRIORITY_RE = /^\[#([^\]\s])\](?=[ \t]|$)/;
  const PROPERTY_RE = /^[ \t]*:([^\s:]+):[ \t]*(.*)$/;
  const DRAWER_START_RE = /^[ \t]*:PROPERTIES:[ \t]*$/i;
  const DRAWER_END_RE = /^[ \t]*:END:[ \t]*$/i;

  let seq = 0;
  const newId = () => 'h' + (++seq);

  /* ------------------------------ dates ------------------------------ */

  const pad2 = (n) => (n < 10 ? '0' : '') + n;

  function parseISODate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return null;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  }

  function isoOfUTC(d) {
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  /** Today in the user's local time zone, as YYYY-MM-DD. */
  function todayISO(now) {
    const d = now ? new Date(now) : new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function dayName(iso) {
    const d = parseISODate(iso);
    return d ? DAY_NAMES[d.getUTCDay()] : '';
  }

  function addDays(iso, n) {
    const d = parseISODate(iso);
    if (!d) return iso;
    d.setUTCDate(d.getUTCDate() + n);
    return isoOfUTC(d);
  }

  /** Build an org timestamp: <2026-12-11 Fri> or [2026-12-11 Fri 09:30]. */
  function formatStamp(iso, opts) {
    opts = opts || {};
    const active = opts.active !== false;
    let inner = iso + ' ' + dayName(iso);
    if (opts.time) inner += ' ' + opts.time;
    return (active ? '<' : '[') + inner + (active ? '>' : ']');
  }

  function parseStamp(raw) {
    const text = String(raw || '');
    const active = text.charAt(0) === '<';
    const inner = text.replace(/^[<\[]/, '').replace(/[>\]]$/, '').trim();
    const dm = /(\d{4})-(\d{2})-(\d{2})/.exec(inner);
    const tm = /(?:^|\s)(\d{1,2}):(\d{2})(?:\s|$)/.exec(inner);
    return {
      raw: text,
      active,
      date: dm ? dm[1] + '-' + dm[2] + '-' + dm[3] : null,
      time: tm ? pad2(+tm[1]) + ':' + tm[2] : null
    };
  }

  /* --------------------------- heading parse -------------------------- */

  function parseHeadingLine(line) {
    const hm = HEADING_RE.exec(line);
    const level = hm ? hm[1].length : 1;
    let rest = (hm && hm[2]) || '';
    if (!hm) rest = String(line || '');
    rest = rest.replace(/[ \t]+$/, '');

    let tags = [];
    const tm = TAGS_RE.exec(rest);
    if (tm) {
      tags = tm[1].split(':').filter(Boolean);
      rest = rest.slice(0, tm.index).replace(/[ \t]+$/, '');
    }

    // Planning cookies may sit at the end of the heading line, after tags.
    const headingPlanning = [];
    let pm;
    while ((pm = PLANNING_RE.exec(rest))) {
      const st = parseStamp(pm[2]);
      headingPlanning.unshift({
        type: pm[1],
        raw: st.raw,
        date: st.date,
        time: st.time,
        active: st.active
      });
      rest = rest.slice(0, pm.index).replace(/[ \t]+$/, '');
    }

    let keyword = null;
    let priority = null;
    const km = KEYWORD_RE.exec(rest);
    if (km) {
      keyword = km[1];
      rest = rest.slice(keyword.length).replace(/^[ \t]+/, '');
    }
    const prm = PRIORITY_RE.exec(rest);
    if (prm) {
      priority = prm[1];
      rest = rest.slice(prm[0].length).replace(/^[ \t]+/, '');
    }

    return { level, title: rest.replace(/[ \t]+$/, ''), keyword, priority, tags, headingPlanning };
  }

  function parsePlanningEntries(line) {
    const out = [];
    let m;
    PLANNING_ALL_RE.lastIndex = 0;
    while ((m = PLANNING_ALL_RE.exec(line))) {
      const st = parseStamp(m[2]);
      out.push({ type: m[1], raw: st.raw, date: st.date, time: st.time, active: st.active });
    }
    return out;
  }

  function isPlanningLine(line) {
    if (!/(?:SCHEDULED|DEADLINE|CLOSED):/.test(line)) return false;
    const rest = String(line).replace(PLANNING_ALL_RE, '').replace(/[ \t]+/g, '');
    return rest === '';
  }

  function parseProperties(body) {
    const start = body.findIndex((l) => DRAWER_START_RE.test(l));
    if (start < 0) return [];
    const props = [];
    for (let i = start + 1; i < body.length; i++) {
      if (DRAWER_END_RE.test(body[i])) return props;
      const m = PROPERTY_RE.exec(body[i]);
      if (m) props.push({ key: m[1], value: (m[2] || '').replace(/[ \t]+$/, '') });
    }
    return [];
  }

  /* ------------------------------- parse ------------------------------ */

  function normalizeText(text) {
    return String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  }

  function makeNode(level, headingRaw, fields) {
    return {
      id: newId(),
      level,
      headingRaw,
      title: fields.title,
      keyword: fields.keyword,
      priority: fields.priority,
      tags: fields.tags.slice(),
      headingPlanning: (fields.headingPlanning || []).map((p) => Object.assign({}, p)),
      planning: [],
      planningLines: [],
      properties: [],
      body: [],
      children: [],
      parent: null,
      dirtyHeading: false,
      dirtyPlanning: false
    };
  }

  /**
   * Parse an org document into a tree.
   * @returns {{preamble: string[], nodes: object[], endsWithNewline: boolean}}
   */
  function parse(text) {
    const src = normalizeText(text);
    const doc = { preamble: [], nodes: [], endsWithNewline: src.endsWith('\n') };
    const lines = src === '' ? [] : src.split('\n');
    if (doc.endsWithNewline) lines.pop();

    const stack = [];
    let current = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const hm = HEADING_RE.exec(line);
      if (hm) {
        const fields = parseHeadingLine(line);
        const node = makeNode(hm[1].length, line, fields);
        while (stack.length && stack[stack.length - 1].level >= node.level) stack.pop();
        const parent = stack.length ? stack[stack.length - 1] : null;
        node.parent = parent;
        if (parent) parent.children.push(node);
        else doc.nodes.push(node);
        stack.push(node);
        current = node;
        continue;
      }
      if (!current) {
        doc.preamble.push(line);
        continue;
      }
      // One or more planning lines directly under the heading.
      if (current.body.length === 0 && isPlanningLine(line)) {
        current.planningLines.push(line);
        current.planning = current.planning.concat(parsePlanningEntries(line));
        continue;
      }
      current.body.push(line);
    }

    walk(doc).forEach((node) => {
      node.properties = parseProperties(node.body);
    });

    return doc;
  }

  /* ------------------------------ walking ----------------------------- */

  /** All headings, in file order. */
  function walk(doc) {
    const out = [];
    (function visit(nodes) {
      for (let i = 0; i < nodes.length; i++) {
        out.push(nodes[i]);
        visit(nodes[i].children);
      }
    })(doc.nodes);
    return out;
  }

  function isDescendantOf(node, maybeAncestor) {
    let p = node.parent;
    while (p) {
      if (p === maybeAncestor) return true;
      p = p.parent;
    }
    return false;
  }

  function findPlanning(node, type) {
    for (const p of node.planning) if (p.type === type) return p;
    for (const p of node.headingPlanning) if (p.type === type) return p;
    return null;
  }

  function dates(node) {
    const s = findPlanning(node, 'SCHEDULED');
    const d = findPlanning(node, 'DEADLINE');
    const c = findPlanning(node, 'CLOSED');
    return {
      scheduled: s ? s.date : null,
      deadline: d ? d.date : null,
      closed: c ? c.date : null
    };
  }

  /* ------------------------------ writing ----------------------------- */

  function stampText(entry) {
    return entry.raw;
  }

  function headingText(node) {
    if (!node.dirtyHeading && node.headingRaw != null) return node.headingRaw;
    const parts = [];
    if (node.keyword) parts.push(node.keyword);
    if (node.priority) parts.push('[#' + node.priority + ']');
    if (node.title) parts.push(node.title);
    for (const p of node.headingPlanning) parts.push(p.type + ': ' + stampText(p));
    if (node.tags.length) parts.push(node.tags.map((t) => ':' + t).join('') + ':');
    return '*'.repeat(node.level) + (parts.length ? ' ' + parts.join(' ') : '');
  }

  function planningText(node) {
    // Only the planning line. Cookies on the heading line are written by headingText.
    const order = ['SCHEDULED', 'DEADLINE', 'CLOSED'];
    const parts = [];
    for (const type of order) {
      const e = node.planning.find((p) => p.type === type);
      if (e) parts.push(type + ': ' + stampText(e));
    }
    return parts.join(' ');
  }

  function writeNode(node, out) {
    out.push(headingText(node));
    if (node.planningLines.length && !node.dirtyPlanning) {
      for (const line of node.planningLines) out.push(line);
    } else {
      const pt = planningText(node);
      if (pt) out.push(pt);
    }
    for (const line of node.body) out.push(line);
    for (const child of node.children) writeNode(child, out);
  }

  /** Write the tree back to org text. */
  function serialize(doc) {
    const out = doc.preamble.slice();
    for (const node of doc.nodes) writeNode(node, out);
    let text = out.join('\n');
    if (doc.endsWithNewline && out.length) text += '\n';
    return text;
  }

  /* ----------------------------- mutations ---------------------------- */

  function detach(doc, node) {
    const siblings = node.parent ? node.parent.children : doc.nodes;
    const i = siblings.indexOf(node);
    if (i >= 0) siblings.splice(i, 1);
  }

  function setTitle(node, title) {
    node.title = String(title == null ? '' : title).replace(/[\n\r]+/g, ' ').trim();
    node.dirtyHeading = true;
    return node;
  }

  function setKeyword(node, keyword) {
    node.keyword = keyword && ALL_KEYWORDS.indexOf(keyword) >= 0 ? keyword : null;
    node.dirtyHeading = true;
    return node;
  }

  function cycleTodo(node, now) {
    const i = TODO_CYCLE.indexOf(node.keyword);
    const next = TODO_CYCLE[(i + 1) % TODO_CYCLE.length];
    setKeyword(node, next);
    if (next === 'DONE' && !findPlanning(node, 'CLOSED')) setClosed(node, now);
    return node;
  }

  function setPriority(node, priority) {
    const p = priority ? String(priority).toUpperCase() : null;
    node.priority = p && /^[A-Z0-9]$/.test(p) ? p : null;
    node.dirtyHeading = true;
    return node;
  }

  function setTags(node, tags) {
    const seen = {};
    const out = [];
    (tags || []).forEach((t) => {
      const clean = String(t).trim().replace(/^:|:$/g, '');
      if (!clean || !/^[\w@#%]+$/.test(clean) || seen[clean]) return;
      seen[clean] = true;
      out.push(clean);
    });
    node.tags = out;
    node.dirtyHeading = true;
    return node;
  }

  function addTag(node, tag) {
    return setTags(node, node.tags.concat([tag]));
  }

  function removeTag(node, tag) {
    return setTags(node, node.tags.filter((t) => t !== tag));
  }

  function takePlanning(node, type) {
    if (node.headingPlanning.some((p) => p.type === type)) node.dirtyHeading = true;
    node.headingPlanning = node.headingPlanning.filter((p) => p.type !== type);
    node.planning = node.planning.filter((p) => p.type !== type);
  }

  function setPlanningDate(node, type, iso) {
    takePlanning(node, type);
    if (iso) {
      const active = type !== 'CLOSED';
      node.planning.push({
        type,
        raw: formatStamp(iso, { active }),
        date: iso,
        time: null,
        active
      });
    }
    node.dirtyPlanning = true;
    return node;
  }

  function setScheduled(node, iso) {
    return setPlanningDate(node, 'SCHEDULED', iso || null);
  }

  function setDeadline(node, iso) {
    return setPlanningDate(node, 'DEADLINE', iso || null);
  }

  function setClosed(node, now) {
    const d = now ? new Date(now) : new Date();
    const iso = todayISO(d);
    const time = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    takePlanning(node, 'CLOSED');
    node.planning.push({
      type: 'CLOSED',
      raw: formatStamp(iso, { active: false, time }),
      date: iso,
      time,
      active: false
    });
    node.dirtyPlanning = true;
    return node;
  }

  function markDone(node, now) {
    setKeyword(node, 'DONE');
    setClosed(node, now);
    return node;
  }

  function setBody(node, text) {
    const body = normalizeText(text).split('\n');
    while (body.length && body[body.length - 1].trim() === '') body.pop();
    node.body = body;
    node.properties = parseProperties(body);
    return node;
  }

  /**
   * Split the properties drawer out of the body.
   * lines: the body without the drawer, start: its old index, drawer: its lines.
   */
  function splitPropertiesDrawer(bodyLines) {
    const lines = bodyLines || [];
    const start = lines.findIndex((line) => DRAWER_START_RE.test(line));
    if (start < 0) return { lines: lines.slice(), start: -1, drawer: [] };
    let end = -1;
    for (let i = start + 1; i < lines.length; i++) {
      if (DRAWER_END_RE.test(lines[i])) {
        end = i;
        break;
      }
    }
    if (end < 0) return { lines: lines.slice(), start: -1, drawer: [] };
    return {
      lines: lines.slice(0, start).concat(lines.slice(end + 1)),
      start,
      drawer: lines.slice(start, end + 1)
    };
  }

  function hasPropertiesDrawer(node) {
    return splitPropertiesDrawer(node.body).drawer.length > 0;
  }

  /** Body text for the editor: the drawer is shown on its own instead. */
  function bodyTextForEditing(node) {
    return splitPropertiesDrawer(node.body).lines.join('\n');
  }

  /** Remove every properties drawer from typed lines, so it cannot be broken or copied. */
  function stripPropertiesDrawers(lines) {
    const out = [];
    let inside = false;
    for (const line of lines) {
      if (!inside && DRAWER_START_RE.test(line)) {
        inside = true;
        continue;
      }
      if (inside) {
        if (DRAWER_END_RE.test(line)) inside = false;
        continue;
      }
      out.push(line);
    }
    return out;
  }

  /**
   * Replace the editable body text and put the original properties drawer back
   * at its old place. The drawer can never be edited, broken or duplicated.
   */
  function setBodyText(node, text) {
    const split = splitPropertiesDrawer(node.body);
    const lines = stripPropertiesDrawers(normalizeText(text).split('\n'));
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    if (split.drawer.length) {
      const at = split.start < 0 ? lines.length : Math.min(split.start, lines.length);
      lines.splice(at, 0, ...split.drawer);
    }
    node.body = lines;
    node.properties = parseProperties(lines);
    return node;
  }

  function makeFreshNode(level, title, opts) {
    opts = opts || {};
    return {
      id: newId(),
      level,
      headingRaw: null,
      title: title ? String(title) : '',
      keyword: opts.keyword && ALL_KEYWORDS.indexOf(opts.keyword) >= 0 ? opts.keyword : null,
      priority: null,
      tags: (opts.tags || []).slice(),
      headingPlanning: [],
      planning: !opts.scheduled ? [] : [{
        type: 'SCHEDULED',
        raw: formatStamp(opts.scheduled, { active: true }),
        date: opts.scheduled,
        time: null,
        active: true
      }],
      planningLines: [],
      properties: [],
      body: [],
      children: [],
      parent: null,
      dirtyHeading: true,
      dirtyPlanning: true
    };
  }

  function attach(doc, node, parent) {
    node.parent = parent || null;
    (parent ? parent.children : doc.nodes).push(node);
    doc.endsWithNewline = true;
    return node;
  }

  function addChild(doc, parent, title, opts) {
    const level = parent ? parent.level + 1 : 1;
    const node = makeFreshNode(level, title, opts);
    return attach(doc, node, parent || null);
  }

  function addSibling(doc, node, title, opts) {
    const level = node ? node.level : 1;
    const fresh = makeFreshNode(level, title, opts);
    const parent = node ? node.parent : null;
    const siblings = parent ? parent.children : doc.nodes;
    const i = node ? siblings.indexOf(node) : siblings.length - 1;
    fresh.parent = parent || null;
    siblings.splice(i + 1, 0, fresh);
    doc.endsWithNewline = true;
    return fresh;
  }

  function removeNode(doc, node) {
    detach(doc, node);
    node.parent = null;
    return node;
  }

  function shiftLevels(node, delta) {
    if (!delta) return;
    node.level = Math.max(1, node.level + delta);
    node.dirtyHeading = true;
    node.children.forEach((c) => shiftLevels(c, delta));
  }

  /** Move a heading (with its subtree) under another heading, or to top level. */
  function refile(doc, node, target) {
    if (!node) return false;
    if (target === node || (target && isDescendantOf(target, node))) return false;
    detach(doc, node);
    const parent = target || null;
    shiftLevels(node, (parent ? parent.level + 1 : 1) - node.level);
    node.parent = parent;
    (parent ? parent.children : doc.nodes).push(node);
    return true;
  }

  /**
   * Add captured org text at the end of the document.
   * A first line with no stars gets one star. Returns the new top-level nodes.
   */
  function appendCapture(doc, raw) {
    let text = normalizeText(raw).replace(/[ \t]+$/gm, '');
    text = text.replace(/^\n+/, '').replace(/\n+$/, '');
    if (!text.trim()) return [];
    const lines = text.split('\n');
    if (!/^\*+[ \t]/.test(lines[0])) lines[0] = '* ' + lines[0].replace(/^[ \t]+/, '');
    const sub = parse(lines.join('\n'));
    const added = sub.nodes.slice();
    added.forEach((node) => {
      node.parent = null;
      doc.nodes.push(node);
    });
    if (added.length) doc.endsWithNewline = true;
    return added;
  }

  function clone(doc) {
    return parse(serialize(doc));
  }

  return {
    TODO_KEYWORDS,
    DONE_KEYWORDS,
    ALL_KEYWORDS,
    TODO_CYCLE,
    parse,
    serialize,
    walk,
    clone,
    isDescendantOf,
    findPlanning,
    dates,
    headingText,
    parseHeadingLine,
    parseStamp,
    parseProperties,
    formatStamp,
    parseISODate,
    todayISO,
    addDays,
    dayName,
    setTitle,
    setKeyword,
    cycleTodo,
    setPriority,
    setTags,
    addTag,
    removeTag,
    setScheduled,
    setDeadline,
    setClosed,
    markDone,
    setBody,
    splitPropertiesDrawer,
    hasPropertiesDrawer,
    bodyTextForEditing,
    setBodyText,
    addChild,
    addSibling,
    removeNode,
    refile,
    appendCapture,
    normalizeText
  };
});
