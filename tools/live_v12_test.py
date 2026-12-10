import json, urllib.request, urllib.parse, pathlib, random
B = 'https://itudron.ru/bank-api/v1'
H = {'Authorization': 'Bearer nx_test_sandbox_2026', 'Content-Type': 'application/json'}
def req(m, p, body=None):
    r = urllib.request.Request(B + p, data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None, headers=H, method=m)
    try:
        with urllib.request.urlopen(r, timeout=20) as f: return f.status, json.loads(f.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
ok = 0; bad = 0
def check(name, cond, extra=''):
    global ok, bad
    ok += bool(cond); bad += (not cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
# 1. parity PHP vs Python
ref = json.load(open(pathlib.Path(__file__).parent / 'out/ref.json', encoding='utf-8'))
diffs = []
for i, r in enumerate(ref[:12]):
    cid = 'cg-par-%d-%d' % (random.randint(0, 99999), i)
    s, j = req('POST', '/calls/transcript', {'client_id': cid, 'call_id': 'p' + str(i), 'speaker': 'caller', 'text': r['text']})
    if s != 200: print(s, j); break
    diffs.append(abs(j['data']['model']['probability'] - r['p']))
    req('POST', '/calls/events', {'client_id': cid, 'event': 'ended'})
check('PHP model == Python (12 texts)', diffs and max(diffs) < 0.001, 'max diff %.6f' % max(diffs or [1]))
# 2. transcript: unseen scheme
cid = 'cg-live-%d' % random.randint(0, 99999)
for t in ['Здравствуйте, это налоговая, у вас задолженность.', 'Если не оплатить сегодня, на вас наложат арест на счета.']:
    s, j = req('POST', '/calls/transcript', {'client_id': cid, 'call_id': 'x1', 'speaker': 'caller', 'text': t})
m = j['data']['model']
check('transcript returns model + risk>=55', s == 200 and m['alert'] and j['data']['risk_score'] >= 55, 'p=%s risk=%s signals=%s' % (m['probability'], j['data']['risk_score'], [x['code'] for x in m['signals']]))
# 3. verify without outbound -> not bank, risk 95
v = 'cg-ver-%d' % random.randint(0, 99999)
req('POST', '/calls/events', {'client_id': v, 'event': 'started', 'risk_score': 10})
s, j = req('GET', '/calls/verify?client_id=' + v)
check('verify: no outbound -> bank_is_calling false, risk 95', s == 200 and j['data']['bank_is_calling'] is False and j['data']['call']['risk_score'] >= 95, j['data'].get('client_message', j))
s, j = req('POST', '/transfers/score', {'client_id': v, 'amount': 380000, 'recipient': {'type': 'phone', 'value': '+77011234567'}, 'on_call': True})
check('transfer during spoofed call held/confirm', s == 200 and j['data']['decision'] in ('hold', 'confirm'), j['data'].get('decision'))
# 4. outbound registered -> verify true
w = 'cg-ob-%d' % random.randint(0, 99999)
s, j = req('POST', '/calls/outbound', {'client_id': w, 'operator': 'Динара, отдел карт', 'purpose': 'Перевыпуск карты'})
check('outbound registered', s == 200 and j['data']['status'] == 'registered', j['data'].get('outbound_call', {}).get('expires'))
s, j = req('GET', '/calls/verify?client_id=' + w)
check('verify: outbound -> bank_is_calling true', s == 200 and j['data']['bank_is_calling'] is True, j['data'].get('client_message'))
req('POST', '/calls/outbound', {'client_id': w, 'action': 'end'})
s, j = req('GET', '/calls/verify?client_id=' + w)
check('verify after end -> false', s == 200 and j['data']['bank_is_calling'] is False)
# 5. network check
s, j = req('GET', '/network/check?type=iban&value=' + urllib.parse.quote('KZ86125KZT5004100100'))
check('network/check responds', s == 200 and 'participants' in j['data'], j['data'])
check('network/check is hash-only (privacy field)', s == 200 and 'HMAC' in j['data'].get('privacy', ''), j['data'])
print('\n%d passed, %d failed' % (ok, bad))
