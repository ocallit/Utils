<?php
declare(strict_types=1);

final class UploadFailure extends RuntimeException
{
    public function __construct(public readonly int $errorNumber, string $message, public readonly int $httpStatus = 400)
    { parent::__construct($message); }
}

final class ArticleUpload
{
    private const TYPES = [
        'jpg'=>['image/jpeg'], 'jpeg'=>['image/jpeg'], 'png'=>['image/png'], 'gif'=>['image/gif'],
        'webp'=>['image/webp'], 'avif'=>['image/avif'],
        'mp4'=>['video/mp4'], 'webm'=>['video/webm','audio/webm'], 'mov'=>['video/quicktime'],
        'mp3'=>['audio/mpeg'], 'wav'=>['audio/wav','audio/x-wav','audio/vnd.wave'], 'ogg'=>['audio/ogg','video/ogg','application/ogg'],
        'pdf'=>['application/pdf'],
        'docx'=>['application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/zip'],
        'xlsx'=>['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/zip'],
        'pptx'=>['application/vnd.openxmlformats-officedocument.presentationml.presentation','application/zip'],
        'txt'=>['text/plain'], 'csv'=>['text/plain','text/csv'],
    ];
    public function __construct(private readonly array $config) {}

    public function upload(array $file, string $articleId, string $destination, string $authorId): array
    {
        if (!preg_match('/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/i', $articleId)) {
            throw new UploadFailure(1001, 'The article ID is invalid. Save the article and try again.');
        }
        if (!in_array($destination, ['article', 'anexo'], true)) throw new UploadFailure(1002, 'The upload destination is invalid.');
        $code = (int)($file['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($code !== UPLOAD_ERR_OK) {
            [$number, $message] = match ($code) {
                UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => [1101, 'The file is larger than the server allows.'],
                UPLOAD_ERR_PARTIAL => [1102, 'The upload was incomplete. Please try again.'],
                UPLOAD_ERR_NO_FILE => [1103, 'No file was received. Please choose a file.'],
                UPLOAD_ERR_NO_TMP_DIR => [1104, 'The server upload folder is unavailable.'],
                UPLOAD_ERR_CANT_WRITE => [1105, 'The server could not write the uploaded file; storage may be full.'],
                UPLOAD_ERR_EXTENSION => [1106, 'A server extension stopped the upload.'],
                default => [1107, 'The upload failed due to an unexpected server error.'],
            };
            throw new UploadFailure($number, $message);
        }
        $tmp = (string)($file['tmp_name'] ?? '');
        if (!is_uploaded_file($tmp)) throw new UploadFailure(1108, 'The server could not verify the uploaded file.');
        $size = filesize($tmp);
        if ($size === false) throw new UploadFailure(1109, 'The server could not read the uploaded file.');
        if ($size > (int)$this->config['max_bytes']) throw new UploadFailure(1101, 'The file exceeds the configured upload size limit.');
        $original = (string)($file['name'] ?? '');
        $name = $this->safeName($original);
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        if (!isset(self::TYPES[$ext])) throw new UploadFailure(1201, 'This file type is not allowed.');
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($tmp);
        if (!is_string($mime) || !in_array($mime, self::TYPES[$ext], true)) throw new UploadFailure(1202, 'The file contents do not match an allowed file type.');
        $policy = $this->config['collision'] ?? '';
        if (!in_array($policy, ['version', 'replace'], true)) throw new UploadFailure(1501, 'The server upload policy is not configured correctly.', 500);
        $root = rtrim((string)$this->config['working_root'], '/\\');
        $auditRoot = rtrim((string)$this->config['audit_root'], '/\\');
        $dir = $root . '/' . $articleId . '/' . $destination;
        $auditDir = $auditRoot . '/' . $articleId . '/' . $destination;
        $this->ensureDirectory($root, 0750);
        $this->ensureDirectory($root . '/' . $articleId, 0750);
        $this->ensureDirectory($dir, 0750);
        if (!empty($this->config['create_audit'])) {
            $this->ensureDirectory($auditRoot, 0700);
            $this->ensureDirectory($auditRoot . '/' . $articleId, 0700);
            $this->ensureDirectory($auditDir, 0700);
        }
        $lock = @fopen($dir . '/.upload.lock', 'c');
        if (!$lock || !flock($lock, LOCK_EX)) throw new UploadFailure(1301, 'The server could not reserve the upload folder. Please try again.', 500);
        if (!@chmod($dir . '/.upload.lock', 0600)) { flock($lock, LOCK_UN); fclose($lock); throw new UploadFailure(1306, 'The server could not set safe upload permissions.', 500); }
        $stage = null; $audit = null; $auditMeta = null; $committed = false;
        try {
            $base = pathinfo($name, PATHINFO_FILENAME);
            $chosen = $name;
            if ($policy === 'version') {
                for ($i = 2; file_exists($dir . '/' . $chosen); $i++) $chosen = $base . '_' . sprintf('%02d', $i) . '.' . $ext;
            }
            $stage = tempnam($dir, '.upload-');
            if ($stage === false || !move_uploaded_file($tmp, $stage)) throw new UploadFailure(1302, 'The server could not save the upload; storage may be full or unavailable.', 500);
            $this->setPermissions($stage, 0640);
            if (!empty($this->config['create_audit'])) {
                for ($i = 1; ; $i++) {
                    $auditName = $base . '_audit_' . sprintf('%02d', $i) . '.' . $ext;
                    $audit = $auditDir . '/' . $auditName;
                    if (!file_exists($audit) && !file_exists($audit . '.json')) break;
                }
                if (!copy($stage, $audit)) throw new UploadFailure(1303, 'The audit copy could not be saved; storage may be full. The upload was not applied.', 500);
                $this->setPermissions($audit, 0600);
                $auditMeta = $audit . '.json';
                $metadata = json_encode(['original_name'=>$original, 'stored_name'=>$chosen, 'article_id'=>$articleId, 'destination'=>$destination, 'author_id'=>$authorId, 'uploaded_at'=>gmdate('c'), 'mime'=>$mime, 'size'=>$size], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
                if (file_put_contents($auditMeta, $metadata, LOCK_EX) === false) throw new UploadFailure(1303, 'The audit record could not be saved; storage may be full. The upload was not applied.', 500);
                $this->setPermissions($auditMeta, 0600);
            }
            if (!rename($stage, $dir . '/' . $chosen)) throw new UploadFailure(1304, 'The file could not be published; storage may be full or unavailable.', 500);
            $committed = true;
            return ['ok'=>true, 'location'=>rtrim((string)$this->config['public_url'], '/') . '/' . rawurlencode($articleId) . '/' . $destination . '/' . rawurlencode($chosen), 'name'=>$chosen, 'original_name'=>$original, 'size'=>$size, 'mime'=>$mime];
        } finally {
            if (!$committed) { if ($stage && is_file($stage)) @unlink($stage); if ($audit && is_file($audit)) @unlink($audit); if ($auditMeta && is_file($auditMeta)) @unlink($auditMeta); }
            flock($lock, LOCK_UN); fclose($lock);
        }
    }
    private function safeName(string $name): string
    {
        $name = basename(str_replace('\\', '/', $name));
        $name = preg_replace('/[^\pL\pN._-]+/u', '_', $name) ?? '';
        $name = trim($name, '._-');
        if ($name === '' || strlen($name) > 180 || !str_contains($name, '.')) throw new UploadFailure(1203, 'The filename is invalid or too long. Please rename the file and try again.');
        return $name;
    }
    private function ensureDirectory(string $path, int $mode): void
    {
        if (is_dir($path)) return; // Existing deployment directories are administrator-managed.
        if (!@mkdir($path, $mode, true)) {
            if (is_dir($path)) return; // Another request created it.
            throw new UploadFailure(1305, 'The server could not create the upload folder; storage may be full or unavailable.', 500);
        }
        $this->setPermissions($path, $mode);
    }
    private function setPermissions(string $path, int $mode): void
    {
        if (!@chmod($path, $mode)) throw new UploadFailure(1306, 'The server could not set safe upload permissions. Please contact the site administrator.', 500);
    }
}
