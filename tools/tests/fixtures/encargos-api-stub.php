<?php
declare(strict_types=1);

// Puerta de entrada MINIMA para probar en local la parte de servidor de Encargos (lib/customer_orders*.php, que
// vive fuera del repositorio, en paraPlesk/). La usa tools/tests/run-encargos-por-terminal.js con php-cgi (un proceso por peticion).
// Carga el codigo REAL de Encargos y sustituye solo lo de alrededor (clave, limite de peticiones, auditoria,
// tiempo real). La base de datos es una de PRUEBA que le llega por variables de entorno; nunca usa config.php.

$lib = (string)getenv('ENC_API_LIB');
$dbName = (string)getenv('ENC_TEST_DB_NAME');
if ($lib === '' || !is_file($lib . '/customer_orders.php') || $dbName === '' || stripos($dbName, 'test') === false) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'stub mal configurado']);
    exit;
}

function jsonResponse(array $data, int $statusCode = 200): void
{
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function jsonError(string $message, int $statusCode = 400): void
{
    jsonResponse(['ok' => false, 'error' => $message], $statusCode);
}

function getJsonBody(): array
{
    $data = json_decode((string)file_get_contents('php://input'), true);

    return is_array($data) ? $data : [];
}

function requireStringParam(array $source, string $key): string
{
    $value = trim((string)($source[$key] ?? ''));
    if ($value === '') {
        jsonError('Falta ' . $key, 400);
    }

    return $value;
}

function resolveEffectiveScope(array $config, string $slug, string $codalmacen): array
{
    return ['slug' => $slug, 'codalmacen' => $codalmacen];
}

function readJsonFile(string $path): array
{
    return [];
}

function ensureClientExists(array $clientsData, string $slug): void
{
}

function applyRateLimit(array $config, string $bucket, string $subject, int $limit, int $windowSec): array
{
    return ['allowed' => true];
}

function getRequestIp(): string
{
    return '127.0.0.1';
}

function appendAuditEvent(array $config, string $event, array $context = []): void
{
}

function notifyRealtimeChange(array $config, string $slug, string $topic): void
{
}

require_once $lib . '/parked_db.php';
require_once $lib . '/customer_orders_db.php';
require_once $lib . '/customer_orders.php';
require_once $lib . '/customer_orders_import.php';

$config = [
    'clients_json' => '',
    'customer_orders_pilot_slugs' => ['*'],
    'customer_orders_by_terminal_slugs' => array_values(array_filter(array_map('trim', explode(',', (string)getenv('ENC_BY_TERMINAL_SLUGS'))))),
    'parked_db' => [
        'host' => (string)(getenv('ENC_TEST_DB_HOST') ?: '127.0.0.1'),
        'port' => (int)(getenv('ENC_TEST_DB_PORT') ?: 3306),
        'database' => $dbName,
        'user' => (string)(getenv('ENC_TEST_DB_USER') ?: 'root'),
        'password' => (string)(getenv('ENC_TEST_DB_PASS') ?: ''),
    ],
];

try {
    handleCustomerOrdersRequest($config, (string)($_SERVER['REQUEST_METHOD'] ?? 'GET'), (string)($_GET['action'] ?? ''));
} catch (\Throwable $e) {
    jsonResponse(['ok' => false, 'error' => 'stub: ' . $e->getMessage()], 500);
}
// Cualquier otra accion de la API del TPV: no existe en este doble.
jsonResponse(['ok' => false, 'error' => 'accion no disponible en la prueba'], 404);
