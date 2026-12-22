# Quake Explorer

Static 3D globe of earthquakes. Plain ES modules, no build step. `npm start` (port 8080), `npm test`. File map: `README.md`.

## Graphify

For codebase questions, start with `graphify query "<question>"` (also `path`, `explain`). After changing code, run `graphify update .` (`--force` if code was deleted). `graphify-out/` is local only.

## Rules

- Show only measured or sourced data. Ask before adding estimates or changing the look.
- Facts in `src/events.js` need a USGS or agency source.
- NASA and NOAA credits appear in `README.md` and `credits()` in `src/main.js`: change both.
- Keep `src/geo.js` and `src/tiles.js` free of DOM and three.js.
- Define colours only at the top of `styles.css`.

## Agent skills

- Issues: local markdown in `.scratch/<feature>/` (`docs/agents/issue-tracker.md`)
- Triage: five default labels (`docs/agents/triage-labels.md`)
- Domain docs: single-context (`docs/agents/domain.md`)
