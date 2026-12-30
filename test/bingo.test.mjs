// Focused checks for the single-file bingo page and the homepage footer link.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bingoPath = path.join(root, 'bingo', 'index.html');
const indexPath = path.join(root, 'index.html');
const bingoHtml = fs.readFileSync(bingoPath, 'utf8');
const indexHtml = fs.readFileSync(indexPath, 'utf8');
const scriptMatch = bingoHtml.match(/<script id="bingo">([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error('missing #bingo script');
const script = scriptMatch[1];

function element() {
  const node = { children: [], attrs: {}, style: {}, listeners: {}, _text: '' };
  node.classList = { toggle() {} };
  node.setAttribute = (key, value) => { node.attrs[key] = String(value); };
  node.getAttribute = (key) => node.attrs[key];
  node.appendChild = (child) => { node.children.push(child); return child; };
  node.removeChild = (child) => {
    const at = node.children.indexOf(child);
    if (at >= 0) node.children.splice(at, 1);
    return child;
  };
  node.addEventListener = (type, fn) => { (node.listeners[type] ||= []).push(fn); };
  node.click = () => { (node.listeners.click || []).forEach((fn) => fn()); };
  Object.defineProperty(node, 'firstChild', { get() { return node.children[0] || null; } });
  Object.defineProperty(node, 'textContent', {
    get() { return node._text; },
    set(value) {
      node._text = value == null ? '' : String(value);
      node.children.length = 0;
    },
  });
  return node;
}

function boot(options = {}) {
  const board = element();
  const win = element();
  const neu = element();
  const fx = element();
  win.hidden = true;
  const ids = { board, win, neu, fx };
  const writes = [];
  const store = {
    getItem(key) {
      if (options.throwGet) throw new Error('storage blocked');
      return Object.prototype.hasOwnProperty.call(options.saved || {}, key) ? options.saved[key] : null;
    },
    setItem(key, value) {
      writes.push(key);
      if (options.throwSet) throw new Error('storage blocked');
      (options.saved ||= {})[key] = String(value);
    },
  };
  const document = {
    getElementById: (id) => ids[id] || null,
    createElement: () => element(),
  };
  const window = {
    matchMedia: () => ({ matches: !!options.reduce }),
  };
  const math = options.random ? Object.assign(Object.create(Math), { random: options.random }) : Math;
  vm.runInNewContext(options.source || script, { document, window, localStorage: store, Math: math }, { filename: 'bingo.js' });
  return { board, win, neu, fx, saved: options.saved || {}, writes };
}

function texts(board) {
  return board.children.map((button) => button.textContent);
}

// Read data declarations from the page itself so card texts can change freely.
function declaration(source, name) {
  const match = new RegExp('\\b(?:var|let|const)\\s+' + name + '\\s*=').exec(source);
  if (!match) throw new Error('missing declaration ' + name);
  const start = match.index + match[0].length;
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === "'" || c === '"' || c === String.fromCharCode(96)) {
      for (i++; i < source.length; i++) {
        if (source[i] === '\\') { i++; continue; }
        if (source[i] === c) break;
      }
    } else if (c === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i + 2);
      if (end < 0) break;
      i = end;
    } else if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
    } else if ('[({'.includes(c)) {
      depth++;
    } else if ('])}'.includes(c)) {
      depth--;
    } else if (c === ';' && depth === 0) {
      return { start, end: i, value: vm.runInNewContext('(' + source.slice(start, i) + '\n)') };
    }
  }
  throw new Error('unterminated declaration ' + name);
}

const SIZE = 16;
const SIDE = 4;
const KEY = 'pushpush.bingo.v1';
const poolDeclaration = declaration(script, 'POOL');
const POOL = Array.from(poolDeclaration.value);
const WIN = declaration(script, 'WIN').value;

function sorted(values) {
  return Array.from(values).sort();
}

function assertFullCard(labels, pool = POOL) {
  assert.equal(labels.length, SIZE);
  assert.equal(new Set(labels).size, SIZE);
  labels.forEach((label) => {
    assert.equal(typeof label, 'string');
    assert.ok(label.trim().length > 0);
  });
  assert.deepEqual(sorted(labels), sorted(pool));
}

function marks(game) {
  return game.board.children.map((button) => {
    const value = button.getAttribute('aria-pressed');
    assert.ok(value === 'true' || value === 'false');
    return value === 'true';
  });
}

