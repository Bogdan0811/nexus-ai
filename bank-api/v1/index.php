<?php
/* NEXUS Bank API v1 — точка входа и маршруты.
   Базовый адрес: https://itudron.ru/bank-api/v1/
   Маршрут берётся из ?route=… (переписывает .htaccess) или из PATH_INFO (index.php/transfers/score). */

define('NXB', 1);
require __DIR__ . '/lib/risk.php';
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/store.php';
require __DIR__ . '/lib/engine.php';
require __DIR__ . '/lib/platform.php';
require __DIR__ . '/lib/callguard.php';

header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Authorization, Content-Type, Idempotency-Key, X-Nexus-Key, X-Nexus-Timestamp, X-Nexus-Signature, X-Nexus-Console, X-Nexus-Env');
header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
header('Access-Control-Expose-Headers: X-Request-Id, X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After');

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$route = (string)($_GET['route'] ?? ($_SERVER['PATH_INFO'] ?? ''));
$route = '/' . trim(preg_replace('#/+#', '/', $route), '/');
$path = '/v1' . ($route === '/' ? '' : $route);

$body = (string)file_get_contents('php://input', false, null, 0, NXA_MAX_BODY + 1);
if (strlen($body) > NXA_MAX_BODY) {
    nxa_fail(413, 'payload_too_large', 'Тело запроса больше 64 КБ');
}
$in = [];
if ($method === 'POST') {
    $in = $body === '' ? [] : json_decode($body, true);
    if (!is_array($in)) {
        nxa_fail(400, 'invalid_json', 'Тело запроса должно быть JSON-объектом');
    }
}

// без ключа доступен только health
if ($route === '/health' || $route === '/') {
    nxa_ok(['status' => 'ok', 'service' => 'NEXUS Bank API', 'version' => NXA_VERSION, 'time' => nxa_now(),
        'docs' => 'https://itudron.ru/bank-api/', 'openapi' => 'https://itudron.ru/bank-api/openapi.json']);
}

// кабинет банка (сессия по cookie)
if (strpos($route, '/account/') === 0) {
    nxp_routes($route, $method, $in);
}

$t0 = microtime(true);
[$apiKey, $keyCfg] = nxa_auth($method, $path, $body);
$env = (string)$keyCfg['env'];
// журнал запросов для кабинета (запросы самого кабинета не пишем)
if (empty($keyCfg['console'])) {
    register_shutdown_function(function () use ($env, $method, $path, $apiKey, $t0, $in) {
        $qs = preg_replace('/(^|&)route=[^&]*&?/', '$1', (string)($_SERVER['QUERY_STRING'] ?? ''));
        $qs = preg_replace('/(^|&)value=[^&]*/', '$1value=***', $qs); // реквизит в журнал не пишем
        nxp_log_request($env, ['id' => nxa_request_id(), 'at' => nxa_now(), 'method' => $method,
            'path' => $path . ($qs !== '' ? '?' . $qs : ''),
            'status' => http_response_code(), 'ms' => (int)round((microtime(true) - $t0) * 1000),
            'key' => substr($apiKey, 0, 12) . '…' . substr($apiKey, -4), 'client_id' => is_array($in) ? substr((string)($in['client_id'] ?? ''), 0, 64) : '']);
    });
}
$clientScope = ($keyCfg['scope'] ?? 'full') === 'client';
$clientIp = (string)($_SERVER['REMOTE_ADDR'] ?? '');
if ($clientScope) {
    // публичный ключ приложения: только проверка реквизита и сообщение о мошеннике, лимит — на IP
    $okRoute = ($route === '/stoplist/check' && $method === 'GET') || ($route === '/stoplist/reports' && $method === 'POST');
    if (!$okRoute) {
        nxa_fail(403, 'forbidden_scope', 'Публичный ключ приложения: доступны только GET /stoplist/check и POST /stoplist/reports. Остальное — по ключу банка.');
    }
    nxa_rate($env, $apiKey . '|' . $clientIp, NXA_RATE_CLIENT);
} else {
    nxa_rate($env, $apiKey);
}
nxa_seed($env);
header('X-Nexus-Environment: ' . $env);

