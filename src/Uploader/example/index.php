<?php
declare(strict_types=1);

// This example is intended for the local PHP development server only.
if(!in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], TRUE)) {
    http_response_code(403);
    exit('Este ejemplo solo está disponible en el equipo local.');
}
session_name('UploaderExample');
session_save_path(sys_get_temp_dir());
session_start();
$_SESSION['uploader_example_token'] ??= bin2hex(random_bytes(32));
$token = htmlspecialchars($_SESSION['uploader_example_token'], ENT_QUOTES, 'UTF-8');
?>
<!doctype html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Ejemplo de subida de archivos</title>
    <style>
        body { font-family: system-ui, sans-serif; color: #172033; background: #f4f6f9; margin: 0; padding: 32px 16px; }
        main { max-width: 560px; margin: auto; background: white; border: 1px solid #dce2eb; border-radius: 12px; padding: 24px; }
        h1 { font-size: 1.45rem; margin-top: 0; }
        p, small { line-height: 1.5; }
        label { display: block; margin: 20px 0 8px; font-weight: 600; }
        input[type=file] { max-width: 100%; }
        .checkbox { font-weight: 400; }
        button { padding: 10px 18px; border: 0; border-radius: 6px; background: #2056b3; color: white; cursor: pointer; }
        button:disabled { opacity: .6; cursor: wait; }
        #message { margin-top: 20px; white-space: pre-wrap; overflow-wrap: anywhere; }
        .success { color: #17633b; }
        .error { color: #a32424; }
    </style>
</head>
<body>
<main>
    <h1>Subir un archivo</h1>
    <p>Selecciona un PDF, archivo de texto, JPG o PNG de hasta 5 MB.</p>
    <form id="upload-form" action="upload.php" method="post" enctype="multipart/form-data">
        <input type="hidden" name="token" value="<?= $token ?>">
        <label for="document">Archivo</label>
        <input id="document" name="document" type="file" accept=".pdf,.txt,.jpg,.jpeg,.png" required>
        <label class="checkbox"><input type="checkbox" name="audit" value="1"> Crear copia de auditoría (opcional)</label>
        <button type="submit">Subir archivo</button>
    </form>
    <p id="message" role="status" aria-live="polite"></p>
    <noscript>Activa JavaScript para usar este ejemplo.</noscript>
</main>
<script>
    const form = document.getElementById('upload-form');
    const message = document.getElementById('message');
    const button = form.querySelector('button');

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        button.disabled = true;
        message.className = '';
        message.textContent = 'Subiendo archivo…';
        try {
            const response = await fetch(form.action, {
                method: 'POST',
                headers: { 'X-CSRF-Token': form.elements.token.value },
                body: new FormData(form)
            });
            const result = await response.json();
            if(!response.ok || !result.ok) {
                message.className = 'error';
                message.textContent = result.error_message || 'No se pudo subir el archivo.';
                return;
            }
            message.className = 'success';
            message.textContent = `Archivo guardado: ${result.uploaded_filename}`;
            if(result.audit_warning) message.textContent += `\n${result.audit_warning}`;
            form.reset();
        } catch(error) {
            message.className = 'error';
            message.textContent = 'No se pudo conectar con el servidor. Inténtalo de nuevo.';
        } finally {
            button.disabled = false;
        }
    });
</script>
</body>
</html>
