// Разбор реквизитов и экранирование (assets/js/core.js)
import { describe, test, expect, beforeAll } from 'vitest';
import { load, CORE } from './load.mjs';

let NX;
beforeAll(() => { NX = load(...CORE); });

describe('NX.normIoc', () => {
  test('телефон приводится к +7XXXXXXXXXX', () => {
    expect(NX.normIoc('phone', '8 (708) 555-12-90')).toBe('+77085551290');
    expect(NX.normIoc('phone', '+7 708 555 12 90')).toBe('+77085551290');
    expect(NX.normIoc('phone', '12345')).toBe('');
  });
  test('IBAN и карта — без пробелов, верхний регистр', () => {
    expect(NX.normIoc('iban', 'kz86 9kzt 0021 4471 0098')).toBe('KZ869KZT002144710098');
    expect(NX.normIoc('card', '4400-4301-2345-6789')).toBe('4400430123456789');
  });
  test('домен — без схемы, www и пути', () => {
    expect(NX.normIoc('domain', 'https://www.Kaspi-Bonus.top/login?x=1')).toBe('kaspi-bonus.top');
  });
});

describe('NX.ibanValid', () => {
  test('контрольная сумма MOD-97', () => {
    expect(NX.ibanValid('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(NX.ibanValid('GB83 WEST 1234 5698 7654 32')).toBe(false);
  });
  test('казахстанский IBAN — ровно 20 символов', () => {
    expect(NX.ibanValid('KZ86125KZT50041001001')).toBe(false);
  });
});

describe('NX.parseAccount', () => {
  test('распознаёт IBAN, карту и телефон', () => {
    expect(NX.parseAccount('KZ86 9KZT 0021 4471 0098')).toMatchObject({ kind: 'iban', value: 'KZ869KZT002144710098' });
    expect(NX.parseAccount('4400 4301 2345 6789')).toMatchObject({ kind: 'card', value: '4400430123456789' });
    expect(NX.parseAccount('87085551290')).toMatchObject({ kind: 'phone', value: '+77085551290' });
    expect(NX.parseAccount('')).toBeNull();
  });
});

describe('NX.extractIocs', () => {
  test('находит реквизиты в тексте и не путает цифры IBAN с телефоном', () => {
    const r = NX.extractIocs('Переведите на KZ86 9KZT 0021 4471 0098, а потом позвоните +7 708 555 12 90');
    expect(r.map((x) => x.kind).sort()).toEqual(['iban', 'phone']);
    expect(r.find((x) => x.kind === 'phone').value).toBe('+77085551290');
  });
  test('без реквизитов — пусто', () => {
    expect(NX.extractIocs('Добрый день, как дела?')).toEqual([]);
  });
});

test('NX.esc экранирует HTML', () => {
  expect(NX.esc('<img src=x onerror="a()">&\'')).toBe('&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;');
});
