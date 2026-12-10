<?php
// NEXUS CallGuard — обученная модель звонка (тот же алгоритм, что assets/js/callguard.js и tools/train_model.py).
// Логистическая регрессия: хешированные n-граммы (FNV-1a) + смысловые признаки по канонической латинице.
declare(strict_types=1);

function nxa_callguard_model(): ?array
{
    static $m = false;
    if ($m === false) {
        $raw = @file_get_contents(__DIR__ . '/callguard-model.json');
        $m = $raw ? json_decode($raw, true) : null;
        if ($m) {
            $bytes = base64_decode($m['w']);
            $w = array_values(unpack('c*', $bytes));
            $s = (float)$m['scale'];
            foreach ($w as $i => $v) {
                $w[$i] = $v * $s;
            }
            $m['wf'] = $w;
        }
    }
    return $m ?: null;
}

function nxa_cg_canon(string $s): string
{
    static $lat = ['а' => 'a', 'б' => 'b', 'в' => 'v', 'г' => 'g', 'д' => 'd', 'е' => 'e', 'ё' => 'e', 'ж' => 'zh', 'з' => 'z', 'и' => 'i', 'й' => 'y', 'к' => 'k', 'л' => 'l', 'м' => 'm',
        'н' => 'n', 'о' => 'o', 'п' => 'p', 'р' => 'r', 'с' => 's', 'т' => 't', 'у' => 'u', 'ф' => 'f', 'х' => 'h', 'ц' => 'ts', 'ч' => 'ch', 'ш' => 'sh', 'щ' => 'sch',
        'ъ' => '', 'ы' => 'y', 'ь' => '', 'э' => 'e', 'ю' => 'yu', 'я' => 'ya', 'ә' => 'a', 'ғ' => 'g', 'қ' => 'k', 'ң' => 'n', 'ө' => 'o', 'ұ' => 'u', 'ү' => 'u', 'һ' => 'h', 'і' => 'i'];
    $s = strtr(mb_strtolower($s, 'UTF-8'), $lat);
    $s = preg_replace('/[^a-z0-9]+/', ' ', $s);
    $s = preg_replace('/\d/', '0', $s);
    return trim($s);
}

function nxa_cg_fnv(string $s): int
{
    $h = 0x811c9dc5;
    $n = strlen($s);
    for ($i = 0; $i < $n; $i++) {
        $h ^= ord($s[$i]);
        $h = ($h * 0x01000193) & 0xffffffff;
    }
    return $h;
}

/** @return array{p:float,risk:int,alert:bool,thr:float,signals:array} */
function nxa_callguard(string $text): array
{
    $m = nxa_callguard_model();
    if (!$m || trim($text) === '') {
        return ['p' => 0.0, 'risk' => 0, 'alert' => false, 'thr' => $m ? (float)$m['thr'] : 1.0, 'signals' => []];
    }
    $w = $m['wf'];
    $dim = (int)$m['dim'];
    $c = nxa_cg_canon($text);
    $toks = $c === '' ? [] : explode(' ', $c);
    $set = [];
    foreach ($toks as $t) {
        $set['w:' . $t] = 1;
        $p = ' ' . $t . ' ';
        foreach ([3, 4] as $n) {
            for ($i = 0; $i + $n <= strlen($p); $i++) {
                $set['c' . substr($p, $i, $n)] = 1;
            }
        }
    }
    for ($i = 0; $i + 1 < count($toks); $i++) {
        $set['b:' . $toks[$i] . ' ' . $toks[$i + 1]] = 1;
    }
    $idx = [];
    foreach (array_keys($set) as $f) {
        $idx[nxa_cg_fnv((string)$f) % $dim] = 1;
    }
    $z = 0.0;
    foreach (array_keys($idx) as $i) {
        $z += $w[$i];
    }
    if ($idx) {
        $z /= sqrt(count($idx));
    }
    $on = [];
    foreach ($m['concepts'] as $k => [$name, $re]) {
        if (preg_match('/' . str_replace('/', '\/', $re) . '/', $c)) {
            $on[$name] = true;
            $z += $w[$dim + $k];
        }
    }
    $nc = count($m['concepts']);
    foreach ($m['pairs'] as $k => [$a, $b]) {
        if (isset($on[$a], $on[$b])) {
            $z += $w[$dim + $nc + $k];
        }
    }
    $z += (float)$m['bias'];
    $p = 1 / (1 + exp(-$z));
    $labels = ['auth' => 'Представляется банком или органами', 'code' => 'Просит код, PIN или данные карты', 'xfer' => 'Говорит о переводе или передаче денег',
        'safe' => '«Безопасный» или «резервный» счёт', 'secret' => 'Просит никому не говорить', 'urgent' => 'Торопит', 'threat' => 'Пугает последствиями',
        'remote' => 'Просит установить приложение или показать экран', 'greed' => 'Обещает выигрыш или доход', 'handover' => 'Просит карту или пропускать через неё деньги',
        'second' => 'Просит зайти в приложение самому или со второго телефона'];
    $sig = [];
    foreach (array_keys($on) as $k) {
        $sig[] = ['code' => $k, 'title' => $labels[$k] ?? $k];
    }
    return ['p' => round($p, 4), 'risk' => (int)round($p * 100), 'alert' => $p >= (float)$m['thr'], 'thr' => (float)$m['thr'], 'signals' => $sig];
}

