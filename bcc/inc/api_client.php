<?php
/* NEXUS Банк · демо — действия API для клиента и общие (вход, регистрация, выход).
   Каждая функция act_* получает разобранное JSON-тело и завершает запрос через ok() / fail(). */

if (!defined('NXB')) {
    http_response_code(403);
    exit;
}

function user_public(?array $u): ?array
{
    if (!$u) {
        return null;
    }
    return ['id' => (int)$u['id'], 'name' => $u['name'], 'phone' => $u['phone'], 'phone_fmt' => fmt_phone((string)$u['phone']), 'role' => $u['role']];
}

/* ---------------- сессия, вход, регистрация ---------------- */
function act_me(array $in): void
{
    ok(['user' => user_public(current_user()), 'csrf' => csrf_token()]);
}

function act_register(array $in): void
{
    $ip = client_ip();
    if (rate_count('register', $ip, 3600) >= 10) {
        fail('Слишком много регистраций с этого адреса. Попробуйте через час', 429);
    }
    $name = in_str($in, 'name', 80);
    $phone = norm_phone(in_str($in, 'phone', 32));
    $pass = is_string($in['password'] ?? null) ? (string)$in['password'] : '';
    if (mb_strlen($name) < 2 || !preg_match('/^[\p{L}\p{M}\s.\'\-]+$/u', $name)) {
        fail('Укажите имя (буквы, от 2 символов)');
    }
    if ($phone === '') {
        fail('Укажите телефон в формате +7 7XX XXX XX XX');
    }
    if (strlen($pass) < 8 || strlen($pass) > 200) {
        fail('Пароль — от 8 символов');
    }
    if (q_val('SELECT id FROM users WHERE phone = ?', [$phone]) !== null) {
        fail('Этот номер уже зарегистрирован — войдите');
    }
    rate_hit('register', $ip, true);
    try {
        $uid = create_user($name, $phone, $pass, 'client');
    } catch (PDOException $e) {
        if ((string)$e->getCode() === '23000') {
            fail('Этот номер уже зарегистрирован — войдите');
        }
        throw $e;
    }
    $u = q_row('SELECT id, phone, name, role FROM users WHERE id = ?', [$uid]);
    q('UPDATE users SET last_login_at = ? WHERE id = ?', [nx_now(), $uid]);
    session_login($u);
    ok(['user' => user_public($u), 'csrf' => csrf_token()]);
}

// общий вход: $role — какая роль ожидается на этой странице
function login_common(array $in, string $role): void
{
    $ip = client_ip();
    $phone = norm_phone(in_str($in, 'phone', 32));
    $pass = is_string($in['password'] ?? null) ? (string)$in['password'] : '';
    $key = $phone . '|' . $ip;
    if (rate_count('login', $key, 900, 0) >= 5 || rate_count('login_ip', $ip, 900, 0) >= 30) {
        fail('Слишком много неудачных попыток. Подождите 15 минут', 429);
    }
    $u = $phone !== '' ? q_row('SELECT id, phone, name, role, pass_hash FROM users WHERE phone = ?', [$phone]) : null;
    if ($u) {
        $good = password_verify($pass, (string)$u['pass_hash']);
    } else {
        // выравниваем время ответа, чтобы не выдавать, есть ли такой номер
        password_hash('nexus-dummy', PASSWORD_DEFAULT);
        $good = false;
    }
    if (!$good || !$u || $u['role'] !== $role) {
        rate_hit('login', $key, false);
        rate_hit('login_ip', $ip, false);
        if ($good && $u && $u['role'] === 'analyst') {
            fail('Это учётная запись аналитика — войдите через страницу аналитика', 403);
        }
        fail('Неверный телефон или пароль', 401);
    }
    rate_hit('login', $key, true);
    if (password_needs_rehash((string)$u['pass_hash'], PASSWORD_DEFAULT)) {
        q('UPDATE users SET pass_hash = ? WHERE id = ?', [password_hash($pass, PASSWORD_DEFAULT), $u['id']]);
    }
    q('UPDATE users SET last_login_at = ? WHERE id = ?', [nx_now(), $u['id']]);
    unset($u['pass_hash']);
    session_login($u);
    if ($role === 'analyst') {
        audit((int)$u['id'], 'login', 'user', (int)$u['id'], 'Вход в панель аналитика');
    }
    ok(['user' => user_public($u), 'csrf' => csrf_token()]);
}

