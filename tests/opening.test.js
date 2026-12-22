import test from 'node:test';
import assert from 'node:assert/strict';
import { createOpening } from '../src/opening.js';

/** How long the globe is busy with each step, in ms. */
const TAKES = { start: 1900, finish: 400, dots: 400, travel: 1200 };

/**
 * Plays an opening against a globe that only keeps time, a frame every 10 ms.
 * `images`, `data` and `acts` say when each happens. Returns what the visitor sees and when: ['1900 finish', ...].
 */
function play({ images, data, acts, still = false }) {
  const opening = createOpening({ still: () => still }), seen = [];
  let busy = 0;
  for (let now = 0; now <= 20000; now += 10) {
    for (const [what, at] of [['images', images], ['data', data], ['acted', acts]]) if (now === at) opening.tell(what);
    for (const step of opening.next(now, now < busy)) {
      seen.push(`${now} ${step}`);
      if (!still) busy = Math.max(busy, now + (TAKES[step] || 0));
    }
  }
  return seen;
}

test('once the images and the data are ready, the plates fly, the rest fades in, then the strongest quake is ringed', () => {
  assert.deepEqual(play({ images: 300, data: 200 }), ['300 turn', '300 start', '2200 finish', '2600 ring']);
});

test('with only one of them ready, nothing starts until the wait is over', () => {
  assert.equal(play({ data: 200 })[0], '1500 turn');
  assert.equal(play({ images: 200 })[0], '1500 start');
  assert.equal(play({})[0], '1500 start');
});

test('late images change nothing about the order', () => {
  assert.deepEqual(play({ images: 5000, data: 200 }), ['1500 turn', '1500 start', '3400 finish', '3800 ring']);
});

test('late data: the plates land without a turn, then the dots, the trip and the ring follow one by one', () => {
  assert.deepEqual(play({ images: 200, data: 6000 }), ['1500 start', '3400 finish', '6000 dots', '6400 travel', '7600 ring']);
  assert.deepEqual(play({ images: 9000, data: 6000 }), ['1500 start', '3400 finish', '6000 dots', '6400 travel', '7600 ring']);
});

test('data that comes while the plates fly waits for them, and its dots fade in with the rest', () => {
  assert.deepEqual(play({ images: 200, data: 2000 }), ['1500 start', '3400 finish', '3800 travel', '5000 ring']);
});

test('data that comes while the rest fades in brings its dots at once', () => {
  assert.deepEqual(play({ images: 200, data: 3500 }), ['1500 start', '3400 finish', '3500 dots', '3900 travel', '5100 ring']);
});

test('once the visitor acts, the plates still land but the globe is theirs', () => {
  const ready = { images: 300, data: 300 };
  assert.deepEqual(play({ ...ready, acts: 100 }), ['300 start', '2200 finish'], 'in the wait');
  assert.deepEqual(play({ images: 300, acts: 100 }), ['1500 start', '3400 finish'], 'which it does not shorten');
  assert.deepEqual(play({ ...ready, acts: 1000 }), ['300 turn', '300 start', '2200 finish'], 'in the flight');
  assert.deepEqual(play({ ...ready, acts: 2400 }), ['300 turn', '300 start', '2200 finish'], 'in the fade');
});

test('a visitor already exploring when late data comes gets the dots and nothing else', () => {
  assert.deepEqual(play({ images: 200, data: 6000, acts: 5000 }), ['1500 start', '3400 finish', '6000 dots']);
  assert.deepEqual(play({ images: 200, data: 6000, acts: 6200 }), ['1500 start', '3400 finish', '6000 dots'], 'acting as they fade in');
  assert.deepEqual(play({ images: 200, data: 6000, acts: 7000 }), ['1500 start', '3400 finish', '6000 dots', '6400 travel'], 'acting on the way');
});

test('acting after the ring has come changes nothing', () => {
  assert.deepEqual(play({ images: 300, data: 300, acts: 5000 }), play({ images: 300, data: 300 }));
});

test('with reduced motion the finished globe simply appears, after the same wait', () => {
  const still = true;
  assert.deepEqual(play({ images: 300, data: 200, still }), ['300 travel', '300 show', '300 ring']);
  assert.deepEqual(play({ images: 300, data: 200, still, acts: 100 }), ['300 show']);
  assert.deepEqual(play({ images: 300, data: 6000, still }), ['1500 show', '6000 dots', '6000 travel', '6000 ring']);
});

test('a later refresh of the data replays nothing', () => {
  const opening = createOpening({ still: () => false });
  const seen = [];
  opening.tell('images');
  for (let now = 0; now < 40; now += 10) { opening.tell('data'); seen.push(...opening.next(now, false)); }
  assert.deepEqual(seen, ['turn', 'start', 'finish', 'ring']);
  for (let now = 3e5; now < 9e5; now += 1e5) { opening.tell('data'); assert.deepEqual(opening.next(now, false), []); }
});
