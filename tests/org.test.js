'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Org = require('../src/org.js');

const SAMPLE = [
  '#+TITLE: Home and work',
  '#+FILETAGS: :home:',
  '',
  '* TODO [#A] Call the plumber :home:phone:',
  '  SCHEDULED: <2026-12-11 Fri>',
  '  DEADLINE: <2026-12-13 Sun>',
  '  :PROPERTIES:',
  '  :ID: plumber-1',
  '  :CREATED: [2026-12-01 Tue]',
  '  :END:',
  '  Ask about the valve under the sink.',
  '  #+BEGIN_SRC sh',
  '  echo "keep this line"',
  '  #+END_SRC',
  '** NEXT Buy a new valve :errand:',
  '   SCHEDULED: <2026-12-12 Sat>',
  '** DONE Turn off the water',
  '   CLOSED: [2026-12-10 Thu 09:30]',
  '* [#B] Weekly review :work:',
  '  Notes in the body.',
  '* SOMEDAY Learn clocking :study:',
  '* DONE Old task with no children',
  '  CLOSED: [2026-12-09 Wed 17:00]',
  ''
].join('\n');

const find = (doc, title) => Org.walk(doc).find((n) => n.title === title);

test('writes an untouched document back byte for byte', () => {
  assert.equal(Org.serialize(Org.parse(SAMPLE)), SAMPLE);
});

test('keeps a missing trailing newline missing', () => {
  assert.equal(Org.serialize(Org.parse('* A\n* B')), '* A\n* B');
  assert.equal(Org.serialize(Org.parse('')), '');
});

test('normalizes CRLF on import', () => {
  const crlf = '* TODO A\r\n  body line\r\n';
  const doc = Org.parse(crlf);
  assert.equal(Org.serialize(doc), '* TODO A\n  body line\n');
  assert.equal(Org.normalizeText(crlf), '* TODO A\n  body line\n');
});

test('builds the heading tree and the preamble', () => {
  const doc = Org.parse(SAMPLE);
  assert.equal(doc.nodes.length, 4);
  assert.equal(doc.preamble.length, 3);
  assert.equal(doc.nodes[0].title, 'Call the plumber');
  assert.equal(doc.nodes[0].children.length, 2);
  assert.equal(doc.nodes[0].children[0].parent, doc.nodes[0]);
  assert.equal(doc.nodes[0].children[0].children.length, 0);
});

test('parses TODO, priority, tags, planning dates and properties', () => {
  const node = Org.parse(SAMPLE).nodes[0];
  assert.equal(node.level, 1);
  assert.equal(node.keyword, 'TODO');
  assert.equal(node.priority, 'A');
  assert.deepEqual(node.tags, ['home', 'phone']);
  assert.deepEqual(Org.dates(node), {
    scheduled: '2026-12-11',
    deadline: '2026-12-13',
    closed: null
  });
  assert.deepEqual(node.properties, [
    { key: 'ID', value: 'plumber-1' },
    { key: 'CREATED', value: '[2026-12-01 Tue]' }
  ]);
  assert.ok(node.body.some((line) => line.includes('echo "keep this line"')));
});

test('parses a heading without a keyword, and without a priority', () => {
  const doc = Org.parse(SAMPLE);
  const waiting = doc.nodes.find((n) => n.title === 'Learn clocking');
  assert.equal(waiting.keyword, 'SOMEDAY');

  const review = find(doc, 'Weekly review');
  assert.equal(review.keyword, null);
  assert.equal(review.priority, 'B');
  assert.deepEqual(review.tags, ['work']);
});

test('reads planning cookies that sit on the heading line', () => {
  const text = '* NEXT Inline task SCHEDULED: <2026-12-11 Fri> :home:\n';
  const doc = Org.parse(text);
  const node = doc.nodes[0];
  assert.equal(node.keyword, 'NEXT');
  assert.equal(node.title, 'Inline task');
  assert.deepEqual(node.tags, ['home']);
  assert.equal(Org.dates(node).scheduled, '2026-12-11');
  assert.equal(Org.serialize(doc), text);
});

test('keeps unknown lines exactly as written', () => {
  const text = [
    '#+TITLE: Odd file',
    '',
    '* TODO A heading',
    '  :PROPERTIES:',
    '  :X: 1',
    '  :END:',
    '  --8<-- a line the parser does not understand',
    '  :not-a-drawer: value',
    '  #+BEGIN_QUOTE',
    '  keep me',
    '  #+END_QUOTE',
    ''
  ].join('\n');
  assert.equal(Org.serialize(Org.parse(text)), text);
});

test('setKeyword rewrites one heading and leaves the rest alone', () => {
  const doc = Org.parse(SAMPLE);
  Org.setKeyword(find(doc, 'Weekly review'), 'TODO');
  const text = Org.serialize(doc);
  assert.ok(text.includes('* TODO [#B] Weekly review :work:'));
  assert.ok(text.includes('* SOMEDAY Learn clocking :study:'));
  assert.ok(text.includes('  echo "keep this line"'));
});

