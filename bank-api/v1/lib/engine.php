<?php
/* NEXUS Bank API v1 · логика: стоп-лист, оценка перевода, звонки, проверка сообщений, инциденты, вебхуки.
   Правила те же, что в демо-банке bcc (inc/bank.php → score_transfer, inc/risk.php → scan_text). */

if (!defined('NXB')) {
    http_response_code(403);
    exit;
}

const NXA_STATUS_LABEL = [
    'suspected' => 'на проверке (один источник)',
    'corroborated' => 'подтверждён корреляцией (2+ независимых источника)',
    'confirmed' => 'подтверждён аналитиками банка (две подписи)',
    'revoked' => 'снят как ложное срабатывание',
];
const NXA_EVENTS = ['transfer.held', 'transfer.confirm_required', 'incident.created', 'stoplist.status_changed', 'call.high_risk', 'call.ended'];

/* ---------------- стоп-лист ---------------- */
function nxa_ioc_key(string $kind, string $value): string
{
    return $kind . ':' . $value;
}

/* Демо-записи песочницы: реквизиты из сценариев NEXUS (вымышленные) */
function nxa_seed(string $env): void
{
    if ($env !== 'sandbox' && substr($env, -5) !== '-test') {
        return;
    }
    nxa_tx($env, 'stoplist', function (array &$d) {
        if (!empty($d)) {
            return;
        }
        $seed = [
            ['iban', 'KZ33 9KZT 0031 7702 4419', 'confirmed', ['decoy', 'client_report', 'bank']],
            ['phone', '+77472103318', 'corroborated', ['decoy', 'client_report']],
            ['card', '4400 4302 1234 5679', 'suspected', ['client_report']],
        ];
        foreach ($seed as $s) {
            $v = norm_req($s[0], $s[1]);
            if ($v === '') {
                continue;
            }
            $srcs = [];
            foreach ($s[3] as $i => $src) {
                $srcs[] = ['source' => $src, 'reporter' => 'seed-' . $i, 'at' => nxa_now(), 'comment' => 'Демо-запись песочницы'];
            }
            $d[nxa_ioc_key($s[0], $v)] = [
                'id' => 'ioc_seed' . count($d), 'kind' => $s[0], 'value' => $v, 'status' => $s[2],
                'sources' => $srcs, 'approvals' => $s[2] === 'confirmed' ? ['analyst-1', 'analyst-2'] : [],
                'first_seen' => nxa_now(), 'updated' => nxa_now(),
            ];
        }
    });
}

function nxa_ioc_get(string $env, string $kind, string $value): ?array
{
    $all = nxa_read($env, 'stoplist');
    $r = $all[nxa_ioc_key($kind, $value)] ?? null;
    return ($r && $r['status'] !== 'revoked') ? $r : null;
}

function nxa_ioc_public(array $r, bool $full = false): array
{
    $out = [
        'id' => $r['id'], 'type' => $r['kind'], 'value_masked' => nxa_mask($r['kind'], $r['value']),
        'status' => $r['status'], 'status_label' => NXA_STATUS_LABEL[$r['status']] ?? $r['status'],
        'independent_sources' => nxa_independent($r), 'first_seen' => $r['first_seen'], 'updated' => $r['updated'],
    ];
    if ($full) {
        $out['sources'] = array_map(function ($s) {
            return ['source' => $s['source'], 'at' => $s['at']];
        }, $r['sources']);
        $out['approvals'] = count($r['approvals'] ?? []);
    }
    return $out;
}

/* независимые источники: разные пары «тип источника + кто сообщил» */
function nxa_independent(array $r): int
{
    $seen = [];
    foreach ($r['sources'] as $s) {
        $seen[$s['source'] . '|' . $s['reporter']] = true;
    }
    return count($seen);
}

/* Добавить сообщение о реквизите. Жизненный цикл: 1 источник → suspected, 2+ независимых → corroborated,
   confirmed — только двумя разными аналитиками (четыре глаза). Защита от «отравления»: один источник
   сам по себе перевод не удерживает. Возвращает [запись, изменился_ли_статус]. */
