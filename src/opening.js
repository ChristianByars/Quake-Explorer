// The order of the opening, without any page code: what the globe and the page do, and when.

const WAIT = 1500; // ms the plates wait for the images and the quake data, at most

/**
 * `phone()` and `still()` say whether the screen is a small one, and whether the visitor asked for less motion.
 *
 * The steps `next` gives:
 * - `turn`: face away from the strongest quake, and turn to it while the plates fly
 * - `start`: the plates fly in
 * - `finish`: names, dots, borders and plate lines fade in
 * - `show`: the finished globe appears, in place of `start` and `finish`
 * - `dots`: dots that came late fade in
 * - `travel`: go to the strongest quake
 * - `card`: open its card
 */
export function createOpening({ phone, still }) {
  const has = { images: false, data: false, acted: false };
  let since = null, stage = 'wait', dotted = false, there = false; // dotted: the dots are on their way in or shown. there: the globe has gone to the strongest quake.

  function begin() {
    const led = has.data && !has.acted;
    if (still()) {
      stage = 'after';
      dotted = has.data;
      return led ? ['travel', 'show', ...last()] : ['show'];
    }
    stage = 'flight';
    there = led;
    return led ? ['turn', 'start'] : ['start'];
  }
  /** The last step, on screens with room for it. */
  function last() {
    stage = 'over';
    return phone() ? [] : ['card'];
  }

  return {
    /** What has happened: the `images` are ready to draw, the quake `data` is in, or the visitor `acted`. Telling it again changes nothing. */
    tell(what) { has[what] = true; },
    /** Once a frame: the steps to take now. `busy`: the globe is still at the last one. The first call starts the wait. */
    next(now, busy) {
      since ??= now;
      if (stage === 'wait') return (has.images && has.data) || now - since >= WAIT ? begin() : [];
      if (stage === 'flight') {
        if (busy) return [];
        stage = 'after';
        dotted = has.data;
        return ['finish'];
      }
      if (stage === 'over' || !has.data) return [];
      const steps = [];
      if (!dotted) { dotted = true; steps.push('dots'); }
      if (has.acted) { stage = 'over'; return steps; }
      if (still()) return [...steps, 'travel', ...last()];
      if (steps.length || busy) return steps;
      if (!there) { there = true; return ['travel']; }
      return last();
    },
  };
}
