<?php
/* NEXUS Банк · демо — реквизиты и анализ текста.
   Серверный порт части правил из ../assets/js/core.js (NX.parseAccount, NX.extractIocs, NX.scanText):
   IBAN (MOD-97), карты (Луна), телефоны +7, ссылки, шаблоны социальной инженерии, связка «предлог + просьба». */

if (!defined('NXB')) {
    http_response_code(403);
    exit;
}

const NXB_KIND_LABEL = ['iban' => 'Счёт IBAN', 'card' => 'Карта', 'phone' => 'Телефон'];
const NXB_IOC_STATUS = [
    'suspected' => 'на проверке',
    'corroborated' => 'подтверждён корреляцией',
    'confirmed' => 'подтверждён аналитиком',
    'revoked' => 'снят: ложное срабатывание',
];
const NXB_CHANNELS = ['sms' => 'SMS', 'whatsapp' => 'WhatsApp', 'telegram' => 'Telegram', 'email' => 'Email', 'other' => 'Другое'];

function kind_label(string $k): string
{
    return array_key_exists($k, NXB_KIND_LABEL) ? NXB_KIND_LABEL[$k] : 'Реквизит';
}

function status_label(string $s): string
{
    return array_key_exists($s, NXB_IOC_STATUS) ? NXB_IOC_STATUS[$s] : $s;
}

function channel_label(string $c): string
{
    return array_key_exists($c, NXB_CHANNELS) ? NXB_CHANNELS[$c] : 'Другое';
}

/* ---------------- нормализация ---------------- */
function norm_phone(string $s): string
{
    $d = (string)preg_replace('/\D/', '', $s);
    if (strlen($d) === 11 && ($d[0] === '7' || $d[0] === '8')) {
        $d = substr($d, 1);
    }
    if (strlen($d) === 10 && $d[0] === '7') {
        return '+7' . $d;
    }
    return '';
}

function norm_req(string $kind, string $v): string
{
    if ($kind === 'phone') {
        return norm_phone($v);
    }
    return strtoupper((string)preg_replace('/[\s\-]/', '', $v));
}

/* ---------------- IBAN: MOD-97 (ISO 13616) ---------------- */
function iban_mod97(string $s): int
{
    $rem = 0;
    $len = strlen($s);
    for ($i = 0; $i < $len; $i++) {
        $c = $s[$i];
        $v = ctype_alpha($c) ? (string)(ord(strtoupper($c)) - 55) : $c;
        $vl = strlen($v);
        for ($j = 0; $j < $vl; $j++) {
            $rem = ($rem * 10 + (ord($v[$j]) - 48)) % 97;
        }
    }
    return $rem;
}

function iban_valid(string $iban): bool
{
    $s = strtoupper((string)preg_replace('/[\s\-]/', '', $iban));
    if (!preg_match('/^KZ\d{2}[0-9A-Z]{16}$/', $s)) {
        return false;
    }
    return iban_mod97(substr($s, 4) . substr($s, 0, 4)) === 1;
}

// KZ + 2 контрольные цифры + 3 цифры кода банка + 13 цифр счёта
function iban_make(string $bankCode, string $acc13): string
{
    $bban = $bankCode . $acc13;
    $check = 98 - iban_mod97($bban . 'KZ00');
    return 'KZ' . str_pad((string)$check, 2, '0', STR_PAD_LEFT) . $bban;
}

function random_digits(int $n): string
{
    $s = '';
    for ($i = 0; $i < $n; $i++) {
        $s .= (string)random_int(0, 9);
    }
    return $s;
}

/* ---------------- карта: алгоритм Луна ---------------- */
function luhn_digit(string $payload): int
{
    $sum = 0;
    $double = true; // крайняя правая цифра payload удваивается (контрольная встанет правее)
    for ($i = strlen($payload) - 1; $i >= 0; $i--) {
        $d = (int)$payload[$i];
        if ($double) {
            $d *= 2;
            if ($d > 9) {
                $d -= 9;
            }
        }
        $sum += $d;
        $double = !$double;
    }
    return (10 - ($sum % 10)) % 10;
}

