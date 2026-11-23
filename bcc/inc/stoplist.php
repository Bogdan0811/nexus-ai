<?php
/* NEXUS Банк · демо — общий стоп-лист реквизитов (как NX.iocs в ../assets/js/core.js).
   Жизненный цикл: suspected (один источник) → corroborated (2+ независимых источника: другой клиент-заявитель)
   → confirmed (две подписи разных аналитиков) / revoked (снят как ложное срабатывание).
   Одна подпись аналитика = hold 72 ч: переводы удерживаются, но статус не меняется.
   Независимость: один клиент = один источник, сколько бы жалоб он ни отправил. */

if (!defined('NXB')) {
    http_response_code(403);
    exit;
}

const NXB_IOC_HOLD_SEC = 72 * 3600;

function ioc_is_held(array $r): bool
{
    return $r['status'] !== 'revoked' && !empty($r['hold_until']) && strtotime((string)$r['hold_until']) > time();
}

function ioc_is_active(array $r): bool
{
    return in_array($r['status'], ['suspected', 'corroborated', 'confirmed'], true);
}

// сила записи для выбора самой опасной: confirmed > corroborated > hold > suspected
function ioc_rank(array $r): int
{
    if ($r['status'] === 'confirmed') {
        return 4;
    }
    if ($r['status'] === 'corroborated') {
        return 3;
    }
    if (ioc_is_held($r)) {
        return 2;
    }
    return $r['status'] === 'suspected' ? 1 : 0;
}

// $pairs = [['kind'=>..., 'value'=>...], ...] → действующие записи стоп-листа
function ioc_lookup(array $pairs): array
{
    if (!$pairs) {
        return [];
    }
    $where = [];
    $params = [];
    foreach ($pairs as $p) {
        $where[] = '(kind = ? AND value = ?)';
        $params[] = $p['kind'];
        $params[] = $p['value'];
    }
    $rows = q_all('SELECT * FROM iocs WHERE status <> \'revoked\' AND (' . implode(' OR ', $where) . ')', $params);
    return $rows;
}

// для scan_text: [{kind, value, status, held}]
function ioc_hits_for(array $reqs): array
{
    $out = [];
    foreach (ioc_lookup($reqs) as $r) {
        $out[] = ['kind' => $r['kind'], 'value' => $r['value'], 'status' => $r['status'], 'held' => ioc_is_held($r), 'id' => (int)$r['id']];
    }
    return $out;
}

function ioc_strongest(array $pairs): ?array
{
    $best = null;
    foreach (ioc_lookup($pairs) as $r) {
        if ($best === null || ioc_rank($r) > ioc_rank($best)) {
            $best = $r;
        }
    }
    return $best;
}

function ioc_history_add(int $iocId, string $action, ?string $from, ?string $to, ?int $byUserId, string $byLabel, string $why): void
{
    q('INSERT INTO ioc_history (ioc_id, action, from_status, to_status, by_user_id, by_label, why, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
        $iocId, $action, $from, $to, $byUserId, mb_substr($byLabel, 0, 120), mb_substr($why, 0, 255), nx_now(),
    ]);
}

// число независимых источников: разные клиенты-заявители + разные метки источников без заявителя
function ioc_independent_count(int $iocId): int
{
    $a = (int)q_val('SELECT COUNT(DISTINCT reporter_user_id) FROM ioc_sources WHERE ioc_id = ? AND reporter_user_id IS NOT NULL', [$iocId]);
    $b = (int)q_val('SELECT COUNT(DISTINCT label) FROM ioc_sources WHERE ioc_id = ? AND reporter_user_id IS NULL', [$iocId]);
    return $a + $b;
}

function ioc_source_labels(int $iocId): array
{
    $rows = q_all('SELECT DISTINCT label FROM ioc_sources WHERE ioc_id = ? ORDER BY label', [$iocId]);
    return array_column($rows, 'label');
}

/* Добавить источник к реквизиту. Создаёт запись 'suspected' или повышает до 'corroborated',
   если появился второй независимый источник. Возвращает ['ioc' => row, 'created', 'dependent', 'promoted'].
   Вызывается вне открытой транзакции. */
