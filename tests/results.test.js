import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FAMOUS } from '../src/events.js';
import { ALL, filtersOn, options, results } from '../src/results.js';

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
  assert.equal(found.picked, null);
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

test('all filters and a picked place work together', () => {
  const right = { mag: 6, depth: 100, felt: 3, time: END - DAY / 2 };
  const quakes = [quake('Lima, Peru', right), quake('Lima, Ohio', right), quake('Weak, Peru', { ...right, mag: 4 }), quake('Shallow, Peru', { ...right, depth: 5 }), quake('Old, Peru', { ...right, time: END - 2 * DAY }), quake('Unfelt, Peru', { ...right, felt: null })];
  const found = results({ quakes, end: END, pick: { kind: 'area', name: 'Peru' }, filters: { mag: 4.5, depth: 'middle', days: 1, felt: true } });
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

/* ---------- countries ---------- */

const outlines = read('outlines.json');
const places = [
  ...read('countries.json').map(([name, lat, lon]) => ({ name, lat, lon, country: true })),
  ...read('cities.json').map(([name, where, lat, lon]) => ({ name, where, lat, lon })),
];
const country = name => ({ kind: 'country', name });
/** The saved week with a place picked. */
const picked = (pick, more) => inWeek({ pick, places, outlines, ...more });

test('the site has an outline for every country it lists', () => {
  const missing = places.filter(p => p.country && !outlines[p.name]?.some(ring => ring.length >= 2));
  assert.deepEqual(missing, []);
});

test('a country has the quakes in it, within 200 km of it, or named after it', () => {
  // Counted from the unsimplified outlines by another program, on a map centred on each quake.
  const counts = { 'United States': 241, Mexico: 23, Canada: 17, Chile: 10, Japan: 10, Fiji: 9, Tonga: 3, China: 3, France: 0, Brazil: 0, Australia: 0, 'United Kingdom': 0 };
  for (const [name, count] of Object.entries(counts)) {
    const found = picked(country(name));
    assert.deepEqual([name, found.list.length, found.picked.count, found.picked.by], [name, count, count, 'outline']);
  }
});

test('the United States has Alaska and Hawaii, and leaves Puerto Rico to itself', () => {
  const said = names(picked(country('United States')));
  assert.ok(said.some(n => n.endsWith('Alaska')) && said.some(n => n.endsWith('Hawaii')));
  assert.deepEqual(said.filter(n => n.endsWith('Puerto Rico')), []);
});

test('a country has quakes near it that are named after a neighbour', () => {
  for (const name of ['Canada', 'China', 'Chile']) assert.ok(names(picked(country(name))).some(n => !n.includes(name)), name);
});

/** A made-up country between two latitudes and two longitudes. Outlines are stored as steps of a hundredth of a degree. */
const box = (s, n, w, e) => [[w, s, e - w, 0, 0, n - s, w - e, 0].map(v => v * 100)];
const land = [{ name: 'Land', lat: 0, lon: 0, country: true }];
const inLand = (rings, ...at) => names(results({ quakes: at.map(([lat, lon]) => quake(`${lat}, ${lon}`, { lat, lon })), end: END, places: land, outlines: { Land: rings }, pick: country('Land') }));

test('200 km from an outline counts and further does not', () => {
  // One degree of latitude is 111.19 km, so 200 km is 1.799 degrees.
  assert.deepEqual(inLand(box(0, 10, 0, 10), [5, 5], [11.79, 5], [11.81, 5], [-1.79, 5], [-1.81, 5]), ['5, 5', '11.79, 5', '-1.79, 5']);
});

test('a hole in a country is outside it, and its edge counts as an outline', () => {
  const rings = [...box(0, 30, 0, 30), ...box(10, 20, 10, 20)];
  assert.deepEqual(inLand(rings, [15, 15], [11, 15], [5, 5]), ['11, 15', '5, 5']);
});

test('an outline across the date line, cut in two there, is one country', () => {
  const rings = [...box(-5, 5, 170, 180), ...box(-5, 5, -180, -170)];
  assert.deepEqual(inLand(rings, [0, 175], [0, -175], [0, 180], [0, 168.3], [0, 168.1], [0, -168.3], [0, -168.1]), ['0, 175', '0, -175', '0, 180', '0, 168.3', '0, -168.3']);
  assert.deepEqual(inLand(box(-5, 5, 178, 180), [0, -178.3], [0, -178.1]), ['0, -178.3'], 'measured across the line');
});

test('near a pole, the distance is over the ground and not over the map', () => {
  // At 85 degrees north, 20 degrees of longitude are only 193 km, and straight over the pole is short.
  assert.deepEqual(inLand(box(80, 85, 0, 10), [85, 30], [85, 40], [88, 5]), ['85, 30']);
  assert.deepEqual(inLand(box(89, 90, -180, 180), [90, 0], [87.3, 77], [87.1, 77]), ['90, 0', '87.3, 77']);
});

test('a long straight side along a parallel stays on it', () => {
  // The shortest way between these corners would pass 4 degrees further north.
  assert.deepEqual(inLand(box(40, 50, -120, -80), [51.7, -100], [51.9, -100]), ['51.7, -100']);
});

/** The names that count for a country. All these quakes are a little too far from its outline to count by distance. */
const calledAfter = (name, lat, lon, ...all) => names(results({ quakes: all.map(place => quake(place, { lat, lon })), end: END, places, outlines, pick: country(name) }));

test('words for a direction or a stretch around a country do not hide its name', () => {
  assert.deepEqual(calledAfter('Japan', 30, 145, 'Japan region', 'northern Japan', 'off the east coast of Japan', 'offshore Japan', '300 km E of Katsuura, Japan', 'Sea of Japan', 'Japan Trench'), ['Japan region', 'northern Japan', 'off the east coast of Japan', 'offshore Japan', '300 km E of Katsuura, Japan']);
  assert.deepEqual(calledAfter('Fiji', -24, 180, 'south of the Fiji Islands', 'Fiji region'), ['south of the Fiji Islands', 'Fiji region']);
  assert.deepEqual(calledAfter('Mexico', 15, -108, '200 km W of Puebla, MX', 'off the coast of Jalisco, Mexico'), ['200 km W of Puebla, MX', 'off the coast of Jalisco, Mexico']);
  assert.deepEqual(calledAfter('New Zealand', -40, 168, 'off the west coast of the South Island of New Zealand'), ['off the west coast of the South Island of New Zealand']);
  assert.deepEqual(calledAfter('Palestine', 33, 30, 'Palestinian Territory'), ['Palestinian Territory']);
  assert.deepEqual(calledAfter('Myanmar', 15, 90, 'Burma (Myanmar)', 'Myanmar'), ['Burma (Myanmar)', 'Myanmar']);
});

test('a name that only contains a country is not named after it', () => {
  assert.deepEqual(calledAfter('Mexico', 15, -108, 'Animas, New Mexico', 'Gulf of Mexico'), []);
  assert.deepEqual(calledAfter('India', 0, 75, 'Mid-Indian Ridge', 'Southwest Indian Ridge'), []);
  assert.deepEqual(calledAfter('South Africa', -40, 20, 'south of Africa'), []);
  assert.deepEqual([calledAfter('Sudan', 9, 40, 'South Sudan'), calledAfter('South Sudan', 9, 40, 'South Sudan')], [[], ['South Sudan']]);
});

test('a name counts for a country only within 1,000 km of it', () => {
  const quakes = [quake('Kermadec Islands, New Zealand', { lat: -29.25, lon: -177.9 }), quake('Lincolnton, Georgia', { lat: 33.8, lon: -82.5 }), quake('Marneuli, Georgia', { lat: 41.5, lon: 44.8 })];
  const of = pick => names(results({ quakes, end: END, places, outlines, pick }));
  assert.deepEqual(of(country('New Zealand')), ['Kermadec Islands, New Zealand']);
  assert.deepEqual(of(country('Georgia')), ['Marneuli, Georgia']);
  assert.deepEqual(of({ kind: 'area', name: 'Georgia' }), ['Lincolnton, Georgia'], 'the state is an area of its own');
});

test('until the outlines are there, a country has the quakes named after it', () => {
  const found = picked(country('Japan'), { outlines: null });
  assert.deepEqual([found.list.length, found.picked], [9, { count: 9, by: 'name' }]); // 6 end in Japan, 3 in Japan region
  assert.ok(found.face);
});

/* ---------- cities and areas ---------- */

const city = (name, where) => ({ kind: 'city', ...places.find(p => p.name === name && p.where === where) });
const area = name => ({ kind: 'area', name });

test('an area has the quakes USGS names after it', () => {
  const found = picked(area('Alaska'));
  assert.deepEqual([found.list.length, found.total, found.picked], [197, 400, { count: 197, by: 'name' }]);
  assert.ok(found.list.every(q => q.place.endsWith('Alaska')));
  assert.equal(picked(area('California')).list.length, 19); // 18 end in CA, one is spelled out
  assert.equal(picked(area('Mid-Atlantic Ridge')).list.length, 4); // northern, central and southern
});

test('a city has the quakes within 500 km that are named after it', () => {
  const here = { kind: 'city', name: 'San José', lat: 10, lon: 20 };
  const quakes = [quake('5 km N of San Jose, Peru', { lat: 10, lon: 20 }), quake('San Josef', { lat: 10, lon: 20 }), quake('9 km S of San José, Chile', { lat: 15, lon: 20 })];
  const found = results({ quakes, end: END, pick: here });
  assert.deepEqual([names(found), found.picked], [['5 km N of San Jose, Peru'], { count: 1, by: 'name' }]);
});

test('a city is not a longer name that starts the same, nor its namesake in the next country', () => {
  const here = { lat: 14, lon: -90 }, quakes = [quake('5 km N of La Libertad, El Salvador', here), quake('5 km N of La Libertad Vieja, Guatemala', here), quake('5 km N of Atlanta, Georgia', { lat: 33.7, lon: -84.4 })];
  const of = (name, where) => results({ quakes, end: END, places, outlines, pick: city(name, where) }).picked;
  assert.deepEqual(of('La Libertad', 'Guatemala'), { count: 2, by: 'distance' });
  assert.deepEqual(of('Atlanta', 'United States'), { count: 1, by: 'name' }, 'this Georgia is a state');
});

test('a city that no quake is named after has all within 500 km, and says so', () => {
  const tokyo = picked(city('Tokyo', 'Japan'));
  assert.deepEqual([tokyo.list.length, tokyo.picked], [1, { count: 1, by: 'distance' }]);
  const angeles = picked(city('Los Angeles', 'United States'));
  assert.deepEqual([angeles.list.length, angeles.picked], [20, { count: 20, by: 'distance' }]);
});

test('500 km from a city counts, further does not', () => {
  const quakes = [4.49, 4.5].map(lat => quake(lat + '', { lat, lon: 20 })); // One degree of latitude is 111.19 km.
  assert.deepEqual(names(results({ quakes, end: END, pick: { kind: 'city', name: 'Here', lat: 0, lon: 20 } })), ['4.49']);
});

test('filters and the time bar narrow a place, but not the count of its quakes', () => {
  const canada = picked(country('Canada'), { filters: { ...ALL, mag: 6 } });
  assert.deepEqual([canada.list.length, canada.picked.count, canada.face], [0, 17, null]);
  const early = picked(country('Canada'), { at: 0 });
  assert.deepEqual([early.list.length, early.marks.length, early.face], [0, 17, null]);
});

test('before the quakes have loaded, a picked place says nothing', () => {
  for (const pick of [country('Japan'), city('Tokyo', 'Japan'), area('Alaska')]) {
    const found = results({ quakes: [], places, outlines, pick });
    assert.deepEqual([found.list, found.picked, found.face], [[], null, null]);
  }
});

/* ---------- where the globe should face ---------- */

const facing = (...at) => results({ quakes: at.map(([lat, lon]) => quake('Here', { lat, lon })), end: END, pick: area('Here') }).face;
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

test('quakes close together: the globe faces the middle of them, with all of them in view', () => {
  const face = facing([10, 20], [10, 40], [12, 30], [12, 30], [12, 30]);
  close(face.lon, 30, 0.5, 'longitude, however many are in one spot');
  assert.ok(face.km > 2200 && face.km < 4000, `${face.km} km for 2,190 km of quakes`);
});

test('quakes on both sides of the date line are close together', () => {
  const face = facing([0, 175], [0, -175]);
  close(Math.abs(face.lon), 180, 0.5, 'longitude');
  close(face.lat, 0, 0.5, 'latitude');
  assert.ok(face.km < 2500, face.km);
});

test('one quake is shown no closer than a city', () => {
  const face = facing([35, 140]);
  close(face.lat, 35, 1e-6, 'latitude');
  close(face.lon, 140, 1e-6, 'longitude');
  assert.equal(face.km, 2200);
});

test('quakes that do not fit in one view leave the globe where it is', () => {
  assert.equal(facing([-33, -71], [36, 140], [40, 20]), null);
  assert.equal(facing([0, 0], [0, 180]), null);
  assert.ok(facing([0, -55], [0, 55]), '110 degrees still fit');
  assert.equal(facing([0, -65], [0, 65]), null, '130 do not');
});

test('the real week: the United States is one view, and France is nowhere to go', () => {
  const { lat, lon, km } = picked(country('United States')).face;
  assert.ok(lat > 35 && lat < 65 && lon > -170 && lon < -110, `${lat}, ${lon}`);
  assert.ok(km > 5000, km);
  for (const pick of [country('France'), city('Paris', 'France')]) assert.deepEqual([picked(pick).list.length, picked(pick).face], [0, null]);
});

test('the globe faces the quakes that are shown, not the ones a filter hides', () => {
  const quakes = [quake('Here', { mag: 6, lat: 10, lon: 10 }), quake('Here', { lat: 10, lon: 60 })];
  close(results({ quakes, end: END, pick: area('Here'), filters: { ...ALL, mag: 6 } }).face.lon, 10, 1e-6, 'longitude');
});

/* ---------- famous quakes ---------- */

test('famous quakes sort by their real dates and can be searched, without a time bar', () => {
  const famous = more => names(results({ quakes: FAMOUS, places, outlines, ...more }));
  assert.deepEqual([famous().length, famous()[0], famous().at(-1)], [10, 'Kahramanmaraş, Turkey and Syria', 'San Francisco, California']);
  assert.deepEqual(famous().slice(1, 4), ['Gorkha, Nepal', 'Tōhoku, Japan', 'Haiti']);
  assert.equal(famous({ sort: 'strongest' })[0], 'Valdivia, Chile');
  assert.equal(famous({ sort: 'deepest' })[0], 'Deep under Bolivia');
  assert.deepEqual(famous({ pick: country('Japan') }), ['Tōhoku, Japan']);
  assert.deepEqual(famous({ pick: country('Turkey') }), ['Kahramanmaraş, Turkey and Syria']);
  assert.deepEqual(famous({ pick: city('Kathmandu', 'Nepal') }), ['Gorkha, Nepal'], 'near a city');
});

/* ---------- the options ---------- */

/** What a search of the saved week offers. */
const offers = (text, more) => options({ quakes: week, end, places, outlines, text, ...more }).places;
const brief = o => [o.name, o.kind, o.count];

test('"united" offers the United States above the United Kingdom, with their quakes', () => {
  const found = offers('united').map(brief);
  assert.deepEqual(found[0], ['United States', 'country', 241]);
  assert.deepEqual(found.slice(2), [['United Kingdom', 'country', 0], ['United Arab Emirates', 'country', 0]]);
  assert.equal(found[1][0], 'United States Virgin Islands');
});

test('short names count as the whole name', () => {
  for (const [text, name] of [['usa', 'United States'], ['US', 'United States'], ['U.S.', 'United States'], ['america', 'United States'], ['uk', 'United Kingdom'], ['britain', 'United Kingdom'], ['uae', 'United Arab Emirates'], ['united states of america', 'United States'], ['great britain', 'United Kingdom']]) assert.equal(offers(text)[0].name, name, text);
});

test('other spellings of a country find it', () => {
  for (const [text, name] of [['burma', 'Myanmar'], ['ivory coast', 'Côte d\'Ivoire'], ['fiji islands', 'Fiji'], ['east timor', 'Timor-Leste'], ['saint martin', 'St-Martin'], ['st lucia', 'Saint Lucia']]) assert.equal(offers(text)[0].name, name, text);
});

test('"chi" offers both Chile and China, however many cities near quakes start that way', () => {
  const found = offers('chi');
  assert.deepEqual(found.filter(o => o.kind === 'country').map(brief), [['Chile', 'country', 10], ['China', 'country', 3]]);
  const counts = found.map(o => o.count);
  assert.deepEqual([found.length, counts], [8, [...counts].sort((a, b) => b - a)]);
});

test('states, seas and other areas USGS names are offered', () => {
  assert.deepEqual(brief(offers('alaska')[0]), ['Alaska', 'area', 197]);
  assert.deepEqual(brief(offers('california')[0]), ['California', 'area', 19]);
  const quakes = [quake('Banda Sea'), quake('central Mid-Atlantic Ridge'), quake('northern Mid-Atlantic Ridge'), quake('south of Africa')];
  const said = text => options({ quakes, end: END, places, outlines, text }).places.filter(o => o.kind === 'area').map(brief);
  assert.deepEqual(said('banda'), [['Banda Sea', 'area', 1]]);
  assert.deepEqual(said('mid-atl'), [['Mid-Atlantic Ridge', 'area', 2]]);
  assert.deepEqual(said('africa'), [['South of Africa', 'area', 1]]);
  assert.deepEqual(said('alaska'), [], 'only when a quake is named after them');
});

test('an area that is also a country is offered once, as the country', () => {
  for (const [text, name] of [['japan', 'Japan'], ['myanmar', 'Myanmar'], ['fiji', 'Fiji'], ['timor', 'Timor-Leste'], ['wallis', 'Wallis and Futuna Islands'], ['virgin', 'United States Virgin Islands']]) {
    const found = offers(text).filter(o => o.kind !== 'city');
    assert.deepEqual(found.filter(o => o.kind === 'area'), [], text);
    assert.equal(found.filter(o => o.name === name).length, 1, text);
  }
});

test('the two Georgias are offered apart', () => {
  const quakes = [quake('Lincolnton, Georgia', { lat: 33.8, lon: -82.5 }), quake('Marneuli, Georgia', { lat: 41.5, lon: 44.8 })];
  assert.deepEqual(options({ quakes, end: END, places, outlines, text: 'georgia' }).places.slice(0, 2).map(brief), [['Georgia', 'country', 1], ['Georgia', 'area', 1]]);
});

test('each city comes with its country', () => {
  const found = offers('london').filter(o => o.name === 'London');
  assert.deepEqual(found.map(o => o.where).sort(), ['Canada', 'United Kingdom', 'United States']);
});

test('capitals, accents, punctuation and spaces do not matter', () => {
  assert.deepEqual(offers('  ALASKA '), offers('alaska'));
  assert.equal(offers('reykjavik')[0].name, 'Reykjavík');
  assert.equal(offers('Méxicó')[0].name, 'Mexico');
  assert.equal(offers('cote divoire')[0].name, 'Côte d\'Ivoire');
});

test('text matches the start of a word, not its middle', () => {
  assert.ok(offers('zealand').some(o => o.name === 'New Zealand'));
  assert.ok(!offers('aris').some(o => o.name === 'Paris'));
});

test('blank text, and text that matches no place, offer nothing', () => {
  for (const text of ['', '   ', 'qqqq']) assert.deepEqual(offers(text), []);
});

test('the best match first, then the most quakes, then the bigger place', () => {
  const towns = (...all) => all.map(([name, lat]) => ({ name, where: 'Land', lat, lon: 0 }));
  const order = (...all) => options({ quakes: [quake('Somewhere', { lat: 50 })], end: END, text: 'york', places: towns(...all) }).places.map(o => o.name);
  assert.deepEqual(order(['New York', 50], ['Yorkton', 50], ['York', 0]), ['York', 'Yorkton', 'New York'], 'quakes do not beat a better match');
  assert.deepEqual(order(['York Big', 0], ['York Small', 0], ['York Shaken', 50]), ['York Shaken', 'York Big', 'York Small']);
});

test('cities near quakes come before countries without any', () => {
  const found = offers('sa');
  assert.ok(found.some(o => o.kind === 'city'));
  assert.ok(found.every((o, i) => !i || found[i - 1].count >= o.count) && found[0].count > 0);
});

test('the number of all matches is known, also beyond the eight', () => {
  const total = text => options({ quakes: week, end, places, outlines, text }).total;
  assert.deepEqual([total('united'), total('qqqq'), total('')], [4, 0, 0]);
  assert.ok(total('san') > 100);
});

test('a city names its country the way the list of countries does', () => {
  const known = new Set(places.filter(p => p.country).map(p => p.name)), odd = new Set(places.filter(p => !p.country && !known.has(p.where)).map(p => p.where));
  assert.deepEqual([...odd].sort(), ['Chatham Islands', 'Gibraltar', 'Kermadec Islands', 'South Georgia and the Islands', 'Svalbard and Jan Mayen Islands', 'Tokelau', 'Vatican'], 'places the site has no country for');
});

test('at most eight are offered, those with the most quakes among equal matches', () => {
  const found = offers('a');
  assert.equal(found.length, 8);
  assert.deepEqual(brief(found[0]), ['United States', 'country', 241]); // America
  assert.deepEqual(brief(found[1]), ['Alaska', 'area', 197]);
});

test('every option leads to a list as long as it says, whatever the filters and the time bar', () => {
  const texts = [...'abcdefghijklmnoprstuvwyz', 'united', 'chi', 'new', 'san', 'south', 'islands', 'mex', 'tokyo'];
  let checked = 0;
  for (const more of [{}, { filters: { ...ALL, mag: 4.5 } }, { filters: { mag: 0, depth: 'middle', days: 3, felt: false }, at: 0.6 }, { at: 0.3 }, { outlines: null }]) {
    for (const o of texts.flatMap(text => offers(text, more))) {
      if (o.count === null) continue;
      assert.equal(picked(o, more).list.length, o.count, `${o.name}, ${o.where}`);
      checked++;
    }
  }
  assert.ok(checked > 600, checked);
});

test('famous quakes have areas and counts of their own', () => {
  const famous = text => options({ quakes: FAMOUS, places, outlines, text }).places.map(brief);
  assert.deepEqual(famous('alaska')[0], ['Alaska', 'area', 1]);
  assert.deepEqual(famous('united')[0], ['United States', 'country', 3]);
  assert.deepEqual(famous('hawaii').filter(([, kind]) => kind === 'area'), []);
});

test('until the outlines are there, countries have no count, and stay ahead of cities', () => {
  const found = offers('chi', { outlines: null });
  assert.deepEqual(found.slice(0, 2).map(brief), [['Chile', 'country', null], ['China', 'country', null]]);
  assert.deepEqual(offers('alaska', { outlines: null }).map(brief)[0], ['Alaska', 'area', 197]);
});

test('before the quakes have loaded, no option says "none"', () => {
  const found = options({ quakes: [], places, outlines, text: 'united' }).places;
  assert.ok(found.length > 2 && found.every(o => o.count === null));
});
