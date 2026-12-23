# Gipfelblick

A friendly 3D terrain viewer for Bavaria, built on official Bavarian open data.

**Live app:** https://gipfelblick.pages.dev

- **Aerial photo** (DOP20), **LiDAR relief**, **historical maps** and **height colors**
- Heights from the official 1 m terrain model (DGM1)
- Place search from OpenStreetMap (Photon)
- Installable as an app (PWA). No account and no API key.
- Made for hiking, relic hunting and archaeology. The Help window in the app explains each one.

## Run locally

    npm install
    npm run dev

The dev and preview servers forward `/api/elevation/list` to the official height service.

## Build

    npm run build

The static site goes to `dist/`.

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
| Files in the built site | 23 | 20,000 |
| Largest built file | 1.9 MB | 25 MiB |
| Pages builds per month | manual deploys only | 500 |
| Height helper script | 2.9 KB | 64 MiB |
| Height helper requests | 12 per new view | 100,000 per day |

Static file requests are free and unlimited. Height helper calls (Pages Functions and
Workers) share the 100,000 requests per day limit. A new terrain view sends 12 batches of
800 points, plus retries when the official service is busy. Cached views send none. That
leaves room for about 8,000 new views per day on the Free plan.

## Data

- Bavarian Surveying Administration (LDBV), CC BY 4.0, data changed
- Height API: DGM1, 1 m grid
- Maps: DOP20 aerial photos, relief, historical maps (Positionsblätter and Uraufnahme)
- Search: OpenStreetMap via Photon

This is an independent project, not an official Bavarian government site.