function ioc_add_source(string $kind, string $value, string $label, ?int $reporterId, ?int $checkId, string $byLabel = ''): array
{
    $pdo = db();
    $value = norm_req($kind, $value);
    if ($value === '' || !array_key_exists($kind, NXB_KIND_LABEL)) {
        throw new InvalidArgumentException('bad requisite');
    }
    $byLabel = $byLabel !== '' ? $byLabel : $label;
    for ($attempt = 0; $attempt < 2; $attempt++) {
        $pdo->beginTransaction();
        try {
            $now = nx_now();
            $r = q_row('SELECT * FROM iocs WHERE kind = ? AND value = ? FOR UPDATE', [$kind, $value]);
            if (!$r) {
                q('INSERT INTO iocs (kind, value, status, note, first_seen, last_seen, updated_at) VALUES (?, ?, \'suspected\', \'\', ?, ?, ?)', [$kind, $value, $now, $now, $now]);
                $id = (int)$pdo->lastInsertId();
                q('INSERT INTO ioc_sources (ioc_id, label, reporter_user_id, check_id, created_at) VALUES (?, ?, ?, ?, ?)', [$id, mb_substr($label, 0, 120), $reporterId, $checkId, $now]);
                ioc_history_add($id, 'suspected', null, 'suspected', $reporterId, $byLabel, 'Реквизит добавлен: ' . $label . ' — один источник, только предупреждение');
                $pdo->commit();
                return ['ioc' => q_row('SELECT * FROM iocs WHERE id = ?', [$id]), 'created' => true, 'dependent' => false, 'promoted' => false];
            }
            $id = (int)$r['id'];
            $dependent = false;
            if ($reporterId !== null) {
                $dependent = (int)q_val('SELECT COUNT(*) FROM ioc_sources WHERE ioc_id = ? AND reporter_user_id = ?', [$id, $reporterId]) > 0;
            } else {
                $dependent = (int)q_val('SELECT COUNT(*) FROM ioc_sources WHERE ioc_id = ? AND reporter_user_id IS NULL AND label = ?', [$id, $label]) > 0;
            }
            q('UPDATE iocs SET last_seen = ?, updated_at = ? WHERE id = ?', [$now, $now, $id]);
            $promoted = false;
            if ($dependent) {
                ioc_history_add($id, 'repeat', $r['status'], $r['status'], $reporterId, $byLabel, 'Повторное сообщение от того же источника — не новый независимый источник, статус не меняется');
            } else {
                q('INSERT INTO ioc_sources (ioc_id, label, reporter_user_id, check_id, created_at) VALUES (?, ?, ?, ?, ?)', [$id, mb_substr($label, 0, 120), $reporterId, $checkId, $now]);
                if ($r['status'] === 'revoked') {
                    ioc_history_add($id, 'source', 'revoked', 'revoked', $reporterId, $byLabel, 'Новый источник: ' . $label . ' — реквизит снят аналитиком, статус не меняется');
                } else {
                    ioc_history_add($id, 'source', $r['status'], $r['status'], $reporterId, $byLabel, 'Независимый источник: ' . $label);
                    if ($r['status'] === 'suspected' && ioc_independent_count($id) >= 2) {
                        q('UPDATE iocs SET status = \'corroborated\', updated_at = ? WHERE id = ?', [$now, $id]);
                        ioc_history_add($id, 'corroborated', 'suspected', 'corroborated', null, 'NEXUS', 'Подтверждено корреляцией: 2+ независимых источника — переводы на реквизит удерживаются');
                        $promoted = true;
                    }
                }
            }
            $pdo->commit();
            return ['ioc' => q_row('SELECT * FROM iocs WHERE id = ?', [$id]), 'created' => false, 'dependent' => $dependent, 'promoted' => $promoted];
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            // гонка двух вставок одного реквизита: повторяем один раз
            if ($attempt === 0 && (string)$e->getCode() === '23000') {
                continue;
            }
            throw $e;
        }
    }
    throw new RuntimeException('ioc_add_source failed');
}

