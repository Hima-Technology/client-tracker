<?php
// ─── ClientTrack Sync API (debug build) ─────────────────
// Lion · Hima Tech · usamatalib.com
//
// Place this file at:
//   /public_html/website_20dd9e9f/assets/save.php
//
// clients.json must be in the same folder:
//   /public_html/website_20dd9e9f/assets/clients.json
//
// This build logs every request to request.log in the same
// folder, and echoes debug info back in every JSON response
// so you can confirm the request actually reached this script.
// ──────────────────────────────────────────────────────────

define('SECRET_KEY', 'lion-hima-ngombe-znz-Plan');

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Secret-Key');
header('Content-Type: application/json');

$logFile = __DIR__ . '/request.log';

function log_request($extra = []) {
    global $logFile;
    $line = sprintf(
        "[%s] %s %s | ip=%s | key_header=%s | %s\n",
        date('Y-m-d H:i:s'),
        $_SERVER['REQUEST_METHOD'] ?? '?',
        $_SERVER['REQUEST_URI'] ?? '?',
        $_SERVER['REMOTE_ADDR'] ?? '?',
        isset($_SERVER['HTTP_X_SECRET_KEY']) ? 'present' : 'missing',
        json_encode($extra)
    );
    @file_put_contents($logFile, $line, FILE_APPEND | LOCK_EX);
}

function debug_info() {
    return [
        'script_filename' => __FILE__,
        'request_uri'      => $_SERVER['REQUEST_URI'] ?? null,
        'script_name'      => $_SERVER['SCRIPT_NAME'] ?? null,
        'document_root'    => $_SERVER['DOCUMENT_ROOT'] ?? null,
        'server_name'      => $_SERVER['SERVER_NAME'] ?? null,
        'php_version'      => PHP_VERSION,
        'timestamp'        => date('c'),
    ];
}

// Debug info goes in response headers, not the JSON body — the GET success
// response must stay a bare array since the frontend does res.json() straight
// into `clients` and calls array methods on it.
function send_debug_headers() {
    foreach (debug_info() as $k => $v) {
        header('X-Debug-' . str_replace('_', '-', $k) . ': ' . $v);
    }
}
send_debug_headers();

// Handle preflight OPTIONS request
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    log_request(['stage' => 'preflight']);
    http_response_code(200);
    exit();
}

// ── Authenticate every request ────────────────────────────
$key = $_SERVER['HTTP_X_SECRET_KEY'] ?? $_GET['key'] ?? '';
if ($key !== SECRET_KEY) {
    log_request(['stage' => 'auth_failed']);
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit();
}

$dataFile = __DIR__ . '/clients.json';

// ── GET: return all clients ───────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    log_request(['stage' => 'get']);

    if (!file_exists($dataFile)) {
        echo json_encode([]);
        exit();
    }

    echo file_get_contents($dataFile);
    exit();
}

// ── POST: save all clients ────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = file_get_contents('php://input');
    log_request(['stage' => 'post', 'body_len' => strlen($body)]);

    $decoded = json_decode($body);
    if (json_last_error() !== JSON_ERROR_NONE) {
        http_response_code(400);
        echo json_encode(['error' => 'Invalid JSON']);
        exit();
    }

    if (!is_array($decoded)) {
        http_response_code(400);
        echo json_encode(['error' => 'Expected a JSON array']);
        exit();
    }

    $result = file_put_contents($dataFile, json_encode($decoded, JSON_PRETTY_PRINT));

    if ($result === false) {
        http_response_code(500);
        echo json_encode(['error' => 'Could not write to clients.json — check file permissions']);
        exit();
    }

    echo json_encode([
        'ok'    => true,
        'saved' => count($decoded),
        'file'  => 'clients.json'
    ]);
    exit();
}

log_request(['stage' => 'method_not_allowed']);
http_response_code(405);
echo json_encode(['error' => 'Method not allowed']);