function luhn_valid(string $num): bool
{
    if (!preg_match('/^\d{12,19}$/', $num)) {
        return false;
    }
    return luhn_digit(substr($num, 0, -1)) === (int)substr($num, -1);
}

function card_make(): string
{
    $payload = NXB_CARD_PREFIX . random_digits(9); // 6 + 9 = 15 цифр
    return $payload . (string)luhn_digit($payload);
}

/* ---------------- отображение ---------------- */
function fmt_money(int $a): string
{
    return number_format($a, 0, ',', ' ') . ' ₸';
}

function fmt_iban(string $s): string
{
    return trim(chunk_split($s, 4, ' '));
}

function fmt_card(string $s): string
{
    return trim(chunk_split($s, 4, ' '));
}

function fmt_phone(string $p): string
{
    // +77011234567 → +7 701 123 45 67
    if (!preg_match('/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/', $p, $m)) {
        return $p;
    }
    return '+7 ' . $m[1] . ' ' . $m[2] . ' ' . $m[3] . ' ' . $m[4];
}

function mask_phone(string $p): string
{
    if (!preg_match('/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/', $p, $m)) {
        return $p;
    }
    return '+7 ' . $m[1] . ' *** ** ' . $m[4];
}

function mask_card(string $c): string
{
    return strlen($c) >= 8 ? substr($c, 0, 4) . ' **** **** ' . substr($c, -4) : $c;
}

function mask_iban(string $i): string
{
    return strlen($i) >= 8 ? substr($i, 0, 4) . ' **** **** ' . substr($i, -4) : $i;
}

function fmt_req(string $kind, string $v): string
{
    if ($kind === 'iban') {
        return fmt_iban($v);
    }
    if ($kind === 'card') {
        return fmt_card($v);
    }
    return fmt_phone($v);
}

// «Сауле Демо» → «Сауле Д.»
function short_name(string $name): string
{
    $parts = preg_split('/\s+/u', trim($name)) ?: [];
    if (count($parts) < 2) {
        return $name;
    }
    return $parts[0] . ' ' . mb_substr($parts[1], 0, 1) . '.';
}

// сумма для близких — только округлённо: «≈ 380 тыс ₸», «≈ 1,2 млн ₸»
function round_amount_label(int $a): string
{
    if ($a >= 1000000) {
        $v = round($a / 1000000, 1);
        return '≈ ' . str_replace('.', ',', (string)$v) . ' млн ₸';
    }
    if ($a >= 100000) {
        return '≈ ' . (string)(round($a / 10000) * 10) . ' тыс ₸';
    }
    if ($a >= 10000) {
        return '≈ ' . (string)round($a / 1000) . ' тыс ₸';
    }
    if ($a >= 1000) {
        return '≈ ' . str_replace('.', ',', (string)round($a / 1000, 1)) . ' тыс ₸';
    }
    return 'до 1 тыс ₸';
}

// вероятностное объединение весов: 1 − Π(1 − w), результат 0–100 (как NX.combine)
function combine_weights(array $weights): int
{
    $p = 1.0;
    foreach ($weights as $w) {
        $w = max(0, min(95, (float)$w));
        $p *= (1 - $w / 100);
    }
    return (int)round(100 * (1 - $p));
}

/* ---------------- разбор поля «получатель» (как NX.parseAccount) ---------------- */
function parse_account(string $raw): ?array
{
    $s = trim($raw);
    if ($s === '') {
        return null;
    }
    $compact = (string)preg_replace('/[\s().\-]/', '', $s);
    if (preg_match('/^KZ\d{2}[0-9A-Z]{16}$/i', $compact)) {
        return ['kind' => 'iban', 'value' => strtoupper($compact)];
    }
    if (preg_match('/^\+?\d+$/', $compact)) {
        $d = (string)preg_replace('/\D/', '', $compact);
        $plus = $compact[0] === '+';
        if (!$plus && strlen($d) === 16) {
            return ['kind' => 'card', 'value' => $d];
        }
        $p = norm_phone($compact);
        if ($p !== '') {
            return ['kind' => 'phone', 'value' => $p];
        }
    }
    return null;
}

