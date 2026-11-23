<?php
/* NEXUS Банк · демо — счета, переводы и скоринг перевода (модель NX.scoreTransfer из ../assets/js/core.js).
   Все движения денег — в транзакциях InnoDB: SELECT … FOR UPDATE по счетам в порядке id, баланс не уходит в минус.
   Решение перевода: allow — сразу; confirm — нужен шаг «Подтверждаю»; hold — деньги зарезервированы до решения
   аналитика или близкого (близкий не может отпустить перевод, удержанный стоп-листом). */

if (!defined('NXB')) {
    http_response_code(403);
    exit;
}

const NXB_PENDING_TTL = 900;          // шаг подтверждения действует 15 мин
const NXB_MAX_TRANSFER = 100000000;   // 100 млн ₸
const NXB_CREDIT_UNLOCK_DELAY = 86400; // снятие кредитного замка — через 24 ч

/* ---------------- пользователи и счета ---------------- */
function create_user(string $name, string $phone, string $password, string $role = 'client', int $startBalance = NXB_START_BALANCE): int
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $now = nx_now();
        q('INSERT INTO users (phone, name, pass_hash, role, credit_lock, created_at) VALUES (?, ?, ?, ?, 0, ?)', [
            $phone, $name, password_hash($password, PASSWORD_DEFAULT), $role, $now,
        ]);
        $uid = (int)$pdo->lastInsertId();
        if ($role === 'client') {
            $iban = '';
            $card = '';
            for ($i = 0; $i < 10; $i++) {
                $iban = iban_make(NXB_BANK_CODE, random_digits(13));
                $card = card_make();
                $busy = (int)q_val('SELECT COUNT(*) FROM accounts WHERE iban = ? OR card = ?', [$iban, $card]);
                if ($busy === 0) {
                    break;
                }
            }
            q('INSERT INTO accounts (user_id, iban, card, balance, created_at) VALUES (?, ?, ?, ?, ?)', [$uid, $iban, $card, $startBalance, $now]);
            $accId = (int)$pdo->lastInsertId();
            ledger_add($accId, null, 'opening', $startBalance, $startBalance, 'Стартовый демо-баланс');
        }
        $pdo->commit();
        return $uid;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

function account_of(int $userId): ?array
{
    $a = q_row('SELECT * FROM accounts WHERE user_id = ?', [$userId]);
    if ($a) {
        $a['id'] = (int)$a['id'];
        $a['balance'] = (int)$a['balance'];
    }
    return $a;
}

function ledger_add(int $accountId, ?int $transferId, string $kind, int $amount, int $balanceAfter, string $note): void
{
    q('INSERT INTO ledger (account_id, transfer_id, kind, amount, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        $accountId, $transferId, $kind, $amount, $balanceAfter, mb_substr($note, 0, 160), nx_now(),
    ]);
}

// блокировка счетов в порядке id (без взаимных блокировок); возвращает [id => balance]
function lock_accounts(array $ids): array
{
    $ids = array_values(array_unique(array_map('intval', $ids)));
    sort($ids);
    $ph = implode(',', array_fill(0, count($ids), '?'));
    $rows = q_all('SELECT id, balance FROM accounts WHERE id IN (' . $ph . ') ORDER BY id FOR UPDATE', $ids);
    $out = [];
    foreach ($rows as $r) {
        $out[(int)$r['id']] = (int)$r['balance'];
    }
    return $out;
}

/* ---------------- получатель ---------------- */
function resolve_recipient(string $raw, array $me): array
{
    $p = parse_account($raw);
    if (!$p) {
        return ['ok' => false, 'error' => 'Укажите телефон (+7…), IBAN (KZ…, 20 знаков) или номер карты (16 цифр)'];
    }
    $sql = 'SELECT a.id AS account_id, a.iban, a.card, u.id AS user_id, u.name, u.phone FROM users u JOIN accounts a ON a.user_id = u.id WHERE u.role = \'client\' AND ';
    if ($p['kind'] === 'phone') {
        $row = q_row($sql . 'u.phone = ?', [$p['value']]);
    } elseif ($p['kind'] === 'iban') {
        $row = q_row($sql . 'a.iban = ?', [$p['value']]);
    } else {
        $row = q_row($sql . 'a.card = ?', [$p['value']]);
    }
    if ($row) {
        if ((int)$row['user_id'] === (int)$me['id']) {
            return ['ok' => false, 'error' => 'Это ваш собственный счёт'];
        }
        return [
            'ok' => true, 'internal' => true, 'kind' => $p['kind'], 'value' => $p['value'],
            'account_id' => (int)$row['account_id'], 'user_id' => (int)$row['user_id'],
            'label' => short_name((string)$row['name']) . ' · NEXUS Банк',
            // все реквизиты получателя проверяются по стоп-листу
            'pairs' => [
                ['kind' => 'phone', 'value' => $row['phone']],
                ['kind' => 'iban', 'value' => $row['iban']],
                ['kind' => 'card', 'value' => $row['card']],
            ],
        ];
    }
    return [
        'ok' => true, 'internal' => false, 'kind' => $p['kind'], 'value' => $p['value'], 'account_id' => null, 'user_id' => null,
        'label' => kind_label($p['kind']) . ' ' . fmt_req($p['kind'], $p['value']) . ' · другой банк',
        'pairs' => [['kind' => $p['kind'], 'value' => $p['value']]],
    ];
}

