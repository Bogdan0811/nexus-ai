<?php
/* NEXUS Банк · демо — идемпотентная миграция схемы БД (без переустановки и без потери данных).
   Выполняет schema.sql: только CREATE TABLE IF NOT EXISTS, поэтому существующие таблицы и данные не трогаются,
   а новые (user_state, client_incidents) создаются. Повторный запуск безопасен.

   Доступ — одно из двух:
     1) https://bcc.itudron.ru/migrate.php?token=<migrate_token из config.php> (токен — от 16 символов);
     2) открыть страницу, будучи вошедшим аналитиком (сессия панели банка).
   После успешной миграции файл можно удалить с сервера. */

require_once __DIR__ . '/inc/bootstrap.php';

header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');

if (!nx_config()) {
    http_response_code(503);
    echo "Нет config.php\n";
    exit;
}

$allowed = false;
$token = (string)nx_cfg('migrate_token', '');
$sent = is_string($_GET['token'] ?? null) ? (string)$_GET['token'] : '';
if (strlen($token) >= 16 && $sent !== '' && hash_equals($token, $sent)) {
    $allowed = true;
}
if (!$allowed) {
    nx_session_start();
    $u = current_user();
    if ($u && $u['role'] === 'analyst') {
        $allowed = true;
    }
}
if (!$allowed) {
    http_response_code(403);
    echo "Доступ запрещён: войдите как аналитик (login.html?role=analyst) или передайте ?token=<migrate_token из config.php>\n";
    exit;
}

$sql = (string)file_get_contents(__DIR__ . '/schema.sql');
$lines = [];
foreach (preg_split('/\R/u', $sql) as $line) {
    if (preg_match('/^\s*--/', $line)) {
        continue;
    }
    $lines[] = $line;
}
$done = 0;
$errors = 0;
foreach (preg_split('/;\s*$/m', implode("\n", $lines)) as $stmt) {
    $stmt = trim($stmt);
    if ($stmt === '') {
        continue;
    }
    // только безопасные идемпотентные операторы
    if (!preg_match('/^CREATE TABLE IF NOT EXISTS\s+`?([a-z_]+)`?/i', $stmt, $m)) {
        echo "пропущено (не CREATE TABLE IF NOT EXISTS): " . mb_substr($stmt, 0, 60) . "\n";
        continue;
    }
    try {
        db()->exec($stmt);
        $done++;
        echo "ok: " . $m[1] . "\n";
    } catch (Throwable $e) {
        $errors++;
        echo "ОШИБКА: " . $m[1] . " — " . $e->getMessage() . "\n";
    }
}

foreach (['user_state', 'client_incidents'] as $t) {
    $exists = (int)q_val('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [$t]) > 0;
    echo ($exists ? "таблица есть: " : "ТАБЛИЦЫ НЕТ: ") . $t . "\n";
    if (!$exists) {
        $errors++;
    }
}
echo $errors ? "\nМиграция завершилась с ошибками ($errors)\n" : "\nМиграция выполнена: $done операторов. Файл migrate.php можно удалить.\n";
