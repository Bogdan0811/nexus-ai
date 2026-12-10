<?php
/* NEXUS Bank API v1 · ядро: ключи и подпись запросов, лимиты, идемпотентность, хранилище, ответы.
   Хранилище — JSON-файлы в v1/data/<окружение>/ под блокировкой (flock). Для демо достаточно;
   в банке это заменяется на его БД без изменения контракта API. */

if (!defined('NXB')) {
    http_response_code(403);
    exit;
}

const NXA_VERSION = '1.3.0';
const NXA_MAX_BODY = 65536;          // 64 КБ на запрос
const NXA_RATE_PER_MIN = 120;        // запросов в минуту на ключ
const NXA_RATE_CLIENT = 30;          // публичный клиентский ключ: запросов в минуту с одного IP
const NXA_SIG_WINDOW = 300;          // подпись действительна ±5 минут
const NXA_IDEM_TTL = 86400;          // ответы по Idempotency-Key хранятся 24 ч

/* Ключи. Тестовый ключ песочницы публичный — он напечатан на странице для банков.
   Боевые ключи — в v1/keys.local.php (в Git не попадает):
   <?php return ['nx_live_xxx' => ['secret' => '...', 'env' => 'bank-xxx', 'name' => 'Банк X', 'require_signature' => true]]; */
function nxa_keys(): array
{
    $keys = [
        'nx_test_sandbox_2026' => [
            'secret' => 'sk_test_nexus_sandbox_2026',
            'env' => 'sandbox',
            'name' => 'Песочница (публичный тестовый ключ)',
            'require_signature' => false,
        ],
        /* Публикуемый ключ клиентского приложения (как publishable key): виден в браузере, поэтому прав у него минимум —
           только проверить реквизит и сообщить о мошеннике (scope client). Решения, списки, вебхуки — только ключами банка. */
        'nx_pub_client_2026' => [
            'secret' => '',
            'env' => 'public',
            'name' => 'Клиентское приложение NEXUS (публичный ключ)',
            'require_signature' => false,
            'scope' => 'client',
        ],
    ];
    $local = __DIR__ . '/../keys.local.php';
    if (is_file($local)) {
        $more = include $local;
        if (is_array($more)) {
            $keys = array_merge($keys, $more);
        }
    }
    return $keys;
}

/* ---------------- ответы ---------------- */
function nxa_request_id(): string
{
    static $id = null;
    if ($id === null) {
        $id = 'req_' . bin2hex(random_bytes(8));
    }
    return $id;
}

function nxa_send(int $code, array $payload): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Request-Id: ' . nxa_request_id());
    echo json_encode($payload + ['request_id' => nxa_request_id()], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    exit;
}

function nxa_ok(array $data, int $code = 200): void
{
    nxa_send($code, ['ok' => true, 'data' => $data]);
}

function nxa_fail(int $code, string $err, string $message, array $extra = []): void
{
    nxa_send($code, ['ok' => false, 'error' => ['code' => $err, 'message' => $message] + $extra]);
}

/* ---------------- хранилище ---------------- */
function nxa_data_root(): string
{
    $d = (string)getenv('NEXUS_DATA_DIR'); // для тестов и Docker; по умолчанию v1/data
    return $d !== '' ? rtrim($d, '/\\') : __DIR__ . '/../data';
}

function nxa_dir(string $env): string
{
    $env = preg_replace('/[^a-z0-9_-]/i', '', $env) ?: 'sandbox';
    $root = nxa_data_root();
    $dir = $root . '/' . $env;
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    if (!is_file($root . '/.htaccess')) {
        @file_put_contents($root . '/.htaccess', "Require all denied\nDeny from all\n");
    }
    return $dir;
}

/* Чтение-изменение-запись одного «стола» под эксклюзивной блокировкой.
   $fn получает массив по ссылке; возвращаемое значение $fn возвращается наружу. */
function nxa_tx(string $env, string $table, callable $fn)
{
    $file = nxa_dir($env) . '/' . $table . '.json';
    $fp = fopen($file, 'c+');
    if (!$fp) {
        nxa_fail(503, 'storage_unavailable', 'Хранилище недоступно, повторите запрос позже');
    }
    flock($fp, LOCK_EX);
    $raw = stream_get_contents($fp);
    $data = json_decode((string)$raw, true);
    if (!is_array($data)) {
        $data = [];
    }
    $res = $fn($data);
    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode($data, JSON_UNESCAPED_UNICODE));
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);
    return $res;
}