function nxa_ioc_report(string $env, string $kind, string $value, string $source, string $reporter, string $comment): array
{
    $res = nxa_ioc_report_tx($env, $kind, $value, $source, $reporter, $comment);
    if (!empty($res[0])) {
        nxa_net_publish($env, $res[0]);
    }
    return $res;
}
function nxa_ioc_report_tx(string $env, string $kind, string $value, string $source, string $reporter, string $comment): array
{
    return nxa_tx($env, 'stoplist', function (array &$d) use ($kind, $value, $source, $reporter, $comment) {
        $k = nxa_ioc_key($kind, $value);
        $r = $d[$k] ?? ['id' => nxa_id('ioc'), 'kind' => $kind, 'value' => $value, 'status' => 'suspected', 'sources' => [], 'approvals' => [], 'first_seen' => nxa_now(), 'updated' => nxa_now()];
        $before = isset($d[$k]) ? $r['status'] : null;
        $r['sources'][] = ['source' => $source, 'reporter' => $reporter, 'at' => nxa_now(), 'comment' => mb_substr($comment, 0, 300)];
        if ($r['status'] === 'revoked') {
            $r['status'] = 'suspected';
        }
        if ($r['status'] === 'suspected' && nxa_independent($r) >= 2) {
            $r['status'] = 'corroborated';
        }
        $r['updated'] = nxa_now();
        $d[$k] = $r;
        return [$r, $before !== $r['status']];
    });
}

/* Решение аналитика: confirm (нужны две разные подписи) или revoke */
function nxa_ioc_decide(string $env, string $id, string $decision, string $analyst): array
{
    $res = nxa_ioc_decide_tx($env, $id, $decision, $analyst);
    if (!empty($res[0])) {
        nxa_net_publish($env, $res[0]);
    }
    return $res;
}
function nxa_ioc_decide_tx(string $env, string $id, string $decision, string $analyst): array
{
    return nxa_tx($env, 'stoplist', function (array &$d) use ($id, $decision, $analyst) {
        foreach ($d as $k => $r) {
            if ($r['id'] !== $id) {
                continue;
            }
            $before = $r['status'];
            if ($decision === 'revoke') {
                $r['status'] = 'revoked';
                $r['approvals'] = [];
            } else {
                if (!in_array($analyst, $r['approvals'] ?? [], true)) {
                    $r['approvals'][] = $analyst;
                }
                if (count($r['approvals']) >= 2) {
                    $r['status'] = 'confirmed';
                }
            }
            $r['updated'] = nxa_now();
            $d[$k] = $r;
            return [$r, $before !== $r['status'], count($r['approvals'] ?? [])];
        }
        return [null, false, 0];
    });
}

/* ---------------- сеть NEXUS: межбанковский стоп-лист ----------------
   Каждый участник (аккаунт платформы) видит только СЧЁТЧИК: у скольких других участников реквизит
   отмечен и с каким максимальным статусом. Кто именно сообщил и детали — не раскрываются.
   Демо-записи песочницы (seed) не считаются. Удержание — только когда реквизит отметили
   2+ независимых участника (защита от «отравления» одним банком). */
function nxa_participant(string $env): string
{
    return preg_replace('/-(test|live)$/', '', $env);
}
/* Приватность сети: в общий индекс уходит только HMAC-SHA256(ключ сети, «тип:реквизит») и псевдоним
   участника. Сами счета, телефоны, карты, комментарии и данные клиентов остаются в банке-участнике.
   Банк проверяет реквизит, вычисляя тот же хэш, — по хэшу восстановить счёт без ключа сети нельзя. */
