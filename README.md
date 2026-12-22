# Quake Explorer

A globe you can take apart. See this week's earthquakes, watch their waves cross the inside of the Earth, look back at famous quakes, and try big ones on real faults.

## Run it

```sh
npm start        # then open http://127.0.0.1:8080
npm test
```

You need Python 3 for the local server and a recent Node for the tests (checked with Node 26). There is nothing to install or build. The page loads three.js and its font from the web, so it needs a connection. Zooming in loads sharper pieces of the map from NASA. If NASA can't be reached, the photo that comes with the site stays.

## Where things are

| Path | What it does |
|---|---|
| `styles.css` | Layout, and every colour on the page but the USGS shaking scale, listed by job at the top |
| `src/main.js` | The three modes, the detail cards and the live feed |
| `src/globe.js`, `src/plates.js` | The 3D globe and its 52 plates |
| `src/surface.js`, `src/sky.js` | How the ground, the glow and the stars behind the globe look |
| `src/tiles.js`, `src/detail.js` | Which of NASA's map pieces a view needs, and loading them |
| `src/waves.js`, `src/geo.js` | The science and the maths, without any page code |
| `src/events.js` | Famous quakes, scenarios and the USGS shaking scale |
| `src/labels.js`, `src/search.js`, `src/timeline.js` | Place names, "Find a place" and the time bar |
| `data/` | The photo of the Earth, a map of its slopes, trimmed map data, and a saved week for when USGS can't be reached |
| `tools/build_data.py`, `tools/build_images.py` | Make the map data and the images from the original files. How to run each is at the top of the file |

## Good to know

- Wave speeds and shaking are simplified for teaching. Don't use them to judge real hazards.
- Mountains and trenches are lit to look steeper than they are, and the stars are only a backdrop, not a map of the real sky.
- The facts in `src/events.js` were checked on 2026-12-21 against the USGS catalogue, NOAA and national agencies. Death tolls differ between sources.

## Sources

- Earthquakes: [USGS live feed](https://earthquake.usgs.gov/earthquakes/feed/)
- Plates: Peter Bird (2003), [An updated digital model of plate boundaries](https://doi.org/10.1029/2001GC000252), converted by Hugo Ahlenius, Nordpil ([tectonicplates](https://github.com/fraxen/tectonicplates), ODC-By 1.0). Changed here: simplified, and trimmed at the seams.
- Borders, countries and cities: [Natural Earth](https://www.naturalearthdata.com/), public domain
- Photo of the Earth: [NASA Earth Observatory](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/). Blue Marble: Next Generation was produced by Reto Stöckli, NASA Earth Observatory (NASA Goddard Space Flight Center). This is August 2004, with topography and bathymetry. Changed here: a few columns at 180° in the far north are blended over, and phones get a half-size copy.
- Sharper map pieces: We acknowledge the use of imagery provided by services from NASA's [Global Imagery Browse Services (GIBS)](https://nasa-gibs.github.io/gibs-api-docs/), part of NASA's Earth Science Data and Information System (ESDIS).
- Mountains and trenches: NOAA National Centers for Environmental Information. 2022: ETOPO 2022 15 Arc-Second Global Relief Model. NOAA National Centers for Environmental Information. [DOI: 10.25921/fd45-gt74](https://doi.org/10.25921/fd45-gt74). Accessed December 21, 2026. [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Changed here: the 60 arc-second version, turned into a map of slopes. Not to be used for navigation.
- Shaking: Bakun and Wentworth (1997), in the USGS ShakeMap colours