$idem = substr(nxa_header('Idempotency-Key'), 0, 100);
if ($method === 'POST' && ($cached = nxa_idem_get($env, $route, $idem))) {
    header('Idempotent-Replayed: true');
    nxa_send(200, $cached);
}
$respond = function (array $data, int $code = 200) use ($env, $route, $idem, $method) {
    $payload = ['ok' => true, 'data' => $data];
    if ($method === 'POST') {
        nxa_idem_put($env, $route, $idem, $payload + ['request_id' => nxa_request_id()]);
    }
    nxa_send($code, $payload);
};

/* ---------------- маршруты ---------------- */
$seg = explode('/', trim($route, '/'));

// POST /v1/transfers/score — оценка перевода до проведения
if ($route === '/transfers/score' && $method === 'POST') {
    $respond(nxa_score_transfer($env, $in));
}

// POST /v1/transfers/{id}/outcome — итог перевода (обратная связь банка)
if ($seg[0] === 'transfers' && count($seg) === 3 && $seg[2] === 'outcome' && $method === 'POST') {
    $outcome = nxa_enum($in, 'outcome', ['executed', 'cancelled_by_client', 'fraud_confirmed', 'false_positive']);
    $respond(nxa_transfer_outcome($env, $seg[1], $outcome, nxa_str($in, 'comment', 300)));
}

/* Обновить состояние звонка клиента; при переходе через порог 55 — сигнал call.high_risk и инцидент */
$callUpdate = function (string $client, string $event, int $risk, string $scheme, string $source = 'app') use ($env): array {
    $prev = nxa_call_state($env, $client);
    nxa_tx($env, 'calls', function (array &$d) use ($client, $event, $risk, $scheme, $source) {
        $c = $d[$client] ?? ['active' => false, 'since' => null, 'risk_score' => 0, 'scheme' => null];
        if ($event === 'started') {
            $c = ['active' => true, 'since' => nxa_now(), 'risk_score' => $risk, 'scheme' => $scheme ?: null];
        } elseif ($event === 'risk_update') {
            $c['active'] = true;
            $c['since'] = $c['since'] ?: nxa_now();
            $c['risk_score'] = $risk;
            if ($scheme !== '') {
                $c['scheme'] = $scheme;
            }
        } else {
            $c['active'] = false;
        }
        $c['source'] = $source;
        $c['updated'] = nxa_now();
        $d[$client] = $c;
    });
    $state = nxa_call_state($env, $client);
    if ($state['active'] && $state['risk_score'] >= 55 && $prev['risk_score'] < 55) {
        nxa_emit($env, 'call.high_risk', ['client_id' => $client, 'risk_score' => $state['risk_score'], 'scheme' => $state['scheme']]);
        nxa_incident($env, 'call_high_risk', 'Клиент на звонке с высоким риском мошенничества', ['client_id' => $client, 'risk_score' => $state['risk_score'], 'scheme' => $state['scheme']]);
    }
    if ($event === 'ended' && $prev['active']) {
        nxa_emit($env, 'call.ended', ['client_id' => $client, 'max_risk_score' => $prev['risk_score'], 'scheme' => $prev['scheme']]);
    }
    return $state;
};
$policy = function (array $state): string {
    return $state['active']
        ? ($state['risk_score'] >= 55 ? 'Переводы новым получателям будут удерживаться до конца звонка' : 'Переводы будут требовать подтверждения вне звонка')
        : 'Обычный режим';
};

