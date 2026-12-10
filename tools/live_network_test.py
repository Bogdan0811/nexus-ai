# Живая проверка сети NEXUS: два независимых участника отмечают счёт -> третий видит 2 участника и удерживает перевод.
import urllib.parse
import json, urllib.request, secrets, random
B = 'https://itudron.ru/bank-api/v1'
def req(m, p, body=None, h=None):
    hh = {'Content-Type': 'application/json', 'User-Agent': 'nexus-selftest'}; hh.update(h or {})
    r = urllib.request.Request(B + p, data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None, headers=hh, method=m)
    try:
        with urllib.request.urlopen(r, timeout=20) as f: return f.status, json.loads(f.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
ORIGIN = {'Origin': 'https://itudron.ru'}
SB = {'Authorization': 'Bearer nx_test_sandbox_2026'}
def account():
    s, j = req('POST', '/account/signup', {'org': 'Самотест сеть', 'name': 'Тест', 'email': 'selftest+net' + secrets.token_hex(4) + '@example.com', 'password': 'pass-' + secrets.token_hex(6)}, ORIGIN)
    assert s == 201, j
    return {'Authorization': 'Bearer ' + j['data']['first_key']['key']}
ok = bad = 0
def check(n, c, x=''):
    global ok, bad; ok += bool(c); bad += (not c); print(('PASS ' if c else 'FAIL ') + n, x)
iban = 'KZ%02d 9KZT %04d %04d %04d' % (random.randint(10, 99), random.randint(0, 9999), random.randint(0, 9999), random.randint(0, 9999))
A, Bk = account(), account()
s, j = req('POST', '/stoplist/reports', {'type': 'iban', 'value': iban, 'source': 'decoy', 'comment': 'selftest'}, A)
check('bank A reports', s in (200, 201), s)
s, j = req('GET', '/network/check?type=iban&value=' + urllib.parse.quote(iban), None, SB)
check('1 participant -> confirm', s == 200 and j['data']['participants'] == 1 and j['data']['action'] == 'confirm', j.get('data'))
s, j = req('GET', '/network/check?type=iban&value=' + urllib.parse.quote(iban), None, A)
check('reporter does not count itself', s == 200 and j['data']['participants'] == 0, j.get('data'))
s, j = req('POST', '/stoplist/reports', {'type': 'iban', 'value': iban, 'source': 'client_report', 'comment': 'selftest'}, Bk)
check('bank B reports', s in (200, 201), s)
s, j = req('GET', '/network/check?type=iban&value=' + urllib.parse.quote(iban), None, SB)
check('2 participants -> hold', s == 200 and j['data']['participants'] == 2 and j['data']['action'] == 'hold', j.get('data'))
check('response has no raw IBAN', iban.replace(' ', '') not in json.dumps(j, ensure_ascii=False).replace(' ', ''))
s, j = req('POST', '/transfers/score', {'client_id': 'net-' + secrets.token_hex(3), 'amount': 150000, 'recipient': {'type': 'iban', 'value': iban}}, SB)
codes = [r['code'] for r in j.get('data', {}).get('reasons', [])]
check('transfer to network-flagged IBAN -> hold with network_hit', s == 200 and j['data']['decision'] == 'hold' and 'network_hit' in codes, (j.get('data', {}).get('decision'), codes))
print('\n%d passed, %d failed' % (ok, bad))
