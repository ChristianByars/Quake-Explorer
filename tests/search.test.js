import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { match } from '../src/search.js';

const data = name => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const list = (...names) => names.map(name => ({ name }));
const names = rows => rows.map(p => p.name);

test('accents and capitals do not matter', () => {
  assert.deepEqual(names(match(list('Reykjavík', 'Riga'), 'REYKJAVIK')), ['Reykjavík']);
  assert.deepEqual(names(match(list('Reykjavik'), 'Reykjavík')), ['Reykjavik']);
});

test('an exact name comes first, then names that start that way, then later words', () => {
  assert.deepEqual(names(match(list('New York', 'Yorkton', 'York'), 'york')), ['York', 'Yorkton', 'New York']);
});

test('letters in the middle of a word are not a match', () => {
  assert.deepEqual(match(list('Paris'), 'aris'), []);
});

test('blank text finds nothing, and the list stops at the limit', () => {
  const many = list(...Array.from({ length: 30 }, (_, i) => 'San ' + i));
  assert.deepEqual(match(many, '   '), []);
  assert.equal(match(many, 'san').length, 7);
  assert.equal(match(many, 'san', 3).length, 3);
});

test('real places: the famous one wins when names repeat', () => {
  const cities = data('cities').map(([name, where]) => ({ name, where }));
  for (const [text, where] of [['paris', 'France'], ['london', 'United Kingdom'], ['reykjavik', 'Iceland']])
    assert.equal(match(cities, text)[0]?.where, where, text);
});
