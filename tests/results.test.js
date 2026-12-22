import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FAMOUS } from '../src/events.js';
import { ALL, filtersOn, results } from '../src/results.js';

const read = name => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url)));
const DAY = 864e5, END = 1e12;

/** The saved week, as the page holds it. The counts below were taken from the file by another program. */
const saved = read('snapshot.geojson'), end = saved.metadata.generated;
const week = saved.features.map(({ properties: p, geometry: { coordinates: [lon, lat, km] } }) => ({ place: p.place, mag: p.mag, time: p.time, lat, lon, depth: Math.max(0, km) }));
const inWeek = more => results({ quakes: week, end, ...more });

const quake = (place, more) => ({ place, mag: 5, depth: 10, time: END - DAY, lat: 0, lon: 0, ...more });
const names = found => found.list.map(q => q.place);
/** What is left of these quakes with one filter on. */
const left = (quakes, filter) => names(results({ quakes, end: END, filters: { ...ALL, ...filter } })).sort();

/* ---------- filters ---------- */

test('with nothing chosen, every quake of the week is there', () => {
  const found = inWeek();
  assert.equal(found.list.length, 400);
  assert.equal(found.total, 400);
  assert.equal(found.near, null);
  assert.equal(found.face, null);
});

test('each filter alone keeps the right quakes of the saved week', () => {
  const count = filter => inWeek({ filters: { ...ALL, ...filter } }).list.length;
  assert.deepEqual([count({ mag: 4.5 }), count({ mag: 6 })], [109, 1]);
  assert.deepEqual([count({ depth: 'shallow' }), count({ depth: 'middle' }), count({ depth: 'deep' })], [316, 72, 12]);
  assert.deepEqual([count({ days: 3 }), count({ days: 1 })], [150, 44]);
});

test('magnitude: 4.5 and 6 themselves are in', () => {
  const quakes = [4.49, 4.5, 5.99, 6].map(mag => quake('M' + mag, { mag }));
  assert.deepEqual(left(quakes, { mag: 4.5 }), ['M4.5', 'M5.99', 'M6']);
  assert.deepEqual(left(quakes, { mag: 6 }), ['M6']);
});

test('depth: 70 km is middle and 300 km is deep', () => {
  const quakes = [0, 69.9, 70, 299.9, 300, 650].map(depth => quake(depth + ' km', { depth }));
  assert.deepEqual(left(quakes, { depth: 'shallow' }), ['0 km', '69.9 km']);
  assert.deepEqual(left(quakes, { depth: 'middle' }), ['299.9 km', '70 km']);
  assert.deepEqual(left(quakes, { depth: 'deep' }), ['300 km', '650 km']);
});

test('when: a quake exactly 24 hours or 3 days ago is in, one a moment older is not', () => {
  const quakes = [['1', 0], ['1 and a bit', 1], ['3', 0], ['3 and a bit', 1]].map(([name, ms]) => quake(name, { time: END - parseInt(name) * DAY - ms }));
  assert.deepEqual(left(quakes, { days: 1 }), ['1']);
  assert.deepEqual(left(quakes, { days: 3 }), ['1', '1 and a bit', '3']);
});

test('felt: one report is enough', () => {
  const quakes = [quake('none', { felt: 0 }), quake('not known'), quake('one', { felt: 1 }), quake('many', { felt: 900 })];
  assert.deepEqual(left(quakes, { felt: true }), ['many', 'one']);
  assert.equal(left(quakes, { felt: false }).length, 4);
});

test('all filters and the search work together', () => {
  const right = { mag: 6, depth: 100, felt: 3, time: END - DAY / 2 };
  const quakes = [quake('Lima, Peru', right), quake('Lima, Ohio', right), quake('Weak, Peru', { ...right, mag: 4 }), quake('Shallow, Peru', { ...right, depth: 5 }), quake('Old, Peru', { ...right, time: END - 2 * DAY }), quake('Unfelt, Peru', { ...right, felt: null })];
  const found = results({ quakes, end: END, text: 'peru', filters: { mag: 4.5, depth: 'middle', days: 1, felt: true } });
  assert.deepEqual(names(found), ['Lima, Peru']);
  assert.equal(found.total, 6);
});

test('the number of filters that are on', () => {
  assert.equal(filtersOn(ALL), 0);
  assert.equal(filtersOn({ ...ALL, mag: 6, felt: true }), 2);
  assert.equal(filtersOn({ mag: 4.5, depth: 'deep', days: 1, felt: true }), 4);
});

/* ---------- sorting ---------- */

test('newest first, unless strongest or deepest is asked for, and ties go newest first', () => {
  const quakes = [
    quake('old 6', { mag: 6, depth: 10, time: END - 3000 }), quake('new 6', { mag: 6, depth: 90, time: END - 1000 }),
    quake('old 5', { mag: 5, depth: 90, time: END - 4000 }), quake('new 5', { mag: 5, depth: 10, time: END - 2000 }),
  ];
  const order = sort => names(results({ quakes, end: END, sort }));
  assert.deepEqual(order(undefined), ['new 6', 'new 5', 'old 6', 'old 5']);
  assert.deepEqual(order('strongest'), ['new 6', 'old 6', 'new 5', 'old 5']);
  assert.deepEqual(order('deepest'), ['new 6', 'old 5', 'new 5', 'old 6']);
});