test('setPriority and setTitle keep tags and keyword', () => {
  const doc = Org.parse(SAMPLE);
  Org.setPriority(doc.nodes[0], 'C');
  Org.setTitle(doc.nodes[0], 'Call the plumber again');
  const line = '* TODO [#C] Call the plumber again :home:phone:';
  assert.ok(Org.serialize(doc).includes(line));
});

test('setScheduled adds a planning line before the body', () => {
  const doc = Org.parse(SAMPLE);
  Org.setScheduled(find(doc, 'Weekly review'), '2026-12-20');
  assert.ok(Org.serialize(doc).includes(
    '* [#B] Weekly review :work:\nSCHEDULED: <2026-12-20 Sun>\n  Notes in the body.\n'
  ));
});

test('setting a date replaces an inline planning cookie', () => {
  const doc = Org.parse('* TODO Inline SCHEDULED: <2026-12-11 Fri> :home:\n');
  Org.setScheduled(doc.nodes[0], '2026-12-12');
  assert.equal(Org.serialize(doc), '* TODO Inline :home:\nSCHEDULED: <2026-12-12 Sat>\n');
});

test('markDone sets DONE and a CLOSED timestamp', () => {
  const doc = Org.parse(SAMPLE);
  const review = find(doc, 'Weekly review');
  Org.markDone(review, new Date(2026, 11, 11, 9, 5));
  assert.equal(review.keyword, 'DONE');
  assert.equal(Org.dates(review).closed, '2026-12-11');
  assert.ok(Org.serialize(doc).includes(
    '* DONE [#B] Weekly review :work:\nCLOSED: [2026-12-11 Fri 09:05]\n  Notes in the body.'
  ));
});

test('t cycles TODO to NEXT to WAITING to SOMEDAY to DONE to none', () => {
  const doc = Org.parse('* Task\n');
  const node = doc.nodes[0];
  const seen = [];
  for (let i = 0; i < 6; i++) {
    seen.push(node.keyword);
    Org.cycleTodo(node, new Date(2026, 11, 11, 10, 0));
  }
  assert.deepEqual(seen, [null, 'TODO', 'NEXT', 'WAITING', 'SOMEDAY', 'DONE']);
  assert.equal(node.keyword, null);
});

test('addChild appends inside the parent, before the next sibling', () => {
  const doc = Org.parse(SAMPLE);
  const review = find(doc, 'Weekly review');
  const child = Org.addChild(doc, review, 'Draft outline');
  assert.equal(child.level, 2);
  assert.equal(child.parent, review);
  const text = Org.serialize(doc);
  const body = text.indexOf('  Notes in the body.');
  const added = text.indexOf('** Draft outline');
  const nextTop = text.indexOf('* SOMEDAY Learn clocking');
  assert.ok(body < added && added < nextTop, 'child sits after the body and before the next top level heading');
  assert.equal(Org.parse(text).nodes.length, 4);
});

test('addChild on the top level uses one star', () => {
  const doc = Org.parse('');
  const node = Org.addChild(doc, null, 'First heading');
  assert.equal(node.level, 1);
  assert.equal(Org.serialize(doc), '* First heading\n');
});

test('refile moves a subtree and fixes the star levels', () => {
  const doc = Org.parse(SAMPLE);
  const plumber = find(doc, 'Call the plumber');
  const review = find(doc, 'Weekly review');
  assert.equal(Org.refile(doc, plumber, review), true);
  assert.equal(plumber.level, 2);
  assert.equal(plumber.children[0].level, 3);
  assert.equal(plumber.parent, review);
  const text = Org.serialize(doc);
  assert.ok(text.includes('** TODO [#A] Call the plumber :home:phone:'));
  assert.ok(text.includes('*** NEXT Buy a new valve :errand:'));
  assert.ok(text.includes('  SCHEDULED: <2026-12-12 Sat>'));
});

test('refile refuses a heading under its own child', () => {
  const doc = Org.parse(SAMPLE);
  const plumber = find(doc, 'Call the plumber');
  const child = find(doc, 'Buy a new valve');
  assert.equal(Org.refile(doc, plumber, child), false);
  assert.equal(plumber.parent, null);
});

test('refile to the top level uses one star', () => {
  const doc = Org.parse(SAMPLE);
  const child = find(doc, 'Buy a new valve');
  assert.equal(Org.refile(doc, child, null), true);
  assert.equal(child.level, 1);
  assert.ok(Org.serialize(doc).includes('* NEXT Buy a new valve :errand:'));
});

test('removeNode deletes a heading with its subtree', () => {
  const doc = Org.parse(SAMPLE);
  Org.removeNode(doc, find(doc, 'Call the plumber'));
  const text = Org.serialize(doc);
  assert.ok(!text.includes('Call the plumber'));
  assert.ok(!text.includes('Buy a new valve'));
  assert.ok(text.includes('* DONE Old task with no children'));
});

