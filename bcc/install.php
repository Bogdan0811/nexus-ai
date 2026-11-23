<?php
/* NEXUS Банк · демо — одноразовая установка.
   1) создаёт таблицы из schema.sql (идемпотентно), 2) создаёт первого аналитика (и, по желанию, второго),
   3) засевает 3 демо-клиентов, несколько переводов и записи стоп-листа, 4) пишет install.lock и больше не запускается.
   После установки удалите этот файл (или оставьте: при наличии install.lock он ничего не делает). */

$pre = [];
if (version_compare(PHP_VERSION, '8.0.0', '<')) {
    $pre[] = 'Нужен PHP 8.0 или новее (сейчас ' . PHP_VERSION . ')';
}
foreach (['pdo_mysql', 'mbstring', 'json'] as $ext) {
    if (!extension_loaded($ext)) {
        $pre[] = 'Не загружено расширение PHP: ' . $ext;
    }
}

function h($s): string
{
    return htmlspecialchars((string)$s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function page(string $title, string $body, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Frame-Options: DENY');
    echo '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        . '<meta name="robots" content="noindex"><title>' . h($title) . ' · NEXUS Банк · демо</title>'
        . '<link rel="stylesheet" href="assets/css/style.css"><link rel="stylesheet" href="assets/css/bcc.css"></head>'
        . '<body class="nx-app bx-plain"><main class="bx-narrow"><div class="brand"><div class="brand-logo">N</div><div><div class="brand-name">NEXUS Банк · демо</div>'
        . '<div class="brand-sub">Установка</div></div></div><div class="card col gap-l"><h2>' . h($title) . '</h2>' . $body . '</div></main></body></html>';
    exit;
}

if ($pre) {
    page('Сервер не подходит', '<div class="notice danger">' . implode('<br>', array_map('h', $pre)) . '</div>', 500);
}

require_once __DIR__ . '/inc/bootstrap.php';
require_once __DIR__ . '/inc/risk.php';
require_once __DIR__ . '/inc/stoplist.php';
require_once __DIR__ . '/inc/bank.php';

$lock = __DIR__ . '/install.lock';
if (is_file($lock)) {
    page('Установка уже выполнена', '<p>Файл <code>install.lock</code> существует — повторная установка запрещена. Удалите <code>install.php</code> с сервера.</p><p><a class="btn primary" href="index.html">Открыть кабинет</a></p>', 403);
}

if (!nx_config()) {
    page('Нет config.php', '<p>Скопируйте <code>config.example.php</code> в <code>config.php</code> и заполните доступ к базе данных.</p>'
        . '<p class="muted">Случайная строка для <code>app_secret</code>:</p><p class="mono bx-break">' . h(bin2hex(random_bytes(24))) . '</p>', 503);
}
if (strlen((string)nx_cfg('app_secret', '')) < 24 || strpos((string)nx_cfg('app_secret', ''), 'CHANGE_ME') !== false) {
    page('Задайте app_secret', '<p>В <code>config.php</code> укажите <code>app_secret</code> — случайную строку от 24 символов. Например:</p><p class="mono bx-break">' . h(bin2hex(random_bytes(24))) . '</p>', 503);
}

try {
    $pdo = db();
} catch (Throwable $e) {
    page('Нет подключения к базе', '<div class="notice danger">Не удалось подключиться к MySQL. Проверьте host / name / user / pass в config.php.</div><p class="muted tiny">' . h(preg_replace('/password[^\s]*/i', '***', $e->getMessage())) . '</p>', 500);
}

nx_session_start();
$csrf = csrf_token();

// уже есть аналитик → установка была, просто нет lock-файла
function analysts_exist(): bool
{
    try {
        return (int)q_val('SELECT COUNT(*) FROM users WHERE role = \'analyst\'') > 0;
    } catch (Throwable $e) {
        return false; // таблицы ещё нет
    }
}

function write_lock(string $lock): bool
{
    return @file_put_contents($lock, 'installed ' . date('c') . "\n") !== false;
}

if (analysts_exist()) {
    $okLock = write_lock($lock);
    page('Установка уже выполнена', '<p>В базе уже есть аналитик. ' . ($okLock ? 'Создан <code>install.lock</code>.' : 'Создайте файл <code>install.lock</code> в папке сайта вручную.') . ' Удалите <code>install.php</code>.</p>', 403);
}

function run_schema(PDO $pdo): int
{
    $sql = (string)file_get_contents(__DIR__ . '/schema.sql');
    $lines = [];
    // /u обязателен: без него \R считает байт 0x85 (часть русских букв в UTF-8) переводом строки
    foreach (preg_split('/\R/u', $sql) as $line) {
        if (preg_match('/^\s*--/', $line)) {
            continue;
        }
        $lines[] = $line;
    }
    $n = 0;
    foreach (preg_split('/;\s*$/m', implode("\n", $lines)) as $stmt) {
        $stmt = trim($stmt);
        if ($stmt === '') {
            continue;
        }
        $pdo->exec($stmt);
        $n++;
    }
    return $n;
}

// проведённый перевод для истории (без скоринга)
function seed_transfer(int $fromUid, int $toUid, int $amount, string $purpose, int $daysAgo): void
{
    $from = account_of($fromUid);
    $to = account_of($toUid);
    $toUser = q_row('SELECT name, phone FROM users WHERE id = ?', [$toUid]);
    $r = transfer_create([
        'user_id' => $fromUid, 'from_account_id' => $from['id'], 'to_account_id' => $to['id'],
        'to_kind' => 'phone', 'to_value' => $toUser['phone'], 'to_label' => short_name((string)$toUser['name']) . ' · NEXUS Банк',
        'amount' => $amount, 'purpose' => $purpose, 'on_call' => false, 'score' => 3, 'decision' => 'allow', 'status' => 'done',
        'reasons' => [], 'hold_strict' => false, 'ioc_id' => null,
    ]);
    // сдвигаем дату в прошлое, чтобы история выглядела живой
    $ts = date('Y-m-d H:i:s', time() - $daysAgo * 86400 - random_int(0, 36000));
    q('UPDATE transfers SET created_at = ? WHERE id = ?', [$ts, $r['id']]);
    q('UPDATE ledger SET created_at = ? WHERE transfer_id = ?', [$ts, $r['id']]);
}

$errors = [];
$done = null;
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    if (!hash_equals($csrf, (string)($_POST['csrf'] ?? ''))) {
        $errors[] = 'Сессия устарела — обновите страницу';
    }
    $aName = trim((string)($_POST['a_name'] ?? ''));
    $aPhone = norm_phone((string)($_POST['a_phone'] ?? ''));
    $aPass = (string)($_POST['a_pass'] ?? '');
    $bName = trim((string)($_POST['b_name'] ?? ''));
    $bPhone = norm_phone((string)($_POST['b_phone'] ?? ''));
    $bPass = (string)($_POST['b_pass'] ?? '');
    $seed = !empty($_POST['seed']);
    if (mb_strlen($aName) < 2 || mb_strlen($aName) > 80) {
        $errors[] = 'Имя аналитика — от 2 до 80 символов';
    }
    if ($aPhone === '') {
        $errors[] = 'Телефон аналитика — в формате +7 7XX XXX XX XX';
    }
    if (strlen($aPass) < 10) {
        $errors[] = 'Пароль аналитика — от 10 символов';
    }
    $second = $bPhone !== '' || $bName !== '' || $bPass !== '';
    if ($second) {
        if (mb_strlen($bName) < 2 || $bPhone === '' || strlen($bPass) < 10) {
            $errors[] = 'Второй аналитик: имя, телефон и пароль от 10 символов (или оставьте все поля пустыми)';
        } elseif ($bPhone === $aPhone) {
            $errors[] = 'У аналитиков должны быть разные телефоны';
        }
    }
    $demoPhones = ['+77010000001', '+77010000002', '+77010000003'];
    if ($seed && (in_array($aPhone, $demoPhones, true) || in_array($bPhone, $demoPhones, true))) {
        $errors[] = 'Телефоны +7 701 000 00 01…03 заняты демо-клиентами — выберите другой';
    }

    if (!$errors) {
        try {
            $n = run_schema($pdo);
            if (analysts_exist()) {
                throw new RuntimeException('Аналитик уже создан другим запросом');
            }
            $log = ['Таблиц создано/проверено: ' . $n];
            create_user(mb_substr($aName, 0, 80), $aPhone, $aPass, 'analyst');
            $log[] = 'Аналитик: ' . $aName . ' (' . fmt_phone($aPhone) . ')';
            if ($second) {
                create_user(mb_substr($bName, 0, 80), $bPhone, $bPass, 'analyst');
                $log[] = 'Второй аналитик: ' . $bName . ' (' . fmt_phone($bPhone) . ')';
            }
            $demo = [];
            if ($seed) {
                $demo = [
                    ['Сауле Демо', '+77010000001', 'saule-demo-2026'],
                    ['Ерлан Демо', '+77010000002', 'erlan-demo-2026'],
                    ['Айгерим Демо', '+77010000003', 'aigerim-demo-2026'],
                ];
                $ids = [];
                foreach ($demo as $d) {
                    $ex = q_val('SELECT id FROM users WHERE phone = ?', [$d[1]]);
                    $ids[] = $ex !== null ? (int)$ex : create_user($d[0], $d[1], $d[2], 'client');
                }
                [$saule, $erlan, $aigerim] = $ids;
                // Ерлан — близкий для Сауле
                if (q_val('SELECT id FROM trusted_contacts WHERE user_id = ? AND contact_user_id = ?', [$saule, $erlan]) === null) {
                    q('INSERT INTO trusted_contacts (user_id, contact_user_id, created_at) VALUES (?, ?, ?)', [$saule, $erlan, nx_now()]);
                }
                // история переводов
                seed_transfer($erlan, $saule, 25000, 'Маме на продукты', 9);
                seed_transfer($saule, $aigerim, 12000, 'За лекарства', 7);
                seed_transfer($aigerim, $erlan, 8500, 'Обед', 5);
                seed_transfer($saule, $aigerim, 15000, 'Подарок внучке', 3);
                seed_transfer($erlan, $aigerim, 30000, 'Долг', 1);

                // стоп-лист: 1) IBAN дропа — два независимых источника → corroborated
                $muleIban = iban_make('998', '0000000777001');
                $sms = 'Служба безопасности банка: по вашей карте подозрительная операция. Срочно переведите средства на безопасный счёт '
                    . fmt_iban($muleIban) . '. Никому не говорите о звонке.';
                $res = scan_text($sms, 'ioc_hits_for');
                q('INSERT INTO message_checks (user_id, channel, excerpt, score, level, category, reasons, requisites, reported, reported_at, created_at) VALUES (?, \'sms\', ?, ?, ?, ?, ?, ?, 1, ?, ?)', [
                    $aigerim, $sms, $res['score'], $res['level'], $res['category'],
                    json_encode(array_column($res['reasons'], 'why'), JSON_UNESCAPED_UNICODE),
                    json_encode([['kind' => 'iban', 'value' => $muleIban]], JSON_UNESCAPED_UNICODE), nx_now(-7200), nx_now(-7200),
                ]);
                $checkId = (int)$pdo->lastInsertId();
                ioc_add_source('iban', $muleIban, 'Робот-приманка NEXUS', null, null);
                ioc_add_source('iban', $muleIban, 'Жалоба клиента · SMS', $aigerim, $checkId);

                // 2) телефон из жалобы одного клиента → suspected
                ioc_add_source('phone', '+77085551290', 'Жалоба клиента · WhatsApp', $erlan, null);

                // 3) карта из базы дропов → confirmed (в демо — сразу, двумя подписями «из прошлого»)
                $payload = '999900001234567';
                $muleCard = $payload . (string)luhn_digit($payload);
                $r3 = ioc_add_source('card', $muleCard, 'База дропов банка (демо)', null, null);
                $cid = (int)$r3['ioc']['id'];
                q('UPDATE iocs SET status = \'confirmed\', note = ?, updated_at = ? WHERE id = ?', ['Демо-запись', nx_now(), $cid]);
                ioc_history_add($cid, 'confirmed', 'suspected', 'confirmed', null, 'Установка', 'Демо-данные: подтверждено в четыре глаза до запуска');

                $log[] = 'Демо-клиенты: 3, переводов: 5, записей стоп-листа: 3';
                $log[] = 'IBAN дропа (подтверждён корреляцией): ' . fmt_iban($muleIban);
                $log[] = 'Телефон на проверке: +7 708 555 12 90';
                $log[] = 'Карта дропа (подтверждена): ' . fmt_card($muleCard);
            }
            $okLock = write_lock($lock);
            $done = ['log' => $log, 'demo' => $demo, 'lock' => $okLock];
        } catch (Throwable $e) {
            error_log('[nexus-bcc install] ' . $e->getMessage());
            $errors[] = 'Ошибка установки: ' . $e->getMessage();
        }
    }
}

if ($done) {
    $b = '<div class="notice">' . implode('<br>', array_map('h', $done['log'])) . '</div>';
    if ($done['demo']) {
        $b .= '<h3>Демо-входы клиентов</h3><div class="table-wrap"><table class="table"><thead><tr><th>Имя</th><th>Телефон</th><th>Пароль</th></tr></thead><tbody>';
        foreach ($done['demo'] as $d) {
            $b .= '<tr><td>' . h($d[0]) . '</td><td class="mono">' . h(fmt_phone($d[1])) . '</td><td class="mono">' . h($d[2]) . '</td></tr>';
        }
        $b .= '</tbody></table></div><p class="tiny muted">Сауле добавила Ерлана в «Близкие». Пароли демо-клиентов опубликованы в README — это демо-деньги.</p>';
    }
    $b .= $done['lock']
        ? '<div class="notice ok-box">Создан <code>install.lock</code>. <b>Удалите install.php с сервера.</b></div>'
        : '<div class="notice danger">Не удалось записать <code>install.lock</code>: создайте этот файл вручную в папке сайта (любое содержимое), иначе API не запустится. Затем удалите install.php.</div>';
    $b .= '<div class="row wrap"><a class="btn primary" href="index.html">Кабинет клиента</a><a class="btn" href="analyst.html">Панель аналитика</a></div>';
    page('Готово', $b);
}

$err = $errors ? '<div class="notice danger">' . implode('<br>', array_map('h', $errors)) . '</div>' : '';
$v = function (string $k): string {
    return h($_POST[$k] ?? '');
};
$form = $err . '<p class="muted">Создаст таблицы в базе <b>' . h((string)(nx_cfg('db', [])['name'] ?? '')) . '</b>, первого аналитика и демо-данные. Запускается один раз.</p>
<form method="post" class="col gap-l" autocomplete="off">
  <input type="hidden" name="csrf" value="' . h($csrf) . '">
  <fieldset class="col bx-fieldset"><legend>Аналитик (обязательно)</legend>
    <div class="field"><label for="a_name">Имя</label><input class="input" id="a_name" name="a_name" required maxlength="80" value="' . $v('a_name') . '"></div>
    <div class="field"><label for="a_phone">Телефон (логин)</label><input class="input" id="a_phone" name="a_phone" required placeholder="+7 7XX XXX XX XX" value="' . $v('a_phone') . '"></div>
    <div class="field"><label for="a_pass">Пароль (от 10 символов)</label><input class="input" id="a_pass" name="a_pass" type="password" required minlength="10" autocomplete="new-password"></div>
  </fieldset>
  <fieldset class="col bx-fieldset"><legend>Второй аналитик (необязательно — нужен для подтверждения «в четыре глаза»)</legend>
    <div class="field"><label for="b_name">Имя</label><input class="input" id="b_name" name="b_name" maxlength="80" value="' . $v('b_name') . '"></div>
    <div class="field"><label for="b_phone">Телефон</label><input class="input" id="b_phone" name="b_phone" placeholder="+7 7XX XXX XX XX" value="' . $v('b_phone') . '"></div>
    <div class="field"><label for="b_pass">Пароль (от 10 символов)</label><input class="input" id="b_pass" name="b_pass" type="password" minlength="10" autocomplete="new-password"></div>
  </fieldset>
  <label class="check"><input type="checkbox" name="seed" value="1" checked> Засеять демо-данные: 3 клиента, переводы, стоп-лист</label>
  <button class="btn primary lg" type="submit">Установить</button>
</form>';
page('Установка', $form);