// POST /v1/calls/events — сигнал о звонке из приложения банка, SDK, оператора связи или колл-центра
if ($route === '/calls/events' && $method === 'POST') {
    $client = nxa_str($in, 'client_id', 64, true);
    $event = nxa_enum($in, 'event', ['started', 'risk_update', 'ended']);
    $risk = nxa_int($in, 'risk_score', 0, 100, 0);
    $scheme = nxa_str($in, 'scheme', 120);
    $source = nxa_enum($in, 'source', ['app', 'sdk', 'operator', 'ivr', 'call_center'], 'app');
    $state = $callUpdate($client, $event, $risk, $scheme, $source);
    $respond(['client_id' => $client, 'call' => $state, 'transfers_policy' => $policy($state)]);
}

// POST /v1/calls/transcript — фрагменты речи звонка (распознанный текст). NEXUS сам считает риск,
// а реквизиты, которые продиктовал мошенник, отправляет в стоп-лист (источник call_shield).
if ($route === '/calls/transcript' && $method === 'POST') {
    $client = nxa_str($in, 'client_id', 64, true);
    $callId = nxa_str($in, 'call_id', 64) ?: 'call';
    $speaker = nxa_enum($in, 'speaker', ['caller', 'client'], 'caller');
    $text = nxa_str($in, 'text', 1000, true);
    $tr = nxa_tx($env, 'transcripts', function (array &$d) use ($client, $callId, $speaker, $text) {
        $t = $d[$client] ?? null;
        if (!$t || $t['call_id'] !== $callId) {
            $t = ['call_id' => $callId, 'started' => nxa_now(), 'caller' => '', 'turns' => 0, 'reported' => []];
        }
        if ($speaker === 'caller') {
            $t['caller'] = mb_substr(trim($t['caller'] . ' ' . $text), -4000);
        }
        $t['turns']++;
        $t['updated'] = nxa_now();
        $d[$client] = $t;
        if (count($d) > 500) {
            $d = array_slice($d, -400, null, true);
        }
        return $t;
    });
    $res = $tr['caller'] !== '' ? scan_text($tr['caller']) : ['score' => 0, 'level' => 'safe', 'category' => null, 'reasons' => [], 'requisites' => [], 'advice' => []];
    $prev = nxa_call_state($env, $client);
    // обученная модель CallGuard: её порог переводится в шкалу тревоги 55
    // v3 — по репликам (транскрипт хранит склеенный текст звонящего, делим на фразы); без callguard-v3.json — v2
    $cg = nxa_callguard_lines(preg_split('/(?<=[.!?…])\s+/u', $tr['caller']) ?: []);
    $cgRisk = $cg['alert'] ? max(55, $cg['risk']) : min($cg['risk'], 50);
    $risk = max((int)$res['score'], $cgRisk, $prev['active'] ? (int)$prev['risk_score'] : 0);
    $state = $callUpdate($client, $prev['active'] ? 'risk_update' : 'started', $risk, (string)($res['category'] ?? ''), 'transcript');
    $STAGES = ['security' => 'Представился службой безопасности', 'block' => 'Пугает блокировкой', 'urgency' => 'Торопит',
        'codes' => 'Просит код из SMS', 'safe_account' => 'Просит перевести на «безопасный счёт»', 'prize' => 'Обещает выигрыш или компенсацию'];
    $stages = [];
    foreach ($res['reasons'] as $r) {
        if (isset($STAGES[$r['id'] ?? ''])) {
            $stages[] = ['code' => $r['id'], 'title' => $STAGES[$r['id']]];
        }
    }
    $reported = [];
    if ($risk >= 55) {
        foreach ($res['requisites'] ?? [] as $q) {
            $k = nxa_ioc_key($q['kind'], $q['value']);
            if (in_array($k, $tr['reported'], true)) {
                continue;
            }
            [$r, $changed] = nxa_ioc_report($env, $q['kind'], $q['value'], 'call_shield', 'call-' . substr(nxp_hash($client . $callId), 0, 10), 'Продиктован во время звонка с высоким риском');
            if ($changed) {
                nxa_emit($env, 'stoplist.status_changed', nxa_ioc_public($r));
            }
            $reported[] = ['type' => $q['kind'], 'value_masked' => nxa_mask($q['kind'], $q['value']), 'stoplist_status' => $r['status'], 'id' => $r['id']];
            nxa_tx($env, 'transcripts', function (array &$d) use ($client, $k) {
                $d[$client]['reported'][] = $k;
            });
        }
    }
    $respond(['client_id' => $client, 'call_id' => $callId, 'risk_score' => $risk, 'level' => $res['level'], 'scheme' => $res['category'],
        'stages' => $stages, 'signals' => array_map(function ($r) {
            return ['weight' => $r['w'], 'title' => $r['why']];
        }, array_slice($res['reasons'], 0, 6)),
        'model' => ['name' => 'CallGuard', 'version' => $cg['model'], 'probability' => $cg['p'], 'threshold' => $cg['thr'], 'alert' => $cg['alert'], 'signals' => $cg['signals']],
        'reported_requisites' => $reported, 'advice' => $res['advice'] ?? [],
        'client_warning' => $risk >= 55 ? 'Положите трубку. Банк никогда не просит коды и не переводит деньги на «безопасный счёт».' : null,
        'call' => $state, 'transfers_policy' => $policy($state)]);
}

