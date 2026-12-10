// Модель звонка CallGuard v3 (assets/js/callguard.js): паритет с Python и разумность решений
import { test, expect, beforeAll } from 'vitest';
import { load, read } from './load.mjs';

let CG;
beforeAll(() => { CG = load('assets/data/callguard-model.js', 'assets/data/callguard-v3.js', 'assets/js/callguard.js').CallGuard; });

test('загружена v3', () => { expect(CG.version).toBe(3); });

test('вероятности совпадают с эталонами Python (scripts/export_model.py)', () => {
  const ref = JSON.parse(read('tests/fixtures/callguard-v3-ref.json'));
  let worst = 0;
  for (const c of ref.cases) CG.scanLines(c.lines).forEach((r, k) => { worst = Math.max(worst, Math.abs(r.p - c.p[k])); });
  expect(ref.cases.length).toBeGreaterThan(10);
  expect(worst).toBeLessThan(1e-4);
});

test('мошеннический сценарий — тревога с объяснением; обычный звонок — нет', () => {
  const scam = CG.scoreLines(['Здравствуйте, служба безопасности банка.', 'По вашей карте подозрительная операция.', 'Продиктуйте код из СМС, чтобы отменить перевод.']);
  expect(scam.alert).toBe(true);
  expect(scam.why).toContain('просит код, PIN или данные карты');
  expect(CG.scoreLines(['Привет, это Айгерим из бухгалтерии.', 'Завтра собрание в десять.']).alert).toBe(false);
});

test('пустой звонок — нулевой риск', () => {
  expect(CG.scoreLines([])).toMatchObject({ p: 0, alert: false });
});