/* ---------------- v3: (CallGuard + тактики давления) / 2 — как assets/js/callguard.js, веса callguard-v3.json ---------------- */
function nxa_callguard_v3(): ?array
{
    static $m = false;
    if ($m === false) {
        $raw = @file_get_contents(__DIR__ . '/callguard-v3.json');
        $m = $raw ? json_decode($raw, true) : null;
        if ($m) {
            $dec = function (string $b64, float $s): array {
                $w = array_values(unpack('c*', base64_decode($b64)));
                foreach ($w as $i => $v) {
                    $w[$i] = $v * $s;
                }
                return $w;
            };
            $m['cg']['wf'] = $dec($m['cg']['w'], (float)$m['cg']['scale']);
            foreach ($m['tac']['heads'] as $j => $h) {
                $m['tac']['heads'][$j]['wf'] = $dec($h['w'], (float)$h['scale']);
            }
            $m['tac']['index'] = array_flip($m['tac']['vocab']);
        }
    }
    return $m ?: null;
}

/* логит модели CallGuard по тексту и сработавшие смысловые признаки */
function nxa_cg_logit(array $m, string $text): array
{
    $w = $m['wf'];
    $dim = (int)$m['dim'];
    $c = nxa_cg_canon($text);
    $toks = $c === '' ? [] : explode(' ', $c);
    $set = [];
    foreach ($toks as $t) {
        $set['w:' . $t] = 1;
        $p = ' ' . $t . ' ';
        foreach ([3, 4] as $n) {
            for ($i = 0; $i + $n <= strlen($p); $i++) {
                $set['c' . substr($p, $i, $n)] = 1;
            }
        }
    }
    for ($i = 0; $i + 1 < count($toks); $i++) {
        $set['b:' . $toks[$i] . ' ' . $toks[$i + 1]] = 1;
    }
    $idx = [];
    foreach (array_keys($set) as $f) {
        $idx[nxa_cg_fnv((string)$f) % $dim] = 1;
    }
    $z = 0.0;
    foreach (array_keys($idx) as $i) {
        $z += $w[$i];
    }
    if ($idx) {
        $z /= sqrt(count($idx));
    }
    $on = [];
    foreach ($m['concepts'] as $k => [$name, $re]) {
        if (preg_match('/' . str_replace('/', '\/', $re) . '/', $c)) {
            $on[$name] = true;
            $z += $w[$dim + $k];
        }
    }
    $nc = count($m['concepts']);
    foreach ($m['pairs'] as $k => [$a, $b]) {
        if (isset($on[$a], $on[$b])) {
            $z += $w[$dim + $nc + $k];
        }
    }
    return [$z + (float)$m['bias'], array_keys($on)];
}

