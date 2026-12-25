import {createHash} from 'node:crypto';

// Downloads stay out of the PWA shell and the native WebView2 bundle.
export const installer = 'downloads/SkyLight-0.9.1-Windows-x64.exe';
export const installerHash = 'ee288817a3eb4f2227b612934256987c508913ae2d805014c4c6419d7a307a4d';
export const files = {
  'index.html': 'text/html; charset=utf-8',
  'media.css': 'text/css',
  'room.js': 'text/javascript',
  'call.js': 'text/javascript',
  'install.js': 'text/javascript',
  'sw.js': 'text/javascript',
  'manifest.webmanifest': 'application/manifest+json',
  'icon-180.png': 'image/png',
  'icon-192.png': 'image/png',
  'icon-512.png': 'image/png',
};

export const siteFiles = {...files, [installer]:'application/octet-stream'};

// Netlify can prepend a hosting comment to the Brotli variant of the HTML.
// Pin the exact reviewed comment. All executable content must match byte for byte.
export function matchesAsset(path, actual, expected) {
  if (actual.equals(expected)) return true;
  if (path !== 'index.html' || actual.length !== expected.length + 326) return false;
  const start = actual.indexOf('<!-- This site is hosted on Netlify.');
  if (start < 0 || !expected.subarray(0,start).toString().endsWith('<meta charset="utf-8" />\n')) return false;
  const end = start + 326;
  const comment = actual.subarray(start,end);
  return createHash('sha256').update(comment).digest('hex') ===
      '7feb82a3fbce8fa2e6dd08f470606065108250eea5258e36e508ecb7f28c85b5' &&
    actual.subarray(0,start).equals(expected.subarray(0,start)) &&
    actual.subarray(end).equals(expected.subarray(start));
}