function nxa_net_key(): string
{
    $dir = nxa_dir('_network');
    $f = $dir . '/.key';
    if (!is_file($f)) {
        @file_put_contents($f, bin2hex(random_bytes(32)), LOCK_EX);
    }
    $k = trim((string)@file_get_contents($f));
    return $k !== '' ? $k : 'nexus-network-dev';
}
function nxa_net_hash(string $kind, string $value): string
{
    return hash_hmac('sha256', $kind . ':' . $value, nxa_net_key());
}
function nxa_net_pseudo(string $env): string
{
    return 'p' . substr(hash_hmac('sha256', 'participant:' . nxa_participant($env), nxa_net_key()), 0, 16);
}
/* опубликовать (или снять) отметку участника в общем индексе; демо-записи песочницы не публикуются */
function nxa_net_publish(string $env, array $r): void
{
    $real = array_filter($r['sources'] ?? [], function ($x) {
        return strpos((string)($x['reporter'] ?? ''), 'seed-') !== 0;
    });
    $h = nxa_net_hash((string)$r['kind'], (string)$r['value']);
    $me = nxa_net_pseudo($env);
    $status = (string)($r['status'] ?? '');
    $first = $r['first_seen'] ?? null;
    nxa_tx('_network', 'index', function (array &$d) use ($h, $me, $status, $first, $real) {
        if (!$real || $status === 'revoked') {
            unset($d[$h][$me]);
            if (empty($d[$h])) {
                unset($d[$h]);
            }
            return;
        }
        $d[$h][$me] = ['s' => $status, 'f' => $first];
    });
}
/* одноразовая миграция: собрать индекс из стоп-листов участников, если его ещё нет */
function nxa_net_ensure(): void
{
    $root = __DIR__ . '/../data';
    if (is_file($root . '/_network/index.json')) {
        return;
    }
    nxa_tx('_network', 'index', function (array &$d) {
    });
    $n = 0;
    foreach (@scandir($root) ?: [] as $dir) {
        if ($dir[0] === '.' || $dir[0] === '_' || !is_dir($root . '/' . $dir) || ++$n > 400) {
            continue;
        }
        foreach (nxa_read($dir, 'stoplist') as $r) {
            if (is_array($r) && isset($r['kind'], $r['value'])) {
                nxa_net_publish($dir, $r);
            }
        }
    }
}
function nxa_consortium(string $env, string $kind, string $value): array
{
    nxa_net_ensure();
    $rank = ['suspected' => 1, 'corroborated' => 2, 'confirmed' => 3];
    $me = nxa_net_pseudo($env);
    $marks = nxa_read('_network', 'index')[nxa_net_hash($kind, $value)] ?? [];
    $c = 0;
    $max = null;
    $first = null;
    foreach ($marks as $pid => $m) {
        if ($pid === $me) {
            continue;
        }
        $c++;
        if ($max === null || ($rank[$m['s']] ?? 0) > ($rank[$max] ?? 0)) {
            $max = $m['s'];
        }
        if (!empty($m['f']) && ($first === null || $m['f'] < $first)) {
            $first = $m['f'];
        }
    }
    return ['participants' => $c, 'max_status' => $max, 'first_seen' => $first,
        'action' => $c >= 2 ? 'hold' : ($c === 1 ? 'confirm' : 'none'),
        'privacy' => 'Сеть хранит только HMAC-SHA256 реквизита и псевдонимы участников; счета и данные клиентов не покидают банк'];
}

/* ---------------- звонки ---------------- */
function nxa_call_state(string $env, string $client): array
{
    $all = nxa_read($env, 'calls');
    $c = $all[$client] ?? null;
    if (!$c) {
        return ['active' => false, 'risk_score' => 0, 'scheme' => null, 'since' => null, 'updated' => null];
    }
    // звонок без обновлений 30 минут считаем завершённым
    $stale = time() - strtotime($c['updated']) > 1800;
    $active = $c['active'] && !$stale;
    return ['active' => $active, 'risk_score' => $active ? (int)$c['risk_score'] : 0, 'scheme' => $active ? $c['scheme'] : null,
        'since' => $active ? $c['since'] : null, 'updated' => $c['updated'], 'last_risk_score' => (int)$c['risk_score']];
}

/* ---------------- инциденты и вебхуки ---------------- */
function nxa_incident(string $env, string $type, string $title, array $data): array
{
    $inc = ['id' => nxa_id('inc'), 'type' => $type, 'title' => $title, 'data' => $data, 'created' => nxa_now()];
    nxa_tx($env, 'incidents', function (array &$d) use ($inc) {
        array_unshift($d, $inc);
        $d = array_slice($d, 0, 500);
    });
    nxa_emit($env, 'incident.created', $inc);
    return $inc;
}

