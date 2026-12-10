<?php
// DEMO. php woo_set.php <modo> | logmark | logs <id>   modos: ok slow hang err500 refused off
$root = '/var/www/vhosts/plus.recipok.com/httpdocs/demo';
$cfg = (string)file_get_contents($root . '/config.php'); $c = [];
foreach (['HOST','NAME','USER','PASS'] as $k) { preg_match("/FS_DB_$k'\s*,\s*'([^']*)'/", $cfg, $m); $c[$k] = $m[1]; }
$db = new PDO("mysql:host={$c['HOST']};dbname={$c['NAME']};charset=utf8mb4", $c['USER'], $c['PASS'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$a = $argv[1] ?? '';
if ($a === 'logmark') { echo (int)$db->query("SELECT COALESCE(MAX(id),0) FROM logs")->fetchColumn(), "\n"; exit; }
if ($a === 'logs') {
  $st = $db->prepare("SELECT level, message FROM logs WHERE channel='WooStockWebhook' AND id > ?"); $st->execute([(int)($argv[2] ?? 0)]);
  $n = ['info-ejecutado' => 0, 'info-enviado' => 0, 'warning-error' => 0, 'otros' => 0];
  foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
    $m = (string)$r['message'];
    if (strpos($m, 'ejecutado') !== false) $n['info-ejecutado']++;
    elseif (strpos($m, 'Stock enviado') !== false) $n['info-enviado']++;
    elseif (strpos($m, 'Error al enviar') !== false) $n['warning-error']++;
    else $n['otros']++;
  }
  echo json_encode($n), "\n"; exit;
}
$bak = '/tmp/wooperf2/settings.orig.json';
if (!file_exists($bak)) file_put_contents($bak, (string)$db->query("SELECT properties FROM settings WHERE name='woostockwebhook'")->fetchColumn());
$p = json_decode((string)file_get_contents($bak), true) ?: [];
if ($a === 'restore') { $db->prepare("UPDATE settings SET properties=? WHERE name='woostockwebhook'")->execute([(string)file_get_contents($bak)]); @unlink($root . '/MyFiles/Tmp/FileCache/tools-settings.cache'); echo "restaurado\n"; exit; }
$p['enabled'] = $a === 'off' ? '0' : '1';
$p['webhook_url'] = $a === 'refused' ? 'http://127.0.0.1:18459/hook' : 'http://127.0.0.1:18457/hook';
$p['webhook_token'] = 'prueba'; $p['basic_auth'] = '';
$db->prepare("UPDATE settings SET properties=? WHERE name='woostockwebhook'")->execute([json_encode($p)]);
file_put_contents('/tmp/wooperf2/mode', in_array($a, ['slow','hang','err500'], true) ? $a : 'ok');
@unlink($root . '/MyFiles/Tmp/FileCache/tools-settings.cache');
echo "modo $a puesto\n";