function mask(indices) {
  return Array.from({ length: SIZE }, (_, i) => indices.includes(i));
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Every row, column, and both diagonals of a 4x4 grid.
const LINES = [
  ...Array.from({ length: SIDE }, (_, r) => Array.from({ length: SIDE }, (_, c) => r * SIDE + c)),
  ...Array.from({ length: SIDE }, (_, c) => Array.from({ length: SIDE }, (_, r) => r * SIDE + c)),
  Array.from({ length: SIDE }, (_, i) => i * SIDE + i),
  Array.from({ length: SIDE }, (_, i) => i * SIDE + (SIDE - 1 - i)),
];

test('page shell matches the briefing constraints', () => {
  assert.match(bingoHtml, /<meta name="robots" content="noindex, nofollow">/);
  assert.ok(bingoHtml.includes(KEY));
  assert.doesNotMatch(bingoHtml, /pushpush\.ansicht\.v1/);
  assert.doesNotMatch(bingoHtml, /serviceWorker/);
  assert.match(bingoHtml, /<div id="board" class="board"/);
  assert.match(bingoHtml, /\.board\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(bingoHtml, /#karte\{max-width:34rem/);
  assert.match(bingoHtml, /@media \(min-width:561px\)\{\.board button\{aspect-ratio:1/);
  assert.match(bingoHtml, /display:flex;align-items:center;justify-content:center/);
  assert.match(bingoHtml, /text-align:center/);
  assert.doesNotMatch(bingoHtml, /✓|class="summary"/);
  assert.doesNotMatch(bingoHtml, /\bORF\b|<select/);
  assert.match(bingoHtml, /overflow-wrap:anywhere/);
  assert.match(bingoHtml, /prefers-reduced-motion:reduce/);
  assert.match(bingoHtml, /<p class="legal"><a href="\/impressum\.html">Impressum<\/a><\/p>/);
  assert.equal((bingoHtml.match(/<footer>[\s\S]*?<\/footer>/) || [''])[0].match(/<a /g).length, 1);
  assert.match(indexHtml, /<p class="legal"><a href="\/archiv\/">Archiv<\/a> · <a href="\/bingo\/">Bingo<\/a> · <a href="\/impressum\.html">Impressum<\/a><\/p>/);
  assert.match(indexHtml, /<script id="pp-standalone-refresh">/);
  assert.match(indexHtml, /pushpush\.ansicht\.v1/);
  assert.equal(fs.readFileSync(path.join(root, 'CNAME'), 'utf8').trim(), 'pushpush.live');
});

test('the pool contains exactly 16 unique, non-empty cards', () => {
  assert.equal(POOL.length, SIZE);
  assertFullCard(POOL);
  assert.equal(new Set(POOL.map((label) => label.trim())).size, SIZE);
  assert.equal(typeof WIN, 'string');
  assert.ok(WIN.trim().length > 0);
});

test('every visitor gets all 16 cards, in an arbitrary order, with no marks', () => {
  const randoms = [() => 0, () => 0.999999, seeded(1), seeded(2), seeded(42)];
  for (const random of randoms) {
    const game = boot({ random });
    const labels = texts(game.board);
    assertFullCard(labels);
    assert.deepEqual(marks(game), mask([]));
    const stored = JSON.parse(game.saved[KEY]);
    assert.deepEqual(stored.cells, labels);
    assert.deepEqual(stored.marks, mask([]));
    assert.equal(game.win.hidden, true);
    assert.deepEqual(game.writes, [KEY]);
  }

  // The same behavior must hold when the configured card texts change.
  const custom = Array.from({ length: SIZE }, (_, i) => 'Test card ' + (i + 1) + '; ]');
  const source = script.slice(0, poolDeclaration.start) + ' ' + JSON.stringify(custom) + script.slice(poolDeclaration.end);
  const game = boot({ source, random: seeded(7) });
  assertFullCard(texts(game.board), custom);
});

test('tap toggles a mark, and refresh keeps the order and marks', () => {
  const saved = {};
  const first = boot({ saved, random: seeded(3) });
  const order = texts(first.board);
  first.board.children[0].click();
  assert.deepEqual(marks(first), mask([0]));
  first.board.children[0].click();
  assert.deepEqual(marks(first), mask([]));
  assert.deepEqual(JSON.parse(saved[KEY]).marks, mask([]));

  first.board.children[0].click();
  first.board.children[6].click();
  assert.deepEqual(JSON.parse(saved[KEY]).marks, mask([0, 6]));
  const again = boot({ saved, random: seeded(9) });
  assert.deepEqual(texts(again.board), order);
  assert.deepEqual(marks(again), mask([0, 6]));
  assert.equal(again.win.hidden, true);
});

test('every row, column, and diagonal wins only when complete; unmarking removes the win', () => {
  for (const line of LINES) {
    const saved = {};
    const game = boot({ saved });
    line.slice(0, -1).forEach((index) => game.board.children[index].click());
    assert.equal(game.win.hidden, true);
    assert.equal(game.fx.children.length, 0);

    const last = line[line.length - 1];
    game.board.children[last].click();
    assert.equal(game.win.hidden, false);
    assert.equal(game.win.textContent, WIN);
    assert.ok(game.fx.children.length > 0);

    // No second confetti burst for the same card.
    const effect = game.fx.children[0];
    const extra = Array.from({ length: SIZE }, (_, i) => i).find((i) => !line.includes(i));
    game.board.children[extra].click();
    assert.equal(game.fx.children[0], effect);

    const again = boot({ saved });
    assert.deepEqual(texts(again.board), texts(game.board));
    assert.deepEqual(marks(again), mask([...line, extra]));
    assert.equal(again.win.hidden, false);
    assert.equal(again.win.textContent, WIN);
    assert.equal(again.fx.children.length, 0);

    again.board.children[last].click();
    assert.equal(again.win.hidden, true);
    assert.equal(again.win.textContent, '');
  }

  // A diagonal offset by one column is not a winning line.
  const game = boot();
  [1, 6, 11, 12].forEach((index) => game.board.children[index].click());
  assert.equal(game.win.hidden, true);
});

test('Neu clears marks and the message, keeps the same cards, and saves the reset', () => {
  const saved = {};
  const game = boot({ saved, random: seeded(5) });
  LINES[0].forEach((index) => game.board.children[index].click());
  assert.equal(game.win.hidden, false);
  game.neu.click();
  assertFullCard(texts(game.board));
  assert.equal(game.win.hidden, true);
  assert.equal(game.win.textContent, '');
  assert.equal(game.fx.children.length, 0);
  assert.deepEqual(marks(game), mask([]));
  const again = boot({ saved });
  assert.deepEqual(texts(again.board), texts(game.board));
  assert.deepEqual(marks(again), mask([]));

  game.board.children[0].click();
  // A new card may celebrate its own win.
  LINES[0].slice(1).forEach((index) => game.board.children[index].click());
  assert.equal(game.win.hidden, false);
  assert.ok(game.fx.children.length > 0);
});

test('stale, duplicate, or incomplete saved cards reset and a valid saved card stays', () => {
  let obsolete = 'Obsolete test card';
  while (POOL.includes(obsolete)) obsolete += '!';
  const stale = POOL.slice();
  stale[0] = obsolete;
  const duplicate = POOL.slice();
  duplicate[0] = duplicate[1];
  const invalidMarks = mask([]);
  invalidMarks[0] = 'yes';

  const invalid = [
    { cells: stale, marks: Array(SIZE).fill(true) },
    { cells: duplicate, marks: Array(SIZE).fill(true) },
    { cells: POOL.slice(1), marks: Array(SIZE - 1).fill(true) },
    { cells: POOL.slice(), marks: invalidMarks },
  ];
  for (const data of invalid) {
    const game = boot({ saved: { [KEY]: JSON.stringify(data) }, random: seeded(11) });
    assertFullCard(texts(game.board));
    assert.deepEqual(marks(game), mask([]));
    assert.equal(game.win.hidden, true);
    const stored = JSON.parse(game.saved[KEY]);
    assert.deepEqual(stored.cells, texts(game.board));
    assert.deepEqual(stored.marks, mask([]));
  }

  const keptCells = POOL.slice().reverse();
  const kept = boot({
    saved: { [KEY]: JSON.stringify({ cells: keptCells, marks: mask([4]) }) },
  });
  assert.deepEqual(texts(kept.board), keptCells);
  assert.deepEqual(marks(kept), mask([4]));
});

test('corrupt or blocked storage still deals a playable card', () => {
  for (const raw of ['{nope', 'null', '[]']) {
    const corrupt = boot({ saved: { [KEY]: raw } });
    assertFullCard(texts(corrupt.board));
    assertFullCard(JSON.parse(corrupt.saved[KEY]).cells);
  }
  const blocked = boot({ throwGet: true, throwSet: true });
  assertFullCard(texts(blocked.board));
  blocked.board.children[0].click();
  assert.deepEqual(marks(blocked), mask([0]));
  blocked.neu.click();
  assertFullCard(texts(blocked.board));
  assert.deepEqual(marks(blocked), mask([]));
});

test('reduced motion skips confetti', () => {
  const game = boot({ reduce: true });
  LINES[0].forEach((index) => game.board.children[index].click());
  assert.equal(game.win.hidden, false);
  assert.equal(game.fx.children.length, 0);
});
