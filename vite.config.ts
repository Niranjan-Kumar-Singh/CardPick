import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

function swPrecachePlugin(): Plugin {
  return {
    name: 'cardpick-sw-precache',
    closeBundle() {
      const distDir = resolve(import.meta.dirname, 'dist');
      const assetsDir = resolve(distDir, 'assets');
      const assetFiles = readdirSync(assetsDir).map((f) => `/assets/${f}`);
      const requiredAssets = assetFiles.filter((f) => !f.endsWith('.woff'));
      const optionalAssets = assetFiles.filter((f) => f.endsWith('.woff'));

      const requiredUrls = [
        '/',
        '/index.html',
        '/privacy.html',
        '/preload.js',
        '/manifest.webmanifest',
        '/data/cards.json',
        '/data/search_data.json',
        '/data/changelog.json',
        ...requiredAssets,
      ];

      const iconUrls = [
        '/icons/favicon.svg',
        '/icons/icon-192.png',
        '/icons/icon-512.png',
        '/icons/icon-512-maskable.png',
        '/icons/apple-touch-icon.png',
        ...optionalAssets,
      ];

      // Inject woff2 font preloads into index.html so fonts download in parallel with JS/CSS
      const indexPath = resolve(distDir, 'index.html');
      const fontPreloads = assetFiles
        .filter((f) => f.endsWith('.woff2') && (f.includes('figtree-latin-400') || f.includes('figtree-latin-600') || f.includes('bricolage-grotesque-latin-700')))
        .map((f) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="${f}" />`)
        .join('\n    ');
      if (fontPreloads) {
        const html = readFileSync(indexPath, 'utf8');
        writeFileSync(indexPath, html.replace('</head>', `    ${fontPreloads}\n  </head>`), 'utf8');
      }

      const swPath = resolve(distDir, 'sw.js');
      const swSource = readFileSync(swPath, 'utf8');
      const version = Date.now().toString(36);
      const updated = swSource
        .replace('__REQUIRED_URLS__', JSON.stringify(requiredUrls))
        .replace('__ICON_URLS__', JSON.stringify(iconUrls))
        .replace('cardpick-shell-v3', `cardpick-shell-v4-${version}`)
        .replace('cardpick-data-v3', `cardpick-data-v4-${version}`);
      writeFileSync(swPath, updated, 'utf8');
    },
  };
}

export default defineConfig({
  plugins: [preact(), swPrecachePlugin()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
  },
});
