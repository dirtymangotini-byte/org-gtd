'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Org = require('../src/org.js');
const GTD = require('../src/gtd.js');

const TODAY = '2026-12-11';

const SAMPLE = [
  '* TODO Overdue task :work:',
  '  DEADLINE: <2026-12-09 Wed>',
  '  Replace the valve.',
  '* NEXT Today next :home:',
  '  SCHEDULED: <2026-12-11 Fri>',
  '* WAITING Waiting on Bob :errand:',
  '* Inbox item with no keyword',
  '* SOMEDAY Someday item :someday:',
  '* Renovate the kitchen :home:project:',
  '** TODO Order taps',
  '** DONE Clear cupboard',
  '   CLOSED: [2026-12-10 Thu 18:00]',
  '* TODO Agenda soon :work:',
  '  SCHEDULED: <2026-12-15 Tue>',
  '* DONE Finished thing :home:',
  '  CLOSED: [2026-12-11 Fri 08:00]',
  '* TODO Too far out',
  '  SCHEDULED: <2026-12-30 Wed>',
  ''
].join('\n');

const doc = Org.parse(SAMPLE);
const titles = (nodes) => nodes.map((n) => n.title);

test('today holds scheduled or due today, plus overdue, sorted by date', () => {
  assert.deepEqual(titles(GTD.list(doc, 'today', { today: TODAY })), [
    'Overdue task',
    'Today next'
  ]);
});

test('agenda holds the window from today through today+7', () => {
  assert.deepEqual(titles(GTD.list(doc, 'agenda', { today: TODAY })), [
    'Today next',
    'Agenda soon'
  ]);
});

test('inbox holds headings without a keyword', () => {
  assert.deepEqual(titles(GTD.list(doc, 'inbox', { today: TODAY })), [
    'Inbox item with no keyword',
    'Renovate the kitchen'
  ]);
});

test('next, waiting, someday and done views', () => {
  assert.deepEqual(titles(GTD.list(doc, 'next', { today: TODAY })), ['Today next']);
  assert.deepEqual(titles(GTD.list(doc, 'waiting', { today: TODAY })), ['Waiting on Bob']);
  assert.deepEqual(titles(GTD.list(doc, 'someday', { today: TODAY })), ['Someday item']);
  assert.deepEqual(titles(GTD.list(doc, 'done', { today: TODAY })), [
    'Clear cupboard',
    'Finished thing'
  ]);
});

test('projects are headings with unfinished children', () => {
  const projects = GTD.list(doc, 'projects', { today: TODAY });
  assert.deepEqual(titles(projects), ['Renovate the kitchen']);
  assert.deepEqual(GTD.stats(projects[0]), { open: 1, done: 1, total: 2 });
  assert.deepEqual(GTD.ownStats(projects[0]), { open: 1, done: 1, total: 2 });
});

test('done headings stay out of the open views', () => {
  for (const view of ['inbox', 'next', 'waiting', 'today', 'agenda', 'projects', 'someday']) {
    assert.ok(
      GTD.list(doc, view, { today: TODAY }).every((n) => !GTD.isDone(n)),
      view + ' must not contain a DONE heading'
    );
  }
});

test('the flat tree hides done subtrees and honors folds', () => {
  const all = GTD.flat(doc, { hideDone: false, collapsed: {} });
  assert.equal(all.length, 11);
  assert.ok(all.every((row) => typeof row.depth === 'number'));

  const openOnly = GTD.flat(doc, { hideDone: true, collapsed: {} });
  assert.equal(openOnly.length, 9);
  assert.ok(!openOnly.some((row) => GTD.isDone(row.node)));

  const project = doc.nodes.find((n) => n.title === 'Renovate the kitchen');
  const folded = GTD.flat(doc, { hideDone: true, collapsed: { [project.id]: true } });
  assert.equal(folded.length, 8);
  assert.ok(!folded.some((row) => row.node.title === 'Order taps'));
});

test('counts match the views', () => {
  const counts = GTD.counts(doc, { today: TODAY });
  assert.deepEqual(counts, {
    all: 11,
    inbox: 2,
    next: 1,
    today: 2,
    waiting: 1,
    someday: 1,
    agenda: 2,
    projects: 1,
    done: 2
  });
});

test('search looks in titles, tags and body text', () => {
  assert.deepEqual(titles(GTD.search(doc, 'valve')), ['Overdue task']);
  assert.deepEqual(titles(GTD.search(doc, 'errand')), ['Waiting on Bob']);
  assert.deepEqual(titles(GTD.search(doc, 'KITCHEN')), ['Renovate the kitchen']);
  assert.deepEqual(GTD.search(doc, '   '), []);
  assert.deepEqual(GTD.search(doc, 'nothing matches this'), []);
});

test('path lists the ancestors from the root down', () => {
  const taps = Org.walk(doc).find((n) => n.title === 'Order taps');
  assert.deepEqual(titles(GTD.path(taps)), ['Renovate the kitchen']);
  assert.equal(GTD.path(doc.nodes[0]).length, 0);
});

test('a someday tag also counts as someday', () => {
  const tagged = Org.parse('* Maybe later :someday:\n');
  assert.deepEqual(titles(GTD.list(tagged, 'someday', { today: TODAY })), ['Maybe later']);
});

test('agenda and today work without dates elsewhere', () => {
  const empty = Org.parse('* Just a note\n  body\n');
  assert.deepEqual(GTD.list(empty, 'today', { today: TODAY }), []);
  assert.deepEqual(GTD.list(empty, 'agenda', { today: TODAY }), []);
});