test('the saved week, sorted', () => {
  const first = sort => inWeek({ sort }).list[0].place;
  assert.equal(first('newest'), '26 km SSE of Denali National Park, Alaska');
  assert.equal(first('strongest'), 'East of Hokkaido, Japan');
  assert.equal(first('deepest'), 'south of the Fiji Islands');
});

/* ---------- the time bar ---------- */

test('only quakes up to the time bar\u2019s handle are shown; the rest still get a mark', () => {
  const quakes = [1, 3, 5].map(days => quake(days + ' days ago', { time: END - days * DAY }));
  const at = (at, days = 7) => { const f = results({ quakes, end: END, at, filters: { ...ALL, days } }); return [names(f), f.marks.length]; };
  assert.deepEqual(at(1), [['1 days ago', '3 days ago', '5 days ago'], 3]);
  assert.deepEqual(at(0.6), [['3 days ago', '5 days ago'], 3]);
  assert.deepEqual(at(0), [[], 3]);
  assert.deepEqual(at(0.5, 3), [['3 days ago'], 2], 'the bar covers the stretch that was chosen');
  assert.equal(at(4 / 7)[0].length, 2, 'a quake right at the handle has happened');
});

/* ---------- search by name ---------- */

const places = [
  ...read('countries.json').map(([name, lat, lon]) => ({ name, lat, lon, country: true })),
  ...read('cities.json').map(([name, where, lat, lon]) => ({ name, where, lat, lon })),
];
const search = (text, more) => inWeek({ text, places, ...more });
/** Which of these quakes a search by name finds. */
const finds = (text, ...all) => names(results({ quakes: all.map(place => quake(place)), end: END, text }));

test('a word in the name narrows the week to those quakes', () => {
  const found = search('alaska');
  assert.equal(found.list.length, 197);
  assert.ok(found.list.every(q => q.place.includes('Alaska')));
  assert.equal(found.total, 400);
  assert.equal(found.near, null);
});

test('capitals, accents and spaces around the text do not matter', () => {
  assert.deepEqual(names(search('  ALASKA ')), names(search('alaska')));
  assert.deepEqual(finds('pahala', '10 km NE of Pāhala, Hawaii'), ['10 km NE of Pāhala, Hawaii']);
  assert.deepEqual(finds('Doğanşehir', '15 km NW of Dogansehir, Turkey'), ['15 km NW of Dogansehir, Turkey']);
});

test('the start of any word matches, but not its middle', () => {
  assert.deepEqual(finds('ala', 'Kodiak, Alaska', 'Guatemala'), ['Kodiak, Alaska']);
  assert.deepEqual(finds('atlantic', 'northern Mid-Atlantic Ridge'), ['northern Mid-Atlantic Ridge']);
  assert.deepEqual(finds('myanmar', 'Burma (Myanmar)'), ['Burma (Myanmar)']);
  assert.deepEqual(finds('kodiak, al', 'Kodiak, Alaska', 'Kodiak'), ['Kodiak, Alaska']);
});

test('"California" and "Mexico" find what USGS writes as "CA" and "MX"', () => {
  assert.equal(search('california').list.length, 19); // 18 end in CA, one is spelled out
  assert.equal(search('mexico').list.length, 14); // 12 with the word, New Mexico among them, and 2 that end in MX
  assert.deepEqual(finds('aguanga, california', '9 km NE of Aguanga, CA'), ['9 km NE of Aguanga, CA']);
  assert.deepEqual(finds('aguanga, ca', '9 km NE of Aguanga, CA'), ['9 km NE of Aguanga, CA']);
  assert.deepEqual(finds('california', 'Ca Mau, Vietnam'), [], 'only at the end of the name');
});

test('blank text is no search', () => {
  for (const text of ['', '   ']) assert.deepEqual([search(text).list.length, search(text).near, search(text).face], [400, null, null]);
});

/* ---------- search by a place nearby ---------- */

test('a city that no quake is named after gives the quakes within 500 km of it, and says so', () => {
  const found = search('tokyo');
  assert.equal(found.near.place.name, 'Tokyo');
  assert.equal(found.near.count, 1);
  assert.equal(found.list.length, 1);
  const angeles = search('los angeles');
  assert.deepEqual([angeles.near.place.where, angeles.near.count, angeles.list.length], ['United States of America', 20, 20]);
});

test('500 km from the place counts, further does not', () => {
  const at = lat => quake(lat + '', { lat, lon: 20 }), here = [{ name: 'Here', lat: 0, lon: 20 }];
  // One degree of latitude is 111.19 km.
  assert.deepEqual(names(results({ quakes: [at(4.49), at(4.5)], end: END, text: 'here', places: here })), ['4.49']);
});

