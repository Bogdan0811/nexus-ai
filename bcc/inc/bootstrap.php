<?php
/* NEXUS Банк · демо — общий загрузчик:
   конфиг, подключение PDO, время, сессия с безопасными cookie, CSRF, JSON-ответы, лимиты частоты.
   Подключается из api/index.php и install.php. Напрямую по HTTP не открывается. */

if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === realpath(__FILE__)) {
    http_response_code(403);
    exit;
}
if (!defined('NXB')) {
    define('NXB', 1);
}

const NXB_START_BALANCE = 500000;     // стартовый демо-баланс, ₸
const NXB_BANK_CODE = '999';          // код банка в демо-IBAN
const NXB_CARD_PREFIX = '400099';     // префикс демо-карт
const NXB_SESSION_IDLE = 7200;        // сессия истекает после 2 ч бездействия

/* ---------------- конфиг ---------------- */
function nx_config(): array
{
    static $cfg = null;
    if ($cfg !== null) {
        return $cfg;
    }
    $file = dirname(__DIR__) . '/config.php';
    if (!is_file($file)) {
        $cfg = [];
        return $cfg;
    }
    $c = include $file;
    $cfg = is_array($c) ? $c : [];
    return $cfg;
}

function nx_cfg(string $key, $default = null)
{
    $c = nx_config();
    return array_key_exists($key, $c) ? $c[$key] : $default;
}

$tz = (string)nx_cfg('timezone', 'Asia/Almaty');
if (!@date_default_timezone_set($tz)) {
    date_default_timezone_set('Asia/Almaty');
}
mb_internal_encoding('UTF-8');

/* ---------------- время (всегда из PHP, чтобы не зависеть от часового пояса MySQL) ---------------- */
function nx_now(int $offsetSec = 0): string
{
    return date('Y-m-d H:i:s', time() + $offsetSec);
}

