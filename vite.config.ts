import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import type { IncomingMessage, ServerResponse } from 'node:http';

const ELEVATION_API = 'https://geoservices.bayern.de/bvvapi/od/hoehen/v1/elevation/list';

/**
 * The official Bavarian height service only sends CORS headers to localhost and
 * bayern.de origins. Browsers block it on any other host, so this small
 * same-origin helper forwards height requests for the dev and preview servers.
 */
function elevationProxy() {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url || !req.url.startsWith('/api/elevation/list')) {
      next();
      return;
    }

    const sendJson = (status: number, body: string) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(body);
    };

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendJson(405, JSON.stringify({ error: 'method_not_allowed' }));
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      size += chunk.length;
      if (size > 512 * 1024) {
        aborted = true;
        sendJson(413, JSON.stringify({ error: 'payload_too_large' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', async () => {
      if (aborted) return;
      const body = Buffer.concat(chunks);
      const callUpstream = () =>
        fetch(ELEVATION_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body,
          signal: AbortSignal.timeout(25_000),
        });
      try {
        let upstream = await callUpstream();
        // Brief upstream 5xx answers are common under load; retry once before giving up.
        if (upstream.status >= 500 && upstream.status !== 501) {
          await upstream.arrayBuffer().catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, 160));
          upstream = await callUpstream();
        }
        const text = await upstream.text();
        sendJson(upstream.status, text);
      } catch {
        sendJson(502, JSON.stringify({ error: 'upstream_unavailable' }));
      }
    });

    req.on('error', () => {
      if (!res.writableEnded) sendJson(400, JSON.stringify({ error: 'request_failed' }));
    });
  };
}

function elevationProxyPlugin(): Plugin {
  return {
    name: 'gipfelblick-elevation-proxy',
    configureServer(server) {
      server.middlewares.use(elevationProxy());
    },
    configurePreviewServer(server) {
      server.middlewares.use(elevationProxy());
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    elevationProxyPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Gipfelblick — Bavaria LiDAR Explorer',
        short_name: 'Gipfelblick',
        description:
          'Explore Bavaria on a 2D map or in 3D with official LiDAR terrain, aerial photos and historical maps. Compare two map types side by side, measure distances, areas and climbs, save artifacts in projects and download map sections for fast offline use.',
        lang: 'en',
        dir: 'ltr',
        theme_color: '#0f2a23',
        background_color: '#0f2a23',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        categories: ['navigation', 'travel', 'education'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}'],
        // The main bundle is a little over 2 MiB; keep it in the offline precache.
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/wmtsod\d\.bayernwolke\.de\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'bavaria-map-tiles',
              expiration: { maxEntries: 320, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/geoservices\.bayern\.de\/od\/wms\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'bavaria-wms-images',
              expiration: { maxEntries: 240, maxAgeSeconds: 60 * 60 * 24 * 14 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/www\.lfu\.bayern\.de\/gdi\/wms\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'bavaria-nature-wms',
              expiration: { maxEntries: 160, maxAgeSeconds: 60 * 60 * 24 * 14 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { host: '0.0.0.0', port: 3000, strictPort: true },
  preview: { host: '0.0.0.0', port: 3000, strictPort: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
  },
});