test('a place with nothing near it still says which place it is', () => {
  const found = search('paris');
  assert.deepEqual([found.near.place.where, found.near.count, found.list.length], ['France', 0, 0]);
  assert.ok(Math.abs(found.face.lat - 48.87) < 0.1 && Math.abs(found.face.lon - 2.33) < 0.1, 'and the globe can face it');
});

test('a name that matches but is filtered out gives no quakes, not a nearby place', () => {
  const found = search('alaska', { filters: { ...ALL, mag: 6 } });
  assert.deepEqual([found.list.length, found.near, found.face], [0, null, null]);
});

test('filters narrow the quakes near a place, but not the count of them', () => {
  const found = search('los angeles', { filters: { ...ALL, depth: 'deep' } });
  assert.deepEqual([found.near.count, found.list.length], [20, 0]);
});

test('before the quakes have loaded, a search says nothing about places', () => {
  const found = results({ quakes: [], text: 'japan', places });
  assert.deepEqual([found.near, found.face], [null, null]);
});

test('text that matches nothing finds nothing', () => {
  const found = search('qqqq');
  assert.deepEqual([found.list.length, found.marks.length, found.near, found.face, found.total], [0, 0, null, null, 400]);
});

test('which place is meant: the whole name first, then names that start that way, then later words, bigger places first', () => {
  const best = (text, ...all) => results({ quakes: [quake('Elsewhere')], text, places: all.map(name => ({ name, lat: 0, lon: 0 })) }).near?.place.name;
  assert.equal(best('york', 'New York', 'Yorkton', 'York'), 'York');
  assert.equal(best('york', 'New York', 'Yorkton'), 'Yorkton');
  assert.equal(best('york', 'New York', 'East York'), 'New York');
  assert.equal(best('REYKJAVIK', 'Riga', 'Reykjavík'), 'Reykjavík');
  assert.equal(best('aris', 'Paris'), undefined);
  for (const [text, where] of [['london', 'United Kingdom'], ['reykjavik', 'Iceland']]) assert.equal(search(text).near.place.where, where);
});

/* ---------- where the globe should face ---------- */

const facing = (...at) => results({ quakes: at.map(([lat, lon]) => quake('Here', { lat, lon })), end: END, text: 'here' }).face;
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

test('matches close together: the globe faces the middle of them, with all of them in view', () => {
  const face = facing([10, 20], [10, 40], [12, 30], [12, 30], [12, 30]);
  close(face.lon, 30, 0.5, 'longitude, however many are in one spot');
  assert.ok(face.km > 2200 && face.km < 4000, `${face.km} km for 2,190 km of quakes`);
});

test('matches on both sides of the date line are close together', () => {
  const face = facing([0, 175], [0, -175]);
  close(Math.abs(face.lon), 180, 0.5, 'longitude');
  close(face.lat, 0, 0.5, 'latitude');
  assert.ok(face.km < 2500, face.km);
});

test('one match is shown no closer than a city', () => {
  const face = facing([35, 140]);
  close(face.lat, 35, 1e-6, 'latitude');
  close(face.lon, 140, 1e-6, 'longitude');
  assert.equal(face.km, 2200);
});

test('matches that do not fit in one view leave the globe where it is', () => {
  assert.equal(facing([-33, -71], [36, 140], [40, 20]), null);
  assert.equal(facing([0, 0], [0, 180]), null);
  assert.ok(facing([0, -55], [0, 55]), '110 degrees still fit');
  assert.equal(facing([0, -65], [0, 65]), null, '130 do not');
});

test('the real week: Alaska is one view, "islands" is not', () => {
  const { lat, lon, km } = search('alaska').face;
  assert.ok(lat > 50 && lat < 65 && (lon < -140 || lon > 170), `${lat}, ${lon}`);
  assert.ok(km > 2200 && km < 8000, km);
  assert.equal(search('islands').face, null);
});

test('the globe faces the quakes that are shown, not the ones a filter hides', () => {
  const quakes = [quake('Here', { mag: 6, lat: 10, lon: 10 }), quake('Here', { lat: 10, lon: 60 })];
  close(results({ quakes, end: END, text: 'here', filters: { ...ALL, mag: 6 } }).face.lon, 10, 1e-6, 'longitude');
});

/* ---------- famous quakes ---------- */

test('famous quakes sort by their real dates and can be searched, without a time bar', () => {
  const famous = more => names(results({ quakes: FAMOUS, places, ...more }));
  assert.deepEqual([famous().length, famous()[0], famous().at(-1)], [10, 'Kahramanmaraş, Turkey and Syria', 'San Francisco, California']);
  assert.deepEqual(famous().slice(1, 4), ['Gorkha, Nepal', 'Tōhoku, Japan', 'Haiti']);
  assert.equal(famous({ sort: 'strongest' })[0], 'Valdivia, Chile');
  assert.equal(famous({ sort: 'deepest' })[0], 'Deep under Bolivia');
  assert.deepEqual(famous({ text: 'tohoku' }), ['Tōhoku, Japan']);
  assert.deepEqual(famous({ text: 'kathmandu' }), ['Gorkha, Nepal'], 'near a city');
});
