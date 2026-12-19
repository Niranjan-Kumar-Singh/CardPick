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
        '/manifest.webmanifest',
        '/data/cards.json',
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

      const swPath = resolve(distDir, 'sw.js');
      const swSource = readFileSync(swPath, 'utf8');
      const version = Date.now().toString(36);
      const updated = swSource
        .replace('__REQUIRED_URLS__', JSON.stringify(requiredUrls))
        .replace('__ICON_URLS__', JSON.stringify(iconUrls))
        .replace('cardpick-shell-v2', `cardpick-shell-v2-${version}`);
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