/* ---------------- скоринг перевода ---------------- */
function score_transfer(array $me, array $acc, array $rcp, int $amount, string $purpose, bool $onCall): array
{
    $factors = [];
    $rules = [];
    $strict = false;
    $iocId = null;
    $suspectedOnly = false;

    // 1. стоп-лист (коллективный иммунитет)
    $ioc = ioc_strongest($rcp['pairs']);
    if ($ioc) {
        $iocId = (int)$ioc['id'];
        $labels = ioc_source_labels($iocId);
        $src = $labels ? 'Источники: ' . implode(', ', $labels) : '';
        if ($ioc['status'] === 'corroborated' || $ioc['status'] === 'confirmed') {
            $factors[] = ['w' => 80, 'key' => 'ioc', 't' => 'Получатель в стоп-листе NEXUS: ' . status_label($ioc['status']), 'd' => $src];
            $rules[] = ['decision' => 'hold', 't' => 'Получатель в стоп-листе (' . status_label($ioc['status']) . ') — перевод удерживается независимо от индекса риска'];
            $strict = true;
        } elseif (ioc_is_held($ioc)) {
            $factors[] = ['w' => 80, 'key' => 'ioc', 't' => 'Счёт получателя удержан аналитиком банка (hold 72 ч)', 'd' => 'Решение одного аналитика; подтверждение — две подписи'];
            $rules[] = ['decision' => 'hold', 't' => 'Счёт получателя удержан аналитиком (hold 72 ч)'];
            $strict = true;
        } else {
            $factors[] = ['w' => 40, 'key' => 'ioc_suspected', 't' => 'Получатель на проверке в стоп-листе NEXUS', 'd' => 'Один источник — усиленная проверка; сам по себе реквизит перевод не удерживает. ' . $src];
            $rules[] = ['decision' => 'confirm', 't' => 'Получатель на проверке в стоп-листе — нужно подтверждение'];
            $suspectedOnly = true;
        }
    }

    // 2. контрольные суммы внешних реквизитов
    if (!$rcp['internal'] && !$ioc) {
        if ($rcp['kind'] === 'iban' && !iban_valid($rcp['value'])) {
            $factors[] = ['w' => 20, 'key' => 'checksum', 't' => 'IBAN не проходит проверку контрольной суммы', 'd' => 'Возможна опечатка или несуществующий счёт — сверьте реквизиты'];
        }
        if ($rcp['kind'] === 'card' && !luhn_valid($rcp['value'])) {
            $factors[] = ['w' => 20, 'key' => 'checksum', 't' => 'Номер карты не проходит проверку (алгоритм Луна)', 'd' => 'Возможна опечатка — сверьте номер'];
        }
    }

    // 3. новый получатель
    if ($rcp['internal']) {
        $prev = (int)q_val('SELECT COUNT(*) FROM transfers WHERE user_id = ? AND status = \'done\' AND to_account_id = ?', [$me['id'], $rcp['account_id']]);
    } else {
        $prev = (int)q_val('SELECT COUNT(*) FROM transfers WHERE user_id = ? AND status = \'done\' AND to_kind = ? AND to_value = ?', [$me['id'], $rcp['kind'], $rcp['value']]);
    }
    if ($prev === 0) {
        $factors[] = ['w' => 18, 'key' => 'new_recipient', 't' => 'Новый получатель', 'd' => 'Вы ещё ни разу не переводили на этот счёт'];
    }

    // 4. сумма относительно обычных переводов
    $st = q_row('SELECT COUNT(*) AS n, COALESCE(AVG(amount), 0) AS avg_amount FROM transfers WHERE user_id = ? AND status = \'done\'', [$me['id']]);
    $avg = ($st && (int)$st['n'] > 0) ? (float)$st['avg_amount'] : 30000.0;
    if ($avg < 1) {
        $avg = 30000.0;
    }
    if ($amount > $avg * 4) {
        $ratio = round($amount / $avg, 1);
        $factors[] = ['w' => 22, 'key' => 'amount_ratio', 't' => 'Сумма нетипична для вас', 'd' => 'В ' . str_replace('.', ',', (string)$ratio) . '× больше среднего перевода (' . fmt_money((int)round($avg)) . ')'];
    }
    if ($amount > $acc['balance'] * 0.5) {
        $factors[] = ['w' => 18, 'key' => 'half_balance', 't' => 'Перевод более 50% баланса', 'd' => 'Мошенники стремятся вывести всё сразу'];
    }

    // 5. время, звонок, назначение, серия, недавнее мошенническое сообщение
    if ((int)date('G') < 6) {
        $factors[] = ['w' => 12, 'key' => 'night', 't' => 'Ночное время операции', 'd' => 'Нетипичное время для переводов'];
    }
    if ($onCall) {
        $factors[] = ['w' => 38, 'key' => 'on_call', 't' => 'Во время перевода идёт звонок / вас об этом просят', 'd' => 'Вас могут направлять по телефону — классический признак социальной инженерии'];
        $rules[] = ['decision' => 'confirm', 't' => 'Перевод во время звонка — только после паузы и подтверждения'];
    }
    if ($purpose !== '' && preg_match('/безопасн|резервн|служб|защит|полиц|следоват|инвест|доход|предоплат|кредит|страхов|сохран|деклар|крипт|бирж|проверочн/iu', $purpose)) {
        $factors[] = ['w' => 30, 'key' => 'purpose', 't' => 'Подозрительное назначение платежа', 'd' => '«' . mb_substr($purpose, 0, 40) . '» — банк никогда не просит переводить деньги «на безопасный счёт» или «для проверки»'];
    }
    $recent = (int)q_val('SELECT COUNT(*) FROM transfers WHERE user_id = ? AND status IN (\'done\', \'held\') AND created_at >= ?', [$me['id'], nx_now(-900)]);
    if ($recent >= 2) {
        $factors[] = ['w' => 14, 'key' => 'series', 't' => 'Серия переводов за 15 минут', 'd' => $recent . ' перевода подряд'];
    }
    $scam = (int)q_val('SELECT COUNT(*) FROM message_checks WHERE user_id = ? AND level = \'high\' AND created_at >= ?', [$me['id'], nx_now(-3600)]);
    if ($scam > 0) {
        $factors[] = ['w' => 27, 'key' => 'recent_scam', 't' => 'Недавно вы проверяли мошенническое сообщение', 'd' => 'За последний час — перевод может быть продолжением атаки'];
    }

    // индекс риска и решение
    $score = $factors ? combine_weights(array_column($factors, 'w')) : 4;
    $byScore = function (int $s): string {
        return $s >= 60 ? 'hold' : ($s >= 30 ? 'confirm' : 'allow');
    };
    $decision = $byScore($score);
    // защита от отравления стоп-листа: реквизит «на проверке» сам по себе не удерживает перевод
    if ($suspectedOnly && $decision === 'hold') {
        $rest = [];
        foreach ($factors as $f) {
            if ($f['key'] !== 'ioc_suspected') {
                $rest[] = $f['w'];
            }
        }
        $restScore = $rest ? combine_weights($rest) : 4;
        if ($byScore($restScore) !== 'hold') {
            $decision = 'confirm';
        }
    }
    $rank = ['allow' => 0, 'confirm' => 1, 'hold' => 2];
    foreach ($rules as $r) {
        if ($rank[$r['decision']] > $rank[$decision]) {
            $decision = $r['decision'];
        }
    }
    usort($factors, function ($a, $b) {
        return $b['w'] <=> $a['w'];
    });
    $reasons = [];
    foreach ($factors as $f) {
        $reasons[] = ['t' => $f['t'], 'd' => $f['d'], 'w' => $f['w']];
    }
    foreach ($rules as $r) {
        $reasons[] = ['t' => $r['t'], 'd' => '', 'w' => 0, 'rule' => true];
    }
    return ['score' => min(100, $score), 'decision' => $decision, 'reasons' => $reasons, 'strict' => $strict, 'ioc_id' => $iocId];
}

