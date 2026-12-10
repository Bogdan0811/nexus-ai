<?php
/* Паритет PHP ↔ Python для модели звонка v3: php bank-api/tests/callguard_parity_test.php */
define('NXB', 1);
require __DIR__ . '/../v1/lib/callguard.php';
$ref = json_decode(file_get_contents(__DIR__ . '/../../tests/fixtures/callguard-v3-ref.json'), true);
$worst = 0.0;
$fails = 0;
foreach ($ref['cases'] as $c) {
    $r = nxa_callguard_lines($c['lines']);
    foreach ($c['p'] as $k => $p) {
        $d = abs($p - $r['prefix_p'][$k]);
        $worst = max($worst, $d);
        $fails += $d > 1e-4 ? 1 : 0;
    }
}
printf("callguard php v%d: %d звонков, макс. расхождение с Python %.2e\n", $r['model'], count($ref['cases']), $worst);
echo $fails || $r['model'] !== 3 ? "FAILED $fails\n" : "passed\n";
exit($fails || $r['model'] !== 3 ? 1 : 0);