// POST /v1/calls/outbound — банк регистрирует СВОЙ исходящий звонок клиенту (колл-центр, CRM).
// Только так кнопка «Банк мне звонит?» в приложении ответит «да». action: start | end
if ($route === '/calls/outbound' && $method === 'POST') {
    $client = nxa_str($in, 'client_id', 64, true);
    $action = nxa_enum($in, 'action', ['start', 'end'], 'start');
    $ttl = nxa_int($in, 'ttl_minutes', 1, 30, 15);
    $rec = nxa_tx($env, 'outbound', function (array &$d) use ($client, $action, $ttl, $in) {
        if ($action === 'end') {
            unset($d[$client]);
            return null;
        }
        $d[$client] = ['id' => nxa_id('obc'), 'operator' => nxa_str($in, 'operator', 80) ?: 'Сотрудник банка', 'purpose' => nxa_str($in, 'purpose', 160) ?: 'Звонок банка',
            'started' => nxa_now(), 'expires' => gmdate('Y-m-d\\TH:i:s\\Z', time() + 60 * $ttl)];
        if (count($d) > 2000) {
            $d = array_slice($d, -1500, null, true);
        }
        return $d[$client];
    });
    $respond(['client_id' => $client, 'outbound_call' => $rec, 'status' => $rec ? 'registered' : 'ended']);
}

// GET /v1/calls/verify?client_id= — кнопка «Банк мне звонит?» в приложении клиента.
// Нет зарегистрированного звонка банка → это не банк: риск текущего звонка поднимается до 95,
// переводы новым получателям удерживаются до конца звонка. Работает и против «второго телефона».
if ($route === '/calls/verify' && $method === 'GET') {
    $client = nxa_str($_GET, 'client_id', 64, true);
    $ob = nxa_read($env, 'outbound')[$client] ?? null;
    $real = $ob && strtotime($ob['expires']) > time();
    if ($real) {
        $respond(['client_id' => $client, 'bank_is_calling' => true, 'operator' => $ob['operator'], 'purpose' => $ob['purpose'], 'since' => $ob['started'],
            'client_message' => 'Да, сейчас вам звонит банк: ' . $ob['operator'] . '. Даже сейчас банк не попросит код из SMS, PIN или перевод на другой счёт.']);
    }
    $prev = nxa_call_state($env, $client);
    $state = $callUpdate($client, $prev['active'] ? 'risk_update' : 'started', max(95, (int)$prev['risk_score']), 'Звонящий выдаёт себя за банк — проверка «Банк мне звонит?» не подтвердила', 'app');
    nxa_incident($env, 'bank_impersonation', 'Клиент проверил звонок: банк не звонил', ['client_id' => $client, 'risk_score' => $state['risk_score']]);
    $respond(['client_id' => $client, 'bank_is_calling' => false,
        'client_message' => 'Банк вам сейчас НЕ звонит. Положите трубку. Переводы новым получателям удержаны до конца звонка.',
        'call' => $state, 'transfers_policy' => $policy($state)]);
}

