import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const manifestPath = path.join(distDir, 'manifest.webmanifest');
const swPath = path.join(distDir, 'sw.js');

const errors = [];

if (!fs.existsSync(manifestPath)) {
  errors.push('Missing dist/manifest.webmanifest');
} else {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  for (const field of ['name', 'short_name', 'start_url', 'display', 'icons']) {
    if (!manifest[field]) errors.push(`Manifest missing required field: ${field}`);
  }
  if (!['standalone', 'fullscreen', 'minimal-ui'].includes(manifest.display)) {
    errors.push(`Manifest display "${manifest.display}" is not installable`);
  }
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  let has192 = false;
  let has512 = false;
  for (const icon of icons) {
    const src = String(icon.src || '').replace(/^\//, '');
    const iconFile = path.join(distDir, src);
    if (!fs.existsSync(iconFile)) {
      errors.push(`Manifest icon missing in dist/: ${src}`);
    }
    const sizes = String(icon.sizes || '');
    if (sizes.includes('192x192')) has192 = true;
    if (sizes.includes('512x512')) has512 = true;
  }
  if (!has192) errors.push('Manifest missing 192x192 icon');
  if (!has512) errors.push('Manifest missing 512x512 icon');
  if (!manifest.share_target?.params?.text) {
    errors.push('Manifest missing Web Share Target text param');
  }
}

if (!fs.existsSync(swPath)) {
  errors.push('Missing dist/sw.js service worker');
}

if (errors.length > 0) {
  console.error('[PWA FAIL]\n' + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}

console.log('[PWA PASS] Manifest, icons, share_target, and service worker verified.');
