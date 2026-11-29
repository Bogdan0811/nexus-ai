<?php
/* NEXUS Bank API v1 · платформа: аккаунты банков, сессии кабинета, API-ключи, журнал запросов.
   Хранилище — v1/data/_platform/*.json (тот же движок nxa_tx).
   Окружения аккаунта: a<id>-test (тестовые данные, подпись необязательна) и a<id>-live (пустое, подпись обязательна). */

if (!defined('NXB')) {
    http_response_code(403);
    exit;
}

const NXP = '_platform';
const NXP_SESSION_TTL = 604800;      // 7 дней
const NXP_AUTH_PER_HOUR = 30;        // попыток входа/регистрации в час с одного IP

function nxp_hash(string $s): string
{
    return hash('sha256', $s);
}

function nxp_cookie_path(): string
{
    // /bank-api/v1/index.php → /bank-api/
    $p = dirname(dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/bank-api/v1/index.php')));
    return rtrim(str_replace('\\', '/', $p), '/') . '/';
}

function nxp_env_of(array $acc, string $mode): string
{
    return 'a' . $acc['id'] . '-' . ($mode === 'live' ? 'live' : 'test');
}

/* Запросы кабинета с изменением данных — только со своего сайта (защита от CSRF) */
function nxp_same_origin(): bool
{
    $host = strtolower(preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')));
    $src = (string)($_SERVER['HTTP_ORIGIN'] ?? ($_SERVER['HTTP_REFERER'] ?? ''));
    if ($src === '') {
        return false;
    }
    return $host !== '' && strtolower((string)parse_url($src, PHP_URL_HOST)) === $host;
}

function nxp_throttle(string $what): void
{
    $ip = substr(nxp_hash((string)($_SERVER['REMOTE_ADDR'] ?? '') . '|' . gmdate('Y-m-d H')), 0, 16);
    $n = nxa_tx(NXP, 'attempts', function (array &$d) use ($ip, $what) {
        $h = gmdate('Y-m-d H');
        if (($d['h'] ?? '') !== $h) {
            $d = ['h' => $h, 'n' => []];
        }
        $k = $what . ':' . $ip;
        $d['n'][$k] = (int)($d['n'][$k] ?? 0) + 1;
        return $d['n'][$k];
    });
    if ($n > NXP_AUTH_PER_HOUR) {
        header('Retry-After: 3600');
        nxa_fail(429, 'rate_limited', 'Слишком много попыток. Попробуйте через час');
    }
}

/* ---------------- аккаунты и сессии ---------------- */
function nxp_account_public(array $a): array
{
    return ['id' => $a['id'], 'org' => $a['org'], 'name' => $a['name'], 'email' => $a['email'], 'bin' => $a['bin'] ?? '',
        'role' => $a['role'] ?? 'Владелец', 'plan' => $a['plan'] ?? 'pilot', 'created' => $a['created'],
        'environments' => ['test' => nxp_env_of($a, 'test'), 'live' => nxp_env_of($a, 'live')]];
}

function nxp_find_account(string $id): ?array
{
    $all = nxa_read(NXP, 'accounts');
    return $all[$id] ?? null;
}

function nxp_start_session(array $acc): void
{
    $token = bin2hex(random_bytes(24));
    nxa_tx(NXP, 'sessions', function (array &$d) use ($token, $acc) {
        $now = time();
        foreach ($d as $k => $s) {
            if ((int)$s['exp'] < $now) {
                unset($d[$k]);
            }
        }
        $d[nxp_hash($token)] = ['account_id' => $acc['id'], 'exp' => $now + NXP_SESSION_TTL];
    });
    setcookie('nxs', $token, ['expires' => time() + NXP_SESSION_TTL, 'path' => nxp_cookie_path(), 'secure' => true, 'httponly' => true, 'samesite' => 'Lax']);
}

function nxp_session(): ?array
{
    $token = (string)($_COOKIE['nxs'] ?? '');
    if (!preg_match('/^[a-f0-9]{48}$/', $token)) {
        return null;
    }
    $all = nxa_read(NXP, 'sessions');
    $s = $all[nxp_hash($token)] ?? null;
    if (!$s || (int)$s['exp'] < time()) {
        return null;
    }
    return nxp_find_account($s['account_id']);
}

function nxp_require_session(): array
{
    $acc = nxp_session();
    if (!$acc) {
        nxa_fail(401, 'not_signed_in', 'Войдите в кабинет');
    }
    return $acc;
}

function nxp_end_session(): void
{
    $token = (string)($_COOKIE['nxs'] ?? '');
    if ($token !== '') {
        nxa_tx(NXP, 'sessions', function (array &$d) use ($token) {
            unset($d[nxp_hash($token)]);
        });
    }
    setcookie('nxs', '', ['expires' => time() - 3600, 'path' => nxp_cookie_path(), 'secure' => true, 'httponly' => true, 'samesite' => 'Lax']);
}

/* ---------------- API-ключи ---------------- */
function nxp_make_key(array $acc, string $mode, string $name): array
{
    $mode = $mode === 'live' ? 'live' : 'test';
    $key = 'nx_' . $mode . '_' . bin2hex(random_bytes(16));
    $secret = 'sk_' . $mode . '_' . bin2hex(random_bytes(20));
    $rec = ['id' => nxa_id('key'), 'account_id' => $acc['id'], 'mode' => $mode, 'env' => nxp_env_of($acc, $mode),
        'name' => $name !== '' ? $name : ($mode === 'live' ? 'Боевой ключ' : 'Тестовый ключ'),
        'prefix' => substr($key, 0, 12), 'last4' => substr($key, -4), 'secret' => $secret,
        'created' => nxa_now(), 'last_used' => null, 'revoked' => null];
    nxa_tx(NXP, 'keys', function (array &$d) use ($key, $rec) {
        $d[nxp_hash($key)] = $rec;
    });
    return [$key, $secret, $rec];
}

function nxp_key_public(array $k): array
{
    return ['id' => $k['id'], 'name' => $k['name'], 'mode' => $k['mode'], 'masked' => $k['prefix'] . '…' . $k['last4'],
        'created' => $k['created'], 'last_used' => $k['last_used'], 'revoked' => $k['revoked'],
        'signature_required' => $k['mode'] === 'live'];
}

/* Ключ аккаунта по значению → конфиг в формате nxa_keys() или null */
function nxp_lookup_key(string $key): ?array
{
    if (!preg_match('/^nx_(test|live)_[a-f0-9]{32}$/', $key)) {
        return null;
    }
    $all = nxa_read(NXP, 'keys');
    $k = $all[nxp_hash($key)] ?? null;
    if (!$k || $k['revoked']) {
        return null;
    }
    // отметка «последнее использование» — не чаще раза в минуту
    if (!$k['last_used'] || time() - strtotime($k['last_used']) > 60) {
        nxa_tx(NXP, 'keys', function (array &$d) use ($key) {
            $h = nxp_hash($key);
            if (isset($d[$h])) {
                $d[$h]['last_used'] = nxa_now();
            }
        });
    }
    return ['secret' => $k['secret'], 'env' => $k['env'], 'name' => $k['name'], 'require_signature' => $k['mode'] === 'live',
        'key_id' => $k['id'], 'account_id' => $k['account_id'], 'mode' => $k['mode']];
}

/* ---------------- журнал запросов ---------------- */
function nxp_log_request(string $env, array $row): void
{
    nxa_tx($env, 'requests', function (array &$d) use ($row) {
        array_unshift($d, $row);
        $d = array_slice($d, 0, 400);
    });
}

/* Сводка для главного экрана кабинета */
function nxp_stats(string $env): array
{
    $req = nxa_read($env, 'requests');
    $days = [];
    for ($i = 6; $i >= 0; $i--) {
        $days[gmdate('Y-m-d', time() - $i * 86400)] = 0;
    }
    $today = gmdate('Y-m-d');
    $todayN = 0;
    $errors = 0;
    $ms = [];
    foreach ($req as $r) {
        $d = substr($r['at'], 0, 10);
        if (isset($days[$d])) {
            $days[$d]++;
        }
        if ($d === $today) {
            $todayN++;
            if ($r['status'] >= 400) {
                $errors++;
            }
        }
        $ms[] = (int)$r['ms'];
    }
    sort($ms);
    $p50 = $ms ? $ms[(int)floor(count($ms) * 0.5)] : 0;
    $p95 = $ms ? $ms[min(count($ms) - 1, (int)floor(count($ms) * 0.95))] : 0;
    $dec = ['allow' => 0, 'confirm' => 0, 'hold' => 0];
    $heldSum = 0;
    foreach (nxa_read($env, 'transfers') as $t) {
        if (isset($dec[$t['decision']])) {
            $dec[$t['decision']]++;
        }
        if ($t['decision'] === 'hold') {
            $heldSum += (int)$t['amount'];
        }
    }
    $active = 0;
    foreach (nxa_read($env, 'calls') as $c) {
        if (!empty($c['active']) && time() - strtotime($c['updated']) <= 1800) {
            $active++;
        }
    }
    return ['requests_today' => $todayN, 'errors_today' => $errors, 'latency_ms' => ['p50' => $p50, 'p95' => $p95],
        'requests_by_day' => array_map(function ($d, $n) {
            return ['date' => $d, 'count' => $n];
        }, array_keys($days), array_values($days)),
        'decisions' => $dec, 'held_amount' => $heldSum, 'active_calls' => $active,
        'requests_total' => count($req), 'transfers_total' => array_sum($dec), 'calls_seen' => count(nxa_read($env, 'calls')),
        'incidents' => count(nxa_read($env, 'incidents')), 'stoplist' => count(nxa_read($env, 'stoplist')),
        'webhooks' => count(nxa_read($env, 'webhooks'))];
}

/* ---------------- маршруты кабинета: /v1/account/* ---------------- */
function nxp_routes(string $route, string $method, array $in): void
{
    if ($method !== 'GET' && !nxp_same_origin()) {
        nxa_fail(403, 'forbidden_origin', 'Действия в кабинете — только со страницы кабинета');
    }
    $seg = explode('/', trim($route, '/'));

    if ($route === '/account/signup' && $method === 'POST') {
        nxp_throttle('signup');
        $org = nxa_str($in, 'org', 120, true);
        $name = nxa_str($in, 'name', 80, true);
        $email = strtolower(nxa_str($in, 'email', 120, true));
        $pass = (string)($in['password'] ?? '');
        $bin = preg_replace('/\D/', '', nxa_str($in, 'bin', 20));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            nxa_fail(422, 'invalid_email', 'Проверьте адрес почты');
        }
        if (mb_strlen($pass) < 8 || mb_strlen($pass) > 200) {
            nxa_fail(422, 'weak_password', 'Пароль — от 8 символов');
        }
        if ($bin !== '' && strlen($bin) !== 12) {
            nxa_fail(422, 'invalid_bin', 'БИН — 12 цифр');
        }
        $acc = ['id' => bin2hex(random_bytes(4)), 'org' => $org, 'name' => $name, 'email' => $email, 'bin' => $bin,
            'pass' => password_hash($pass, PASSWORD_DEFAULT), 'role' => 'Владелец', 'plan' => 'pilot', 'created' => nxa_now()];
        $dup = nxa_tx(NXP, 'accounts', function (array &$d) use ($acc) {
            foreach ($d as $a) {
                if ($a['email'] === $acc['email']) {
                    return true;
                }
            }
            $d[$acc['id']] = $acc;
            return false;
        });
        if ($dup) {
            nxa_fail(409, 'email_taken', 'Аккаунт с этой почтой уже есть — войдите');
        }
        nxp_start_session($acc);
        nxa_seed(nxp_env_of($acc, 'test'));
        [$key, $secret, $rec] = nxp_make_key($acc, 'test', 'Первый тестовый ключ');
        nxa_ok(['account' => nxp_account_public($acc), 'first_key' => ['key' => $key, 'secret' => $secret] + nxp_key_public($rec)], 201);
    }

    if ($route === '/account/login' && $method === 'POST') {
        nxp_throttle('login');
        $email = strtolower(nxa_str($in, 'email', 120, true));
        $pass = (string)($in['password'] ?? '');
        $found = null;
        foreach (nxa_read(NXP, 'accounts') as $a) {
            if ($a['email'] === $email) {
                $found = $a;
            }
        }
        if (!$found || !password_verify($pass, $found['pass'])) {
            nxa_fail(401, 'bad_credentials', 'Неверная почта или пароль');
        }
        nxp_start_session($found);
        nxa_ok(['account' => nxp_account_public($found)]);
    }

    if ($route === '/account/logout' && $method === 'POST') {
        nxp_end_session();
        nxa_ok(['signed_out' => true]);
    }

    $acc = nxp_require_session();

    if ($route === '/account/me' && $method === 'GET') {
        nxa_ok(['account' => nxp_account_public($acc)]);
    }

    if ($route === '/account/me' && $method === 'POST') {
        $org = nxa_str($in, 'org', 120);
        $name = nxa_str($in, 'name', 80);
        $acc = nxa_tx(NXP, 'accounts', function (array &$d) use ($acc, $org, $name) {
            if ($org !== '') {
                $d[$acc['id']]['org'] = $org;
            }
            if ($name !== '') {
                $d[$acc['id']]['name'] = $name;
            }
            return $d[$acc['id']];
        });
        nxa_ok(['account' => nxp_account_public($acc)]);
    }

    if ($route === '/account/keys' && $method === 'GET') {
        $items = [];
        foreach (nxa_read(NXP, 'keys') as $k) {
            if ($k['account_id'] === $acc['id']) {
                $items[] = nxp_key_public($k);
            }
        }
        usort($items, function ($a, $b) {
            return strcmp($b['created'], $a['created']);
        });
        nxa_ok(['items' => $items]);
    }

    if ($route === '/account/keys' && $method === 'POST') {
        $mode = nxa_enum($in, 'mode', ['test', 'live'], 'test');
        $count = 0;
        foreach (nxa_read(NXP, 'keys') as $k) {
            if ($k['account_id'] === $acc['id'] && !$k['revoked']) {
                $count++;
            }
        }
        if ($count >= 10) {
            nxa_fail(422, 'too_many_keys', 'Не больше 10 активных ключей. Отзовите ненужный');
        }
        [$key, $secret, $rec] = nxp_make_key($acc, $mode, nxa_str($in, 'name', 60));
        nxa_ok(['key' => $key, 'secret' => $secret] + nxp_key_public($rec) + ['note' => 'Ключ и секрет показаны один раз — сохраните их'], 201);
    }

    if ($seg[0] === 'account' && ($seg[1] ?? '') === 'keys' && count($seg) === 4 && $seg[3] === 'revoke' && $method === 'POST') {
        $id = $seg[2];
        $ok = nxa_tx(NXP, 'keys', function (array &$d) use ($id, $acc) {
            foreach ($d as $h => $k) {
                if ($k['id'] === $id && $k['account_id'] === $acc['id']) {
                    $d[$h]['revoked'] = $d[$h]['revoked'] ?: nxa_now();
                    return true;
                }
            }
            return false;
        });
        if (!$ok) {
            nxa_fail(404, 'not_found', 'Ключ не найден');
        }
        nxa_ok(['revoked' => $id]);
    }

    $mode = ((string)($_GET['env'] ?? 'test')) === 'live' ? 'live' : 'test';
    $env = nxp_env_of($acc, $mode);

    if ($route === '/account/requests' && $method === 'GET') {
        $limit = max(1, min(200, (int)($_GET['limit'] ?? 50)));
        $all = nxa_read($env, 'requests');
        nxa_ok(['items' => array_slice($all, 0, $limit), 'total' => count($all)]);
    }

    if ($route === '/account/stats' && $method === 'GET') {
        nxa_seed($env);
        nxa_ok(['env' => $mode] + nxp_stats($env));
    }

    nxa_fail(404, 'not_found', 'Нет такого метода кабинета: ' . $method . ' /v1' . $route);
}