// GET /v1/network/check?type=&value= — межбанковский стоп-лист: у скольких ДРУГИХ участников сети отмечен реквизит
if ($route === '/network/check' && $method === 'GET') {
    $rq = nxa_requisite(['type' => (string)($_GET['type'] ?? ''), 'value' => (string)($_GET['value'] ?? '')], 'value');
    $net = nxa_consortium($env, $rq['kind'], $rq['value']);
    $respond(['type' => $rq['kind'], 'value_masked' => nxa_mask($rq['kind'], $rq['value'])] + $net + [
        'explain' => $net['participants'] >= 2 ? 'Отмечен независимыми участниками — удерживать переводы' : ($net['participants'] === 1 ? 'Отмечен одним участником — подтверждение клиента' : 'В сети не отмечен')]);
}

// GET /v1/calls/active — клиенты, которые сейчас на звонке (экран аналитика)
if ($route === '/calls/active' && $method === 'GET') {
    $items = [];
    foreach (nxa_read($env, 'calls') as $cid => $c) {
        $st = nxa_call_state($env, (string)$cid);
        if ($st['active']) {
            $items[] = ['client_id' => (string)$cid, 'source' => $c['source'] ?? 'app'] + $st;
        }
    }
    usort($items, function ($a, $b) {
        return $b['risk_score'] <=> $a['risk_score'];
    });
    $respond(['items' => $items, 'total' => count($items)]);
}

// GET /v1/clients/{id}/call-state
if ($seg[0] === 'clients' && count($seg) === 3 && $seg[2] === 'call-state' && $method === 'GET') {
    $client = rawurldecode($seg[1]);
    $respond(['client_id' => $client, 'call' => nxa_call_state($env, $client)]);
}

// GET /v1/stoplist/check?value=…[&type=…]
if ($route === '/stoplist/check' && $method === 'GET') {
    $rq = nxa_requisite(['type' => (string)($_GET['type'] ?? ''), 'value' => (string)($_GET['value'] ?? '')], 'value');
    $r = nxa_ioc_get($env, $rq['kind'], $rq['value']);
    $respond(['found' => (bool)$r, 'type' => $rq['kind'], 'value_masked' => nxa_mask($rq['kind'], $rq['value']), 'entry' => $r ? nxa_ioc_public($r) : null,
        'action' => !$r ? 'Нет в стоп-листе' : (in_array($r['status'], ['corroborated', 'confirmed'], true) ? 'Удерживать переводы на этот реквизит' : 'Усиленная проверка, перевод не удерживать только из-за этой записи')]);
}

// GET /v1/stoplist?status=…
if ($route === '/stoplist' && $method === 'GET') {
    $status = (string)($_GET['status'] ?? '');
    $limit = max(1, min(200, (int)($_GET['limit'] ?? 50)));
    $list = nxa_ioc_all($env, $status);
    $respond(['items' => array_map('nxa_ioc_public', array_slice($list, 0, $limit)), 'total' => count($list)]);
}

// POST /v1/stoplist/reports — сообщить о реквизите мошенника
if ($route === '/stoplist/reports' && $method === 'POST') {
    $rq = nxa_requisite(['type' => $in['type'] ?? '', 'value' => $in['value'] ?? ''], 'value');
    if ($clientScope) {
        // из приложения — только приманка или жалоба клиента; независимость источника считается по IP,
        // поэтому один человек с разными reporter_id не поднимет статус до «подтверждён корреляцией»
        $source = nxa_enum($in, 'source', ['decoy', 'client_report']);
        $reporter = 'ip-' . substr(hash_hmac('sha256', $clientIp, nxa_hmac_key()), 0, 12);
    } else {
        $source = nxa_enum($in, 'source', ['decoy', 'client_report', 'bank', 'partner', 'call_shield']);
        $reporter = nxa_str($in, 'reporter_id', 64) ?: ('anon-' . substr(hash('sha256', $clientIp . $apiKey), 0, 10));
    }
    [$r, $changed] = nxa_ioc_report($env, $rq['kind'], $rq['value'], $source, $reporter, nxa_str($in, 'comment', 300));
    if ($changed) {
        nxa_emit($env, 'stoplist.status_changed', nxa_ioc_public($r));
    }
    $respond(['entry' => nxa_ioc_public($r), 'status_changed' => $changed], 201);
}

