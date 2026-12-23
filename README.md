# Gipfelblick

A friendly map and 3D terrain viewer for Bavaria, built on official Bavarian open data.

**Live app:** https://gipfelblick.pages.dev

- **2D map first**: pan and zoom freely over all of Bavaria, with official WMS map tiles
- **3D toggle** when you want to tilt, spin and lift the land
- **Surfaces**: Aerial photo (DOP20), LiDAR relief, historical maps and height colors
- **Modes**: Explore, Relic hunting (close-up height colors, dense contours, elevation labels) and
  Hiking (summit markers from OpenStreetMap)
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
  service worker cache, so panning back is instant.
- Height colours on the 2D map fetch a height grid for the visible area and draw the coloured
  relief locally: 65 × 65 in Explore (9 helper requests in one round, about 1.5 s) and 97 × 97 in
  Relic hunting (19 requests, about 2 s), where the colours also let the official LiDAR hillshade
  show through for fine detail.
- A pin height is a single 1-point helper request (about 1 s).
- 3D loads only when you switch it on: heights use 19 batches of 500 points with 10 in flight (two
  rounds, about 1.5 s), and only the image for the selected surface is fetched. Other surfaces are
  fetched on demand when you switch to them.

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
| Largest built file | under 2 MB | 25 MiB |
| Pages builds per month | manual deploys only | 500 |
| Height helper script | 2.9 KB | 64 MiB |
| Height helper requests | 9 (Explore) or 19 (Relic) per height-colour area, 1 per pin, 19 per new 3D view | 100,000 per day |

Static file requests are free and unlimited. Height helper calls (Pages Functions and Workers)
share the 100,000 requests per day limit. Cached views send none. That leaves room for about
5,000 new 3D views per day, or far more 2D map browsing (only height colours and pins use the
helper there).

## Data

- Bavarian Surveying Administration (LDBV), CC BY 4.0, data changed
- Height API: DGM1, 1 m grid
- Maps: DOP20 aerial photos, relief, historical maps (Positionsblätter and Uraufnahme)
- Search: OpenStreetMap via Photon
- Summits: named peaks with elevation from OpenStreetMap (ODbL), stored in `public/data/summits.json`

This is an independent project, not an official Bavarian government site.