/* вероятности приёмов давления в одной реплике (TF-IDF char_wb, как sklearn) */
function nxa_cg_line_tactics(array $t, string $line): array
{
    [$lo, $hi] = $t['ngram'];
    $tf = [];
    foreach (explode(' ', nxa_cg_canon($line)) as $w0) {
        if ($w0 === '') {
            continue;
        }
        $w = ' ' . $w0 . ' ';
        $len = strlen($w);
        for ($n = $lo; $n <= $hi; $n++) {
            $off = 0;
            $grams = [substr($w, 0, $n)];
            while ($off + $n < $len) {
                $off++;
                $grams[] = substr($w, $off, $n);
            }
            foreach ($grams as $g) {
                if (isset($t['index'][$g])) {
                    $i = $t['index'][$g];
                    $tf[$i] = ($tf[$i] ?? 0) + 1;
                }
            }
            if ($off === 0) {
                break;
            }
        }
    }
    $x = [];
    $norm = 0.0;
    foreach ($tf as $i => $n) {
        $v = (1 + log($n)) * $t['idf'][$i];
        $x[$i] = $v;
        $norm += $v * $v;
    }
    $norm = sqrt($norm) ?: 1.0;
    $out = [];
    foreach ($t['heads'] as $h) {
        $z = (float)$h['b'];
        foreach ($x as $i => $v) {
            $z += $h['wf'][$i] * $v / $norm;
        }
        $out[] = 1 / (1 + exp(-$z));
    }
    return $out;
}

/** Оценка звонка по репликам звонящего. v3, если есть callguard-v3.json, иначе v2 по склеенному тексту.
 *  @return array{p:float,risk:int,alert:bool,thr:float,signals:array,model:int,prefix_p?:array} */
function nxa_callguard_lines(array $lines): array
{
    $lines = array_values(array_filter(array_map('strval', $lines), function ($s) {
        return trim($s) !== '';
    }));
    $m = nxa_callguard_v3();
    if (!$m) {
        return nxa_callguard(implode(' . ', $lines)) + ['model' => 2];
    }
    $thr = (float)$m['thr'];
    if (!$lines) {
        return ['p' => 0.0, 'risk' => 0, 'alert' => false, 'thr' => $thr, 'signals' => [], 'model' => 3, 'prefix_p' => []];
    }
    $t = $m['tac'];
    $run = array_fill(0, count($t['tactics']), 0.0);
    $said = [];
    $pp = [];
    $p = 0.0;
    foreach ($lines as $line) {
        $said[] = $line;
        foreach (nxa_cg_line_tactics($t, $line) as $j => $v) {
            $run[$j] = max($run[$j], $v);
        }
        $s = $run;
        rsort($s);
        $f = array_merge($run, [$s[0], $s[0] + $s[1], $s[0] + $s[1] + $s[2],
            count(array_filter($run, function ($v) { return $v > 0.5; })), count(array_filter($run, function ($v) { return $v > 0.8; }))]);
        $z = (float)$t['top']['b'];
        foreach ($f as $j => $v) {
            $z += $t['top']['w'][$j] * $v;
        }
        [$zc] = nxa_cg_logit($m['cg'], implode(' . ', $said));
        $p = (1 / (1 + exp(-$zc)) + 1 / (1 + exp(-$z))) / 2;
        $pp[] = $p;
    }
    $sig = [];
    foreach ($t['tactics'] as $j => $code) {
        if ($run[$j] >= 0.5) {
            $sig[] = ['code' => $code, 'title' => $t['labels'][$j], 'p' => round($run[$j], 2)];
        }
    }
    usort($sig, function ($a, $b) {
        return $b['p'] <=> $a['p'];
    });
    return ['p' => round($p, 4), 'risk' => (int)round($p * 100), 'alert' => $p >= $thr, 'thr' => $thr, 'signals' => $sig, 'model' => 3, 'prefix_p' => $pp];
}