/* ---------------- проведение переводов ---------------- */
// новый перевод: status 'done' (сразу), 'held' (деньги зарезервированы) или 'pending' (ждёт подтверждения)
function transfer_create(array $t): array
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $now = nx_now();
        $amount = (int)$t['amount'];
        $from = (int)$t['from_account_id'];
        $to = $t['to_account_id'] !== null ? (int)$t['to_account_id'] : null;
        $bal = [];
        if ($t['status'] !== 'pending') {
            $bal = lock_accounts($to ? [$from, $to] : [$from]);
            if (!isset($bal[$from]) || $bal[$from] < $amount) {
                $pdo->rollBack();
                return ['ok' => false, 'error' => 'Недостаточно средств на счёте'];
            }
        }
        q('INSERT INTO transfers (user_id, from_account_id, to_account_id, to_kind, to_value, to_label, amount, purpose, on_call, score, decision, status, reasons, hold_strict, ioc_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
            (int)$t['user_id'], $from, $to, $t['to_kind'], $t['to_value'], mb_substr((string)$t['to_label'], 0, 120), $amount,
            mb_substr((string)$t['purpose'], 0, 140), $t['on_call'] ? 1 : 0, (int)$t['score'], $t['decision'], $t['status'],
            json_encode($t['reasons'], JSON_UNESCAPED_UNICODE), $t['hold_strict'] ? 1 : 0, $t['ioc_id'], $now,
        ]);
        $id = (int)$pdo->lastInsertId();
        if ($t['status'] !== 'pending') {
            money_debit($from, $amount, $bal[$from], $id, $t['status'] === 'held' ? 'hold' : 'out', $t['status'] === 'held' ? 'Удержано для проверки: ' . $t['to_label'] : 'Перевод: ' . $t['to_label']);
            if ($t['status'] === 'done' && $to) {
                money_credit($to, $amount, $bal[$to], $id, 'Входящий перевод');
            }
        }
        $pdo->commit();
        return ['ok' => true, 'id' => $id];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

