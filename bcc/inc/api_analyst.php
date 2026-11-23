<?php
/* NEXUS Банк · демо — действия API панели аналитика (роль 'analyst').
   Каждое действие аналитика пишется в audit_log. */

if (!defined('NXB')) {
    http_response_code(403);
    exit;
}

function act_an_login(array $in): void
{
    login_common($in, 'analyst');
}

function act_an_dashboard(array $in): void
{
    require_role('analyst');
    $today = date('Y-m-d 00:00:00');
    $stats = [
        'users' => (int)q_val('SELECT COUNT(*) FROM users WHERE role = \'client\''),
        'transfers_today' => (int)q_val('SELECT COUNT(*) FROM transfers WHERE created_at >= ? AND status NOT IN (\'pending\', \'cancelled\')', [$today]),
        'held_now' => (int)q_val('SELECT COUNT(*) FROM transfers WHERE status = \'held\''),
        'held_total' => (int)q_val('SELECT COUNT(*) FROM transfers WHERE decision = \'hold\''),
        'saved' => (int)q_val('SELECT COALESCE(SUM(amount), 0) FROM transfers WHERE status IN (\'rejected\', \'stopped\')'),
        'reports_today' => (int)q_val('SELECT COUNT(*) FROM message_checks WHERE reported = 1 AND reported_at >= ?', [$today]),
        'checks_today' => (int)q_val('SELECT COUNT(*) FROM message_checks WHERE created_at >= ?', [$today]),
        'ioc' => [],
    ];
    foreach (q_all('SELECT status, COUNT(*) AS n FROM iocs GROUP BY status') as $r) {
        $stats['ioc'][$r['status']] = (int)$r['n'];
    }

    $queue = [];
    $rows = q_all('SELECT t.*, u.name AS sender_name, u.phone AS sender_phone, g.name AS guardian_name
                   FROM transfers t
                   JOIN users u ON u.id = t.user_id
                   LEFT JOIN users g ON g.id = t.guardian_user_id
                   WHERE t.status = \'held\' ORDER BY t.id ASC LIMIT 100');
    foreach ($rows as $t) {
        $p = transfer_public($t, 0);
        $p['sender'] = $t['sender_name'];
        $p['sender_phone'] = fmt_phone((string)$t['sender_phone']);
        $p['to_kind'] = $t['to_kind'];
        $p['to_value'] = fmt_req((string)$t['to_kind'], (string)$t['to_value']);
        $p['on_call'] = (int)$t['on_call'] === 1;
        $p['guardian'] = $t['guardian_name'];
        $queue[] = $p;
    }

    $reports = [];
    $rows = q_all('SELECT c.*, u.name AS user_name FROM message_checks c JOIN users u ON u.id = c.user_id WHERE c.reported = 1 ORDER BY c.reported_at DESC LIMIT 40');
    foreach ($rows as $c) {
        $req = json_decode((string)$c['requisites'], true);
        $disp = [];
        $req = is_array($req) ? $req : [];
        foreach ($req as $r) {
            if (is_array($r) && isset($r['kind'], $r['value'])) {
                $disp[] = kind_label((string)$r['kind']) . ' ' . fmt_req((string)$r['kind'], (string)$r['value']);
            }
        }
        $reasons = json_decode((string)$c['reasons'], true);
        $reports[] = [
            'id' => (int)$c['id'], 'type' => 'report', 'user' => $c['user_name'], 'channel' => channel_label((string)$c['channel']),
            'score' => (int)$c['score'], 'level' => $c['level'], 'category' => $c['category'], 'excerpt' => mb_substr((string)$c['excerpt'], 0, 300),
            'requisites' => $disp, 'reasons' => is_array($reasons) ? array_slice($reasons, 0, 4) : [], 'at' => $c['reported_at'],
        ];
    }
    $holds = [];
    $rows = q_all('SELECT t.*, u.name AS sender_name FROM transfers t JOIN users u ON u.id = t.user_id WHERE t.decision = \'hold\' ORDER BY t.id DESC LIMIT 40');
    foreach ($rows as $t) {
        $holds[] = [
            'id' => (int)$t['id'], 'type' => 'transfer', 'user' => $t['sender_name'], 'amount' => (int)$t['amount'],
            'to' => $t['to_label'], 'status' => $t['status'], 'score' => (int)$t['score'], 'at' => $t['created_at'],
            'note' => $t['decision_note'], 'guardian_decision' => $t['guardian_decision'],
            // [bcc] для карточки инцидента в bank.html
            'to_kind' => $t['to_kind'], 'to_value' => fmt_req((string)$t['to_kind'], (string)$t['to_value']), 'purpose' => $t['purpose'],
            'on_call' => (int)$t['on_call'] === 1, 'hold_strict' => (int)$t['hold_strict'] === 1, 'decided_at' => $t['decided_at'],
            'reasons' => (function ($j) { $a = json_decode((string)$j, true); return is_array($a) ? array_slice($a, 0, 8) : []; })($t['reasons']),
        ];
    }
    // [bcc] обращения из модулей кабинета (client_incidents; таблица появляется после migrate.php)
    $clientInc = [];
    try {
        foreach (q_all('SELECT ci.id, ci.kind, ci.title, ci.payload, ci.created_at, u.name AS user_name FROM client_incidents ci JOIN users u ON u.id = ci.user_id ORDER BY ci.id DESC LIMIT 60') as $c) {
            $pl = json_decode((string)$c['payload'], true);
            $clientInc[] = ['id' => (int)$c['id'], 'kind' => $c['kind'], 'title' => $c['title'], 'user' => $c['user_name'], 'payload' => is_array($pl) ? $pl : null, 'at' => $c['created_at']];
        }
    } catch (PDOException $e) {
        $clientInc = [];
    }
    ok(['stats' => $stats, 'queue' => $queue, 'reports' => $reports, 'holds' => $holds, 'client_incidents' => $clientInc, 'server_time' => nx_now()]);
}

