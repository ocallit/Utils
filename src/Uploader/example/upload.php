<?php
declare(strict_types=1);

use ocallit\Util\Uploader\FileUploader;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function fail(int $status, string $message): never {
    http_response_code($status);
    echo json_encode(['ok' => FALSE, 'error_message' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}

if(!in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], TRUE)) {
    fail(403, 'Este ejemplo solo está disponible en el equipo local.');
}
if(($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    fail(405, 'Envía el archivo usando el formulario.');
}

session_name('UploaderExample');
session_save_path(sys_get_temp_dir());
session_start();
$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
if(!is_string($token) || !isset($_SESSION['uploader_example_token']) ||
   !hash_equals($_SESSION['uploader_example_token'], $token)) {
    fail(403, 'La sesión ha caducado. Actualiza la página e inténtalo de nuevo.');
}
session_write_close();

require_once __DIR__ . '/../FileUploader.php';

try {
    $uploader = new FileUploader();
    $fileName = $_FILES['document']['name'] ?? '';
    $extension = is_string($fileName) ? strtolower(pathinfo($fileName, PATHINFO_EXTENSION)) : '';
    $mimeTypes = [
        'pdf' => ['application/pdf'],
        'txt' => ['text/plain'],
        'jpg' => ['image/jpeg'],
        'jpeg' => ['image/jpeg'],
        'png' => ['image/png'],
    ];
    $result = $uploader->upload(
        fileKey: 'document',
        validExtensions: array_keys($mimeTypes),
        validMimeTypes: $mimeTypes[$extension] ?? [],
        uploadPath: sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'file-uploader-example',
        pathType: FileUploader::PATH_ABSOLUTE,
        createAuditTrace: isset($_POST['audit']) && $_POST['audit'] === '1',
        maxFileSize: 5 * 1024 * 1024
    );
    if(!$result['ok']) http_response_code(400);

    // The browser needs the filename and messages, not the server's filesystem path.
    unset($result['uploaded_path']);
    echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
} catch(Throwable $e) {
    error_log('Uploader example: ' . $e);
    fail(500, 'Ocurrió un error en el servidor. Inténtalo de nuevo o contacta al administrador.');
}