/* ---------------- извлечение реквизитов из текста (как NX.extractIocs) ---------------- */
function extract_requisites(string $text): array
{
    $out = [];
    $add = function (string $kind, string $raw) use (&$out) {
        $v = norm_req($kind, $raw);
        if ($v === '') {
            return;
        }
        foreach ($out as $o) {
            if ($o['kind'] === $kind && $o['value'] === $v) {
                return;
            }
        }
        $out[] = ['kind' => $kind, 'value' => $v, 'raw' => trim($raw)];
    };
    $t = $text;
    // IBAN и карты вырезаем, чтобы их цифры не распознались повторно как телефон
    $t = (string)preg_replace_callback('/\bKZ\d{2}(?:[\s\-]?[0-9A-Z]{4}){4}\b/iu', function ($m) use ($add) {
        $add('iban', $m[0]);
        return str_repeat(' ', strlen($m[0]));
    }, $t);
    $t = (string)preg_replace_callback('/\b(?:\d{4}[\s\-]?){3}\d{4}\b/u', function ($m) use ($add) {
        $add('card', $m[0]);
        return str_repeat(' ', strlen($m[0]));
    }, $t);
    if (preg_match_all('/(?:\+7|\b8)[\s(\-]*7\d{2}[\s)\-]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}\b/u', $t, $mm)) {
        foreach ($mm[0] as $m) {
            $add('phone', $m);
        }
    }
    return $out;
}

/* ---------------- ссылки ---------------- */
function extract_urls(string $text): array
{
    $re = '/(?:https?:\/\/|www\.)[^\s<>"\'«»]+|\b[a-z0-9][a-z0-9\-]{0,62}(?:\.[a-z0-9\-]{1,63})*\.(?:kz|ru|com|net|org|top|xyz|online|site|info|me|io|app|link|shop|click|live|icu|buzz|cc|biz|pro|club|test)\b(?:\/[^\s<>"\'«»]*)?/iu';
    if (!preg_match_all($re, $text, $m)) {
        return [];
    }
    $urls = [];
    foreach ($m[0] as $u) {
        $u = rtrim($u, '.,;:!?)');
        if ($u !== '' && !in_array($u, $urls, true)) {
            $urls[] = $u;
        }
        if (count($urls) >= 10) {
            break;
        }
    }
    return $urls;
}

function url_host(string $u): string
{
    $h = strtolower($u);
    $h = (string)preg_replace('/^[a-z][a-z0-9+.\-]*:\/\//', '', $h);
    $h = (string)preg_replace('/^www\./', '', $h);
    $h = (string)preg_split('/[\/?#]/', $h)[0];
    $h = (string)explode(':', $h)[0];
    return rtrim($h, '.');
}

function analyze_url(string $u): array
{
    $host = url_host($u);
    $official = ['egov.kz', 'gov.kz', 'nationalbank.kz', 'afm.gov.kz', 'police.kz'];
    foreach ($official as $o) {
        if ($host === $o || substr($host, -strlen('.' . $o)) === '.' . $o) {
            return ['url' => $u, 'domain' => $host, 'score' => 0, 'official' => true, 'flags' => []];
        }
    }
    $flags = [];
    $shorteners = ['bit.ly', 'clck.ru', 'tinyurl.com', 't.ly', 'cutt.ly', 'goo.su', 'is.gd', 'vk.cc', 'u.to', 'rb.gy'];
    if (in_array($host, $shorteners, true)) {
        $flags[] = ['w' => 30, 'why' => 'Сокращённая ссылка скрывает настоящий адрес'];
    }
    if (preg_match('/\.(top|xyz|online|site|click|live|icu|buzz|shop|info|cc|biz|club)$/', $host)) {
        $flags[] = ['w' => 25, 'why' => 'Дешёвая доменная зона, популярная у мошенников'];
    }
    if (strpos($host, 'xn--') !== false) {
        $flags[] = ['w' => 35, 'why' => 'Домен в punycode — может маскироваться под известный сайт'];
    }
    if (preg_match('/^\d{1,3}(\.\d{1,3}){3}$/', $host)) {
        $flags[] = ['w' => 35, 'why' => 'Ссылка на IP-адрес вместо домена'];
    }
    if (preg_match('/bank|bonus|secure|verif|login|kaspi|halyk|egov|kompens|vyplat|vozvrat|priz|gift|karta|card|oplata|pay|safe|support|police/', $host)) {
        $flags[] = ['w' => 25, 'why' => 'В адресе слова «банк / бонус / выплата / вход» — типичная маскировка'];
    }
    if (substr_count($host, '-') >= 2) {
        $flags[] = ['w' => 10, 'why' => 'Много дефисов в домене'];
    }
    if (stripos($u, 'http://') === 0) {
        $flags[] = ['w' => 10, 'why' => 'Нет HTTPS'];
    }
    $score = combine_weights(array_column($flags, 'w'));
    return ['url' => $u, 'domain' => $host, 'score' => $score, 'official' => false, 'flags' => $flags];
}

