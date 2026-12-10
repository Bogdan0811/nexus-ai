<?php
/* NEXUS Bank API v1 · хранилище стоп-листа.
   Реквизит (счёт, карта, телефон) открытым текстом НЕ хранится: ключ записи — «тип:HMAC-SHA256(секрет, тип:реквизит)»,
   для показа — только маска, для межбанковского индекса — отдельный HMAC ключом сети.
   Секрет HMAC — переменная окружения NEXUS_HMAC_KEY; без неё ключ генерируется один раз в data/.hmac_key
   (папка data закрыта .htaccess и не попадает в Git). Сменить секрет = перехешировать стоп-лист.
   Движок: SQLite через PDO (data/nexus.sqlite или NEXUS_DB_PATH); если pdo_sqlite нет или NEXUS_STORE=json —
   JSON-файл под flock, с теми же хешами. Старый файл stoplist.json с открытыми реквизитами переносится один раз. */

if (!defined('NXB')) {
    http_response_code(403);
    exit;
}

function nxa_hmac_key(): string
{
    static $k = null;
    if ($k !== null) {
        return $k;
    }
    $env = getenv('NEXUS_HMAC_KEY');
    if (is_string($env) && strlen(trim($env)) >= 16) {
        return $k = trim($env);
    }
    $f = nxa_dir('_secrets') . '/.hmac_key';
    if (!is_file($f)) {
        @file_put_contents($f, bin2hex(random_bytes(32)), LOCK_EX);
        @chmod($f, 0600);
    }
    $k = trim((string)@file_get_contents($f));
    if ($k === '') {
        nxa_fail(503, 'storage_unavailable', 'Не задан секрет NEXUS_HMAC_KEY и не удалось создать его в data/');
    }
    return $k;
}

/* ключ записи стоп-листа и транзакций: «тип:hmac» — по нему нельзя восстановить реквизит без секрета */
function nxa_ioc_key(string $kind, string $value): string
{
    return $kind . ':' . hash_hmac('sha256', $kind . ':' . $value, nxa_hmac_key());
}

function nxa_store_driver(): string
{
    $want = strtolower((string)getenv('NEXUS_STORE'));
    if ($want === 'json') {
        return 'json';
    }
    return class_exists('PDO') && in_array('sqlite', PDO::getAvailableDrivers(), true) ? 'sqlite' : 'json';
}