function act_an_transfer_decide(array $in): void
{
    $a = require_role('analyst');
    $id = in_int($in, 'id');
    $decision = in_str($in, 'decision', 10);
    $note = in_str($in, 'note', 255);
    if ($decision !== 'approve' && $decision !== 'reject') {
        fail('Неизвестное решение');
    }
    $r = transfer_decide_held($id, $decision === 'approve' ? 'release' : 'reject', [
        'decided_by' => $a['id'],
        'note' => ($decision === 'approve' ? 'Одобрил аналитик ' : 'Отклонил аналитик ') . short_name((string)$a['name']) . ($note !== '' ? ': ' . $note : ''),
    ]);
    if (!$r['ok']) {
        fail($r['error']);
    }
    $t = $r['transfer'];
    audit($a['id'], $decision === 'approve' ? 'transfer_approve' : 'transfer_reject', 'transfer', $id,
        fmt_money((int)$t['amount']) . ' → ' . $t['to_label'] . ($note !== '' ? ' · ' . $note : ''));
    ok(['message' => $decision === 'approve' ? 'Перевод одобрен и проведён' : 'Перевод отклонён, деньги возвращены клиенту']);
}

function act_an_stoplist(array $in): void
{
    require_role('analyst');
    $rows = q_all('SELECT i.*, a1.name AS sign1_name FROM iocs i LEFT JOIN users a1 ON a1.id = i.confirm_by1 ORDER BY i.updated_at DESC LIMIT 300');
    $ids = array_map(function ($r) {
        return (int)$r['id'];
    }, $rows);
    $sources = [];
    $history = [];
    if ($ids) {
        $ph = implode(',', array_fill(0, count($ids), '?'));
        foreach (q_all('SELECT ioc_id, label, reporter_user_id, created_at FROM ioc_sources WHERE ioc_id IN (' . $ph . ') ORDER BY id', $ids) as $s) {
            $sources[(int)$s['ioc_id']][] = $s;
        }
        foreach (q_all('SELECT ioc_id, action, from_status, to_status, by_label, why, created_at FROM ioc_history WHERE ioc_id IN (' . $ph . ') ORDER BY id', $ids) as $h) {
            $history[(int)$h['ioc_id']][] = $h;
        }
    }
    $out = [];
    foreach ($rows as $r) {
        $id = (int)$r['id'];
        $src = $sources[$id] ?? [];
        $labels = [];
        $reporters = [];
        foreach ($src as $s) {
            if (!in_array($s['label'], $labels, true)) {
                $labels[] = $s['label'];
            }
            $reporters[] = $s['reporter_user_id'] !== null ? 'u' . $s['reporter_user_id'] : 'l' . $s['label'];
        }
        $out[] = [
            'id' => $id, 'kind' => $r['kind'], 'kind_label' => kind_label((string)$r['kind']), 'value' => $r['value'],
            'display' => fmt_req((string)$r['kind'], (string)$r['value']),
            'status' => $r['status'], 'status_label' => status_label((string)$r['status']),
            'held' => ioc_is_held($r), 'hold_until' => $r['hold_until'], 'sign1' => $r['sign1_name'],
            'sources' => $labels, 'independent' => count(array_unique($reporters)), 'reports' => count($src),
            'first_seen' => $r['first_seen'], 'updated_at' => $r['updated_at'],
            'history' => array_slice($history[$id] ?? [], -20),
        ];
    }
    ok(['items' => $out]);
}

