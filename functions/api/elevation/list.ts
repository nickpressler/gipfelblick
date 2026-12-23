/**
 * Cloudflare Pages Function: /api/elevation/list
 *
 * The official Bavarian height service only sends CORS headers to localhost and bayern.de
 * origins. This same-origin helper forwards POST requests so the app works on any domain.
 *
 * Deploy with Cloudflare Pages and a build output folder of `dist`:
 *   npx wrangler pages deploy dist
 * Wrangler bundles this `functions/` folder automatically when run from the project root.
 *
 * Request:  POST /api/elevation/list  {"srid":25832,"coords":[[easting,northing],...]}
 * Response: the official JSON answer, passed through with the upstream status code.
 */

const ELEVATION_API = 'https://geoservices.bayern.de/bvvapi/od/hoehen/v1/elevation/list';
const MAX_BODY_BYTES = 512 * 1024;
const UPSTREAM_TIMEOUT_MS = 25_000;
const UPSTREAM_RETRY_DELAY_MS = 160;

interface PagesContext {
  request: Request;
}

function jsonResponse(
  status: number,
  body: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      ...extraHeaders,
    },
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const { request } = context;

  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return jsonResponse(413, JSON.stringify({ error: 'payload_too_large' }));
  }

  let body: ArrayBuffer;
  try {
    body = await request.arrayBuffer();
  } catch {
    return jsonResponse(400, JSON.stringify({ error: 'request_failed' }));
  }
  if (body.byteLength === 0) {
    return jsonResponse(400, JSON.stringify({ error: 'empty_body' }));
  }
  if (body.byteLength > MAX_BODY_BYTES) {
    return jsonResponse(413, JSON.stringify({ error: 'payload_too_large' }));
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
    return jsonResponse(upstream.status, text);
  } catch {
    return jsonResponse(502, JSON.stringify({ error: 'upstream_unavailable' }));
  }
}

export function onRequestOptions(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'POST, OPTIONS',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
      'Access-Control-Max-Age': '86400',
    },
  });
}

export function onRequestGet(): Response {
  return jsonResponse(405, JSON.stringify({ error: 'method_not_allowed' }), { Allow: 'POST' });
}