function nxa_db(): PDO
{
    static $db = null;
    if ($db) {
        return $db;
    }
    $path = (string)getenv('NEXUS_DB_PATH');
    if ($path === '') {
        nxa_dir('_secrets'); // создаёт data/ и .htaccess
        $path = nxa_data_root() . '/nexus.sqlite';
    }
    try {
        $db = new PDO('sqlite:' . $path, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $db->exec('PRAGMA busy_timeout = 5000');
        $db->exec('PRAGMA journal_mode = WAL');
        $db->exec('CREATE TABLE IF NOT EXISTS stoplist (
            env TEXT NOT NULL, k TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
            net_hash TEXT NOT NULL, rec TEXT NOT NULL, updated TEXT NOT NULL, PRIMARY KEY (env, k))');
        $db->exec('CREATE UNIQUE INDEX IF NOT EXISTS stoplist_id ON stoplist (env, id)');
        $db->exec('CREATE INDEX IF NOT EXISTS stoplist_status ON stoplist (env, status)');
    } catch (Throwable $e) {
        nxa_fail(503, 'storage_unavailable', 'База стоп-листа недоступна, повторите запрос позже');
    }
    return $db;
}

/* перенос старого stoplist.json (реквизиты открытым текстом) в хешированное хранилище; старый файл переименовывается */
function nxa_ioc_migrate(string $env): void
{
    static $done = [];
    if (isset($done[$env])) {
        return;
    }
    $done[$env] = true;
    $old = nxa_dir($env) . '/stoplist.json';
    if (!is_file($old)) {
        return;
    }
    $rows = nxa_read($env, 'stoplist');
    foreach ($rows as $r) {
        if (!is_array($r) || !isset($r['kind'], $r['value'])) {
            continue;
        }
        $rec = nxa_ioc_from_plain($r);
        nxa_ioc_mutate($env, nxa_ioc_key((string)$r['kind'], (string)$r['value']), function (?array &$cur) use ($rec) {
            if ($cur === null) {
                $cur = $rec;
            }
        });
    }
    @rename($old, $old . '.migrated-' . gmdate('Ymd-His'));
}

/* запись из реквизита: без открытого значения */
function nxa_ioc_from_plain(array $r): array
{
    $kind = (string)$r['kind'];
    $value = (string)$r['value'];
    unset($r['value']);
    return $r + [
        'kind' => $kind, 'value_masked' => nxa_mask($kind, $value), 'net_hash' => nxa_net_hash($kind, $value),
        'sources' => [], 'approvals' => [], 'status' => 'suspected', 'first_seen' => nxa_now(), 'updated' => nxa_now(),
    ];
}

/* Атомарно прочитать-изменить-записать одну запись. $fn(?array &$rec): $rec = null — записи нет;
   присвойте массив, чтобы создать или изменить. Возвращает то, что вернула $fn. */
function nxa_ioc_mutate(string $env, string $key, callable $fn)
{
    if (nxa_store_driver() === 'json') {
        return nxa_tx($env, 'stoplist_h', function (array &$d) use ($key, $fn) {
            $rec = $d[$key] ?? null;
            $res = $fn($rec);
            if (is_array($rec)) {
                $rec['k'] = $key;
                $d[$key] = $rec;
            }
            return $res;
        });
    }
    $db = nxa_db();
    $db->exec('BEGIN IMMEDIATE');
    try {
        $q = $db->prepare('SELECT rec FROM stoplist WHERE env = ? AND k = ?');
        $q->execute([$env, $key]);
        $raw = $q->fetchColumn();
        $rec = $raw === false ? null : json_decode((string)$raw, true);
        $res = $fn($rec);
        if (is_array($rec)) {
            $rec['k'] = $key;
            $up = $db->prepare('INSERT INTO stoplist (env, k, id, kind, status, net_hash, rec, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (env, k) DO UPDATE SET status = excluded.status, rec = excluded.rec, updated = excluded.updated');
            $up->execute([$env, $key, $rec['id'], $rec['kind'], $rec['status'], $rec['net_hash'], json_encode($rec, JSON_UNESCAPED_UNICODE), $rec['updated']]);
        }
        $db->exec('COMMIT');
        return $res;
    } catch (Throwable $e) {
        $db->exec('ROLLBACK');
        throw $e;
    }
}

function nxa_ioc_load(string $env, string $key): ?array
{
    nxa_ioc_migrate($env);
    if (nxa_store_driver() === 'json') {
        return nxa_read($env, 'stoplist_h')[$key] ?? null;
    }
    $q = nxa_db()->prepare('SELECT rec FROM stoplist WHERE env = ? AND k = ?');
    $q->execute([$env, $key]);
    $raw = $q->fetchColumn();
    return $raw === false ? null : json_decode((string)$raw, true);
}

function nxa_ioc_by_id(string $env, string $id): ?array
{
    nxa_ioc_migrate($env);
    if (nxa_store_driver() === 'json') {
        foreach (nxa_read($env, 'stoplist_h') as $r) {
            if (($r['id'] ?? '') === $id) {
                return $r;
            }
        }
        return null;
    }
    $q = nxa_db()->prepare('SELECT rec FROM stoplist WHERE env = ? AND id = ?');
    $q->execute([$env, $id]);
    $raw = $q->fetchColumn();
    return $raw === false ? null : json_decode((string)$raw, true);
}

/* все записи окружения, новые сверху; $status — фильтр */
function nxa_ioc_all(string $env, string $status = ''): array
{
    nxa_ioc_migrate($env);
    if (nxa_store_driver() === 'json') {
        $all = array_values(nxa_read($env, 'stoplist_h'));
        if ($status !== '') {
            $all = array_values(array_filter($all, function ($r) use ($status) {
                return ($r['status'] ?? '') === $status;
            }));
        }
        usort($all, function ($a, $b) {
            return strcmp((string)$b['updated'], (string)$a['updated']);
        });
        return $all;
    }
    $sql = 'SELECT rec FROM stoplist WHERE env = ?' . ($status !== '' ? ' AND status = ?' : '') . ' ORDER BY updated DESC';
    $q = nxa_db()->prepare($sql);
    $q->execute($status !== '' ? [$env, $status] : [$env]);
    return array_map(function ($raw) {
        return json_decode((string)$raw, true);
    }, $q->fetchAll(PDO::FETCH_COLUMN));
}

function nxa_ioc_count(string $env): int
{
    nxa_ioc_migrate($env);
    if (nxa_store_driver() === 'json') {
        return count(nxa_read($env, 'stoplist_h'));
    }
    $q = nxa_db()->prepare('SELECT COUNT(*) FROM stoplist WHERE env = ?');
    $q->execute([$env]);
    return (int)$q->fetchColumn();
}

function nxa_ioc_reset(string $env): void
{
    if (nxa_store_driver() === 'json') {
        nxa_tx($env, 'stoplist_h', function (array &$d) {
            $d = [];
        });
        return;
    }
    nxa_db()->prepare('DELETE FROM stoplist WHERE env = ?')->execute([$env]);
}

/* окружения, в которых есть стоп-лист (для сборки межбанковского индекса) */
function nxa_ioc_envs(): array
{
    $root = nxa_data_root();
    $out = [];
    foreach (@scandir($root) ?: [] as $dir) {
        if ($dir[0] !== '.' && $dir[0] !== '_' && is_dir($root . '/' . $dir)) {
            $out[$dir] = true;
        }
    }
    if (nxa_store_driver() === 'sqlite') {
        foreach (nxa_db()->query('SELECT DISTINCT env FROM stoplist')->fetchAll(PDO::FETCH_COLUMN) as $e) {
            $out[$e] = true;
        }
    }
    return array_slice(array_keys($out), 0, 400);
}
