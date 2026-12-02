<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
$config = ['apiKey' => getenv('QUEPEX_FIREBASE_API_KEY') ?: '', 'authDomain' => getenv('QUEPEX_FIREBASE_AUTH_DOMAIN') ?: '', 'projectId' => getenv('QUEPEX_FIREBASE_PROJECT_ID') ?: '', 'appId' => getenv('QUEPEX_FIREBASE_APP_ID') ?: ''];
if (in_array('', $config, true)) { http_response_code(503); echo json_encode(['error'=>'Google sign-in is not configured yet.']); exit; }
echo json_encode($config, JSON_UNESCAPED_SLASHES);
