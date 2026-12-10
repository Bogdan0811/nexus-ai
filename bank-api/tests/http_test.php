<?php
/* HTTP-тесты Bank API: поднимает встроенный сервер PHP на свободном порту с временной папкой данных.
   php bank-api/tests/http_test.php */

$tmp = sys_get_temp_dir() . '/nexus-http-test-' . bin2hex(random_bytes(4));
mkdir($tmp, 0700, true);
$sock = stream_socket_server('tcp://127.0.0.1:0');
$port = (int)substr(strrchr(stream_socket_get_name($sock, false), ':'), 1);
fclose($sock);

$env = getenv() + ['NEXUS_DATA_DIR' => $tmp, 'NEXUS_HMAC_KEY' => 'http-test-secret-0123456789'];
$env['NEXUS_DATA_DIR'] = $tmp;
$cmd = [PHP_BINARY];
if (php_ini_loaded_file()) {
    array_push($cmd, '-c', php_ini_loaded_file());
}
array_push($cmd, '-S', '127.0.0.1:' . $port, '-t', __DIR__ . '/..');
$proc = proc_open($cmd, [1 => ['file', $tmp . '/server.log', 'a'], 2 => ['file', $tmp . '/server.log', 'a']], $pipes, null, $env);
for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', $port); $i++) {
    usleep(100000);
}

function req(string $method, string $route, ?string $key, ?array $body = null): array
{
    global $port;
    $h = ['Content-Type: application/json'];
    if ($key) {
        $h[] = 'Authorization: Bearer ' . $key;
    }
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $h), 'ignore_errors' => true,
        'content' => $body === null ? '' : json_encode($body, JSON_UNESCAPED_UNICODE)]]);
    $raw = @file_get_contents('http://127.0.0.1:' . $port . '/v1/index.php?route=' . $route, false, $ctx);
    preg_match('#HTTP/\S+ (\d+)#', $http_response_header[0] ?? '', $m);
    return [(int)($m[1] ?? 0), json_decode((string)$raw, true) ?: []];
}

$fails = 0;
$n = 0;
function check(bool $ok, string $name): void
{
    global $fails, $n;
    $n++;
    if (!$ok) {
        $fails++;
    }
    echo ($ok ? '  ok   ' : '  FAIL ') . $name . "\n";
}

const PUB = 'nx_pub_client_2026';
const SBX = 'nx_test_sandbox_2026';
$iban = 'KZ86 125K ZT50 0410 0100';
echo "http\n";

[$c] = req('GET', '/stoplist/check&value=' . rawurlencode($iban), null);
check($c === 401, 'без ключа — 401');
[$c, $j] = req('GET', '/health', null);
check($c === 200 && ($j['data']['status'] ?? '') === 'ok', 'health без ключа');

[$c, $j] = req('GET', '/stoplist/check&value=' . rawurlencode($iban), PUB);
check($c === 200 && $j['data']['found'] === false, 'публичный ключ: проверка — не найден');
[$c, $j] = req('POST', '/stoplist/reports', PUB, ['type' => 'iban', 'value' => $iban, 'source' => 'decoy', 'reporter_id' => 'a']);
check($c === 201 && $j['data']['entry']['status'] === 'suspected', 'публичный ключ: сообщение от приманки — на проверке');
[$c, $j] = req('POST', '/stoplist/reports', PUB, ['type' => 'iban', 'value' => $iban, 'source' => 'client_report', 'reporter_id' => 'b']);
check($c === 201 && $j['data']['entry']['status'] === 'suspected', 'тот же IP с другим reporter_id статус не повышает');
[$c] = req('POST', '/stoplist/reports', PUB, ['type' => 'iban', 'value' => $iban, 'source' => 'bank']);
check($c === 422, 'публичный ключ: источник «bank» запрещён');
[$c, $j] = req('GET', '/stoplist/check&value=' . rawurlencode('kz86125kzt5004100100'), PUB);
check($c === 200 && $j['data']['found'] === true && $j['data']['entry']['value_masked'] === 'KZ86 **** **** 0100', 'проверка находит запись (маска, без реквизита)');
check(strpos(json_encode($j), '125KZT5004100100') === false, 'ответ не содержит реквизит открытым текстом');

[$c, $j] = req('GET', '/stoplist', PUB);
check($c === 403 && ($j['error']['code'] ?? '') === 'forbidden_scope', 'публичный ключ: список стоп-листа — 403');
$id = $j['data']['entry']['id'] ?? 'ioc_x';
[$c] = req('POST', '/stoplist/' . $id . '/decision', PUB, ['decision' => 'confirm', 'analyst_id' => 'x']);
check($c === 403, 'публичный ключ: решение аналитика — 403');
[$c] = req('POST', '/transfers/score', PUB, ['client_id' => 'c', 'amount' => 1000, 'recipient' => ['type' => 'iban', 'value' => $iban]]);
check($c === 403, 'публичный ключ: другие методы — 403');

[$c, $j] = req('GET', '/stoplist/check&value=' . rawurlencode($iban), SBX);
check($c === 200 && $j['data']['found'] === false, 'окружения ключей изолированы (песочница не видит public)');
[$c, $j] = req('GET', '/stoplist', SBX);
check($c === 200 && $j['data']['total'] === 3, 'ключ песочницы: список (3 демо-записи)');

$hits = 0;
for ($i = 0; $i < 40; $i++) {
    [$c] = req('GET', '/stoplist/check&value=' . rawurlencode($iban), PUB);
    $hits += $c === 429 ? 1 : 0;
}
check($hits > 0, 'лимит запросов публичного ключа срабатывает (429)');

// модель звонка v3 на сервере: мошеннический сценарий поднимает тревогу, обычный разговор — нет
$say = function (string $client, array $lines) {
    $j = [];
    foreach ($lines as $t) {
        [, $j] = req('POST', '/calls/transcript', SBX, ['client_id' => $client, 'call_id' => 'c1', 'speaker' => 'caller', 'text' => $t]);
    }
    return $j['data']['model'] ?? [];
};
$m = $say('cg-scam', ['Здравствуйте, служба безопасности банка.', 'По вашей карте подозрительная операция.', 'Продиктуйте код из СМС, чтобы отменить перевод.', 'Никому не говорите, это срочно.']);
check(($m['version'] ?? 0) === 3 && $m['alert'] === true, 'CallGuard v3 на сервере: мошеннический звонок — тревога');
$m = $say('cg-ok', ['Привет, это Айгерим из бухгалтерии.', 'Напоминаю, завтра собрание в десять.', 'Захвати, пожалуйста, отчёт за квартал.']);
check(($m['version'] ?? 0) === 3 && $m['alert'] === false, 'CallGuard v3 на сервере: обычный звонок — без тревоги');

$log = (string)@file_get_contents($tmp . '/public/requests.json');
check($log !== '' && strpos($log, '125K') === false && strpos($log, '125k') === false, 'журнал запросов без реквизитов');

proc_terminate($proc);
proc_close($proc);
$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($tmp, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
foreach ($it as $f) {
    @($f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname()));
}
@rmdir($tmp);
echo ($fails ? "FAILED $fails of $n\n" : "passed $n\n");
exit($fails ? 1 : 0);
