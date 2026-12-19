import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const OUT_DIR = resolve(import.meta.dirname, '../public/icons');
mkdirSync(OUT_DIR, { recursive: true });

function buildSvg({ maskable = false } = {}) {
  // Base dark color #0A0B10.
  // For maskable icon, use 40% padding total (20% inset per side -> foreground sits inside 60% safe zone: 102..410 on 512 canvas).
  const cardRect = maskable
    ? { x: 112, y: 148, w: 288, h: 216, rx: 32, stroke: 10, checkPath: 'M184 258 L234 308 L334 206', checkStroke: 26, chipX: 144, chipY: 184, chipW: 48, chipH: 34, chipRx: 8 }
    : { x: 64, y: 108, w: 384, h: 296, rx: 44, stroke: 12, checkPath: 'M164 260 L228 324 L352 192', checkStroke: 34, chipX: 108, chipY: 152, chipW: 64, chipH: 44, chipRx: 10 };

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0A0B10"/>
      <stop offset="100%" stop-color="#131622"/>
    </linearGradient>
    <linearGradient id="cardGrad" x1="${cardRect.x}" y1="${cardRect.y}" x2="${cardRect.x + cardRect.w}" y2="${cardRect.y + cardRect.h}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0C1F17"/>
      <stop offset="100%" stop-color="#135E42"/>
    </linearGradient>
    <linearGradient id="edgeGrad" x1="${cardRect.x}" y1="${cardRect.y}" x2="${cardRect.x + cardRect.w}" y2="${cardRect.y}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3DF2A6"/>
      <stop offset="100%" stop-color="#C6F432"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" ${maskable ? '' : 'rx="112"'} fill="url(#bgGrad)"/>
  <rect x="${cardRect.x}" y="${cardRect.y}" width="${cardRect.w}" height="${cardRect.h}" rx="${cardRect.rx}" fill="url(#cardGrad)" stroke="url(#edgeGrad)" stroke-width="${cardRect.stroke}"/>
  <rect x="${cardRect.chipX}" y="${cardRect.chipY}" width="${cardRect.chipW}" height="${cardRect.chipH}" rx="${cardRect.chipRx}" fill="#E6C260" opacity="0.92"/>
  <path d="${cardRect.checkPath}" fill="none" stroke="#3DF2A6" stroke-width="${cardRect.checkStroke}" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
}

const faviconSvg = buildSvg({ maskable: false });
const maskableSvg = buildSvg({ maskable: true });

writeFileSync(resolve(OUT_DIR, 'favicon.svg'), faviconSvg, 'utf8');

await sharp(Buffer.from(faviconSvg)).resize(192, 192).png().toFile(resolve(OUT_DIR, 'icon-192.png'));
await sharp(Buffer.from(faviconSvg)).resize(512, 512).png().toFile(resolve(OUT_DIR, 'icon-512.png'));
await sharp(Buffer.from(maskableSvg)).resize(512, 512).png().toFile(resolve(OUT_DIR, 'icon-512-maskable.png'));
await sharp(Buffer.from(faviconSvg)).resize(180, 180).png().toFile(resolve(OUT_DIR, 'apple-touch-icon.png'));

console.log('Generated favicon.svg and 4 PNG icons in public/icons/');
