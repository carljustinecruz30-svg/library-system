<?php
header('Cache-Control: no-store');
$files = [
    'libraryMembers' => 'members.json',
    'libraryBooks' => 'books.json',
    'libraryLoans' => 'loans.json',
];

$required = [
    'libraryMembers' => ['memberId', 'fullName', 'email', 'phone', 'course'],
    'libraryBooks' => ['code', 'title', 'author', 'quantity'],
    'libraryLoans' => ['bookCode', 'bookTitle', 'borrowerName', 'borrowerId', 'borrowDate', 'dueDate', 'status'],
];
function sendJson(array $payload, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function redirectRegistration(string $result): void
{
    header('Location: ' . $result, true, 303);
    exit;
}
function readStoredList(string $path): ?array
{
    if (!is_file($path)) return [];
    $contents = file_get_contents($path);
    $decoded = $contents === false ? null : json_decode($contents);
    return is_array($decoded) ? json_decode($contents, true) : null;
}
function writeStoredList(string $path, array $records): bool
{
    $json = json_encode($records, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return $json !== false && file_put_contents($path, $json, LOCK_EX) !== false;
}

function recordsError(array $records, array $required, string $resource): ?string
{
    foreach ($records as $record) {
        if (!is_array($record)) return 'Each record must be an object.';
        foreach ($required as $field) {
            if (!array_key_exists($field, $record)) return "Missing field: $field";
        }
        if ($resource === 'libraryBooks' &&
            (!is_int($record['quantity']) || $record['quantity'] < 1)) {
            return 'Quantity must be a positive whole number.';
        }
        if ($resource === 'libraryLoans' &&
            !in_array($record['status'], ['borrowed', 'returned'], true)) {
            return 'Invalid loan status.';
        }
    }
    return null;
}

$resource = $_GET['resource'] ?? '';
$action = $_GET['action'] ?? '';
if (!isset($files[$resource])) {
    sendJson(['error' => 'Unknown library data resource.'], 400);
}
$dataDirectory = __DIR__ . DIRECTORY_SEPARATOR . 'data';
if (!is_dir($dataDirectory) &&
    !mkdir($dataDirectory, 0775, true) &&
    !is_dir($dataDirectory)) {
    sendJson(['error' => 'Could not create data directory.'], 500);
}
$path = $dataDirectory . DIRECTORY_SEPARATOR . $files[$resource];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($action !== '') {
    if ($action !== 'register' || $resource !== 'libraryMembers') {
        sendJson(['error' => 'Unknown library data action.'], 400);
    }
    if ($method !== 'POST') {
        header('Allow: POST');
        sendJson(['error' => 'Use POST to register a member.'], 405);
    }
    $member = [];
    foreach ($required['libraryMembers'] as $field) {
        $value = $_POST[$field] ?? '';
        if (!is_string($value)) redirectRegistration('reg.html?registrationError=missing');
        $member[$field] = trim($value);
    }
    if (in_array('', $member, true)) redirectRegistration('reg.html?registrationError=missing');
    if (!filter_var($member['email'], FILTER_VALIDATE_EMAIL)) {
        redirectRegistration('reg.html?registrationError=email');
    }
    $members = readStoredList($path);
    if ($members === null) redirectRegistration('reg.html?registrationError=storage');
    foreach ($members as $existing) {
        $existingId = strtolower(trim((string)($existing['memberId'] ?? '')));
        if ($existingId === strtolower($member['memberId'])) {
            redirectRegistration('reg.html?registrationError=duplicate');
        }
    }
    $members[] = $member + [
        'id' => (int)round(microtime(true) * 1000),
        'createdAt' => date(DATE_ATOM),
    ];
    if (!writeStoredList($path, $members)) {
        redirectRegistration('reg.html?registrationError=storage');
    }
    redirectRegistration('member.html?registered=1');
}
if ($method === 'GET') {
    if (!is_file($path)) {
        header('X-Resource-Initialized: 0');
        sendJson([]);
    }
    $records = readStoredList($path);
    if ($records === null) sendJson(['error' => 'Saved data is invalid or unreadable.'], 500);
    header('X-Resource-Initialized: 1');
    sendJson($records);
}
if ($method !== 'POST') {
    header('Allow: GET, POST');
    sendJson(['error' => 'Use GET or POST.'], 405);
}
$body = file_get_contents('php://input') ?: '';
$records = json_decode($body, true);
$root = json_decode($body);
if (!is_array($records) || !is_array($root) || array_values($records) !== $records) {
    sendJson(['error' => 'Send a JSON array of records.'], 400);
}
$error = recordsError($records, $required[$resource], $resource);
if ($error !== null) sendJson(['error' => $error], 400);
if (!writeStoredList($path, $records)) sendJson(['error' => 'Could not save data.'], 500);
sendJson(['saved' => count($records)]);
?>