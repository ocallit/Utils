# File uploader

`ocallit\Util\Uploader\FileUploader` processes PHP multipart uploads. It does not provide an HTTP endpoint or authorize users; the calling application must do both.

```php
use ocallit\Util\Uploader\FileUploader;

// Load the Composer autoloader, or require __DIR__ . '/FileUploader.php'.
$uploader = new FileUploader();
$result = $uploader->upload(
    fileKey: 'document',                    // <input type="file" name="document">
    validExtensions: ['pdf'],               // lowercase, without dots
    validMimeTypes: ['application/pdf'],    // detected from file contents
    uploadPath: '/private/uploads',
    pathType: FileUploader::PATH_ABSOLUTE,
    maxFileSize: 10 * 1024 * 1024
);

if (!$result['ok']) {
    echo htmlspecialchars($result['error_message'], ENT_QUOTES, 'UTF-8');
} else {
    $name = $result['uploaded_filename'];
    $directory = $result['uploaded_path'];
}
```

Use `enctype="multipart/form-data"` in the form. `validMimeTypes` defaults to an empty array, which disables MIME checking; supply a content-type allowlist. Raster web images are checked against their extensions. SVGs are identified by MIME only, not sanitized: do not allow untrusted SVGs unless your application handles their active content safely. File-type checks do not scan for malware.

`pathType` can also be `PATH_FROM_WEB_ROOT` (the default) or `PATH_FROM_SCRIPT`. Paths are trusted server configuration. The directory is created if needed. By default existing names receive `_001`, `_002`, etc.; set `allowOverwrite: true` to replace. `forcedName` omits the extension. Audit copies are **off by default**; set `createAuditTrace: true` to save one in the same directory. If that copy fails, the upload continues: the result includes `audit_warning` and the failure is logged. The caller may report the warning to an administrator without interrupting the user. Audit copies are not private backups and need their own retention policy. The uploader uses `.upload.lock` in the destination to coordinate its own uploads.

`isRequired: false` treats an absent file as success with an empty `uploaded_filename`; real upload errors still fail. A single file returns one result array; a `name="document[]"` input with multiple files returns one result array per file. Multiple uploads ignore `forcedName`. Each result has `ok`, `error`, `error_message`, `uploaded_filename`, `uploaded_extension`, `uploaded_path`, `user_uploaded_name`, and `file_size`. Failures include a user-facing Spanish message. The uploader returns messages; the caller must display or send them. Escape messages when inserting them into HTML.

Set PHP's `upload_max_filesize`, `post_max_size`, `max_file_uploads` and temporary directory in server configuration **before** the request. The application limit cannot override PHP's limits. Protect upload endpoints with authentication, authorization and CSRF protection; serve uploads from a location where scripts cannot execute. Filesystem permissions and SVG handling require deployment-specific configuration.

Run the unit tests from `Util` with `php tools/phpunit-12.2.7.phar --no-configuration src/Uploader/FileUploaderTest.php`. `advanced_file_validation.php` is a separate demonstration and is not called by the uploader.

For a working form and backend, see [example/README.md](example/README.md).
