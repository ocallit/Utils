<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
function reply(int $status, array $data): never { http_response_code($status); echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE); exit; }
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') reply(405, ['ok'=>false, 'message'=>'Use POST to verify sign-in.']);
$project = getenv('QUEPEX_FIREBASE_PROJECT_ID');
$autoload = dirname(__DIR__, 2) . '/vendor/autoload.php';
if (!$project || !is_file($autoload)) reply(503, ['ok'=>false, 'message'=>'Sign-in verification is not configured.']);
require $autoload;
if (!class_exists(\Kreait\Firebase\Factory::class)) reply(503, ['ok'=>false, 'message'=>'Sign-in verification is not installed.']);
$authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
if (!preg_match('/\ABearer ([A-Za-z0-9_.-]{1,16384})\z/', $authorization, $matches)) reply(401, ['ok'=>false, 'message'=>'A Firebase sign-in token is required.']);
try {
    $auth = (new \Kreait\Firebase\Factory())->withProjectId($project)->createAuth();
    $token = $auth->verifyIdToken($matches[1]);
    $claims = $token->claims();
    $readString = static function (string $key) use ($claims): ?string {
        $value = $claims->get($key, null);
        return is_string($value) ? $value : null;
    };
    // Future integration: store the verified identity and establish a PHP session.
    reply(200, ['ok'=>true, 'user'=>[
        'authId'=>$readString('sub'), 'name'=>$readString('name'), 'photoURL'=>$readString('picture'),
        'email'=>$readString('email'), 'emailVerified'=>$claims->get('email_verified', false) === true,
    ]]);
} catch (\Kreait\Firebase\Exception\Auth\FailedToVerifyToken $e) {
    reply(401, ['ok'=>false, 'message'=>'Your sign-in could not be verified. Please sign in again.']);
} catch (Throwable $e) {
    error_log('Quepex Firebase verification failed: ' . get_class($e));
    reply(503, ['ok'=>false, 'message'=>'Sign-in verification is temporarily unavailable. Please try again.']);
}
