// Загрузка браузерных скриптов приложения (IIFE в window.NX) в окружение jsdom vitest — так же, как их грузит страница.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

export function load(...files) {
  for (const f of files) (0, eval)(read(f) + '\n//# sourceURL=' + f);
  return window.NX;
}

export const CORE = ['assets/js/i18n.js', 'assets/js/core.js'];