// списание внутри открытой транзакции; $balance — заблокированный текущий баланс
function money_debit(int $accId, int $amount, int $balance, int $transferId, string $kind, string $note): void
{
    $st = q('UPDATE accounts SET balance = balance - ? WHERE id = ? AND balance >= ?', [$amount, $accId, $amount]);
    if ($st->rowCount() !== 1) {
        throw new RuntimeException('Недостаточно средств');
    }
    ledger_add($accId, $transferId, $kind, -$amount, $balance - $amount, $note);
}

function money_credit(int $accId, int $amount, int $balance, int $transferId, string $note, string $kind = 'in'): void
{
    q('UPDATE accounts SET balance = balance + ? WHERE id = ?', [$amount, $accId]);
    ledger_add($accId, $transferId, $kind, $amount, $balance + $amount, $note);
}

// подтверждение перевода, ожидавшего шага «Подтверждаю»: проводится или удерживается по новому скорингу
function transfer_finalize_pending(int $id, int $userId, array $sc): array
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $t = q_row('SELECT * FROM transfers WHERE id = ? AND user_id = ? FOR UPDATE', [$id, $userId]);
        if (!$t || $t['status'] !== 'pending') {
            $pdo->rollBack();
            return ['ok' => false, 'error' => 'Перевод уже обработан или не найден'];
        }
        if (strtotime((string)$t['created_at']) < time() - NXB_PENDING_TTL) {
            q('UPDATE transfers SET status = \'cancelled\' WHERE id = ?', [$id]);
            $pdo->commit();
            return ['ok' => false, 'error' => 'Время на подтверждение истекло — создайте перевод заново'];
        }
        $amount = (int)$t['amount'];
        $from = (int)$t['from_account_id'];
        $to = $t['to_account_id'] !== null ? (int)$t['to_account_id'] : null;
        $bal = lock_accounts($to ? [$from, $to] : [$from]);
        if (!isset($bal[$from]) || $bal[$from] < $amount) {
            q('UPDATE transfers SET status = \'cancelled\' WHERE id = ?', [$id]);
            $pdo->commit();
            return ['ok' => false, 'error' => 'Недостаточно средств на счёте'];
        }
        $status = $sc['decision'] === 'hold' ? 'held' : 'done';
        q('UPDATE transfers SET status = ?, score = ?, decision = ?, reasons = ?, hold_strict = ?, ioc_id = ? WHERE id = ?', [
            $status, (int)$sc['score'], $sc['decision'], json_encode($sc['reasons'], JSON_UNESCAPED_UNICODE), $sc['strict'] ? 1 : 0, $sc['ioc_id'], $id,
        ]);
        money_debit($from, $amount, $bal[$from], $id, $status === 'held' ? 'hold' : 'out', ($status === 'held' ? 'Удержано для проверки: ' : 'Перевод: ') . $t['to_label']);
        if ($status === 'done' && $to) {
            money_credit($to, $amount, $bal[$to], $id, 'Входящий перевод');
        }
        $pdo->commit();
        return ['ok' => true, 'status' => $status];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

