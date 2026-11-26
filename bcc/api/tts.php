<?php
/* NEXUS AI · api/tts.php — озвучка реплик тем же голосом ElevenLabs, что и заранее записанные фразы демо.
   POST {text, role}  role: granny (Matilda) | scammer (Adam) | bank (Bella)  →  audio/mpeg
   GET                → {"ok":bool}  (есть ли ключ — для проверки со страницы)
   Ключ ElevenLabs НЕ хранится в репозитории: bcc — config.php → 'elevenlabs_key';
   htu — api/elevenlabs-key.php (`<?php return 'KEY';`, создаётся на сервере вручную) или переменная ELEVENLABS_API_KEY.
   Защита расхода: только запросы со своего сайта, до 300 символов, кэш готовых mp3 (повтор фразы бесплатен),
   не больше 60 новых озвучек в час с одного IP и 40 000 символов в сутки на весь сайт. */
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function tts_fail($code, $err) {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode(['ok' => false, 'error' => $err], JSON_UNESCAPED_UNICODE);
  exit;
}

$key = '';
$cfgFile = dirname(__DIR__) . '/config.php';
if (is_file($cfgFile)) {
  $cfg = include $cfgFile;
  if (is_array($cfg) && !empty($cfg['elevenlabs_key'])) $key = (string)$cfg['elevenlabs_key'];
}
if ($key === '' && is_file(__DIR__ . '/elevenlabs-key.php')) { $k = include __DIR__ . '/elevenlabs-key.php'; if (is_string($k)) $key = trim($k); }
if ($key === '') $key = (string)(getenv('ELEVENLABS_API_KEY') ?: '');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode(['ok' => $key !== '' && function_exists('curl_init')]);
  exit;
}
if ($key === '') tts_fail(503, 'not_configured');
if (!function_exists('curl_init')) tts_fail(503, 'no_curl');

// только со своего сайта (Origin или Referer должны совпадать с хостом)
$host = strtolower(preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')));
$src = (string)($_SERVER['HTTP_ORIGIN'] ?? ($_SERVER['HTTP_REFERER'] ?? ''));
$srcHost = strtolower((string)parse_url($src, PHP_URL_HOST));
if ($host === '' || $srcHost !== $host) tts_fail(403, 'foreign_origin');

$body = json_decode((string)file_get_contents('php://input', false, null, 0, 4096), true);
if (!is_array($body)) tts_fail(400, 'bad_json');
$VOICES = ['granny' => 'XrExE9yKIg1WjnnlVkGX', 'scammer' => 'pNInz6obpgDQGcFmaJgB', 'bank' => 'hpp4J3VqNfWAUOO0d1Us'];
$role = (string)($body['role'] ?? 'granny');
if (!isset($VOICES[$role])) tts_fail(400, 'bad_role');
$text = trim(preg_replace('/\s+/u', ' ', (string)($body['text'] ?? '')));
if ($text === '' || mb_strlen($text) > 300) tts_fail(400, 'bad_text');

$dir = __DIR__ . '/tts-cache';
if (!is_dir($dir)) { @mkdir($dir, 0750, true); @file_put_contents($dir . '/.htaccess', "Require all denied\nDeny from all\n"); }
$file = $dir . '/' . sha1($role . '|' . $text) . '.mp3';

function tts_send($file) {
  header('Content-Type: audio/mpeg');
  header('Content-Length: ' . filesize($file));
  readfile($file);
  exit;
}
if (is_file($file) && filesize($file) > 500) tts_send($file);

// лимиты расхода (файл учёта под блокировкой)
$usageFile = $dir . '/usage.json';
$fp = fopen($usageFile, 'c+');
if (!$fp) tts_fail(503, 'storage');
flock($fp, LOCK_EX);
$u = json_decode((string)stream_get_contents($fp), true);
if (!is_array($u)) $u = [];
$day = gmdate('Y-m-d'); $hour = gmdate('Y-m-d H');
if (($u['day'] ?? '') !== $day) $u = ['day' => $day, 'chars' => 0, 'ip' => []];
$ipKey = substr(hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? '') . '|' . $hour), 0, 16);
$ipCount = (int)($u['ip'][$ipKey] ?? 0);
// длинная реплика = несколько запросов, а на защите всё жюри сидит в одной сети (один IP) — 60 в час заканчивались за показ
if ($ipCount >= 300) { flock($fp, LOCK_UN); fclose($fp); tts_fail(429, 'rate_limited'); }
if ((int)$u['chars'] + mb_strlen($text) > 40000) { flock($fp, LOCK_UN); fclose($fp); tts_fail(429, 'daily_limit'); }
$u['ip'][$ipKey] = $ipCount + 1;
$u['chars'] = (int)$u['chars'] + mb_strlen($text);
if (count($u['ip']) > 2000) $u['ip'] = array_slice($u['ip'], -1000, null, true);
ftruncate($fp, 0); rewind($fp); fwrite($fp, json_encode($u)); fflush($fp);
flock($fp, LOCK_UN); fclose($fp);

$ch = curl_init('https://api.elevenlabs.io/v1/text-to-speech/' . $VOICES[$role] . '?output_format=mp3_44100_64');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: audio/mpeg', 'xi-api-key: ' . $key],
  // multilingual_v2 не знает казахского — казахский текст озвучивает eleven_v3 (ею же записаны готовые фразы демо)
  CURLOPT_POSTFIELDS => json_encode(preg_match('/[әғқңөұүһі]/iu', $text)
    ? ['text' => $text, 'model_id' => 'eleven_v3', 'voice_settings' => ['stability' => 0.5, 'similarity_boost' => 0.8]]
    : ['text' => $text, 'model_id' => 'eleven_multilingual_v2', 'voice_settings' => ['stability' => 0.45, 'similarity_boost' => 0.8, 'style' => 0.25]], JSON_UNESCAPED_UNICODE),
  CURLOPT_CONNECTTIMEOUT => 4,
  CURLOPT_TIMEOUT => 22, // eleven_v3 (казахский) отвечает дольше; браузер ждёт до 25 с
]);
$res = curl_exec($ch);
$code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
$type = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
curl_close($ch);
if ($res === false) tts_fail(504, 'timeout');
if ($code < 200 || $code >= 300 || stripos($type, 'audio') === false || strlen($res) < 500) {
  error_log('[nexus-tts] upstream ' . $code . ' ' . substr((string)$res, 0, 200));
  tts_fail(502, 'upstream_' . $code);
}
@file_put_contents($file, $res, LOCK_EX);
header('Content-Type: audio/mpeg');
header('Content-Length: ' . strlen($res));
echo $res;
