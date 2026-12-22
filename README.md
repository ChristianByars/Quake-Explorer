# Quake Explorer

A globe you can take apart. See this week's earthquakes, watch their waves cross the inside of the Earth, try big quakes on real faults, and replay four famous eruptions.

## Run it

```sh
npm start        # then open http://127.0.0.1:8080
npm test
```

You need Python 3 for the local server and a recent Node for the tests (checked with Node 26). There is nothing to install or build. The page loads three.js and its fonts from the web, so it needs a connection.

## Where things are

| Path | What it does |
|---|---|
| `styles.css` | Layout, and every colour on the page, listed by job at the top |
| `src/main.js` | The four modes, the detail cards and the live feed |
| `src/globe.js`, `src/plates.js` | The 3D globe and its 52 plates |
| `src/waves.js`, `src/eruption.js`, `src/geo.js` | The science and the maths, without any page code |
| `src/events.js` | Famous quakes, scenarios, eruptions and volcanoes |
| `src/labels.js`, `src/search.js`, `src/timeline.js` | Place names, "Find a place" and the time bar |
| `data/` | Trimmed map data, and a saved week for when USGS can't be reached |
| `tools/build_data.py` | Makes the map data from the original files. How to run it is at the top of the file |

## Good to know

- Wave speeds, shaking and ash paths are simplified for teaching. Don't use them to judge real hazards.
- The facts in `src/events.js` (dates, deaths, plume heights) still need checking against USGS, NASA and Smithsonian pages.

## Sources

- Earthquakes: [USGS live feed](https://earthquake.usgs.gov/earthquakes/feed/)
- Plates: Peter Bird (2003), [An updated digital model of plate boundaries](https://doi.org/10.1029/2001GC000252), converted by Hugo Ahlenius, Nordpil ([tectonicplates](https://github.com/fraxen/tectonicplates), ODC-By 1.0). Changed here: simplified, and trimmed at the seams.
- Land, borders, countries and cities: [Natural Earth](https://www.naturalearthdata.com/), public domain
- Shaking: Bakun and Wentworth (1997), in the USGS ShakeMap colours
