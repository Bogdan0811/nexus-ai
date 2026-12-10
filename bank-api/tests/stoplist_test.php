<?php
/* Тесты хранилища стоп-листа (без веб-сервера): php bank-api/tests/stoplist_test.php [sqlite|json]
   Каждый прогон — во временной папке данных; реальные данные v1/data не трогаются. */

$driver = $argv[1] ?? 'sqlite';
$tmp = sys_get_temp_dir() . '/nexus-stoplist-test-' . bin2hex(random_bytes(4));
mkdir($tmp, 0700, true);
putenv('NEXUS_DATA_DIR=' . $tmp);
putenv('NEXUS_STORE=' . $driver);
putenv('NEXUS_HMAC_KEY=test-secret-0123456789abcdef');

define('NXB', 1);
$v1 = __DIR__ . '/../v1';
require $v1 . '/lib/risk.php';
require $v1 . '/lib/core.php';
require $v1 . '/lib/store.php';
require $v1 . '/lib/engine.php';
require $v1 . '/lib/platform.php';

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
function files_contain(string $dir, string $needle): bool
{
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $f) {
        if ($f->isFile() && strpos((string)file_get_contents($f->getPathname()), $needle) !== false) {
            return true;
        }
    }
    return false;
}

echo "stoplist [$driver]\n";
check(nxa_store_driver() === $driver, 'выбран драйвер ' . $driver);

$iban = norm_req('iban', 'KZ86 125K ZT50 0410 0100');
$key = nxa_ioc_key('iban', $iban);
check(strpos($key, 'iban:') === 0 && strlen($key) === 5 + 64 && strpos($key, $iban) === false, 'ключ записи — HMAC, без реквизита');
check($key === nxa_ioc_key('iban', $iban), 'ключ детерминирован');
putenv('NEXUS_HMAC_KEY=other-secret-0123456789abcdef');
check(hash_hmac('sha256', 'iban:' . $iban, 'other-secret-0123456789abcdef') !== substr($key, 5), 'другой секрет — другой хеш');
putenv('NEXUS_HMAC_KEY=test-secret-0123456789abcdef');

// жизненный цикл: один источник → suspected, второй независимый → corroborated, тот же источник повторно — не считается
[$r, $changed] = nxa_ioc_report('t1', 'iban', $iban, 'decoy', 'client-a', 'приманка');
check($r['status'] === 'suspected' && $changed, 'первое сообщение — на проверке');
check(!isset($r['value']) && $r['value_masked'] === 'KZ86 **** **** 0100', 'в записи только маска');
[$r] = nxa_ioc_report('t1', 'iban', $iban, 'decoy', 'client-a', 'повтор');
check($r['status'] === 'suspected', 'повтор того же источника статус не повышает');
[$r, $changed] = nxa_ioc_report('t1', 'iban', $iban, 'client_report', 'client-b', 'жалоба');
check($r['status'] === 'corroborated' && $changed, 'второй независимый источник — подтверждён корреляцией');
check(nxa_ioc_get('t1', 'iban', $iban)['id'] === $r['id'], 'проверка находит запись по реквизиту');
check(nxa_ioc_get('t1', 'iban', norm_req('iban', 'kz86125kzt5004100100')) !== null, 'нормализация: другой формат записи того же счёта');
check(nxa_ioc_get('t2', 'iban', $iban) === null, 'окружения изолированы');

// решение аналитиков: нужны две разные подписи
[$r, , $ap] = nxa_ioc_decide('t1', $r['id'], 'confirm', 'analyst-1');
check($r['status'] === 'corroborated' && $ap === 1, 'одна подпись не подтверждает');
[$r, , $ap] = nxa_ioc_decide('t1', $r['id'], 'confirm', 'analyst-1');
check($ap === 1, 'та же подпись дважды не считается');
[$r, $changed] = nxa_ioc_decide('t1', $r['id'], 'confirm', 'analyst-2');
check($r['status'] === 'confirmed' && $changed, 'две подписи — подтверждён');
[$r] = nxa_ioc_decide('t1', $r['id'], 'revoke', 'analyst-3');
check($r['status'] === 'revoked' && nxa_ioc_get('t1', 'iban', $iban) === null, 'снятая запись не находится проверкой');
[$none] = nxa_ioc_decide('t1', 'ioc_nope', 'confirm', 'a');
check($none === null, 'решение по неизвестному id — null');

check(count(nxa_ioc_all('t1')) === 1 && nxa_ioc_count('t1') === 1, 'список и счётчик');
check(count(nxa_ioc_all('t1', 'revoked')) === 1 && count(nxa_ioc_all('t1', 'confirmed')) === 0, 'фильтр по статусу');

// перенос старого формата (реквизиты открытым текстом) и сид песочницы
$legacy = $tmp . '/legacy';
mkdir($legacy);
file_put_contents($legacy . '/stoplist.json', json_encode(['iban:' . $iban => [
    'id' => 'ioc_old1', 'kind' => 'iban', 'value' => $iban, 'status' => 'corroborated',
    'sources' => [['source' => 'decoy', 'reporter' => 'x', 'at' => '2026-01-01T00:00:00Z', 'comment' => '']], 'approvals' => [],
    'first_seen' => '2026-01-01T00:00:00Z', 'updated' => '2026-01-01T00:00:00Z',
]]));
$m = nxa_ioc_get('legacy', 'iban', $iban);
check($m && $m['id'] === 'ioc_old1' && $m['status'] === 'corroborated', 'старый stoplist.json перенесён');
check(!is_file($legacy . '/stoplist.json') && count(glob($legacy . '/stoplist.json.migrated-*')) === 1, 'старый файл переименован');
nxa_seed('sandbox');
check(nxa_ioc_count('sandbox') === 3, 'сид песочницы — 3 записи');
nxa_seed('sandbox');
check(nxa_ioc_count('sandbox') === 3, 'сид повторно не дублирует');
nxa_ioc_reset('sandbox');
check(nxa_ioc_count('sandbox') === 0, 'сброс окружения');

// в хранилище нет реквизитов открытым текстом (кроме переименованного старого файла)
foreach (glob($legacy . '/stoplist.json.migrated-*') as $f) {
    unlink($f);
}
check(!files_contain($tmp, '125KZT5004100100') && !files_contain($tmp, '125KZT50'), 'реквизит нигде не хранится открытым текстом');

// уборка
$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($tmp, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
foreach ($it as $f) {
    @($f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname()));
}
@rmdir($tmp);

echo ($fails ? "FAILED $fails of $n\n" : "passed $n\n");
exit($fails ? 1 : 0);
