# Gipfelblick

A friendly map and 3D terrain viewer for Bavaria, built on official Bavarian open data.

**Live app:** https://gipfelblick.pages.dev

- **2D map first**: pan and zoom freely over all of Bavaria, with sharp official WMS map tiles
  (1024 px per 512 px tile) and 1,200 city labels like a common map app. Click a city label or
  summit dot to open it as a named temporary pin; labels that would overlap are left out.
- **3D toggle** when you want to tilt, spin and lift the land. The 3D land builds around the
  middle of the 2D map and shows a wide window: 5, 8 or 12 km across. Drag with one finger or
  the left mouse button, or use W, A, S and D, to move the land; pinch or scroll to zoom; twist
  with two fingers, right-drag or use the arrow keys to turn. Double-click or double-tap to zoom
  to a spot. Click or hold the ground to open a spot card. **LiDAR relief** shows the bare
  official hillshade from the 1 m LiDAR terrain model, sharpened with 1024 px tiles (5120 px
  across on a larger desktop, about 1.6 m per pixel on 8 km). **Height colours** is a separate
  layer that puts the natural colour ramp over the hillshade. Zooming never moves the land.
- **Surfaces**: Aerial photo (DOP20), LiDAR relief and historical maps. One mode: every tool is
  always there. Summit markers from OpenStreetMap appear only in close-up views.
- **Compare**: pull a divider left or right to compare two map types of the same place side by
  side (for example LiDAR relief and aerial photo)
- **Height colours**: one natural ramp from green valleys through meadow, warm earth and brown to
  grey rock, with contour lines on the 2D map, as a layer you can turn on or off over any surface
  on the 2D map, and on the 3D land (there the LiDAR hillshade adds depth; turn the colours off
  to pick another 3D surface)
- **Monuments**: one toggle shows official Bodendenkmäler (known archaeological sites, from the
  BLfD) and Naturdenkmäler (natural monuments, from the LfU) over every 2D map type, in Compare
  and on the 3D land, also over height colours. Red areas are Bodendenkmäler; yellow triangles are
  point Naturdenkmäler and yellow outlined areas are area Naturdenkmäler. The toggle is saved
  with your view settings.
- **Temporary pins and spot cards**: a click, hold (long-press on touch) or right-click on the
  2D map, a click or hold on the 3D land, a search result, a city or summit marker, or a tap on
  the locator map drops a temporary pin and opens a card with the official height, WGS84 and UTM
  coordinates, nearest place and, with Monuments on, the official Boden- or Naturdenkmal record
  from the same WMS layers. There is no main pin on the map. Named pins keep their name while the
  pin stays on the same spot. Close the card to clear the temporary pin.
- **Target**: a crosshair in the middle of the 2D map or 3D land with a live card for the spot
  under it (height, coordinates, nearest place and monument info). It works while you pan the map
  or turn the 3D land; in 3D it stops the automatic spin so the centre stays still. Saved as
  `gb_crosshair` (`cross=1/0` in a link).
- **Measure tool**: a spot height, distance with climb, descent and a height profile (point at or
  drag along the chart to read the distance and height there), straight-line distance, bearing
  and average slope, or an area with edge length and north–south and east–west size. Drag any
  point on the map to move it.
- **Projects and artifacts**: save a location, a measurement or a map comparison as an artifact
  in named projects (stored in the browser). The left sidebar shows your projects and artifacts
  for one-click reopening. Copy a link that reopens the map with the artifact shown.
- **Downloaded map sections**: keep the official heights, map images and height colours of the
  current section in the browser. Its 2D map, height colours and 3D land then open faster later
  and work offline. Saving an artifact offers this download right away.
- Heights from the official 1 m terrain model (DGM1)
- Place search from OpenStreetMap (Photon)
- Installable as an app (PWA). No account and no API key.

## Run locally

    npm install
    npm run dev

The dev and preview servers forward `/api/elevation/list` to the official height service.

## Build

    npm run build

The static site goes to `dist/`.

## How loading works

- The 2D map streams WMS tiles (EPSG:3857, 512 px) for the surface you pick and keeps them in the
  service worker cache, so panning back is instant. When **Monuments** is on, transparent 512 px
  WMS tiles from the BLfD and LfU services sit above the base surface and above the height
  colours, on both sides of Compare. Spot cards read the official GetFeatureInfo of the same
  layers: BLfD in WGS84 GML, LfU in UTM 32N GeoJSON with a hit area that matches the yellow
  triangle. The target card waits for the map or 3D camera to rest before it asks the services.
- On the 3D land, the monument layer is one transparent image of the current area, drawn on its
  own layer above the land. It works over every surface and over height colours, and switching
  the layer on or off does not reload the land or its textures. The monument layer is not part
  of a downloaded area and needs a connection.