/* ---------------- шаблоны социальной инженерии (подмножество NX.scanText) ----------------
   (*UCP) — \w и \b понимают кириллицу. ask=true — просьба о действии. */
function scan_patterns(): array
{
    return [
        ['id' => 'security', 'w' => 32, 'cat' => 'Ложная служба безопасности', 'ask' => false,
            're' => '/(*UCP)служб\w*\s+безопасност|отдел\w*\s+безопасност|security\s+(team|department|service)|қауіпсіздік\s+қызмет/iu',
            'why' => 'Ссылка на «службу безопасности банка» — главный сценарий социальной инженерии'],
        ['id' => 'codes', 'w' => 42, 'cat' => 'Выманивание кодов', 'ask' => true,
            're' => '/(*UCP)(код|пароль|cvv|cvc|пин|pin|sms-код|смс-код)[\s\S]{0,50}(смс|sms|назов|назв|продикт|сообщ|отправ|введ|скаж)|(назов|назв|продикт|сообщите|отправьте|скажите|введите)[\s\S]{0,40}(код|пароль|cvv|cvc|пин)/iu',
            'why' => 'Просьба сообщить код / пароль / CVV. Банк никогда не запрашивает эти данные'],
        ['id' => 'block', 'w' => 26, 'cat' => 'Ложная блокировка', 'ask' => false,
            're' => '/(*UCP)карт\w*[\s\S]{0,20}(заблокир|блокир|приостановл|огранич)|сч[её]т\w*[\s\S]{0,20}(заблокир|арест|замороз|огранич)|подозрительн\w*\s+(операц|списан|вход|транзакц|попытк)/iu',
            'why' => 'Сообщение о блокировке / подозрительной операции — повод вызвать панику'],
        ['id' => 'urgency', 'w' => 14, 'cat' => '', 'ask' => false,
            're' => '/(*UCP)срочно|немедленно|в\s+течени[еи]\s+\d+\s*(мин|час)|последн\w+\s+предупрежд|сегодня\s+до|шұғыл|тез\s+арада|urgent|immediately/iu',
            'why' => 'Давление срочностью — мошенники не дают времени подумать'],
        ['id' => 'safe_account', 'w' => 40, 'cat' => 'Ложная служба безопасности', 'ask' => true,
            're' => '/(*UCP)безопасн\w*\s+сч[её]т|резервн\w*\s+сч[её]т|защищ[её]нн\w*\s+сч[её]т|специальн\w*\s+сч[её]т|переведите\s+(все|деньги|средства|сбережени)|қауіпсіз\s+шот/iu',
            'why' => '«Безопасный счёт» — несуществующее понятие, деньги уходят мошенникам'],
        ['id' => 'prize', 'w' => 22, 'cat' => 'Приз / компенсация', 'ask' => false,
            're' => '/(*UCP)выигр|приз\b|призов|розыгрыш|подарок|подарочн|вы\s+выбраны|компенсаци|возврат\s+средств|ұтыс|сыйлық|өтемақы|ұтып\s*алдыңыз|you\s+won|claim\s+your/iu',
            'why' => 'Обещание выигрыша или компенсации — приманка для ввода данных карты'],
        ['id' => 'invest', 'w' => 34, 'cat' => 'Инвестиционный скам', 'ask' => false,
            're' => '/(*UCP)доходност\w*\s*(до\s*)?\d+\s*%|гарантированн\w+\s+(доход|прибыл)|удво\w+\s+(деньг|вклад)|x\d+\s+за\s+\d+/iu',
            'why' => 'Гарантированная высокая доходность — признак финансовой пирамиды'],
        ['id' => 'invest2', 'w' => 26, 'cat' => 'Инвестиционный скам', 'ask' => false,
            're' => '/(*UCP)пассивн\w+\s+доход|арбитраж\w*|крипт\w+|инвестиц\w+\s+(платформ|проект)|брокер\w*\s+с\s+доход/iu',
            'why' => 'Обещание лёгкого заработка / криптоарбитража'],
        ['id' => 'mule', 'w' => 34, 'cat' => 'Вербовка в дропы', 'ask' => true,
            're' => '/(*UCP)подработ\w*|л[её]гк\w+\s+(заработ|деньг)|сда\w*\s+(свою\s+|вашу\s+)?карт|аренд\w*\s+карт|оформи\w*\s+карт\w*\s+на\s+(себя|сво)|принима\w+\s+(переводы|платеж)|процент\s+за\s+(перевод|транзит|приём)|обнал\w*|передай\w*\s+(мне\s+)?карт|нужн\w+\s+(ваш\w*\s+)?(карт|сч[её]т)\w*\s+для/iu',
            'why' => '«Подработка» с вашей картой или счётом — это вербовка в дропы, за это грозит уголовная ответственность'],
        ['id' => 'relative', 'w' => 28, 'cat' => '«Родственник в беде»', 'ask' => false,
            're' => '/(*UCP)\bмам[аоу]?\b[\s\S]{0,30}(помоги|срочно|деньг|скинь|переведи)|сынок|доченьк|попал[аи]?\s+в\s+(беду|аварию|полицию|дтп)|у\s+меня\s+новый\s+номер|телефон\s+(разбил|сломал|потерял)|пишу\s+с\s+(чужого|другого)|жаңа\s*(нөмір|номер)/iu',
            'why' => 'Просьба о деньгах от имени родственника с незнакомого номера'],
        ['id' => 'send_money', 'w' => 24, 'cat' => '«Родственник в беде»', 'ask' => true,
            're' => '/(*UCP)(скинь|скиньте|переведи|переведите|займи|одолжи|кинь)[\s\S]{0,25}\d{3,}|на\s+карту\s+(друга|подруги|знакомого)|потом\s+(всё|все)\s+объясню|ақша\w*\s*керек|аударып\s*жібер/iu',
            'why' => 'Срочная просьба перевести деньги на чужую карту'],
        ['id' => 'link_ask', 'w' => 16, 'cat' => '', 'ask' => true,
            're' => '/(*UCP)(перейд\w*|нажм\w*|откро\w*|войд\w*|подтверд\w*|обнов\w*|верифиц\w*|авториз\w*)[\s\S]{0,40}(ссылк|по\s+ссылке|link|данн|личн\w+\s+кабинет|аккаунт)|сілтеме\w*\s*(арқылы|өт)/iu',
            'why' => 'Призыв перейти по ссылке и ввести данные'],
        ['id' => 'messenger', 'w' => 9, 'cat' => '', 'ask' => false,
            're' => '/(*UCP)\b(telegram|whatsapp|телеграм\w*|ватсап\w*|вотсап\w*|вайбер\w*|viber)\b|t\.me\//iu',
            'why' => 'Перевод общения в мессенджер, где сложнее проверить собеседника'],
        ['id' => 'remote', 'w' => 40, 'cat' => 'Удалённый доступ', 'ask' => true,
            're' => '/(*UCP)anydesk|teamviewer|rustdesk|quick\s*support|удал[её]нн\w+\s+(доступ|помощ)|демонстрац\w+\s+экрана|скачайте\s+приложение|установите\s+(приложение|программу)|қашықтан\s*қосыл|бағдарлама\w*\s*орнат/iu',
            'why' => 'Просьба установить приложение / дать удалённый доступ к телефону'],
        ['id' => 'gov', 'w' => 10, 'cat' => '', 'ask' => false,
            're' => '/(*UCP)\b(егов|egov|налогов\w*|штраф\w*|пенсион\w*|енпф|соцвыплат\w*|пособи\w*|госуслуг\w*)\b/iu',
            'why' => 'Упоминание госорганов и выплат — частый предлог'],
        ['id' => 'prepay', 'w' => 18, 'cat' => 'Мошенничество с объявлениями', 'ask' => true,
            're' => '/(*UCP)предоплат\w*|оплат\w+\s+доставк\w*|доставк\w*\s+оплат|гарант\w*\s+сделк|безопасн\w*\s+сделк/iu',
            'why' => 'Предоплата / «безопасная сделка» по ссылке — схема с площадками объявлений'],
        ['id' => 'police', 'w' => 22, 'cat' => 'Лжеправоохранители', 'ask' => false,
            're' => '/(*UCP)полици\w*|следовател\w*|прокурат\w*|\bкнб\b|финпол\w*|\bафм\b|задержан\w*|уголовн\w*\s+дел/iu',
            'why' => 'Сообщение от «полиции» или «следователя» с требованием содействия'],
        ['id' => 'credit', 'w' => 28, 'cat' => 'Ложная служба безопасности', 'ask' => false,
            're' => '/(*UCP)кредит\w*[\s\S]{0,25}(оформлен|на\s+ваше\s+имя|одобрен)|на\s+вас\s+(оформ|пытаются)|заявк\w*\s+на\s+кредит|несие\w*\s*(рәсімдел|ресімдел)/iu',
            'why' => '«На вас оформляют кредит» — популярный сценарий давления'],
        ['id' => 'card_data', 'w' => 25, 'cat' => 'Фишинг', 'ask' => true,
            're' => '/(*UCP)данн\w*\s+карт|номер\s+карт\w*[\s\S]{0,20}(срок|cvv|введите)|реквизит\w*\s+карт|срок\s+действия\s+карт|карта\w*\s*деректер/iu',
            'why' => 'Запрос реквизитов карты'],
        ['id' => 'isolation', 'w' => 32, 'cat' => 'Ложная служба безопасности', 'ask' => false,
            're' => '/(*UCP)не\s+(кладите|отключайтесь|прерывайте)|никому\s+не\s+(говорите|рассказывайте)\s+(о|об|про)\s|оставайтесь\s+на\s+линии|конфиденциальн\w+\s+(процедур|информац|разговор)|не\s+сообщайте\s+(родственникам|близким|в\s+банк)/iu',
            'why' => 'Требование не класть трубку и никому не рассказывать — изоляция жертвы'],
        ['id' => 'verify_acc', 'w' => 30, 'cat' => 'Ложная служба безопасности', 'ask' => true,
            're' => '/(*UCP)проверочн\w*\s+сч[её]т|сч[её]т[\s\-]+дубликат|перезвоните\s+по\s+(номеру|телефону)/iu',
            'why' => '«Проверочный счёт» / «перезвоните по номеру» — уводят с официального канала банка'],
        ['id' => 'style', 'w' => 6, 'cat' => '', 'ask' => false,
            're' => '/!!!|\$\$\$|💰|🎁|🔥{2,}/u',
            'why' => 'Агрессивное оформление сообщения'],
    ];
}

