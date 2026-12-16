<?php
declare(strict_types=1);

use PHPUnit\Framework\TestCase;
use ocallit\Util\Uploader\FileUploader;
require_once __DIR__ . "/FileUploader.php";
require_once __DIR__ . "/UploaderMock.php";
/**
 * @covers \ocallit\Util\Uploader\FileUploader
 */
final class FileUploaderTest extends TestCase
{
    private UploaderMock $uploader;

    protected function setUp(): void
    {

        $this->uploader = new UploaderMock();
    }

    public function testGetFormEnctype(): void
    {
        $this->assertSame('multipart/form-data', $this->uploader->getFormEnctype());
    }

    public function testGetMaxFileSizeInput(): void
    {
        $html = $this->uploader->getMaxFileSizeInput(5000000);
        $this->assertStringContainsString('name="MAX_FILE_SIZE"', $html);
        $this->assertStringContainsString('5000000', $html);
    }

    public function testGetAcceptAttribute(): void
    {
        $ext = ['jpg', 'png'];
        $expected = 'image/jpeg,image/png,.jpg,.png';
        $this->assertSame($expected, $this->uploader->getAcceptAttribute($ext));
    }

    public function testResolveUploadPathConstants(): void
    {
        $base = 'uploads/test';
        $this->assertStringEndsWith($base, $this->uploader->callResolveUploadPath($base, FileUploader::PATH_FROM_SCRIPT));
        $oldRoot = $_SERVER['DOCUMENT_ROOT'] ?? null;
        $_SERVER['DOCUMENT_ROOT'] = sys_get_temp_dir();
        $this->assertStringEndsWith($base, $this->uploader->callResolveUploadPath($base, FileUploader::PATH_FROM_WEB_ROOT));
        if($oldRoot === null) unset($_SERVER['DOCUMENT_ROOT']); else $_SERVER['DOCUMENT_ROOT'] = $oldRoot;
        $abs = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'abc';
        $this->assertSame($abs, $this->uploader->callResolveUploadPath($abs, FileUploader::PATH_ABSOLUTE));
    }

    public function testNormalizeFilesArraySingleAndMultiple(): void
    {
        $single = ['name' => 'a.jpg', 'type' => 'image/jpeg', 'tmp_name' => '/tmp/x', 'error' => 0, 'size' => 123];
        $multi = ['name' => ['a.jpg', 'b.jpg'], 'type' => ['image/jpeg', 'image/jpeg'], 'tmp_name' => ['/tmp/x', '/tmp/y'], 'error' => [0, 0], 'size' => [123, 456]];

        $resSingle = $this->uploader->callNormalizeFilesArray($single);
        $this->assertCount(1, $resSingle);

        $resMulti = $this->uploader->callNormalizeFilesArray($multi);
        $this->assertCount(2, $resMulti);
    }

    public function testConvertToBytes(): void
    {
        $this->assertSame(2048, $this->uploader->callConvertToBytes('2K'));
        $this->assertSame(3145728, $this->uploader->callConvertToBytes('3M'));
        $this->assertSame(1073741824, $this->uploader->callConvertToBytes('1G'));
    }

    public function testSanitizeFilename(): void
    {
        $badNames = ['..\secret\file.txt', '/etc/passwd', 'bad|name.jpg', 'a>b.txt'];
        foreach ($badNames as $name) {
            $clean = $this->uploader->callSanitizeFilename($name);
            $this->assertMatchesRegularExpression('/^[a-zA-Z0-9._-]+$/', $clean);
        }
    }

    public function testValidateExtension(): void
    {
        $this->assertTrue($this->uploader->callValidateExtension('jpg', FileUploader::EXT_IMAGES));
        $this->assertFalse($this->uploader->callValidateExtension('exe', FileUploader::EXT_IMAGES));
        $this->assertFalse($this->uploader->callValidateExtension('jpg.exe', FileUploader::EXT_IMAGES));
    }

    public function testValidateMimeType(): void
    {
        $this->assertTrue($this->uploader->callValidateMimeType(__FILE__, ['text/x-php', 'application/octet-stream']));
        $this->assertFalse($this->uploader->callValidateMimeType(__FILE__, ['image/png']));
    }

    public function testGetUploadErrorMessage(): void
    {
        $this->assertStringContainsString('límite del servidor', $this->uploader->callGetUploadErrorMessage(1));
        $this->assertStringContainsString('error desconocido', $this->uploader->callGetUploadErrorMessage(99));
    }

    public function testUploadErrorsAreNotMistakenForOptionalFiles(): void
    {
        $_FILES['document'] = ['name' => 'a.pdf', 'tmp_name' => '', 'error' => UPLOAD_ERR_INI_SIZE, 'size' => 0];
        $result = $this->uploader->upload('document', ['pdf'], uploadPath: sys_get_temp_dir(), pathType: FileUploader::PATH_ABSOLUTE, isRequired: false);
        $this->assertFalse($result['ok']);
        $this->assertSame(UPLOAD_ERR_INI_SIZE, $result['error']);
        $this->assertStringContainsString('límite', $result['error_message']);
        $_FILES['document']['error'] = UPLOAD_ERR_NO_FILE;
        $this->assertTrue($this->uploader->upload('document', ['pdf'], isRequired: false)['ok']);
        unset($_FILES['document']);
    }

    public function testInvalidPathReturnsError(): void
    {
        $_FILES['document'] = ['name' => 'a.pdf', 'tmp_name' => 'tmp', 'error' => UPLOAD_ERR_OK, 'size' => 1];
        $result = $this->uploader->upload('document', ['pdf'], uploadPath: 'relative', pathType: FileUploader::PATH_ABSOLUTE);
        $this->assertFalse($result['ok']);
        $this->assertSame(108, $result['error']);
        unset($_FILES['document']);
    }

    public function testFormatFileSize(): void
    {
        $this->assertSame('1000.00 B', $this->uploader->formatFileSize(1000));
        $this->assertSame('1.00 KB', $this->uploader->formatFileSize(1024));
    }

    public function testDangerousDoubleExtensions(): void
    {
        $this->assertTrue($this->uploader->hasDangerousDoubleExtension('document.PHP.jpg'));
        $this->assertFalse($this->uploader->hasDangerousDoubleExtension('document.final.jpg'));
    }

    public function testOversizedRequestIsNotTreatedAsOptional(): void
    {
        $previous = $_SERVER['CONTENT_LENGTH'] ?? null;
        $_SERVER['CONTENT_LENGTH'] = (string)($this->uploader->callConvertToBytes((string)ini_get('post_max_size')) + 1);
        $result = $this->uploader->upload('missing', ['pdf'], isRequired: false);
        if($previous === null) unset($_SERVER['CONTENT_LENGTH']); else $_SERVER['CONTENT_LENGTH'] = $previous;
        if($this->uploader->callConvertToBytes((string)ini_get('post_max_size')) === 0) {
            $this->markTestSkipped('PHP post_max_size is unlimited.');
        }
        $this->assertFalse($result['ok']);
        $this->assertSame(UPLOAD_ERR_INI_SIZE, $result['error']);
    }
}