/* Вебхук: в песочнице доставка записывается в журнал (GET /v1/webhooks/deliveries) и не уходит наружу.
   Для боевых ключей доставка — POST JSON с подписью X-Nexus-Signature (HMAC-SHA256 секретом вебхука). */
function nxa_emit(string $env, string $event, array $payload, ?string $onlyHook = null): void
{
    $hooks = nxa_read($env, 'webhooks');
    $body = json_encode(['event' => $event, 'created' => nxa_now(), 'data' => $payload], JSON_UNESCAPED_UNICODE);
    foreach ($hooks as $h) {
        if ($onlyHook !== null ? $h['id'] !== $onlyHook : (!in_array($event, $h['events'], true) && !in_array('*', $h['events'], true))) {
            continue;
        }
        $ts = (string)time();
        $sig = hash_hmac('sha256', $ts . '.' . $body, $h['secret']);
        $delivery = ['id' => nxa_id('dlv'), 'webhook_id' => $h['id'], 'event' => $event, 'url' => $h['url'], 'created' => nxa_now(),
            'headers' => ['X-Nexus-Event' => $event, 'X-Nexus-Timestamp' => $ts, 'X-Nexus-Signature' => $sig], 'body' => json_decode($body, true)];
        if ($env === 'sandbox') {
            $delivery['status'] = 'sandbox_logged';
        } else {
            $delivery['status'] = nxa_deliver($h['url'], $body, $delivery['headers']);
        }
        nxa_tx($env, 'deliveries', function (array &$d) use ($delivery) {
            array_unshift($d, $delivery);
            $d = array_slice($d, 0, 200);
        });
    }
}

function nxa_deliver(string $url, string $body, array $headers): string
{
    if (!function_exists('curl_init')) {
        return 'skipped_no_curl';
    }
    // защита от запросов во внутреннюю сеть: только публичные адреса, адрес фиксируем на время запроса
    $host = (string)parse_url($url, PHP_URL_HOST);
    $port = (int)(parse_url($url, PHP_URL_PORT) ?: 443);
    $ips = $host !== '' ? (filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (gethostbynamel($host) ?: [])) : [];
    if (!$ips) {
        return 'failed_dns';
    }
    foreach ($ips as $ip) {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            return 'blocked_private_address';
        }
    }
    $h = ['Content-Type: application/json', 'User-Agent: NEXUS-Webhooks/1.1'];
    foreach ($headers as $k => $v) {
        $h[] = $k . ': ' . $v;
    }
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => $h, CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => 5, CURLOPT_FOLLOWLOCATION => false, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_RESOLVE => [$host . ':' . $port . ':' . $ips[0]]]);
    $ok = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($ok === false && $code === 0) {
        return 'failed_connect';
    }
    return $code >= 200 && $code < 300 ? 'delivered' : 'failed_' . $code;
}

/* ---------------- оценка перевода ---------------- */
const NXA_PURPOSE_RE = '/безопасн|резервн|служб|защит|полиц|следоват|инвест|доход|предоплат|кредит|страхов|сохран|деклар|крипт|бирж|проверочн/iu';