const NXB_PRETEXT_CATS = ['Ложная служба безопасности', 'Ложная блокировка', 'Лжеправоохранители', 'Приз / компенсация',
    '«Родственник в беде»', 'Инвестиционный скам', 'Вербовка в дропы', 'Удалённый доступ', 'Мошенничество с объявлениями'];

function scan_verdict(int $score): array
{
    if ($score >= 55) {
        return ['level' => 'high', 'verdict' => 'Мошенничество: высокий индекс риска', 'advice' => [
            'Не переходите по ссылкам и не перезванивайте по номерам из сообщения',
            'Никому не сообщайте коды из SMS, CVV и пароли',
            'Нажмите «Сообщить в банк» — реквизиты попадут в общий стоп-лист и защитят других клиентов',
        ]];
    }
    if ($score >= 25) {
        return ['level' => 'med', 'verdict' => 'Подозрительное сообщение', 'advice' => [
            'Проверьте отправителя через официальное приложение банка',
            'Не торопитесь — мошенники давят срочностью',
            'Откройте сайт вручную, а не по ссылке',
        ]];
    }
    return ['level' => 'low', 'verdict' => 'Явных признаков мошенничества нет', 'advice' => [
        'Сообщение выглядит безопасным, но всегда проверяйте отправителя',
        'Банк не запрашивает коды и пароли ни при каких условиях',
    ]];
}