function nxa_read(string $env, string $table): array
{
    $file = nxa_dir($env) . '/' . $table . '.json';
    if (!is_file($file)) {
        return [];
    }
    $fp = fopen($file, 'r');
    if (!$fp) {
        return [];
    }
    flock($fp, LOCK_SH);
    $data = json_decode((string)stream_get_contents($fp), true);
    flock($fp, LOCK_UN);
    fclose($fp);
    return is_array($data) ? $data : [];
}

function nxa_id(string $prefix): string
{
    return $prefix . '_' . bin2hex(random_bytes(6));
}

function nxa_now(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

/* ---------------- авторизация ---------------- */
function nxa_header(string $name): string
{
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    $v = $_SERVER[$key] ?? ($_SERVER['REDIRECT_' . $key] ?? null);
    // Apache не кладёт Authorization в $_SERVER (только Basic в PHP_AUTH_*): берём из заголовков запроса
    if ($v === null && function_exists('getallheaders')) {
        foreach ((array)getallheaders() as $k => $val) {
            if (strcasecmp((string)$k, $name) === 0) { $v = $val; break; }
        }
    }
    return trim((string)($v ?? ''));
}

/* Возвращает [keyId, keyCfg]. Ключ: «Authorization: Bearer <ключ>» или «X-Nexus-Key: <ключ>».
   Подпись: X-Nexus-Timestamp (unix-секунды) и X-Nexus-Signature = hex(HMAC-SHA256(secret, ts.METHOD.path.body)). */
function nxa_auth(string $method, string $path, string $body): array
{
    // кабинет банка: вошедший пользователь работает со своими окружениями без ключа
    if (nxa_header('X-Nexus-Console') === '1' && isset($_COOKIE['nxs'])) {
        $acc = nxp_session();
        if (!$acc) {
            nxa_fail(401, 'not_signed_in', 'Сессия кабинета истекла — войдите снова');
        }
        if ($method !== 'GET' && !nxp_same_origin()) {
            nxa_fail(403, 'forbidden_origin', 'Запросы кабинета — только со страницы кабинета');
        }
        $mode = nxa_header('X-Nexus-Env') === 'live' ? 'live' : 'test';
        return ['console:' . $acc['id'], ['env' => nxp_env_of($acc, $mode), 'name' => 'Кабинет', 'require_signature' => false, 'console' => true, 'mode' => $mode]];
    }
    $key = nxa_header('X-Nexus-Key');
    $auth = nxa_header('Authorization');
    if ($key === '' && preg_match('/^Bearer\s+(\S+)$/i', $auth, $m)) {
        $key = $m[1];
    }
    if ($key === '') {
        nxa_fail(401, 'missing_api_key', 'Нужен API-ключ: заголовок «Authorization: Bearer <ключ>»');
    }
    $keys = nxa_keys();
    $cfg = $keys[$key] ?? nxp_lookup_key($key);
    if (!$cfg) {
        nxa_fail(401, 'invalid_api_key', 'Неизвестный или отозванный API-ключ');
    }
    $ts = nxa_header('X-Nexus-Timestamp');
    $sig = strtolower(nxa_header('X-Nexus-Signature'));
    if ($sig !== '' || !empty($cfg['require_signature'])) {
        if ($ts === '' || $sig === '') {
            nxa_fail(401, 'signature_required', 'Для этого ключа нужны заголовки X-Nexus-Timestamp и X-Nexus-Signature');
        }
        if (!ctype_digit($ts) || abs(time() - (int)$ts) > NXA_SIG_WINDOW) {
            nxa_fail(401, 'stale_timestamp', 'X-Nexus-Timestamp устарел: допустимо отклонение ±5 минут');
        }
        $expected = hash_hmac('sha256', $ts . '.' . strtoupper($method) . '.' . $path . '.' . $body, (string)$cfg['secret']);
        if (!hash_equals($expected, $sig)) {
            nxa_fail(401, 'bad_signature', 'Подпись запроса не совпадает');
        }
    }
    return [$key, $cfg];
}

/* Лимит запросов: скользящее окно в минуту на ключ */
function nxa_rate(string $env, string $key, int $limit = NXA_RATE_PER_MIN): void
{
    $minute = (int)floor(time() / 60);
    $count = nxa_tx($env, 'rate', function (array &$d) use ($key, $minute) {
        $k = substr(hash('sha256', $key), 0, 12);
        if (($d['m'] ?? 0) !== $minute) {
            $d = ['m' => $minute, 'n' => []];
        }
        $d['n'][$k] = (int)($d['n'][$k] ?? 0) + 1;
        return $d['n'][$k];
    });
    header('X-RateLimit-Limit: ' . $limit);
    header('X-RateLimit-Remaining: ' . max(0, $limit - $count));
    if ($count > $limit) {
        header('Retry-After: ' . (60 - time() % 60));
        nxa_fail(429, 'rate_limited', 'Слишком много запросов: не больше ' . $limit . ' в минуту');
    }
}

/* Идемпотентность: повтор POST с тем же Idempotency-Key вернёт тот же ответ, без повторного действия */
function nxa_idem_get(string $env, string $route, string $idem): ?array
{
    if ($idem === '') {
        return null;
    }
    $all = nxa_read($env, 'idempotency');
    $k = hash('sha256', $route . '|' . $idem);
    if (isset($all[$k]) && time() - (int)$all[$k]['t'] < NXA_IDEM_TTL) {
        return $all[$k]['r'];
    }
    return null;
}

function nxa_idem_put(string $env, string $route, string $idem, array $resp): void
{
    if ($idem === '') {
        return;
    }
    nxa_tx($env, 'idempotency', function (array &$d) use ($route, $idem, $resp) {
        $now = time();
        foreach ($d as $k => $v) {
            if ($now - (int)$v['t'] >= NXA_IDEM_TTL) {
                unset($d[$k]);
            }
        }
        $d[hash('sha256', $route . '|' . $idem)] = ['t' => $now, 'r' => $resp];
    });
}

/* ---------------- проверка входных данных ---------------- */
function nxa_str(array $in, string $k, int $max, bool $required = false): string
{
    $v = $in[$k] ?? '';
    if (!is_string($v) && !is_numeric($v)) {
        nxa_fail(422, 'invalid_field', 'Поле «' . $k . '» должно быть строкой');
    }
    $v = trim((string)$v);
    if ($required && $v === '') {
        nxa_fail(422, 'missing_field', 'Нужно поле «' . $k . '»');
    }
    if (mb_strlen($v) > $max) {
        nxa_fail(422, 'field_too_long', 'Поле «' . $k . '» длиннее ' . $max . ' символов');
    }
    return $v;
}

function nxa_int(array $in, string $k, int $min, int $max, ?int $default = null): ?int
{
    if (!array_key_exists($k, $in) || $in[$k] === null || $in[$k] === '') {
        return $default;
    }
    if (!is_numeric($in[$k])) {
        nxa_fail(422, 'invalid_field', 'Поле «' . $k . '» должно быть числом');
    }
    $v = (int)round((float)$in[$k]);
    if ($v < $min || $v > $max) {
        nxa_fail(422, 'out_of_range', 'Поле «' . $k . '» должно быть от ' . $min . ' до ' . $max);
    }
    return $v;
}

function nxa_enum(array $in, string $k, array $allowed, ?string $default = null): string
{
    $v = isset($in[$k]) ? strtolower(trim((string)$in[$k])) : '';
    if ($v === '') {
        if ($default === null) {
            nxa_fail(422, 'missing_field', 'Нужно поле «' . $k . '»: ' . implode(' | ', $allowed));
        }
        return $default;
    }
    if (!in_array($v, $allowed, true)) {
        nxa_fail(422, 'invalid_field', 'Поле «' . $k . '»: допустимо ' . implode(' | ', $allowed));
    }
    return $v;
}

/* Реквизит из {type, value} или из одной строки value. Возвращает ['kind','value'] (нормализованный). */
function nxa_requisite($in, string $field = 'recipient'): array
{
    if (is_string($in)) {
        $in = ['value' => $in];
    }
    if (!is_array($in)) {
        nxa_fail(422, 'invalid_field', 'Поле «' . $field . '» должно быть объектом {type, value}');
    }
    $raw = trim((string)($in['value'] ?? ''));
    if ($raw === '') {
        nxa_fail(422, 'missing_field', 'Нужно поле «' . $field . '.value» — счёт IBAN, номер карты или телефон');
    }
    $type = strtolower(trim((string)($in['type'] ?? '')));
    if ($type !== '' && !in_array($type, ['iban', 'card', 'phone'], true)) {
        nxa_fail(422, 'invalid_field', 'Поле «' . $field . '.type»: iban | card | phone');
    }
    $p = parse_account($raw);
    if ($type !== '' && (!$p || $p['kind'] !== $type)) {
        $v = norm_req($type, $raw);
        if ($v === '') {
            nxa_fail(422, 'invalid_requisite', 'Не удалось разобрать реквизит как ' . $type);
        }
        $p = ['kind' => $type, 'value' => $v];
    }
    if (!$p) {
        nxa_fail(422, 'invalid_requisite', 'Реквизит не распознан: ожидается IBAN (KZ…), карта (16 цифр) или телефон (+7…)');
    }
    return $p;
}

function nxa_mask(string $kind, string $v): string
{
    if ($kind === 'iban') {
        return mask_iban($v);
    }
    if ($kind === 'card') {
        return mask_card($v);
    }
    return mask_phone($v);
}