// POST /v1/stoplist/{id}/decision — решение аналитика банка (две подписи для подтверждения)
if ($seg[0] === 'stoplist' && count($seg) === 3 && $seg[2] === 'decision' && $method === 'POST') {
    $decision = nxa_enum($in, 'decision', ['confirm', 'revoke']);
    $analyst = nxa_str($in, 'analyst_id', 64, true);
    [$r, $changed, $approvals] = nxa_ioc_decide($env, $seg[1], $decision, $analyst);
    if (!$r) {
        nxa_fail(404, 'not_found', 'Запись стоп-листа ' . $seg[1] . ' не найдена');
    }
    if ($changed) {
        nxa_emit($env, 'stoplist.status_changed', nxa_ioc_public($r));
    }
    $respond(['entry' => nxa_ioc_public($r, true), 'approvals' => $approvals,
        'note' => $decision === 'confirm' && $r['status'] !== 'confirmed' ? 'Нужна вторая подпись другого аналитика (принцип четырёх глаз)' : null]);
}

// POST /v1/messages/check — проверка SMS / WhatsApp / Telegram
if ($route === '/messages/check' && $method === 'POST') {
    $text = nxa_str($in, 'text', 5000, true);
    $channel = nxa_enum($in, 'channel', ['sms', 'whatsapp', 'telegram', 'email', 'other'], 'other');
    $client = nxa_str($in, 'client_id', 64);
    $res = scan_text($text, function (array $reqs) use ($env) {
        $out = [];
        foreach ($reqs as $q) {
            $r = nxa_ioc_get($env, $q['kind'], $q['value']);
            if ($r) {
                $out[] = ['kind' => $r['kind'], 'value' => $q['value'], 'status' => $r['status'], 'held' => false, 'id' => $r['id']];
            }
        }
        return $out;
    });
    $reqs = array_map(function ($q) use ($env) {
        $r = nxa_ioc_get($env, $q['kind'], $q['value']);
        return ['type' => $q['kind'], 'value_masked' => nxa_mask($q['kind'], $q['value']), 'stoplist_status' => $r ? $r['status'] : null];
    }, $res['requisites'] ?? []);
    if ($client !== '') {
        nxa_tx($env, 'messages', function (array &$d) use ($client, $res, $channel) {
            array_unshift($d, ['client_id' => $client, 'level' => $res['level'], 'score' => $res['score'], 'category' => $res['category'], 'channel' => $channel, 'created' => nxa_now()]);
            $d = array_slice($d, 0, 1000);
        });
    }
    $respond(['risk_score' => (int)$res['score'], 'level' => $res['level'], 'verdict' => $res['verdict'], 'category' => $res['category'],
        'reasons' => array_map(function ($r) {
            return ['weight' => $r['w'], 'title' => $r['why']];
        }, $res['reasons'] ?? []),
        'requisites' => $reqs, 'urls' => $res['urls'] ?? [], 'advice' => $res['advice'] ?? [], 'channel' => $channel]);
}

// GET /v1/incidents?limit=…
if ($route === '/incidents' && $method === 'GET') {
    $limit = max(1, min(200, (int)($_GET['limit'] ?? 50)));
    $all = nxa_read($env, 'incidents');
    $respond(['items' => array_slice($all, 0, $limit), 'total' => count($all)]);
}