- Height colours on the 2D map fetch a 97 × 97 height grid for the visible area (19 helper
  requests, about 2 s in one round) and draw the coloured relief locally, with the official LiDAR
  hillshade showing through for fine detail. Finished overlays are cached as images per area, so
  turning the colours back on is instant.
- A pin or spot-card height is a single 1-point helper request (about 1 s).
- 3D loads only when you switch it on, around the middle of the 2D map, in three steps:
  - **First land**: a 17 × 17 coarse height grid plus the pin (290 points, one helper request)
    and a quick 512 px image of the surface that is shown (height colours are built locally from
    official relief, with no image request). The land appears on screen as soon as these two
    arrive, with no camera flight or rise animation.
  - **Sharp tiles**: the aerial, LiDAR and historical images follow as 1024 px official tiles,
    asked for from the middle outwards: 5 × 5 on larger desktops (5120 px across, about 1.6 m
    per pixel on 8 km), 4 × 4 on smaller screens and 3 × 3 on phones (3072 px across). Each tile
    lies on its patch of the land mesh, so the land you look at gets sharp at once. Other
    surfaces are fetched on demand when you switch to them.
  - **Fine heights**: the full 97 × 97 grid fills in with 500-point batches, 10 in flight,
    nearest the middle first. Coarse points are reused, so no spot is asked for twice. The land
    is rebuilt in place at full detail without moving the camera or resetting the view.
  Each area covers 5 × 5 km (close), 8 × 8 km (balanced, default) or 12 × 12 km (wide) on the
  same 97 × 97 grid. Clicking, holding, double-clicking and zooming never reload the land.
- Downloaded areas are stored in IndexedDB (`gb_areas_v1`): the 97 × 97 official height grid,
  the aerial, LiDAR and historical JPEGs (2048 px, or 1536 px on phones) for the 2D map and 3D
  land, and a height colour PNG built from the grid. On the 2D map these images sit under the
  live WMS tiles as a fast preview,
  and they carry the section when offline; the height colours use the stored PNG with no height
  request. When a 3D view opens for a downloaded area, it builds from that store with no network
  request.
- Measure profiles sample 32 points along the line in a single helper request. A single measured
  spot uses one point.
- Projects and artifacts use plain browser state, and the link format uses URL parameters
  (`ml=d,lat,lon,…` for a measurement, `mn` for its name, `cmp=lidar,aerial` for a map
  comparison, `vc` and `zoom` for a saved map view); no account or server is involved.

## Put it online (Cloudflare)

- Static site (Pages): `npx wrangler pages deploy dist`
- Same-origin height helper (Pages Function): `functions/api/elevation/list.ts`
- Hosted helper Worker (used by the live demo): `cd cloudflare && npx wrangler deploy`

The app asks `/api/elevation/list` on its own host first. If that is missing, it uses the
hosted helper at `https://gipfelblick-elevation.nick-pressler.workers.dev/api/elevation/list`.
If both fail, it calls the official height service directly.

## Cloudflare limits

The project stays well inside the Cloudflare Free plan:

| Item | This project | Free plan limit |
| --- | --- | --- |
| Files in the built site | under 40 | 20,000 |
| Largest built file | about 2.1 MB | 25 MiB |
| Pages builds per month | manual deploys only | 500 |
| Height helper script | 2.9 KB | 64 MiB |
| Height helper requests | 19 per height-colour area, 1 per pin, 1 per measure line, 19 per new 3D view | 100,000 per day |

Static file requests are free and unlimited. Height helper calls (Pages Functions and Workers)
share the 100,000 requests per day limit. Cached views send none. That leaves room for about
5,000 new 3D views per day, or far more 2D map browsing (only height colours and pins use the
helper there).

## Data

- Bavarian Surveying Administration (LDBV), CC BY 4.0, data changed
- Height API: DGM1, 1 m grid
- Maps: DOP20 aerial photos, relief, historical maps (Positionsblätter and Uraufnahme)
- Monuments: Bodendenkmäler from the Bayerisches Landesamt für Denkmalpflege (BLfD), CC BY-ND 4.0,
  shown unchanged from the public Denkmal-Daten WMS; Naturdenkmäler from the Bayerisches
  Landesamt für Umwelt (LfU), CC BY 4.0, from the public Schutzgebiete WMS. Spot-card site text
  comes from the GetFeatureInfo of the same official layers.
- Search and nearest place names: OpenStreetMap via Photon (reverse lookup for spot cards)
- Summits: named peaks with elevation from OpenStreetMap (ODbL), stored in `public/data/summits.json`
- City names, coordinates and population: OpenStreetMap (ODbL), stored in `src/data/cities.ts`

This is an independent project, not an official Bavarian government site.