/* Подпись аналитика. Первая подпись (или повторная того же аналитика) — hold 72 ч;
   подпись второго, другого аналитика — статус 'confirmed'. */
function ioc_sign(int $iocId, array $analyst): array
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $r = q_row('SELECT * FROM iocs WHERE id = ? FOR UPDATE', [$iocId]);
        if (!$r) {
            $pdo->rollBack();
            return ['ok' => false, 'error' => 'Запись не найдена'];
        }
        if ($r['status'] === 'revoked') {
            $pdo->rollBack();
            return ['ok' => false, 'error' => 'Реквизит снят — сначала верните его через «Добавить вручную»'];
        }
        if ($r['status'] === 'confirmed') {
            $pdo->rollBack();
            return ['ok' => false, 'error' => 'Уже подтверждён аналитиками'];
        }
        $now = nx_now();
        $first = $r['confirm_by1'] !== null ? (int)$r['confirm_by1'] : 0;
        $aid = (int)$analyst['id'];
        if ($first > 0 && $first !== $aid) {
            q('UPDATE iocs SET status = \'confirmed\', updated_at = ? WHERE id = ?', [$now, $iocId]);
            ioc_history_add($iocId, 'confirmed', $r['status'], 'confirmed', $aid, 'Аналитик ' . $analyst['name'], 'Вторая подпись — подтверждено в четыре глаза');
            $pdo->commit();
            return ['ok' => true, 'result' => 'confirmed', 'message' => 'Вторая подпись: реквизит подтверждён аналитиками'];
        }
        $until = nx_now(NXB_IOC_HOLD_SEC);
        q('UPDATE iocs SET confirm_by1 = ?, hold_until = ?, hold_by = ?, updated_at = ? WHERE id = ?', [$aid, $until, $aid, $now, $iocId]);
        ioc_history_add($iocId, 'hold', $r['status'], $r['status'], $aid, 'Аналитик ' . $analyst['name'], 'Первая подпись: удержание 72 ч. Для статуса «подтверждён» нужна подпись другого аналитика');
        $pdo->commit();
        return ['ok' => true, 'result' => 'hold', 'message' => 'Первая подпись: переводы на реквизит удерживаются 72 ч. Для «подтверждён» нужна подпись другого аналитика'];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

function ioc_revoke(int $iocId, array $analyst, string $why): array
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $r = q_row('SELECT * FROM iocs WHERE id = ? FOR UPDATE', [$iocId]);
        if (!$r) {
            $pdo->rollBack();
            return ['ok' => false, 'error' => 'Запись не найдена'];
        }
        if ($r['status'] === 'revoked') {
            $pdo->rollBack();
            return ['ok' => false, 'error' => 'Уже снят'];
        }
        $now = nx_now();
        q('UPDATE iocs SET status = \'revoked\', hold_until = NULL, hold_by = NULL, confirm_by1 = NULL, updated_at = ? WHERE id = ?', [$now, $iocId]);
        ioc_history_add($iocId, 'revoked', $r['status'], 'revoked', (int)$analyst['id'], 'Аналитик ' . $analyst['name'], $why !== '' ? $why : 'Снят как ложное срабатывание');
        $pdo->commit();
        return ['ok' => true, 'message' => 'Реквизит снят из стоп-листа'];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

// вернуть снятый реквизит в 'suspected' (ручное добавление аналитиком)
function ioc_reopen(int $iocId, array $analyst): void
{
    $r = q_row('SELECT * FROM iocs WHERE id = ?', [$iocId]);
    if ($r && $r['status'] === 'revoked') {
        q('UPDATE iocs SET status = \'suspected\', updated_at = ? WHERE id = ?', [nx_now(), $iocId]);
        ioc_history_add($iocId, 'suspected', 'revoked', 'suspected', (int)$analyst['id'], 'Аналитик ' . $analyst['name'], 'Возвращён на проверку аналитиком');
    }
}
