<?php
declare(strict_types=1);
if (!isset($uploadDestination) || !in_array($uploadDestination, ['article', 'anexo'], true)) { http_response_code(404); exit; }
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
require __DIR__ . '/ArticleUpload.php';
try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') throw new UploadFailure(1401, 'Please send the upload using POST.', 405);
    $configPath = getenv('QUEPEX_UPLOAD_CONFIG');
    if (!$configPath || !is_file($configPath)) throw new UploadFailure(1501, 'Uploads are not configured. Please contact the site administrator.', 503);
    $config = require $configPath;
    if (!is_array($config) || !is_callable($config['authorize'] ?? null)) throw new UploadFailure(1501, 'Upload authorization is not configured. Please contact the site administrator.', 503);
    $articleId = (string)($_POST['article_id'] ?? '');
    $authorId = ($config['authorize'])($articleId);
    if (!is_string($authorId) || $authorId === '') throw new UploadFailure(1403, 'You are not authorized to upload files for this article.', 403);
    $result = (new ArticleUpload($config))->upload($_FILES['file'] ?? [], $articleId, $uploadDestination, $authorId);
    echo json_encode($uploadDestination === 'article' ? ['location' => $result['location']] : $result, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (UploadFailure $e) {
    http_response_code($e->httpStatus);
    echo json_encode(['ok'=>false, 'error_number'=>$e->errorNumber, 'message'=>$e->getMessage()], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
} catch (Throwable $e) {
    error_log('Quepex upload error: ' . $e);
    http_response_code(500);
    echo json_encode(['ok'=>false, 'error_number'=>1500, 'message'=>'The upload could not be completed because of a server error. Please try again or contact the site administrator.']);
}
