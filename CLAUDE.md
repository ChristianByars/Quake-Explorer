# Quake Explorer

A static site: a 3D globe of the past week's earthquakes, plus ten famous ones. Plain ES modules and three.js from a CDN. No build step, nothing to install.

## Commands

- `npm start`: serve at http://127.0.0.1:8080 with caching off (needs Python 3)
- `npm test`: `node --test` over `tests/`. There is no lint or typecheck.

## Code

`README.md` has the file-by-file map and the data credits.

- `src/main.js` holds the app state (`S`), the two modes (`week`, `famous`), the detail cards and the USGS feed. The other `src/` files do one job each.
- `src/geo.js` and `src/tiles.js` are pure maths: no DOM, no three.js. Keep them that way so Node can test them.
- Colours are defined only at the top of `styles.css`, per mode. JavaScript reads them with `css()` from `src/dom.js`.
- Files in `data/` made by `tools/build_data.py` and `tools/build_images.py` are generated: change the script, not the output.
- `window.quakeExplorer` exposes `globe` and `S` for console and browser checks.

## Product decisions

Ask before changing any of these.

- Earthquakes only. No volcanoes or eruptions.
- Real data only: every value shown comes from a measurement or a named source. No modelled estimates, scenarios or invented curves. Standard unit conversions (magnitude to TNT) are fine.
- Look: satellite globe with stars behind it, the National Park font, slightly rounded rectangles, bold colour per mode.

## When changing things

- Facts in `src/events.js` must match the USGS catalogue or another named agency. Dates are local. Update the "Checked on" comment.
- The NASA and NOAA credits use the wording those sources ask for, and appear in both `README.md` and `credits()` in `src/main.js`. Change them together.
- The feed refreshes every 5 minutes and must not disturb an open card. If USGS can't be reached, `data/snapshot.geojson` is shown.
- A card replaces whatever the last one put on the globe: start with `clearCard()`.
- Check layout changes on a phone too. The phone breakpoint `(max-width: 860px), (max-height: 480px)` is in both `styles.css` and `src/main.js`.

## Agent skills

### Issue tracker

Issues and specs are local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels, recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