/* Решение по удержанному переводу.
   $action: 'release' (провести получателю) | 'reject' (вернуть деньги, статус rejected) | 'stop' (вернуть, статус stopped — остановил близкий).
   $meta: decided_by, note, guardian, guardian_decision, refund_note ([bcc]). */
function transfer_decide_held(int $id, string $action, array $meta): array
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $t = q_row('SELECT * FROM transfers WHERE id = ? FOR UPDATE', [$id]);
        if (!$t || $t['status'] !== 'held') {
            $pdo->rollBack();
            return ['ok' => false, 'error' => 'Перевод уже обработан или не найден'];
        }
        $amount = (int)$t['amount'];
        $from = (int)$t['from_account_id'];
        $to = $t['to_account_id'] !== null ? (int)$t['to_account_id'] : null;
        if ($action === 'release') {
            if ($to) {
                $bal = lock_accounts([$to]);
                money_credit($to, $amount, $bal[$to], $id, 'Входящий перевод');
            }
            $newStatus = 'done';
        } else {
            $bal = lock_accounts([$from]);
            // [bcc] refund_note — подпись возврата (например, «перевод отменён клиентом»)
            $refundNote = isset($meta['refund_note']) ? (string)$meta['refund_note'] : ($action === 'stop' ? 'Возврат: перевод остановил близкий' : 'Возврат: перевод отклонён банком');
            money_credit($from, $amount, $bal[$from], $id, $refundNote, 'refund');
            $newStatus = $action === 'stop' ? 'stopped' : 'rejected';
        }
        $now = nx_now();
        q('UPDATE transfers SET status = ?, decided_by = COALESCE(?, decided_by), decided_at = ?, decision_note = COALESCE(?, decision_note),
             guardian_user_id = COALESCE(?, guardian_user_id), guardian_decision = COALESCE(?, guardian_decision), guardian_at = COALESCE(?, guardian_at)
           WHERE id = ?', [
            $newStatus,
            $meta['decided_by'] ?? null,
            $now,
            isset($meta['note']) ? mb_substr((string)$meta['note'], 0, 255) : null,
            $meta['guardian'] ?? null,
            $meta['guardian_decision'] ?? null,
            isset($meta['guardian']) ? $now : null,
            $id,
        ]);
        $pdo->commit();
        return ['ok' => true, 'status' => $newStatus, 'transfer' => $t];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

/* ---------------- кредитный замок ---------------- */
// включается сразу; выключение вступает в силу через 24 ч (credit_unlock_at)
function credit_state(array $u): array
{
    $locked = (int)$u['credit_lock'] === 1;
    $unlockAt = $u['credit_unlock_at'] ?? null;
    if ($locked && $unlockAt && strtotime((string)$unlockAt) <= time()) {
        q('UPDATE users SET credit_lock = 0, credit_unlock_at = NULL WHERE id = ?', [$u['id']]);
        $locked = false;
        $unlockAt = null;
    }
    $left = ($locked && $unlockAt) ? max(0, strtotime((string)$unlockAt) - time()) : 0;
    return ['locked' => $locked, 'unlock_at' => $locked ? $unlockAt : null, 'seconds_left' => $left];
}

/* ---------------- представление ---------------- */
function transfer_public(array $t, int $viewerId): array
{
    $reasons = json_decode((string)($t['reasons'] ?? ''), true);
    return [
        'id' => (int)$t['id'],
        'amount' => (int)$t['amount'],
        'to_label' => $t['to_label'],
        'purpose' => $t['purpose'],
        'status' => $t['status'],
        'decision' => $t['decision'],
        'score' => (int)$t['score'],
        'reasons' => is_array($reasons) ? $reasons : [],
        'hold_strict' => (int)$t['hold_strict'] === 1,
        'guardian_decision' => $t['guardian_decision'],
        'decision_note' => $t['decision_note'],
        'created_at' => $t['created_at'],
        'decided_at' => $t['decided_at'],
        'mine' => (int)$t['user_id'] === $viewerId,
    ];
}
