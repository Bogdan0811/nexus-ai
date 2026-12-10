// Оценка перевода (NX.scoreTransfer): база дропов, стоп-лист, нулевая сумма
import { test, expect, beforeAll, beforeEach } from 'vitest';
import { load, CORE } from './load.mjs';

let NX;
beforeAll(() => { NX = load(...CORE); });
beforeEach(() => { localStorage.removeItem('nexus_ai_iocs_v1'); });

test('нулевая сумма — решения нет', () => {
  expect(NX.scoreTransfer({ amount: 0, account: 'KZ12 3456 7890 1234 5678' }).decision).toBe('none');
});

test('счёт из базы дропов — блокировка', () => {
  const r = NX.scoreTransfer({ amount: 50000, account: 'KZ86 9KZT 0021 4471 0098' });
  expect(r.mule).toBeTruthy();
  expect(r.rules.some((x) => x.key === 'mule' && x.decision === 'block')).toBe(true);
});

test('получатель «на проверке» в стоп-листе — нужна проверка', () => {
  NX.iocs.add([{ kind: 'iban', raw: 'KZ12 3456 7890 1234 5678' }], 'NEXUS Decoy');
  const r = NX.scoreTransfer({ amount: 50000, account: 'KZ12 3456 7890 1234 5678' });
  expect(r.rules.some((x) => x.key === 'ioc_suspected')).toBe(true);
});

test('подтверждённый в стоп-листе — блокировка', () => {
  NX.iocs.mergeRemote('iban', 'KZ12 3456 7890 1234 5678', { id: 'r', status: 'corroborated' });
  const r = NX.scoreTransfer({ amount: 50000, account: 'KZ12 3456 7890 1234 5678' });
  expect(r.rules.some((x) => x.key === 'ioc' && x.decision === 'block')).toBe(true);
});
