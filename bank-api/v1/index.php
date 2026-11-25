<?php
/* NEXUS Bank API v1 — точка входа и маршруты.
   Базовый адрес: https://itudron.ru/bank-api/v1/
   Маршрут берётся из ?route=… (переписывает .htaccess) или из PATH_INFO (index.php/transfers/score). */

define('NXB', 1);
require __DIR__ . '/lib/risk.php';
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/engine.php';

header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Authorization, Content-Type, Idempotency-Key, X-Nexus-Key, X-Nexus-Timestamp, X-Nexus-Signature');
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

[$apiKey, $keyCfg] = nxa_auth($method, $path, $body);
$env = (string)$keyCfg['env'];
nxa_rate($env, $apiKey);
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

// POST /v1/calls/events — сигнал о звонке из приложения банка (детектор NEXUS работает на телефоне)
if ($route === '/calls/events' && $method === 'POST') {
    $client = nxa_str($in, 'client_id', 64, true);
    $event = nxa_enum($in, 'event', ['started', 'risk_update', 'ended']);
    $risk = nxa_int($in, 'risk_score', 0, 100, 0);
    $scheme = nxa_str($in, 'scheme', 120);
    $prev = nxa_call_state($env, $client);
    nxa_tx($env, 'calls', function (array &$d) use ($client, $event, $risk, $scheme) {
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
        $c['updated'] = nxa_now();
        $d[$client] = $c;
    });
    $state = nxa_call_state($env, $client);
    if ($state['active'] && $state['risk_score'] >= 55 && $prev['risk_score'] < 55) {
        nxa_emit($env, 'call.high_risk', ['client_id' => $client, 'risk_score' => $state['risk_score'], 'scheme' => $state['scheme']]);
        nxa_incident($env, 'call_high_risk', 'Клиент на звонке с высоким риском мошенничества', ['client_id' => $client, 'risk_score' => $state['risk_score'], 'scheme' => $state['scheme']]);
    }
    $respond(['client_id' => $client, 'call' => $state, 'transfers_policy' => $state['active']
        ? ($state['risk_score'] >= 55 ? 'Переводы новым получателям будут удерживаться до конца звонка' : 'Переводы будут требовать подтверждения вне звонка')
        : 'Обычный режим']);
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
    $list = array_values(array_filter(nxa_read($env, 'stoplist'), function ($r) use ($status) {
        return $status === '' || $r['status'] === $status;
    }));
    usort($list, function ($a, $b) {
        return strcmp($b['updated'], $a['updated']);
    });
    $respond(['items' => array_map('nxa_ioc_public', array_slice($list, 0, $limit)), 'total' => count($list)]);
}

// POST /v1/stoplist/reports — сообщить о реквизите мошенника
if ($route === '/stoplist/reports' && $method === 'POST') {
    $rq = nxa_requisite(['type' => $in['type'] ?? '', 'value' => $in['value'] ?? ''], 'value');
    $source = nxa_enum($in, 'source', ['decoy', 'client_report', 'bank', 'partner', 'call_shield']);
    $reporter = nxa_str($in, 'reporter_id', 64) ?: ('anon-' . substr(hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . $apiKey), 0, 10));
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
                $out[] = ['kind' => $r['kind'], 'value' => $r['value'], 'status' => $r['status'], 'held' => false, 'id' => $r['id']];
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
    $respond($hook + ['note' => $env === 'sandbox' ? 'Песочница: доставки не уходят наружу, а записываются в GET /v1/webhooks/deliveries' : 'Секрет показан один раз — сохраните его'], 201);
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
if ($route === '/webhooks/deliveries' && $method === 'GET') {
    $respond(['items' => array_slice(nxa_read($env, 'deliveries'), 0, max(1, min(100, (int)($_GET['limit'] ?? 20))))]);
}

// POST /v1/sandbox/reset — только песочница: вернуть демо-данные
if ($route === '/sandbox/reset' && $method === 'POST') {
    if ($env !== 'sandbox') {
        nxa_fail(403, 'forbidden', 'Сброс доступен только в песочнице');
    }
    foreach (['stoplist', 'transfers', 'calls', 'messages', 'incidents', 'webhooks', 'deliveries', 'idempotency'] as $t) {
        @unlink(nxa_dir($env) . '/' . $t . '.json');
    }
    nxa_seed($env);
    $respond(['reset' => true]);
}

nxa_fail(404, 'not_found', 'Нет такого метода: ' . $method . ' ' . $path . '. Список — https://itudron.ru/bank-api/');
