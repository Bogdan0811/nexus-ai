// Общий стоп-лист на сервере (assets/js/stoplist-remote.js): кэш, офлайн-режим, отправка реквизитов
import { describe, test, expect, beforeAll, beforeEach, vi } from 'vitest';
import { load, CORE } from './load.mjs';

let NX;
const calls = [];
let reply = null; // функция (url, opts) → {status, body} или Error

beforeAll(() => {
  globalThis.fetch = vi.fn(async (url, opts) => {
    calls.push({ url: String(url), method: opts.method, body: opts.body ? JSON.parse(opts.body) : null, auth: opts.headers.Authorization });
    const r = reply(String(url), opts);
    if (r instanceof Error) throw r;
    return { ok: r.status < 400, status: r.status, json: async () => r.body };
  });
  NX = load(...CORE, 'assets/js/stoplist-remote.js');
});
beforeEach(() => { calls.length = 0; localStorage.removeItem('nexus_ai_iocs_v1'); });

const found = (status) => () => ({ status: 200, body: { ok: true, data: { found: true, entry: { id: 'x1', status, independent_sources: 2 } } } });

describe('check', () => {
  test('найденная запись попадает в локальный стоп-лист; запрос с публичным ключом', async () => {
    reply = found('corroborated');
    const e = await NX.remoteStop.check('iban', 'KZ11 1111 2222 3333 4444');
    expect(e.status).toBe('corroborated');
    expect(calls[0].auth).toBe('Bearer nx_pub_client_2026');
    expect(calls[0].url).toContain('route=/stoplist/check');
    expect(NX.iocs.status('iban', 'KZ11 1111 2222 3333 4444')).toBe('corroborated');
  });
  test('повтор в течение 30 с — из кэша, без запроса, и запись возвращается в очищенный локальный кэш', async () => {
    reply = found('confirmed');
    await NX.remoteStop.check('iban', 'KZ22 1111 2222 3333 4444');
    localStorage.removeItem('nexus_ai_iocs_v1');
    await NX.remoteStop.check('iban', 'KZ22 1111 2222 3333 4444');
    expect(calls).toHaveLength(1);
    expect(NX.iocs.status('iban', 'KZ22 1111 2222 3333 4444')).toBe('confirmed');
  });
  test('сервер недоступен — undefined и офлайн-режим', async () => {
    reply = () => new Error('network');
    const e = await NX.remoteStop.check('iban', 'KZ33 1111 2222 3333 4444');
    expect(e).toBeUndefined();
    expect(NX.remoteStop.state.online).toBe(false);
  });
  test('домен на сервер не отправляется', async () => {
    expect(await NX.remoteStop.check('domain', 'evil.top')).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe('отправка реквизитов', () => {
  test('реквизит, найденный на этом устройстве, уходит на сервер', async () => {
    reply = () => ({ status: 200, body: { ok: true, data: { entry: { id: 'y', status: 'suspected' } } } });
    NX.iocs.add([{ kind: 'iban', raw: 'KZ44 1111 2222 3333 4444' }], 'NEXUS Decoy');
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST');
    expect(post.body).toMatchObject({ type: 'iban', source: 'decoy' });
    expect(post.body.value).toBe('KZ441111222233334444');
  });
  test('записи, пришедшие с сервера, обратно не отправляются', async () => {
    reply = found('corroborated');
    await NX.remoteStop.check('iban', 'KZ55 1111 2222 3333 4444');
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});