test('appendCapture adds org syntax at the end, with or without stars', () => {
  const doc = Org.parse(SAMPLE);
  const added = Org.appendCapture(doc, 'TODO Buy milk :errand:');
  assert.equal(added.length, 1);
  assert.equal(added[0].keyword, 'TODO');
  assert.deepEqual(added[0].tags, ['errand']);
  assert.ok(Org.serialize(doc).endsWith('* TODO Buy milk :errand:\n'));

  const plain = Org.parse('#+TITLE: x\n');
  const nodes = Org.appendCapture(plain, 'A plain inbox line');
  assert.equal(nodes[0].level, 1);
  assert.equal(nodes[0].keyword, null);
  assert.ok(Org.serialize(plain).endsWith('* A plain inbox line\n'));
});

test('appendCapture keeps a planning line from the capture text', () => {
  const doc = Org.parse('#+TITLE: x\n');
  const added = Org.appendCapture(doc, 'TODO Call\nSCHEDULED: <2026-12-11 Fri>');
  assert.equal(Org.dates(added[0]).scheduled, '2026-12-11');
  assert.ok(Org.serialize(doc).endsWith('* TODO Call\nSCHEDULED: <2026-12-11 Fri>\n'));
});

test('setBody writes raw org lines and re-reads properties', () => {
  const doc = Org.parse(SAMPLE);
  const review = find(doc, 'Weekly review');
  Org.setBody(review, '  line one\n\n  weird :thing:\n  :PROPERTIES:\n  :K: v\n  :END:\n');
  const text = Org.serialize(doc);
  assert.ok(text.includes('  line one\n\n  weird :thing:\n  :PROPERTIES:\n  :K: v\n  :END:'));
  assert.deepEqual(review.properties, [{ key: 'K', value: 'v' }]);
});

test('body editing keeps one properties drawer, exactly as it was', () => {
  const doc = Org.parse(SAMPLE);
  const node = find(doc, 'Call the plumber');

  const editorText = Org.bodyTextForEditing(node);
  assert.ok(!editorText.includes(':PROPERTIES:'), 'drawer start is not in the body editor');
  assert.ok(!editorText.includes(':ID: plumber-1'), 'drawer keys are not in the body editor');
  assert.ok(editorText.includes('Ask about the valve under the sink.'));
  assert.equal(Org.hasPropertiesDrawer(node), true);

  Org.setBodyText(node, '  New first line.\n  Second line.');
  const text = Org.serialize(doc);
  assert.equal((text.match(/:PROPERTIES:/g) || []).length, 1, 'drawer appears once');
  assert.equal((text.match(/:ID: plumber-1/g) || []).length, 1, 'drawer key appears once');
  assert.ok(text.includes(
    '  :PROPERTIES:\n  :ID: plumber-1\n  :CREATED: [2026-12-01 Tue]\n  :END:\n  New first line.\n  Second line.'
  ));
  assert.deepEqual(node.properties, [
    { key: 'ID', value: 'plumber-1' },
    { key: 'CREATED', value: '[2026-12-01 Tue]' }
  ]);
});

test('typing a drawer into the body cannot replace or duplicate the real one', () => {
  const doc = Org.parse(SAMPLE);
  const node = find(doc, 'Call the plumber');
  Org.setBodyText(node, ':PROPERTIES:\n:EVIL: 1\n:END:\n  Body only.');
  const text = Org.serialize(doc);
  assert.equal((text.match(/:PROPERTIES:/g) || []).length, 1);
  assert.ok(text.includes(':ID: plumber-1'));
  assert.ok(!text.includes(':EVIL:'));
  assert.ok(text.includes('  Body only.'));
});

test('body editing a heading without a drawer adds none', () => {
  const doc = Org.parse(SAMPLE);
  const node = find(doc, 'Weekly review');
  assert.equal(Org.hasPropertiesDrawer(node), false);
  assert.equal(Org.bodyTextForEditing(node), '  Notes in the body.');
  Org.setBodyText(node, '  A new note.');
  const text = Org.serialize(doc);
  assert.ok(text.includes('  A new note.'));
  assert.ok(!text.includes(':PROPERTIES:', text.indexOf('* [#B] Weekly review')));
});

test('day names and date maths are stable', () => {
  assert.equal(Org.dayName('2026-12-11'), 'Fri');
  assert.equal(Org.addDays('2026-12-11', 7), '2026-12-18');
  assert.equal(Org.parseStamp('<2026-12-11 Fri 09:30>').date, '2026-12-11');
  assert.equal(Org.parseStamp('[2026-12-11 Fri 09:30]').active, false);
});

test('a file with only a preamble has no headings', () => {
  const doc = Org.parse('#+TITLE: Empty\n');
  assert.equal(doc.nodes.length, 0);
  assert.equal(Org.serialize(doc), '#+TITLE: Empty\n');
});