function nxa_score_transfer(string $env, array $in): array
{
    $client = nxa_str($in, 'client_id', 64, true);
    $amount = nxa_int($in, 'amount', 1, 1000000000);
    if ($amount === null) {
        nxa_fail(422, 'missing_field', 'Нужно поле «amount» — сумма в тенге (целое число)');
    }
    $currency = strtoupper(nxa_str($in, 'currency', 3) ?: 'KZT');
    $rcp = nxa_requisite($in['recipient'] ?? null);
    $purpose = nxa_str($in, 'purpose', 200);
    $channel = nxa_enum($in, 'channel', ['mobile', 'web', 'branch', 'atm', 'api'], 'mobile');
    $profile = is_array($in['client_profile'] ?? null) ? $in['client_profile'] : [];
    $avg = nxa_int($profile, 'avg_transfer', 0, 1000000000);
    $balance = nxa_int($profile, 'balance', 0, 10000000000);
    $known = array_key_exists('known_recipient', $profile) ? (bool)$profile['known_recipient'] : null;
    $onCallFlag = !empty($in['on_call']);

    $factors = [];
    $rules = [];
    $suspectedOnly = false;

    // 1. стоп-лист
    $ioc = nxa_ioc_get($env, $rcp['kind'], $rcp['value']);
    if ($ioc) {
        if (in_array($ioc['status'], ['corroborated', 'confirmed'], true)) {
            $factors[] = ['w' => 80, 'code' => 'stoplist_hit', 'title' => 'Получатель в стоп-листе NEXUS: ' . NXA_STATUS_LABEL[$ioc['status']], 'detail' => 'Независимых источников: ' . nxa_independent($ioc)];
            $rules[] = ['decision' => 'hold', 'why' => 'Получатель в стоп-листе — перевод удерживается независимо от индекса риска'];
        } else {
            $factors[] = ['w' => 40, 'code' => 'stoplist_suspected', 'title' => 'Получатель на проверке в стоп-листе', 'detail' => 'Один источник: усиленная проверка, сам по себе перевод не удерживает (защита от «отравления» стоп-листа)'];
            $rules[] = ['decision' => 'confirm', 'why' => 'Получатель на проверке — нужно подтверждение клиента'];
            $suspectedOnly = true;
        }
    }
    // 1б. сеть NEXUS: реквизит отмечен у других участников (только счётчик, без деталей)
    if (!$ioc || $ioc['status'] === 'suspected') {
        $net = nxa_consortium($env, $rcp['kind'], $rcp['value']);
        if ($net['participants'] >= 2) {
            $factors[] = ['w' => 75, 'code' => 'network_hit', 'title' => 'Реквизит отмечен у ' . $net['participants'] . ' других участников сети NEXUS', 'detail' => 'Независимые участники, максимальный статус: ' . (NXA_STATUS_LABEL[$net['max_status']] ?? $net['max_status'])];
            $rules[] = ['decision' => 'hold', 'why' => 'Реквизит отметили 2+ независимых участника сети — перевод удерживается'];
            $suspectedOnly = false;
        } elseif ($net['participants'] === 1) {
            $factors[] = ['w' => 35, 'code' => 'network_suspected', 'title' => 'Реквизит отмечен у одного участника сети NEXUS', 'detail' => 'Один участник: нужно подтверждение клиента, сам по себе перевод не удерживает'];
            $rules[] = ['decision' => 'confirm', 'why' => 'Реквизит отмечен у другого участника сети — нужно подтверждение клиента'];
        }
    }
    // 2. контрольные суммы
    if (!$ioc && $rcp['kind'] === 'iban' && !iban_valid($rcp['value'])) {
        $factors[] = ['w' => 20, 'code' => 'checksum_failed', 'title' => 'IBAN не проходит проверку контрольной суммы', 'detail' => 'Возможна опечатка или несуществующий счёт'];
    }
    if (!$ioc && $rcp['kind'] === 'card' && !luhn_valid($rcp['value'])) {
        $factors[] = ['w' => 20, 'code' => 'checksum_failed', 'title' => 'Номер карты не проходит проверку (алгоритм Луна)', 'detail' => 'Возможна опечатка'];
    }
    // 3. история клиента в NEXUS (если банк не передал профиль)
    $hist = nxa_read($env, 'transfers');
    $mine = array_values(array_filter($hist, function ($t) use ($client) {
        return $t['client_id'] === $client;
    }));
    if ($known === null) {
        $known = false;
        foreach ($mine as $t) {
            if ($t['recipient_key'] === nxa_ioc_key($rcp['kind'], $rcp['value']) && ($t['outcome'] ?? '') === 'executed') {
                $known = true;
                break;
            }
        }
    }
    if (!$known) {
        $factors[] = ['w' => 18, 'code' => 'new_recipient', 'title' => 'Новый получатель', 'detail' => 'Клиент ещё не переводил на этот реквизит'];
    }
    // 4. сумма
    if ($avg === null) {
        $done = array_filter($mine, function ($t) {
            return ($t['outcome'] ?? '') === 'executed';
        });
        $avg = $done ? (int)round(array_sum(array_column($done, 'amount')) / count($done)) : 30000;
    }
    $avg = max(1, $avg);
    if ($amount > $avg * 4) {
        $factors[] = ['w' => 22, 'code' => 'unusual_amount', 'title' => 'Сумма нетипична для клиента', 'detail' => 'В ' . str_replace('.', ',', (string)round($amount / $avg, 1)) . '× больше среднего перевода (' . fmt_money($avg) . ')'];
    }
    if ($balance !== null && $balance > 0 && $amount > $balance * 0.5) {
        $factors[] = ['w' => 18, 'code' => 'half_balance', 'title' => 'Перевод больше 50% баланса', 'detail' => 'Мошенники стремятся вывести всё сразу'];
    }
    // 5. время (Алматы), звонок, назначение, серия, недавнее мошенническое сообщение
    $hour = (int)(new DateTime('now', new DateTimeZone('Asia/Almaty')))->format('G');
    if ($hour < 6) {
        $factors[] = ['w' => 12, 'code' => 'night', 'title' => 'Ночное время операции', 'detail' => 'Нетипичное время для переводов'];
    }
    $call = nxa_call_state($env, $client);
    if ($call['active'] || $onCallFlag) {
        $w = $call['active'] && $call['risk_score'] >= 55 ? 55 : 38;
        $factors[] = ['w' => $w, 'code' => 'active_call', 'title' => $call['active'] && $call['risk_score'] >= 55 ? 'Во время перевода идёт звонок с высоким риском' : 'Во время перевода идёт звонок',
            'detail' => $call['active'] ? 'Индекс риска звонка ' . $call['risk_score'] . ($call['scheme'] ? ' · схема: ' . $call['scheme'] : '') : 'Флаг on_call от банка'];
        $rules[] = ['decision' => $call['active'] && $call['risk_score'] >= 55 ? 'hold' : 'confirm', 'why' => 'Перевод во время звонка — только после паузы и подтверждения вне звонка'];
    }
    if ($purpose !== '' && preg_match(NXA_PURPOSE_RE, $purpose)) {
        $factors[] = ['w' => 30, 'code' => 'suspicious_purpose', 'title' => 'Подозрительное назначение платежа', 'detail' => '«' . mb_substr($purpose, 0, 40) . '» — банк не переводит деньги «на безопасный счёт» и «для проверки»'];
    }
    $recent = count(array_filter($mine, function ($t) {
        return time() - strtotime($t['created']) < 900;
    }));
    if ($recent >= 2) {
        $factors[] = ['w' => 14, 'code' => 'burst', 'title' => 'Серия переводов за 15 минут', 'detail' => $recent . ' перевода подряд'];
    }
    $msgs = nxa_read($env, 'messages');
    foreach ($msgs as $m) {
        if (($m['client_id'] ?? '') === $client && $m['level'] === 'high' && time() - strtotime($m['created']) < 3600) {
            $factors[] = ['w' => 27, 'code' => 'recent_scam_message', 'title' => 'Недавно клиенту пришло мошенническое сообщение', 'detail' => 'За последний час: ' . $m['category']];
            break;
        }
    }

    // индекс и решение
    $score = $factors ? combine_weights(array_column($factors, 'w')) : 4;
    $by = function (int $s): string {
        return $s >= 60 ? 'hold' : ($s >= 30 ? 'confirm' : 'allow');
    };
    $decision = $by($score);
    if ($suspectedOnly && $decision === 'hold') {
        $rest = array_column(array_filter($factors, function ($f) {
            return $f['code'] !== 'stoplist_suspected';
        }), 'w');
        if ($by($rest ? combine_weights($rest) : 4) !== 'hold') {
            $decision = 'confirm';
        }
    }
    $rank = ['allow' => 0, 'confirm' => 1, 'hold' => 2];
    foreach ($rules as $r) {
        if ($rank[$r['decision']] > $rank[$decision]) {
            $decision = $r['decision'];
        }
    }
    usort($factors, function ($a, $b) {
        return $b['w'] <=> $a['w'];
    });
    $actions = [
        'allow' => 'Провести перевод.',
        'confirm' => 'Пауза и подтверждение клиентом вне звонка (push в приложении, контрольный вопрос «вас кто-то просит перевести?»), затем повторная оценка.',
        'hold' => 'Удержать перевод, создать инцидент для аналитика, уведомить доверенное лицо клиента. Деньги не уходят до решения аналитика.',
    ];

    $tr = ['id' => nxa_id('trf'), 'client_id' => $client, 'amount' => $amount, 'currency' => $currency, 'channel' => $channel,
        'recipient_key' => nxa_ioc_key($rcp['kind'], $rcp['value']), 'recipient_type' => $rcp['kind'],
        'risk_score' => $score, 'decision' => $decision, 'outcome' => null, 'created' => nxa_now()];
    nxa_tx($env, 'transfers', function (array &$d) use ($tr) {
        array_unshift($d, $tr);
        $d = array_slice($d, 0, 2000);
    });

    $result = [
        'transfer_id' => $tr['id'],
        'decision' => $decision,
        'risk_score' => $score,
        'recommended_action' => $actions[$decision],
        'reasons' => array_map(function ($f) {
            return ['code' => $f['code'], 'weight' => $f['w'], 'title' => $f['title'], 'detail' => $f['detail']];
        }, $factors),
        'rules_applied' => array_column($rules, 'why'),
        'call' => ['active' => $call['active'], 'risk_score' => $call['risk_score'], 'scheme' => $call['scheme']],
        'stoplist' => $ioc ? nxa_ioc_public($ioc) : null,
        'recipient' => ['type' => $rcp['kind'], 'value_masked' => nxa_mask($rcp['kind'], $rcp['value'])],
    ];
    if ($decision === 'hold') {
        $inc = nxa_incident($env, 'transfer_held', 'Перевод удержан NEXUS', ['transfer_id' => $tr['id'], 'client_id' => $client, 'amount' => $amount,
            'risk_score' => $score, 'recipient_masked' => $result['recipient']['value_masked'], 'top_reasons' => array_slice(array_column($result['reasons'], 'title'), 0, 3)]);
        $result['incident_id'] = $inc['id'];
        nxa_emit($env, 'transfer.held', ['transfer_id' => $tr['id'], 'client_id' => $client, 'risk_score' => $score, 'incident_id' => $inc['id']]);
    } elseif ($decision === 'confirm') {
        nxa_emit($env, 'transfer.confirm_required', ['transfer_id' => $tr['id'], 'client_id' => $client, 'risk_score' => $score]);
    }
    return $result;
}

