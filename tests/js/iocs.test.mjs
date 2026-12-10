// Локальный стоп-лист: жизненный цикл статусов и слияние с серверным (NX.iocs)
import { describe, test, expect, beforeAll, beforeEach } from 'vitest';
import { load, CORE } from './load.mjs';

let NX;
beforeAll(() => { NX = load(...CORE); });
beforeEach(() => { localStorage.removeItem('nexus_ai_iocs_v1'); });

const ACC = 'KZ12 3456 7890 1234 5678';

describe('NX.iocs.add', () => {
  test('один источник — «на проверке»', () => {
    const fresh = NX.iocs.add([{ kind: 'iban', raw: ACC }], 'NEXUS Decoy', { session: 's1' });
    expect(fresh).toHaveLength(1);
    expect(NX.iocs.status('iban', ACC)).toBe('suspected');
  });
  test('второй независимый источник повышает статус', () => {
    NX.iocs.add([{ kind: 'iban', raw: ACC }], 'NEXUS Decoy', { session: 's1', client: 'a' });
    NX.iocs.add([{ kind: 'iban', raw: ACC }], 'Жалоба клиента', { session: 's2', client: 'b' });
    expect(NX.iocs.status('iban', ACC)).toBe('corroborated');
  });
  test('повтор из той же сессии независимым не считается', () => {
    NX.iocs.add([{ kind: 'iban', raw: ACC }], 'NEXUS Decoy', { session: 's1', client: 'a' });
    NX.iocs.add([{ kind: 'iban', raw: ACC }], 'Жалоба клиента', { session: 's1', client: 'a' });
    expect(NX.iocs.status('iban', ACC)).toBe('suspected');
  });
});

describe('NX.iocs.mergeRemote', () => {
  test('запись с сервера попадает в локальный кэш', () => {
    const r = NX.iocs.mergeRemote('iban', ACC, { id: 'r1', status: 'corroborated', independent_sources: 2 });
    expect(r.remote).toMatchObject({ id: 'r1', status: 'corroborated', sources: 2 });
    expect(NX.iocs.status('iban', ACC)).toBe('corroborated');
  });
  test('статус только повышается, не понижается', () => {
    NX.iocs.mergeRemote('iban', ACC, { id: 'r1', status: 'confirmed' });
    NX.iocs.mergeRemote('iban', ACC, { id: 'r1', status: 'suspected' });
    expect(NX.iocs.status('iban', ACC)).toBe('confirmed');
  });
  test('неизвестный статус игнорируется', () => {
    expect(NX.iocs.mergeRemote('iban', ACC, { status: 'hacked' })).toBeNull();
    expect(NX.iocs.find('iban', ACC)).toBeNull();
  });
});
