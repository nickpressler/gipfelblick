import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

const mark = `
  <g transform="translate(512 512) scale(16) translate(-32 -32)">
    <g fill="none" stroke="#ffffff" stroke-opacity="0.09" stroke-width="0.075">
      <ellipse cx="32" cy="42" rx="25" ry="14"/>
      <ellipse cx="32" cy="42" rx="18" ry="10"/>
    </g>
    <circle cx="43.5" cy="20.5" r="6.6" fill="#d9f36b"/>
    <path d="M8.5 47.5 L22.3 25.4 C23.4 23.6 24.9 23.6 26 25.4 L33.1 36.8 L38.6 29.2 C39.7 27.5 41.1 27.5 42.2 29.2 L55.5 47.5 Z" fill="#f5f0e4"/>
    <path d="M30.2 32.2 L33.1 36.8 L35.6 33.2 L39.2 38.4 L25.5 38.4 Z" fill="#102a22" fill-opacity="0.16"/>
    <path d="M9 53.4 C18 49.8 24 55.8 33 52.9 C40.5 50.5 47 50.4 55 53.4" fill="none" stroke="#d9f36b" stroke-width="2.8" stroke-linecap="round"/>
  </g>`;

const rounded = (radius) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    <radialGradient id="g" cx="72%" cy="18%" r="85%">
      <stop offset="0" stop-color="#21493c"/>
      <stop offset="0.55" stop-color="#102a22"/>
      <stop offset="1" stop-color="#0a1e18"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="1024" height="1024" rx="${radius}" fill="url(#g)"/>
  ${mark}
</svg>`;

const fullBleed = (scale) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    <radialGradient id="g" cx="72%" cy="18%" r="85%">
      <stop offset="0" stop-color="#21493c"/>
      <stop offset="0.55" stop-color="#102a22"/>
      <stop offset="1" stop-color="#0a1e18"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="1024" height="1024" fill="url(#g)"/>
  <g transform="translate(512 512) scale(${scale}) translate(-512 -512)">
    ${mark}
  </g>
</svg>`;

await mkdir('public/icons', { recursive: true });

const roundedSvg = Buffer.from(rounded(228));
const fullSvg = Buffer.from(fullBleed(1));
const maskableSvg = Buffer.from(fullBleed(0.8));

const jobs = [
  ['public/icons/icon-512.png', roundedSvg, 512],
  ['public/icons/icon-192.png', roundedSvg, 192],
  ['public/icons/apple-touch-icon.png', fullSvg, 180],
  ['public/icons/icon-maskable-512.png', maskableSvg, 512],
  ['public/icons/favicon-32.png', roundedSvg, 32],
];

for (const [out, svg, size] of jobs) {
  await sharp(svg, { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toFile(out);
  console.log('wrote', out);
}