// вебхуки
if ($route === '/webhooks' && $method === 'POST') {
    $url = nxa_str($in, 'url', 500, true);
    if (stripos($url, 'https://') !== 0 || !filter_var($url, FILTER_VALIDATE_URL)) {
        nxa_fail(422, 'invalid_url', 'Адрес вебхука должен начинаться с https://');
    }
    $events = $in['events'] ?? ['*'];
    if (!is_array($events) || !$events) {
        nxa_fail(422, 'invalid_field', 'Поле «events» — массив событий или ["*"]');
    }
    foreach ($events as $e) {
        if ($e !== '*' && !in_array($e, NXA_EVENTS, true)) {
            nxa_fail(422, 'invalid_event', 'Неизвестное событие «' . $e . '». Допустимо: ' . implode(', ', NXA_EVENTS) . ' или *');
        }
    }
    $hook = ['id' => nxa_id('whk'), 'url' => $url, 'events' => array_values($events), 'secret' => 'whsec_' . bin2hex(random_bytes(16)), 'created' => nxa_now()];
    nxa_tx($env, 'webhooks', function (array &$d) use ($hook) {
        $d[] = $hook;
        $d = array_slice($d, -20);
    });
    $respond($hook + ['note' => $env === 'sandbox' ? 'Публичная песочница: доставки не уходят наружу, а записываются в GET /v1/webhooks/deliveries' : 'Секрет показан один раз — сохраните его. Проверить доставку: POST /v1/webhooks/' . $hook['id'] . '/test'], 201);
}
if ($route === '/webhooks' && $method === 'GET') {
    $respond(['items' => array_map(function ($h) {
        unset($h['secret']);
        return $h;
    }, nxa_read($env, 'webhooks'))]);
}
if ($seg[0] === 'webhooks' && count($seg) === 2 && $seg[1] !== 'deliveries' && $method === 'DELETE') {
    $id = $seg[1];
    $found = nxa_tx($env, 'webhooks', function (array &$d) use ($id) {
        $n = count($d);
        $d = array_values(array_filter($d, function ($h) use ($id) {
            return $h['id'] !== $id;
        }));
        return $n !== count($d);
    });
    if (!$found) {
        nxa_fail(404, 'not_found', 'Вебхук ' . $id . ' не найден');
    }
    $respond(['deleted' => $id]);
}
if ($seg[0] === 'webhooks' && count($seg) === 3 && $seg[2] === 'test' && $method === 'POST') {
    $id = $seg[1];
    $hook = null;
    foreach (nxa_read($env, 'webhooks') as $h) {
        if ($h['id'] === $id) {
            $hook = $h;
        }
    }
    if (!$hook) {
        nxa_fail(404, 'not_found', 'Вебхук ' . $id . ' не найден');
    }
    nxa_emit($env, 'webhook.test', ['message' => 'Тестовое событие NEXUS: проверка подписи и доступности адреса', 'webhook_id' => $id], $id);
    $last = nxa_read($env, 'deliveries')[0] ?? null;
    $respond(['delivery' => $last]);
}
if ($route === '/webhooks/deliveries' && $method === 'GET') {
    $respond(['items' => array_slice(nxa_read($env, 'deliveries'), 0, max(1, min(100, (int)($_GET['limit'] ?? 20))))]);
}

// POST /v1/sandbox/reset — только песочница: вернуть демо-данные
if ($route === '/sandbox/reset' && $method === 'POST') {
    if ($env !== 'sandbox' && substr($env, -5) !== '-test') {
        nxa_fail(403, 'forbidden', 'Сброс доступен только в тестовом окружении');
    }
    foreach (['stoplist', 'transfers', 'calls', 'transcripts', 'messages', 'incidents', 'webhooks', 'deliveries', 'idempotency'] as $t) {
        @unlink(nxa_dir($env) . '/' . $t . '.json');
    }
    nxa_ioc_reset($env);
    nxa_seed($env);
    $respond(['reset' => true]);
}

nxa_fail(404, 'not_found', 'Нет такого метода: ' . $method . ' ' . $path . '. Список — https://itudron.ru/bank-api/');
