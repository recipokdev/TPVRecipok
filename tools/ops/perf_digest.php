<?php
declare(strict_types=1);
// Rendimiento del TPV en cada cliente: lo que mandan los avisos «perf-lento» (lentitud real en una ventana de 30 min) y «perf-resumen» (un resumen al dia).
// Los genera js/tpv/perf-monitor.js y llegan como audit_log «client-other». SOLO LECTURA.
// Uso (en el servidor):  php perf_digest.php [horas=48] [slug]
// Se sube por scp a /tmp y se ejecuta con /opt/plesk/php/8.3/bin/php; no se despliega.
chdir('/var/www/vhosts/plus.recipok.com/httpdocs/tpv/api');
$config = require 'config.php';
require_once 'lib/storage.php';
require_once 'lib/parked_db.php';
$hours = max(1, (int)($argv[1] ?? 48));
$onlySlug = trim((string)($argv[2] ?? ''));
$since = gmdate('Y-m-d\TH:i:s', time() - $hours * 3600);
$pdo = getParkedDbConnection($config);
$st = $pdo->prepare("SELECT context_json, created_at FROM audit_log WHERE event = 'client-other' AND created_at >= :s AND context_json LIKE '%\"code\":\"perf-%' ORDER BY id");
$st->execute(['s' => $since]);
$by = []; // slug|terminal -> ['alerts'=>n, 'lastAlert'=>row, 'summaries'=>[rows]]
foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
    $c = json_decode((string)$r['context_json'], true) ?: [];
    $code = (string)($c['code'] ?? '');
    if ($code !== 'perf-lento' && $code !== 'perf-resumen') continue;
    $slug = (string)($c['slug'] ?? '?');
    if ($onlySlug !== '' && $slug !== $onlySlug) continue;
    $key = $slug . ' | terminal ' . ($c['terminalId'] ?? '?') . ' | v' . ($c['appVersion'] ?? '?');
    $d = json_decode((string)($c['detail'] ?? ''), true);
    $row = ['at' => (string)$r['created_at'], 'msg' => (string)($c['message'] ?? ''), 'd' => is_array($d) ? $d : [], 'raw' => (string)($c['detail'] ?? '')];
    if ($code === 'perf-lento') {
        $by[$key]['alerts'] = ($by[$key]['alerts'] ?? 0) + 1;
        $by[$key]['lastAlert'] = $row;
    } else {
        $by[$key]['summaries'][] = $row;
    }
}
if (!$by) {
    echo "Sin datos de rendimiento en las ultimas {$hours} h" . ($onlySlug !== '' ? " (cliente $onlySlug)" : '') . " (los clientes con 0.2.81 o posterior empiezan a mandarlos).\n";
    exit(0);
}
// Los que tienen avisos de lentitud primero.
uasort($by, fn($a, $b) => ($b['alerts'] ?? 0) <=> ($a['alerts'] ?? 0));
echo "Rendimiento del TPV, ultimas {$hours} h: " . count($by) . " terminales con datos\n";
foreach ($by as $k => $g) {
    echo "\n== $k\n";
    if (!empty($g['alerts'])) {
        $a = $g['lastAlert'];
        echo sprintf("   AVISOS DE LENTITUD: %d (ultimo %s) %s\n      %s\n", $g['alerts'], substr($a['at'], 5, 11), $a['msg'], (string)($a['d']['diag'] ?? $a['raw']));
    } else {
        echo "   sin avisos de lentitud\n";
    }
    foreach (array_slice($g['summaries'] ?? [], -2) as $s) {
        echo sprintf("   resumen %s (%s)\n      %s\n", substr($s['at'], 5, 11), $s['msg'], (string)($s['d']['diag'] ?? $s['raw']));
    }
}
