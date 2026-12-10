<?php
// DEMO. php woo_stock.php set ref1,ref2,...  (guarda lo que hay y pone 60 en todas las filas de stock de esas referencias)  |  restore
chdir('/var/www/vhosts/plus.recipok.com/httpdocs/tpv/api');
require_once 'lib/storage.php'; require_once 'lib/camareros_helpers.php'; require_once 'lib/facturascripts_proxy.php';
$config = require 'config.php';
$t = resolveFacturascriptsCredentialsForSlug($config, 'demo'); $B = $t['baseUrl']; $K = $t['apiKey'];
function fs($m, $u, $k, $body = null) { $ch = curl_init($u); $o = [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 120, CURLOPT_CUSTOMREQUEST => $m, CURLOPT_HTTPHEADER => ['Accept: application/json', 'Token: ' . $k]]; if ($body !== null) $o[CURLOPT_POSTFIELDS] = http_build_query($body); curl_setopt_array($ch, $o); $r = curl_exec($ch); $c = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch); return [$c, json_decode((string)$r, true), substr((string)$r, 0, 300)]; }
$file = '/tmp/wooperf2/stock.before.json';
$a = $argv[1] ?? '';
if ($a === 'set') {
  $before = file_exists($file) ? (json_decode((string)file_get_contents($file), true) ?: []) : [];
  foreach (array_filter(explode(',', (string)($argv[2] ?? ''))) as $ref) {
    [$c, $rows] = fs('GET', "$B/stocks?filter[referencia]=" . rawurlencode($ref) . '&limit=0', $K);
    foreach ((array)$rows as $s) {
      $id = (string)$s['idstock'];
      if (!isset($before[$id])) $before[$id] = (float)$s['cantidad'];
      [$c2] = fs('PUT', "$B/stocks/$id", $K, ['cantidad' => 60]);
      echo "$ref almacen {$s['codalmacen']} idstock $id: {$s['cantidad']} -> 60 (HTTP $c2)\n";
    }
  }
  file_put_contents($file, json_encode($before)); exit;
}
if ($a === 'restore') {
  $before = file_exists($file) ? (json_decode((string)file_get_contents($file), true) ?: []) : [];
  foreach ($before as $id => $q) { [$c2] = fs('PUT', "$B/stocks/$id", $K, ['cantidad' => $q]); echo "idstock $id -> $q (HTTP $c2)\n"; }
  @unlink($file); exit;
}