/* Анализ текста. $stopHits — функция (array $requisites) => [ ['kind','value','status','held'] ... ] из стоп-листа.
   Возвращает score, level, verdict, category, reasons[{w, why}], requisites, urls, advice. */
function scan_text(string $text, ?callable $stopHits = null): array
{
    $t = mb_substr($text, 0, 5000);
    // памятка банка «никогда не просим / никому не сообщайте код» — это предупреждение, а не просьба
    $warnRe = '/(*UCP)(никому|никогда)\s+не\s+\w+(\s+\w+)?|не\s+(сообщайте|говорите|называйте|передавайте)\w*/iu';
    $tCodes = (string)preg_replace($warnRe, ' ', $t);
    $warnClause = $tCodes !== $t;

    $reasons = [];
    $cats = [];
    $pretext = [];
    $pressure = [];
    $ask = [];
    foreach (scan_patterns() as $p) {
        $src = ($p['id'] === 'codes') ? $tCodes : $t;
        if (!preg_match($p['re'], $src, $m)) {
            continue;
        }
        $reasons[] = ['w' => $p['w'], 'why' => $p['why'], 'match' => mb_substr(trim($m[0]), 0, 40), 'id' => $p['id']];
        if ($p['cat'] !== '') {
            $cats[$p['cat']] = ($cats[$p['cat']] ?? 0) + $p['w'];
        }
        if ($p['ask']) {
            $ask[] = $p['cat'] !== '' ? $p['cat'] : 'просьба о действии';
        } elseif ($p['id'] === 'urgency' || $p['id'] === 'isolation') {
            $pressure[] = $p['id'] === 'isolation' ? 'изоляция' : 'срочность';
        } elseif ($p['cat'] !== '' && in_array($p['cat'], NXB_PRETEXT_CATS, true) && $p['w'] >= 20) {
            $pretext[] = $p['cat'];
        }
    }

    // ссылки
    $urls = [];
    foreach (extract_urls($t) as $u) {
        $r = analyze_url($u);
        $urls[] = $r;
        if ($r['official']) {
            continue;
        }
        if ($r['score'] >= 20) {
            $reasons[] = ['w' => min(70, $r['score']), 'why' => 'Подозрительная ссылка: ' . $r['domain'], 'sub' => array_column($r['flags'], 'why')];
            $cats['Фишинг'] = ($cats['Фишинг'] ?? 0) + $r['score'];
            $ask[] = 'ссылка';
        } else {
            $reasons[] = ['w' => 6, 'why' => 'Ссылка на непроверенный домен: ' . $r['domain']];
        }
    }

    // международные номера
    if (preg_match_all('/\+\d[\d\s()\-]{8,}\d/u', $t, $pm)) {
        foreach ($pm[0] as $p) {
            $clean = (string)preg_replace('/[^\d+]/', '', $p);
            if (strpos($clean, '+7') !== 0) {
                $reasons[] = ['w' => 18, 'why' => 'Международный номер ' . trim($p) . ' — звонки из-за рубежа часто мошеннические'];
            }
        }
    }

    // реквизиты и стоп-лист
    $reqs = extract_requisites($t);
    $hits = $stopHits && $reqs ? $stopHits($reqs) : [];
    foreach ($hits as $h) {
        $kindLabel = kind_label($h['kind']);
        $strong = $h['status'] === 'corroborated' || $h['status'] === 'confirmed' || !empty($h['held']);
        $reasons[] = [
            'w' => $strong ? 70 : 45,
            'why' => 'Коллективный иммунитет: ' . $kindLabel . ' ' . fmt_req($h['kind'], $h['value'])
                . ($strong ? ' — в стоп-листе NEXUS (' . status_label($h['status']) . ')' : ' — на проверке в стоп-листе NEXUS (один источник)'),
        ];
        $cats['Известная мошенническая сеть'] = ($cats['Известная мошенническая сеть'] ?? 0) + ($strong ? 100 : 50);
    }

    $moneyAsk = (bool)preg_match('/(*UCP)переведи|переведите|перевод\w*\s+на|оплатит\w*|скинь|отправьте\s+деньги|пополните/iu', $t);
    if ($moneyAsk || $reqs) {
        $ask[] = 'перевод';
    }
    // связка стадий социальной инженерии: предлог или давление + просьба о действии
    if ($ask && ($pretext || $pressure)) {
        $full = $pretext && $pressure;
        $lead = $pretext ? $pretext[0] : $pressure[0];
        $reasons[] = ['w' => $full ? 35 : 25, 'why' => 'Связка признаков: ' . $lead . ($full ? ' + ' . $pressure[0] : '')
            . ' + просьба о действии (' . $ask[0] . ') — цепочка социальной инженерии'];
    }

    $score = $reasons ? combine_weights(array_column($reasons, 'w')) : 0;

    // настоящее SMS с одноразовым кодом: код + «никому не сообщайте», без ссылок, реквизитов и других схем
    $strongOther = false;
    foreach ($reasons as $r) {
        if ($r['w'] >= 20 && ($r['id'] ?? '') !== 'codes' && ($r['id'] ?? '') !== 'isolation') {
            $strongOther = true;
        }
    }
    $benignOtp = $warnClause && preg_match('/\b\d{4,6}\b/u', $t) && !$urls && !$reqs && !$moneyAsk && !$strongOther;
    if ($benignOtp) {
        $score = min($score, 15);
        $reasons[] = ['w' => 0, 'good' => true, 'why' => 'Похоже на настоящее SMS с одноразовым кодом: код и предупреждение «никому не сообщайте», без ссылок и просьб о переводе'];
    } elseif ($warnClause && !$reasons) {
        $reasons[] = ['w' => 0, 'good' => true, 'why' => 'Похоже на памятку банка: «никогда не просим…» — предупреждение, а не просьба'];
    }

    arsort($cats);
    $category = $benignOtp ? 'Не выявлено' : ($cats ? (string)array_key_first($cats) : ($score >= 30 ? 'Социальная инженерия' : 'Не выявлено'));
    usort($reasons, function ($a, $b) {
        return $b['w'] <=> $a['w'];
    });
    $v = scan_verdict($score);

    $reqOut = [];
    foreach ($reqs as $r) {
        $st = null;
        $held = false;
        foreach ($hits as $h) {
            if ($h['kind'] === $r['kind'] && $h['value'] === $r['value']) {
                $st = $h['status'];
                $held = !empty($h['held']);
            }
        }
        $reqOut[] = [
            'kind' => $r['kind'], 'kind_label' => kind_label($r['kind']), 'value' => $r['value'], 'display' => fmt_req($r['kind'], $r['value']),
            'stop_status' => $st, 'stop_label' => $st ? status_label($st) : null, 'held' => $held,
            'checksum_ok' => $r['kind'] === 'iban' ? iban_valid($r['value']) : ($r['kind'] === 'card' ? luhn_valid($r['value']) : true),
        ];
    }

    return [
        'score' => $score,
        'level' => $v['level'],
        'verdict' => $v['verdict'],
        'advice' => $v['advice'],
        'category' => $category,
        'reasons' => array_slice($reasons, 0, 14),
        'requisites' => $reqOut,
        'urls' => array_map(function ($u) {
            return ['domain' => $u['domain'], 'score' => $u['score'], 'official' => $u['official']];
        }, $urls),
    ];
}

/* Маскирование перед отправкой во внешний ИИ: номера карт, IBAN, телефоны, ИИН */
function mask_pii(string $s): string
{
    $s = (string)preg_replace('/\bKZ\d{2}[0-9A-Z\s\-]{12,24}/iu', '[IBAN скрыт]', $s);
    $s = (string)preg_replace('/(?:\+?\d[\s()\-]?){10,19}/u', '[номер скрыт]', $s);
    $s = (string)preg_replace('/\b\d{6,}\b/u', '[число скрыто]', $s);
    return $s;
}
