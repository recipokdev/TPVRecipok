<?php
// Receptor falso de la web (Woo) para probar el plugin en la DEMO. El modo sale de /tmp/wooperf2/mode: ok | slow (0,8 s) | hang (8 s) | err500
$mode = trim((string)@file_get_contents('/tmp/wooperf2/mode')) ?: 'ok';
$raw = file_get_contents('php://input');
$t = microtime(true);
if ($mode === 'slow') usleep(800000);
if ($mode === 'hang') sleep(8);
file_put_contents('/tmp/wooperf2/hits.log', json_encode(['t' => round($t, 3), 'mode' => $mode, 'body' => json_decode($raw, true)]) . "\n", FILE_APPEND | LOCK_EX);
if ($mode === 'err500') { http_response_code(500); echo 'boom'; return; }
header('Content-Type: application/json'); echo '{"ok":true}';
