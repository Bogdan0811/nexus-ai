<?php
/* NEXUS Банк · демо — JSON API.
   Вызов: api/index.php?action=<имя>. GET — чтение, POST — изменение (тело JSON, заголовок X-CSRF-Token).
   Ответ всегда {ok: true, data: …} или {ok: false, error: "…"}. */

require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/risk.php';
require_once __DIR__ . '/../inc/stoplist.php';
require_once __DIR__ . '/../inc/bank.php';
require_once __DIR__ . '/../inc/api_client.php';
require_once __DIR__ . '/../inc/api_analyst.php';
require_once __DIR__ . '/../inc/ai.php';

set_exception_handler(function (Throwable $e) {
    error_log('[nexus-bcc] ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    $msg = nx_cfg('debug', false) ? $e->getMessage() : 'Внутренняя ошибка сервера. Попробуйте ещё раз';
    json_out(['ok' => false, 'error' => $msg], 500);
});

if (!nx_config()) {
    fail('Сайт не настроен: создайте config.php по образцу config.example.php', 503);
}
if (!is_file(dirname(__DIR__) . '/install.lock')) {
    fail('Установка не завершена: откройте /install.php', 503);
}

// [метод, функция]
$routes = [
    // общие
    'me' => ['GET', 'act_me'],
    'register' => ['POST', 'act_register'],
    'login' => ['POST', 'act_login'],
    'logout' => ['POST', 'act_logout'],
    // клиент
    'state' => ['GET', 'act_state'],
    'transfer' => ['POST', 'act_transfer'],
    'transfer_confirm' => ['POST', 'act_transfer_confirm'],
    'transfer_cancel' => ['POST', 'act_transfer_cancel'],
    'check_message' => ['POST', 'act_check_message'],
    'report_message' => ['POST', 'act_report_message'],
    'contact_add' => ['POST', 'act_contact_add'],
    'contact_remove' => ['POST', 'act_contact_remove'],
    'guardian_decide' => ['POST', 'act_guardian_decide'],
    'credit_lock' => ['POST', 'act_credit_lock'],
    'credit_apply' => ['POST', 'act_credit_apply'],
    'ai_chat' => ['POST', 'act_ai_chat'],
    // [bcc] единый интерфейс с основным сайтом
    'stoplist' => ['GET', 'act_stoplist'],
    'user_state' => ['GET', 'act_user_state'],
    'user_state_save' => ['POST', 'act_user_state_save'],
    'incident_push' => ['POST', 'act_incident_push'],
    // аналитик
    'an_login' => ['POST', 'act_an_login'],
    'an_dashboard' => ['GET', 'act_an_dashboard'],
    'an_transfer_decide' => ['POST', 'act_an_transfer_decide'],
    'an_stoplist' => ['GET', 'act_an_stoplist'],
    'an_ioc_sign' => ['POST', 'act_an_ioc_sign'],
    'an_ioc_revoke' => ['POST', 'act_an_ioc_revoke'],
    'an_ioc_add' => ['POST', 'act_an_ioc_add'],
    'an_users' => ['GET', 'act_an_users'],
    'an_audit' => ['GET', 'act_an_audit'],
];

$action = is_string($_GET['action'] ?? null) ? $_GET['action'] : '';
if (!isset($routes[$action])) {
    fail('Неизвестное действие', 404);
}
$method = $routes[$action][0];
$fn = $routes[$action][1];
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== $method) {
    fail('Метод не поддерживается', 405);
}

nx_session_start();

$in = [];
if ($method === 'POST') {
    // запросы только со своего сайта: Origin (если браузер его прислал) должен совпадать с хостом
    $origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin !== '') {
        $oh = strtolower((string)parse_url($origin, PHP_URL_HOST));
        $hh = strtolower((string)preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')));
        if ($oh === '' || $oh !== $hh) {
            fail('Запрос с чужого сайта отклонён', 403);
        }
    }
    require_csrf();
    // [bcc] состояние кабинета — до 200 КБ JSON (с запасом на экранирование), остальное — 64 КБ
    $in = read_json_body($action === 'user_state_save' ? 262144 : 65536);
}

$fn($in);
