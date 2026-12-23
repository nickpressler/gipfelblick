/**
 * Gipfelblick height helper Worker (deployed to Cloudflare Workers).
 *
 * Public endpoint used by the online demo when the site is hosted as plain static files:
 *   POST https://gipfelblick-elevation.nick-pressler.workers.dev/api/elevation/list
 *   Body: {"srid":25832,"coords":[[easting,northing],...]}
 *
 * It forwards the request to the official Bavarian height service and adds CORS headers,
 * because that service only allows localhost and bayern.de origins.
 * Deploy from this folder:
 *   npx wrangler deploy
 */

const ELEVATION_API = 'https://geoservices.bayern.de/bvvapi/od/hoehen/v1/elevation/list';
const MAX_BODY_BYTES = 512 * 1024;
const UPSTREAM_TIMEOUT_MS = 25_000;
const UPSTREAM_RETRY_DELAY_MS = 160;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Access-Control-Max-Age': '86400',
};

function json(status, body, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

async function handleElevation(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'POST') {
    return json(405, JSON.stringify({ error: 'method_not_allowed' }), { Allow: 'POST' });
  }

  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return json(413, JSON.stringify({ error: 'payload_too_large' }));
  }

  let body;
  try {
    body = await request.arrayBuffer();
  } catch {
    return json(400, JSON.stringify({ error: 'request_failed' }));
  }
  if (body.byteLength === 0) {
    return json(400, JSON.stringify({ error: 'empty_body' }));
  }
  if (body.byteLength > MAX_BODY_BYTES) {
    return json(413, JSON.stringify({ error: 'payload_too_large' }));
  }

  const callUpstream = () =>
    fetch(ELEVATION_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

  try {
    let upstream = await callUpstream();
    // The official service sometimes answers a good batch with a brief 5xx; retry once.
    if (upstream.status >= 500 && upstream.status !== 501) {
      await upstream.arrayBuffer().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, UPSTREAM_RETRY_DELAY_MS));
      upstream = await callUpstream();
    }
    const text = await upstream.text();
    return json(upstream.status, text);
  } catch {
    return json(502, JSON.stringify({ error: 'upstream_unavailable' }));
  }
}

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/elevation/list') return handleElevation(request);
    if (pathname === '/') {
      return json(
        200,
        JSON.stringify({
          name: 'Gipfelblick height helper',
          usage: 'POST /api/elevation/list with {"srid":25832,"coords":[[easting,northing],...]}',
        }),
      );
    }
    return json(404, JSON.stringify({ error: 'not_found' }));
  },
};
