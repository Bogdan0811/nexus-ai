// Сборка модулей страниц: src/<страница>/main.js (ES-модули) → assets/js/<страница>.js (обычный скрипт, IIFE).
// Страницы подключают собранный файл как раньше, сервер и HTML не меняются.
//   node scripts/build.mjs          — собрать
//   node scripts/build.mjs --check  — проверить, что собранные файлы совпадают с исходниками (CI)
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = ['client', 'bank', 'stage'];
const check = process.argv.includes('--check');
let stale = 0;

for (const page of PAGES) {
  const entry = path.join(ROOT, 'src', page, 'main.js');
  if (!fs.existsSync(entry)) continue; // страница ещё не переведена на модули — файл в assets/js правится вручную
  const out = path.join(ROOT, 'assets/js', page + '.js');
  const res = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    charset: 'utf8',
    legalComments: 'none',
    write: false,
    banner: { js: '/* СОБРАНО из src/' + page + '/ командой `npm run build` — не редактировать вручную. */' },
  });
  const code = res.outputFiles[0].text;
  if (check) {
    const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
    if (cur.replace(/\r\n/g, '\n') !== code) { // autocrlf в Windows-копии не считается расхождением
      stale++; console.error('устарел ' + path.relative(ROOT, out) + ' — выполните npm run build'); }
  } else {
    fs.writeFileSync(out, code);
    console.log('собран ' + path.relative(ROOT, out) + ' (' + code.split('\n').length + ' строк)');
  }
}
if (stale) process.exit(1);
