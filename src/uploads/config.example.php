<?php
declare(strict_types=1);

/** Configure these paths outside the web root. The public URL must be mapped to working_root. */
return [
    'working_root' => dirname(__DIR__, 3) . '/quepex-attachments',
    'audit_root' => dirname(__DIR__, 3) . '/quepex-upload-audit',
    'public_url' => '/attachments',
    'collision' => 'version', // server policy: version or replace
    'create_audit' => true,   // server policy; audit copies are retained forever
    'max_bytes' => 100 * 1024 * 1024,
    // Supply an application-specific callable in a private configuration file. It must
    // verify the authenticated author, CSRF protection and access to this article,
    // and return the author's stable identifier, or false. Never trust request fields.
    'authorize' => null,
];