function act_login(array $in): void
{
    login_common($in, 'client');
}

function act_logout(array $in): void
{
    $u = current_user();
    if ($u && $u['role'] === 'analyst') {
        audit((int)$u['id'], 'logout', 'user', (int)$u['id'], '');
    }
    session_logout();
    ok(['csrf' => csrf_token()]);
}

/* ---------------- кабинет клиента: всё состояние одним запросом ---------------- */
function act_state(array $in): void
{
    $u = require_role('client');
    $acc = account_of($u['id']);
    if (!$acc) {
        fail('Счёт не найден', 500);
    }
    // просроченные шаги подтверждения
    q('UPDATE transfers SET status = \'cancelled\' WHERE user_id = ? AND status = \'pending\' AND created_at < ?', [$u['id'], nx_now(-NXB_PENDING_TTL)]);

    $ledger = [];
    $rows = q_all('SELECT l.id, l.kind, l.amount, l.balance_after, l.note, l.created_at, l.transfer_id, t.status AS t_status, t.to_label, t.purpose, t.score AS t_score, su.name AS sender_name
                   FROM ledger l
                   LEFT JOIN transfers t ON t.id = l.transfer_id
                   LEFT JOIN users su ON su.id = t.user_id
                   WHERE l.account_id = ? ORDER BY l.id DESC LIMIT 200', [$acc['id']]);
    foreach ($rows as $r) {
        $title = $r['note'];
        if ($r['kind'] === 'in' && $r['sender_name']) {
            $title = 'От: ' . short_name((string)$r['sender_name']);
        } elseif (($r['kind'] === 'out' || $r['kind'] === 'hold') && $r['to_label']) {
            $title = $r['to_label'];
        }
        $ledger[] = [
            'id' => (int)$r['id'], 'kind' => $r['kind'], 'amount' => (int)$r['amount'], 'balance_after' => (int)$r['balance_after'],
            'title' => $title, 'note' => $r['note'], 'purpose' => $r['purpose'] ?? '', 'transfer_status' => $r['t_status'], 'created_at' => $r['created_at'],
            // [bcc] для единого интерфейса: id перевода и его индекс риска
            'transfer_id' => $r['transfer_id'] !== null ? (int)$r['transfer_id'] : null, 'score' => $r['t_score'] !== null ? (int)$r['t_score'] : null,
        ];
    }

    $transfers = [];
    foreach (q_all('SELECT * FROM transfers WHERE user_id = ? AND (status IN (\'pending\', \'held\') OR decision = \'hold\') ORDER BY id DESC LIMIT 10', [$u['id']]) as $t) {
        $transfers[] = transfer_public($t, $u['id']);
    }

    $contacts = [];
    foreach (q_all('SELECT tc.id, u.name, u.phone FROM trusted_contacts tc JOIN users u ON u.id = tc.contact_user_id WHERE tc.user_id = ? ORDER BY tc.id', [$u['id']]) as $c) {
        $contacts[] = ['id' => (int)$c['id'], 'name' => $c['name'], 'phone' => mask_phone((string)$c['phone'])];
    }
    $trustedBy = [];
    foreach (q_all('SELECT tc.id, u.name FROM trusted_contacts tc JOIN users u ON u.id = tc.user_id WHERE tc.contact_user_id = ? ORDER BY tc.id', [$u['id']]) as $c) {
        $trustedBy[] = ['id' => (int)$c['id'], 'name' => short_name((string)$c['name'])];
    }

    // запросы близких: только имя, округлённая сумма и время — без получателя и баланса
    $requests = [];
    $rows = q_all('SELECT t.id, t.amount, t.created_at, t.hold_strict, u.name
                   FROM transfers t
                   JOIN trusted_contacts tc ON tc.user_id = t.user_id AND tc.contact_user_id = ?
                   JOIN users u ON u.id = t.user_id
                   WHERE t.status = \'held\' AND t.guardian_decision IS NULL
                   ORDER BY t.id DESC LIMIT 10', [$u['id']]);
    foreach ($rows as $r) {
        $requests[] = [
            'id' => (int)$r['id'], 'who' => short_name((string)$r['name']), 'amount_label' => round_amount_label((int)$r['amount']),
            'created_at' => $r['created_at'], 'bank_only' => (int)$r['hold_strict'] === 1,
        ];
    }

    // [bcc] последние получатели (для списка «Кому» в переводе): реквизит виден только отправителю
    $recipients = [];
    foreach (q_all('SELECT to_kind, to_value, MAX(to_label) AS to_label, MAX(created_at) AS last_at, COUNT(*) AS n FROM transfers
                    WHERE user_id = ? AND status = \'done\' GROUP BY to_kind, to_value ORDER BY last_at DESC LIMIT 6', [$u['id']]) as $r) {
        $recipients[] = ['kind' => $r['to_kind'], 'value' => $r['to_value'], 'display' => fmt_req((string)$r['to_kind'], (string)$r['to_value']),
            'label' => $r['to_label'], 'count' => (int)$r['n'], 'last_at' => $r['last_at']];
    }

    $credit = credit_state($u);
    $apps = q_all('SELECT id, amount, status, reason, created_at FROM credit_apps WHERE user_id = ? ORDER BY id DESC LIMIT 5', [$u['id']]);
    $checks = q_all('SELECT id, channel, score, level, category, reported, created_at FROM message_checks WHERE user_id = ? ORDER BY id DESC LIMIT 5', [$u['id']]);

    ok([
        'user' => user_public($u),
        'account' => [
            'balance' => $acc['balance'], 'iban' => $acc['iban'], 'iban_fmt' => fmt_iban($acc['iban']),
            'card' => $acc['card'], 'card_fmt' => fmt_card($acc['card']), 'card_masked' => mask_card($acc['card']),
        ],
        'ledger' => $ledger,
        'transfers' => $transfers,
        'contacts' => $contacts,
        'trusted_by' => $trustedBy,
        'guardian_requests' => $requests,
        'credit' => $credit + ['apps' => $apps],
        'checks' => $checks,
        'recipients' => $recipients,
        'server_time' => nx_now(),
    ]);
}

/* ---------------- переводы ---------------- */
function transfer_message(string $status): string
{
    if ($status === 'done') {
        return 'Перевод выполнен';
    }
    if ($status === 'held') {
        return 'Перевод удержан для проверки банком. Деньги зарезервированы и не ушли получателю';
    }
    return 'Нужно ваше подтверждение';
}

/* [bcc] Решение собственных правил клиента (Финансовая конституция, «Заблокировать всё», доверенное лицо)
   из кабинета: может только УЖЕСТОЧИТЬ серверное решение (allow → confirm → hold), но никогда не ослабить. */
function apply_client_decision(array $sc, array $in): array
{
    $cd = in_str($in, 'client_decision', 10);
    $map = ['allow' => 'allow', 'confirm' => 'confirm', 'block' => 'hold', 'hold' => 'hold'];
    if (!isset($map[$cd])) {
        return $sc;
    }
    $want = $map[$cd];
    $rank = ['allow' => 0, 'confirm' => 1, 'hold' => 2];
    if ($rank[$want] <= $rank[$sc['decision']]) {
        return $sc;
    }
    $list = is_array($in['client_reasons'] ?? null) ? array_slice($in['client_reasons'], 0, 6) : [];
    $added = 0;
    foreach ($list as $r) {
        if (!is_string($r)) {
            continue;
        }
        $t = trim((string)preg_replace('/[\x00-\x1F\x7F]/u', '', $r));
        if ($t === '') {
            continue;
        }
        $sc['reasons'][] = ['t' => 'Правило клиента: ' . mb_substr($t, 0, 160), 'd' => 'Сработало в кабинете клиента', 'w' => 0, 'rule' => true, 'client' => true];
        $added++;
    }
    if (!$added) {
        $sc['reasons'][] = ['t' => 'Правило клиента: ' . ($want === 'hold' ? 'удержать перевод для проверки' : 'нужно подтверждение'), 'd' => 'Сработало в кабинете клиента', 'w' => 0, 'rule' => true, 'client' => true];
    }
    $sc['decision'] = $want;
    return $sc;
}

function act_transfer(array $in): void
{
    $u = require_role('client');
    if (rate_count('transfer', (string)$u['id'], 600) >= 30) {
        fail('Слишком много переводов подряд. Подождите несколько минут', 429);
    }
    $acc = account_of($u['id']);
    $amount = in_int($in, 'amount');
    $purpose = in_str($in, 'purpose', 140);
    $onCall = in_bool($in, 'on_call');
    if ($amount < 1 || $amount > NXB_MAX_TRANSFER) {
        fail('Укажите сумму от 1 до 100 000 000 ₸');
    }
    $rcp = resolve_recipient(in_str($in, 'to', 64), $u);
    if (!$rcp['ok']) {
        fail($rcp['error']);
    }
    if ($amount > $acc['balance']) {
        fail('Недостаточно средств: на счёте ' . fmt_money($acc['balance']));
    }
    rate_hit('transfer', (string)$u['id'], true);
    $sc = score_transfer($u, $acc, $rcp, $amount, $purpose, $onCall);
    $sc = apply_client_decision($sc, $in);
    $status = $sc['decision'] === 'allow' ? 'done' : ($sc['decision'] === 'hold' ? 'held' : 'pending');
    $r = transfer_create([
        'user_id' => $u['id'], 'from_account_id' => $acc['id'], 'to_account_id' => $rcp['account_id'],
        'to_kind' => $rcp['kind'], 'to_value' => $rcp['value'], 'to_label' => $rcp['label'],
        'amount' => $amount, 'purpose' => $purpose, 'on_call' => $onCall,
        'score' => $sc['score'], 'decision' => $sc['decision'], 'status' => $status,
        'reasons' => $sc['reasons'], 'hold_strict' => $sc['strict'], 'ioc_id' => $sc['ioc_id'],
    ]);
    if (!$r['ok']) {
        fail($r['error']);
    }
    $notified = $status === 'held' ? (int)q_val('SELECT COUNT(*) FROM trusted_contacts WHERE user_id = ?', [$u['id']]) : 0;
    ok([
        'id' => $r['id'], 'status' => $status, 'decision' => $sc['decision'], 'score' => $sc['score'], 'reasons' => $sc['reasons'],
        'amount' => $amount, 'to_label' => $rcp['label'], 'hold_strict' => $sc['strict'],
        'contacts_notified' => $notified, 'message' => transfer_message($status),
    ]);
}

function act_transfer_confirm(array $in): void
{
    $u = require_role('client');
    $id = in_int($in, 'id');
    $t = q_row('SELECT * FROM transfers WHERE id = ? AND user_id = ?', [$id, $u['id']]);
    if (!$t || $t['status'] !== 'pending') {
        fail('Перевод уже обработан или не найден');
    }
    $acc = account_of($u['id']);
    $rcp = resolve_recipient((string)$t['to_value'], $u);
    if (!$rcp['ok']) {
        fail($rcp['error']);
    }
    $sc = score_transfer($u, $acc, $rcp, (int)$t['amount'], (string)$t['purpose'], (int)$t['on_call'] === 1);
    // [bcc] ответ на контрольный вопрос «Кто попросил перевести?»: «сотрудник банка / полиции» или «человек из интернета» → удержание
    $answer = in_str($in, 'answer', 10);
    if ($answer === 'bank' || $answer === 'online') {
        array_unshift($sc['reasons'], ['t' => 'Клиент сообщил: перевод по просьбе ' . ($answer === 'bank' ? '«сотрудника банка / полиции»' : 'человека из интернета'), 'd' => 'Ответ на контрольный вопрос', 'w' => 45]);
        $sc['score'] = min(100, combine_weights([(int)$sc['score'], 45]));
        $sc['decision'] = 'hold';
    }
    $sc = apply_client_decision($sc, $in);
    $r = transfer_finalize_pending($id, $u['id'], $sc);
    if (!$r['ok']) {
        fail($r['error']);
    }
    $notified = $r['status'] === 'held' ? (int)q_val('SELECT COUNT(*) FROM trusted_contacts WHERE user_id = ?', [$u['id']]) : 0;
    ok([
        'id' => $id, 'status' => $r['status'], 'decision' => $sc['decision'], 'score' => $sc['score'], 'reasons' => $sc['reasons'],
        'amount' => (int)$t['amount'], 'to_label' => $t['to_label'], 'hold_strict' => $sc['strict'],
        'contacts_notified' => $notified, 'message' => transfer_message($r['status']),
    ]);
}

function act_transfer_cancel(array $in): void
{
    $u = require_role('client');
    $id = in_int($in, 'id');
    // [bcc] удержанный перевод клиент тоже может отменить сам: деньги возвращаются на счёт
    $t = q_row('SELECT id, status FROM transfers WHERE id = ? AND user_id = ?', [$id, $u['id']]);
    if ($t && $t['status'] === 'held') {
        $r = transfer_decide_held($id, 'stop', ['note' => 'Отменил клиент', 'refund_note' => 'Возврат: перевод отменён клиентом']);
        if (!$r['ok']) {
            fail($r['error']);
        }
        ok(['message' => 'Перевод отменён, удержанные деньги вернулись на счёт', 'status' => 'stopped']);
    }
    q('UPDATE transfers SET status = \'cancelled\' WHERE id = ? AND user_id = ? AND status = \'pending\'', [$id, $u['id']]);
    ok(['message' => 'Перевод отменён, деньги не списывались', 'status' => 'cancelled']);
}

/* ---------------- проверка сообщения и жалоба ---------------- */
function act_check_message(array $in): void
{
    $u = require_role('client');
    $text = in_str($in, 'text', 5000);
    $channel = in_str($in, 'channel', 20);
    if (!array_key_exists($channel, NXB_CHANNELS)) {
        $channel = 'other';
    }
    if (mb_strlen($text) < 3) {
        fail('Вставьте текст сообщения');
    }
    if (rate_count('check', (string)$u['id'], 3600) >= 60) {
        fail('Слишком много проверок за час. Попробуйте позже', 429);
    }
    rate_hit('check', (string)$u['id'], true);
    $res = scan_text($text, 'ioc_hits_for');
    $reqStore = [];
    foreach ($res['requisites'] as $r) {
        $reqStore[] = ['kind' => $r['kind'], 'value' => $r['value']];
    }
    q('INSERT INTO message_checks (user_id, channel, excerpt, score, level, category, reasons, requisites, reported, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)', [
        $u['id'], $channel, mb_substr($text, 0, 1000), $res['score'], $res['level'], mb_substr($res['category'], 0, 80),
        json_encode(array_column($res['reasons'], 'why'), JSON_UNESCAPED_UNICODE), json_encode($reqStore, JSON_UNESCAPED_UNICODE), nx_now(),
    ]);
    $res['check_id'] = (int)db()->lastInsertId();
    $res['channel'] = $channel;
    $res['channel_label'] = channel_label($channel);
    ok($res);
}

function act_report_message(array $in): void
{
    $u = require_role('client');
    $id = in_int($in, 'check_id');
    $c = q_row('SELECT * FROM message_checks WHERE id = ? AND user_id = ?', [$id, $u['id']]);
    if (!$c) {
        fail('Проверка не найдена — проверьте сообщение ещё раз');
    }
    if (rate_count('report', (string)$u['id'], 3600) >= 20) {
        fail('Слишком много жалоб за час. Попробуйте позже', 429);
    }
    rate_hit('report', (string)$u['id'], true);
    $reqs = json_decode((string)$c['requisites'], true);
    $reqs = is_array($reqs) ? $reqs : [];
    $label = 'Жалоба клиента · ' . channel_label((string)$c['channel']);
    $items = [];
    foreach (array_slice($reqs, 0, 10) as $r) {
        if (!is_array($r) || !isset($r['kind'], $r['value']) || !array_key_exists((string)$r['kind'], NXB_KIND_LABEL)) {
            continue;
        }
        $res = ioc_add_source((string)$r['kind'], (string)$r['value'], $label, $u['id'], $id);
        $ioc = $res['ioc'];
        if ($res['created']) {
            $msg = 'Добавлен в стоп-лист: на проверке (один источник). Переводы на него пройдут только с подтверждением';
        } elseif ($res['dependent']) {
            $msg = 'Вы уже сообщали об этом реквизите — один клиент считается одним источником';
        } elseif ($res['promoted']) {
            $msg = 'Второй независимый источник — подтверждён корреляцией. Переводы на него теперь удерживаются';
        } else {
            $msg = 'Источник добавлен. Статус: ' . status_label((string)$ioc['status']);
        }
        $items[] = [
            'kind_label' => kind_label((string)$r['kind']), 'display' => fmt_req((string)$r['kind'], (string)$r['value']),
            'status' => $ioc['status'], 'status_label' => status_label((string)$ioc['status']), 'message' => $msg,
        ];
    }
    q('UPDATE message_checks SET reported = 1, reported_at = COALESCE(reported_at, ?) WHERE id = ?', [nx_now(), $id]);
    ok([
        'items' => $items,
        'message' => $items ? 'Спасибо! Реквизиты переданы в общий стоп-лист банка' : 'Спасибо! Реквизитов в тексте нет — сообщение передано аналитикам как инцидент',
    ]);
}

/* ---------------- близкие ---------------- */
function act_contact_add(array $in): void
{
    $u = require_role('client');
    $phone = norm_phone(in_str($in, 'phone', 32));
    if ($phone === '') {
        fail('Укажите телефон в формате +7 7XX XXX XX XX');
    }
    if ($phone === $u['phone']) {
        fail('Нельзя добавить себя');
    }
    $c = q_row('SELECT id, name FROM users WHERE phone = ? AND role = \'client\'', [$phone]);
    if (!$c) {
        fail('Такой клиент не найден. Близкий должен быть зарегистрирован в NEXUS Банке (демо)');
    }
    if ((int)q_val('SELECT COUNT(*) FROM trusted_contacts WHERE user_id = ?', [$u['id']]) >= 5) {
        fail('Не больше 5 близких');
    }
    if (q_val('SELECT id FROM trusted_contacts WHERE user_id = ? AND contact_user_id = ?', [$u['id'], $c['id']]) !== null) {
        fail('Этот человек уже в списке близких');
    }
    q('INSERT INTO trusted_contacts (user_id, contact_user_id, created_at) VALUES (?, ?, ?)', [$u['id'], $c['id'], nx_now()]);
    ok(['message' => short_name((string)$c['name']) . ' добавлен(а) в близкие. При удержанном переводе он(а) получит запрос']);
}

function act_contact_remove(array $in): void
{
    $u = require_role('client');
    q('DELETE FROM trusted_contacts WHERE id = ? AND user_id = ?', [in_int($in, 'id'), $u['id']]);
    ok(['message' => 'Удалено из близких']);
}

function act_guardian_decide(array $in): void
{
    $u = require_role('client');
    $id = in_int($in, 'transfer_id');
    $decision = in_str($in, 'decision', 10);
    if ($decision !== 'approve' && $decision !== 'stop') {
        fail('Неизвестное решение');
    }
    $t = q_row('SELECT t.id, t.status, t.hold_strict, t.guardian_decision, u.name FROM transfers t
                JOIN trusted_contacts tc ON tc.user_id = t.user_id AND tc.contact_user_id = ?
                JOIN users u ON u.id = t.user_id
                WHERE t.id = ?', [$u['id'], $id]);
    if (!$t) {
        fail('Запрос не найден');
    }
    if ($t['status'] !== 'held' || $t['guardian_decision'] !== null) {
        fail('По этому переводу решение уже принято');
    }
    $who = short_name((string)$u['name']);
    if ($decision === 'stop') {
        $r = transfer_decide_held($id, 'stop', ['guardian' => $u['id'], 'guardian_decision' => 'stop', 'note' => 'Остановил близкий: ' . $who]);
        if (!$r['ok']) {
            fail($r['error']);
        }
        ok(['message' => 'Перевод остановлен, деньги вернулись на счёт ' . short_name((string)$t['name'])]);
    }
    if ((int)$t['hold_strict'] === 1) {
        q('UPDATE transfers SET guardian_user_id = ?, guardian_decision = \'approve\', guardian_at = ? WHERE id = ? AND status = \'held\' AND guardian_decision IS NULL', [$u['id'], nx_now(), $id]);
        ok(['message' => 'Спасибо. Ваше согласие передано банку, но перевод остаётся на проверке: получатель в стоп-листе мошеннических реквизитов']);
    }
    $r = transfer_decide_held($id, 'release', ['guardian' => $u['id'], 'guardian_decision' => 'approve', 'note' => 'Разрешил близкий: ' . $who]);
    if (!$r['ok']) {
        fail($r['error']);
    }
    ok(['message' => 'Перевод разрешён и проведён']);
}

/* ---------------- кредитный замок ---------------- */
function act_credit_lock(array $in): void
{
    $u = require_role('client');
    $on = in_bool($in, 'on');
    $st = credit_state($u);
    if ($on) {
        q('UPDATE users SET credit_lock = 1, credit_unlock_at = NULL WHERE id = ?', [$u['id']]);
        $msg = 'Кредитный замок включён: заявки на кредит будут отклоняться';
    } elseif (!$st['locked']) {
        $msg = 'Кредитный замок уже выключен';
    } elseif ($st['unlock_at']) {
        $msg = 'Снятие замка уже запланировано';
    } else {
        q('UPDATE users SET credit_unlock_at = ? WHERE id = ?', [nx_now(NXB_CREDIT_UNLOCK_DELAY), $u['id']]);
        $msg = 'Замок снимется через 24 часа. Если это не вы — включите его снова, и снятие отменится';
    }
    $fresh = q_row('SELECT id, credit_lock, credit_unlock_at FROM users WHERE id = ?', [$u['id']]);
    ok(['credit' => credit_state($fresh), 'message' => $msg]);
}

function act_credit_apply(array $in): void
{
    $u = require_role('client');
    $amount = in_int($in, 'amount');
    if ($amount < 10000 || $amount > 50000000) {
        fail('Сумма кредита — от 10 000 до 50 000 000 ₸');
    }
    if (rate_count('credit', (string)$u['id'], 3600) >= 20) {
        fail('Слишком много заявок за час', 429);
    }
    rate_hit('credit', (string)$u['id'], true);
    $st = credit_state($u);
    if ($st['locked']) {
        $status = 'rejected';
        $reason = 'Кредитный замок включён — заявка отклонена автоматически. Если это не вы — вас пытаются обмануть';
    } else {
        $status = 'approved';
        $reason = 'Предварительно одобрено (демо: деньги не начисляются)';
    }
    q('INSERT INTO credit_apps (user_id, amount, status, reason, created_at) VALUES (?, ?, ?, ?, ?)', [$u['id'], $amount, $status, $reason, nx_now()]);
    ok(['status' => $status, 'message' => $reason]);
}

/* ================= [bcc] единый интерфейс с основным сайтом ================= */

// Общий стоп-лист для кабинета клиента (зеркалируется в NX.iocs): только действующие записи, без данных о заявителях
function act_stoplist(array $in): void
{
    $u = current_user();
    if (!$u) {
        fail('Войдите в кабинет', 401, ['code' => 'auth']);
    }
    $rows = q_all('SELECT id, kind, value, status, hold_until, first_seen, last_seen, updated_at FROM iocs WHERE status <> \'revoked\' ORDER BY updated_at DESC LIMIT 300');
    $ids = array_map(function ($r) {
        return (int)$r['id'];
    }, $rows);
    $src = [];
    if ($ids) {
        $ph = implode(',', array_fill(0, count($ids), '?'));
        foreach (q_all('SELECT ioc_id, label, reporter_user_id FROM ioc_sources WHERE ioc_id IN (' . $ph . ') ORDER BY id', $ids) as $s) {
            $k = (int)$s['ioc_id'];
            $src[$k]['labels'][(string)$s['label']] = true;
            $src[$k]['rep'][$s['reporter_user_id'] !== null ? 'u' . $s['reporter_user_id'] : 'l' . $s['label']] = true;
            if ($s['reporter_user_id'] !== null && (int)$s['reporter_user_id'] === (int)$u['id']) {
                $src[$k]['mine'] = true;
            }
        }
    }
    $out = [];
    foreach ($rows as $r) {
        $id = (int)$r['id'];
        $out[] = [
            'id' => $id, 'kind' => $r['kind'], 'value' => $r['value'], 'display' => fmt_req((string)$r['kind'], (string)$r['value']),
            'status' => $r['status'], 'status_label' => status_label((string)$r['status']),
            'held' => ioc_is_held($r), 'hold_until' => $r['hold_until'],
            'sources' => array_map('strval', array_keys($src[$id]['labels'] ?? [])), 'independent' => count($src[$id]['rep'] ?? []), 'mine' => !empty($src[$id]['mine']),
            'first_seen' => $r['first_seen'], 'last_seen' => $r['last_seen'], 'updated_at' => $r['updated_at'],
        ];
    }
    ok(['items' => $out, 'server_time' => nx_now()]);
}

const NXB_USER_STATE_MAX = 204800; // 200 КБ

// Состояние модулей кабинета без своего API (правила, «Карты для магазинов», «Безопасная сделка» …) — следует за аккаунтом
function act_user_state(array $in): void
{
    $u = require_role('client');
    $r = q_row('SELECT data, updated_at FROM user_state WHERE user_id = ?', [$u['id']]);
    $data = null;
    if ($r) {
        $j = json_decode((string)$r['data'], true);
        $data = is_array($j) ? $j : null;
    }
    ok(['data' => $data, 'updated_at' => $r ? $r['updated_at'] : null]);
}

function act_user_state_save(array $in): void
{
    $u = require_role('client');
    if (rate_count('ustate', (string)$u['id'], 600) >= 120) {
        fail('Слишком частое сохранение — попробуйте через минуту', 429);
    }
    rate_hit('ustate', (string)$u['id'], true);
    // удаление — только явным флагом (обрезанное слишком большое тело не должно стирать состояние)
    if (($in['delete'] ?? false) === true) {
        q('DELETE FROM user_state WHERE user_id = ?', [$u['id']]);
        ok(['saved' => false, 'deleted' => true]);
    }
    if (!is_array($in['data'] ?? null)) {
        fail('Некорректные данные');
    }
    $json = json_encode($in['data'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($json === false || strlen($json) > NXB_USER_STATE_MAX) {
        fail('Состояние кабинета больше 200 КБ — не сохранено', 413);
    }
    $now = nx_now();
    q('INSERT INTO user_state (user_id, data, bytes, updated_at) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE data = VALUES(data), bytes = VALUES(bytes), updated_at = VALUES(updated_at)', [$u['id'], $json, strlen($json), $now]);
    ok(['saved' => true, 'bytes' => strlen($json), 'updated_at' => $now]);
}

// Обращение из модуля кабинета (NX.inbox.push основного сайта) → таблица client_incidents → панель аналитика
function act_incident_push(array $in): void
{
    $u = require_role('client');
    if (rate_count('incident', (string)$u['id'], 3600) >= 60) {
        fail('Слишком много обращений за час', 429);
    }
    $item = is_array($in['item'] ?? null) ? $in['item'] : [];
    $ref = (string)preg_replace('/[^A-Za-z0-9_\-:.]/', '', in_str($item, 'id', 64));
    $kind = (string)preg_replace('/[^a-z_]/', '', in_str($item, 'kind', 40));
    $title = in_str($item, 'title', 200);
    if ($title === '') {
        $title = in_str($item, 'type', 200);
    }
    if ($title === '') {
        $title = 'Обращение клиента';
    }
    $payload = json_encode($item, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($payload === false || strlen($payload) > 16000) {
        // слишком большое — оставляем только основные поля
        $slim = [];
        foreach (['id', 'ts', 'type', 'kind', 'title', 'score', 'amount', 'account', 'source', 'details', 'factors'] as $k) {
            if (array_key_exists($k, $item)) {
                $slim[$k] = $item[$k];
            }
        }
        $payload = json_encode($slim, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        if ($payload === false || strlen($payload) > 16000) {
            $payload = json_encode(['title' => $title], JSON_UNESCAPED_UNICODE);
        }
    }
    rate_hit('incident', (string)$u['id'], true);
    if ($ref === '') {
        $ref = 'x' . bin2hex(random_bytes(6));
    }
    q('INSERT IGNORE INTO client_incidents (user_id, client_ref, kind, title, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        $u['id'], $ref, $kind, $title, $payload, nx_now(),
    ]);
    ok(['message' => 'Обращение передано в антифрод-центр банка']);
}