/* Итог перевода от банка: замыкает цикл обучения. fraud_confirmed → получатель в стоп-лист от банка. */
function nxa_transfer_outcome(string $env, string $id, string $outcome, string $comment): array
{
    $tr = nxa_tx($env, 'transfers', function (array &$d) use ($id, $outcome) {
        foreach ($d as $i => $t) {
            if ($t['id'] === $id) {
                $d[$i]['outcome'] = $outcome;
                $d[$i]['outcome_at'] = nxa_now();
                return $d[$i];
            }
        }
        return null;
    });
    if (!$tr) {
        nxa_fail(404, 'not_found', 'Перевод ' . $id . ' не найден');
    }
    $out = ['transfer_id' => $id, 'outcome' => $outcome, 'stoplist' => null];
    if ($outcome === 'fraud_confirmed') {
        [$kind, $value] = explode(':', $tr['recipient_key'], 2);
        [$ioc, $changed] = nxa_ioc_report($env, $kind, $value, 'bank', 'bank-outcome-' . $tr['client_id'], $comment ?: 'Мошенничество подтверждено банком по переводу ' . $id);
        $out['stoplist'] = nxa_ioc_public($ioc);
        if ($changed) {
            nxa_emit($env, 'stoplist.status_changed', nxa_ioc_public($ioc));
        }
    }
    return $out;
}