function act_an_ioc_sign(array $in): void
{
    $a = require_role('analyst');
    $id = in_int($in, 'id');
    $r = ioc_sign($id, $a);
    if (!$r['ok']) {
        fail($r['error']);
    }
    audit($a['id'], $r['result'] === 'confirmed' ? 'ioc_confirm' : 'ioc_hold', 'ioc', $id, $r['message']);
    ok(['message' => $r['message'], 'result' => $r['result']]);
}

function act_an_ioc_revoke(array $in): void
{
    $a = require_role('analyst');
    $id = in_int($in, 'id');
    $why = in_str($in, 'why', 255);
    $r = ioc_revoke($id, $a, $why);
    if (!$r['ok']) {
        fail($r['error']);
    }
    audit($a['id'], 'ioc_revoke', 'ioc', $id, $why);
    ok(['message' => $r['message']]);
}

function act_an_ioc_add(array $in): void
{
    $a = require_role('analyst');
    $p = parse_account(in_str($in, 'value', 64));
    if (!$p) {
        fail('Укажите телефон (+7…), IBAN (KZ…) или номер карты (16 цифр)');
    }
    $note = in_str($in, 'note', 200);
    $existing = q_row('SELECT id, status FROM iocs WHERE kind = ? AND value = ?', [$p['kind'], $p['value']]);
    if ($existing && $existing['status'] === 'revoked') {
        ioc_reopen((int)$existing['id'], $a);
    }
    $res = ioc_add_source($p['kind'], $p['value'], 'Аналитик: ' . short_name((string)$a['name']), $a['id'], null);
    $id = (int)$res['ioc']['id'];
    if ($note !== '') {
        q('UPDATE iocs SET note = ? WHERE id = ?', [$note, $id]);
    }
    audit($a['id'], 'ioc_add', 'ioc', $id, kind_label($p['kind']) . ' ' . fmt_req($p['kind'], $p['value']) . ($note !== '' ? ' · ' . $note : ''));
    ok(['message' => 'Реквизит в стоп-листе: ' . status_label((string)$res['ioc']['status']), 'id' => $id]); // [bcc] id — для первой подписи сразу после добавления
}

function act_an_users(array $in): void
{
    require_role('analyst');
    $rows = q_all('SELECT u.id, u.name, u.phone, u.role, u.created_at, u.last_login_at, u.credit_lock, a.balance, a.iban, a.card,
                     (SELECT COUNT(*) FROM transfers t WHERE t.user_id = u.id AND t.status = \'done\') AS transfers_done,
                     (SELECT COUNT(*) FROM transfers t WHERE t.user_id = u.id AND t.decision = \'hold\') AS transfers_held,
                     (SELECT COUNT(*) FROM trusted_contacts tc WHERE tc.user_id = u.id) AS contacts
                   FROM users u LEFT JOIN accounts a ON a.user_id = u.id
                   ORDER BY u.id DESC LIMIT 500');
    $out = [];
    foreach ($rows as $r) {
        $out[] = [
            'id' => (int)$r['id'], 'name' => $r['name'], 'phone' => fmt_phone((string)$r['phone']), 'role' => $r['role'],
            'created_at' => $r['created_at'], 'last_login_at' => $r['last_login_at'], 'credit_lock' => (int)$r['credit_lock'] === 1,
            'balance' => $r['balance'] !== null ? (int)$r['balance'] : null,
            'iban' => $r['iban'] ? mask_iban((string)$r['iban']) : '', 'card' => $r['card'] ? mask_card((string)$r['card']) : '',
            'transfers_done' => (int)$r['transfers_done'], 'transfers_held' => (int)$r['transfers_held'], 'contacts' => (int)$r['contacts'],
        ];
    }
    ok(['items' => $out]);
}

function act_an_audit(array $in): void
{
    require_role('analyst');
    $rows = q_all('SELECT l.id, l.action, l.target_type, l.target_id, l.details, l.created_at, u.name AS analyst
                   FROM audit_log l LEFT JOIN users u ON u.id = l.analyst_id ORDER BY l.id DESC LIMIT 200');
    ok(['items' => $rows]);
}