/* ---------------- база данных ---------------- */
function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $c = nx_cfg('db', []);
    if (!is_array($c) || empty($c['name'])) {
        throw new RuntimeException('Сайт не настроен: создайте config.php по образцу config.example.php');
    }
    $dsn = 'mysql:host=' . ($c['host'] ?? 'localhost')
        . ';port=' . (int)($c['port'] ?? 3306)
        . ';dbname=' . $c['name']
        . ';charset=utf8mb4';
    $pdo = new PDO($dsn, (string)($c['user'] ?? ''), (string)($c['pass'] ?? ''), [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci");
    return $pdo;
}

// короткие помощники для запросов
function q(string $sql, array $params = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute(array_values($params));
    return $st;
}

function q_row(string $sql, array $params = []): ?array
{
    $r = q($sql, $params)->fetch();
    return $r === false ? null : $r;
}

function q_all(string $sql, array $params = []): array
{
    return q($sql, $params)->fetchAll();
}

function q_val(string $sql, array $params = [])
{
    $v = q($sql, $params)->fetchColumn();
    return $v === false ? null : $v;
}

/* ---------------- JSON-ответы ---------------- */
function json_out(array $payload, int $code = 200): void
{
    if (!headers_sent()) {
        http_response_code($code);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function ok($data = null): void
{
    json_out(['ok' => true, 'data' => $data]);
}

function fail(string $message, int $code = 400, array $extra = []): void
{
    json_out(array_merge(['ok' => false, 'error' => $message], $extra), $code);
}

/* ---------------- HTTPS и IP ---------------- */
function is_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    if (strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https') {
        return true;
    }
    return (int)($_SERVER['SERVER_PORT'] ?? 0) === 443;
}

function client_ip(): string
{
    return substr((string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'), 0, 45);
}

function nx_hmac(string $s): string
{
    $secret = (string)nx_cfg('app_secret', 'nexus-demo-secret');
    return hash_hmac('sha256', $s, $secret);
}

// короткий хеш IP для журнала аудита (сам IP не храним)
function ip_hash(): string
{
    return substr(nx_hmac('ip|' . client_ip()), 0, 16);
}

/* ---------------- сессия ---------------- */
function nx_session_start(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    ini_set('session.cookie_httponly', '1');
    ini_set('session.gc_maxlifetime', (string)NXB_SESSION_IDLE);
    session_name('NXBSID');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
    $now = time();
    if (isset($_SESSION['t']) && $now - (int)$_SESSION['t'] > NXB_SESSION_IDLE) {
        // истекла по бездействию
        $_SESSION = [];
        session_regenerate_id(true);
    }
    $_SESSION['t'] = $now;
}

function csrf_token(): string
{
    if (empty($_SESSION['csrf']) || !is_string($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

function require_csrf(): void
{
    $sent = (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    $have = (string)($_SESSION['csrf'] ?? '');
    if ($have === '' || $sent === '' || !hash_equals($have, $sent)) {
        fail('Сессия устарела — обновите страницу', 403, ['code' => 'csrf']);
    }
}

// вход: новый id сессии, новый CSRF-токен
function session_login(array $user): void
{
    session_regenerate_id(true);
    $_SESSION['uid'] = (int)$user['id'];
    $_SESSION['role'] = (string)$user['role'];
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    $_SESSION['t'] = time();
}

function session_logout(): void
{
    $_SESSION = [];
    session_regenerate_id(true);
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
}

function current_user(): ?array
{
    static $cache = false;
    if ($cache !== false) {
        return $cache;
    }
    $uid = (int)($_SESSION['uid'] ?? 0);
    if ($uid <= 0) {
        $cache = null;
        return null;
    }
    $u = q_row('SELECT id, phone, name, role, credit_lock, credit_unlock_at, created_at, last_login_at FROM users WHERE id = ?', [$uid]);
    if (!$u || $u['role'] !== ($_SESSION['role'] ?? '')) {
        $cache = null;
        return null;
    }
    $u['id'] = (int)$u['id'];
    $cache = $u;
    return $u;
}

function require_role(string $role): array
{
    $u = current_user();
    if (!$u) {
        fail('Войдите в кабинет', 401, ['code' => 'auth']);
    }
    if ($u['role'] !== $role) {
        fail('Недостаточно прав', 403, ['code' => 'role']);
    }
    return $u;
}

/* ---------------- тело запроса ---------------- */
function read_json_body(int $max = 65536): array
{
    $raw = file_get_contents('php://input', false, null, 0, max(1024, $max));
    if ($raw === false || $raw === '') {
        return [];
    }
    $j = json_decode($raw, true);
    return is_array($j) ? $j : [];
}

function in_str(array $in, string $key, int $max = 1000): string
{
    $v = $in[$key] ?? '';
    if (!is_string($v) && !is_int($v) && !is_float($v)) {
        return '';
    }
    $v = trim((string)$v);
    // убираем управляющие символы, кроме перевода строки и табуляции
    $v = (string)preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $v);
    return mb_substr($v, 0, $max);
}

function in_int(array $in, string $key): int
{
    $v = $in[$key] ?? 0;
    if (is_int($v)) {
        return $v;
    }
    if (is_float($v)) {
        return (int)round($v);
    }
    if (is_string($v)) {
        $d = preg_replace('/[\s\x{00A0}\x{202F}]/u', '', $v);
        $d = str_replace(',', '.', (string)$d);
        return is_numeric($d) ? (int)round((float)$d) : 0;
    }
    return 0;
}

function in_bool(array $in, string $key): bool
{
    $v = $in[$key] ?? false;
    return $v === true || $v === 1 || $v === '1' || $v === 'true' || $v === 'on';
}

/* ---------------- лимиты частоты (таблица rate_events) ---------------- */
function rate_count(string $bucket, string $key, int $windowSec, ?int $okFilter = null): int
{
    $sql = 'SELECT COUNT(*) FROM rate_events WHERE bucket = ? AND rkey = ? AND created_at >= ?';
    $p = [$bucket, nx_hmac($bucket . '|' . $key), nx_now(-$windowSec)];
    if ($okFilter !== null) {
        $sql .= ' AND ok = ?';
        $p[] = $okFilter;
    }
    return (int)q_val($sql, $p);
}

function rate_hit(string $bucket, string $key, bool $ok): void
{
    q('INSERT INTO rate_events (bucket, rkey, ok, created_at) VALUES (?, ?, ?, ?)', [$bucket, nx_hmac($bucket . '|' . $key), $ok ? 1 : 0, nx_now()]);
    // изредка чистим старые записи
    if (random_int(1, 50) === 1) {
        q('DELETE FROM rate_events WHERE created_at < ?', [nx_now(-2 * 86400)]);
    }
}

/* ---------------- журнал аудита аналитиков ---------------- */
function audit(int $analystId, string $action, string $targetType = '', ?int $targetId = null, string $details = ''): void
{
    q('INSERT INTO audit_log (analyst_id, action, target_type, target_id, details, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        $analystId, $action, $targetType, $targetId, mb_substr($details, 0, 1000), ip_hash(), nx_now(),
    ]);
}
