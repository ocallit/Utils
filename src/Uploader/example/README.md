# Local upload example

From the `Util` directory, start PHP's development server:

```sh
php -d upload_max_filesize=5M -d post_max_size=6M -S 127.0.0.1:8000 -t src/Uploader/example
```

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/). Select a PDF, TXT, JPG or PNG up to 5 MiB, optionally enable the audit copy, and submit. The page shows the filename or the error returned by the uploader. An audit failure is shown as a warning and does not prevent a successful upload.

Files and optional audit copies are saved in `file-uploader-example` inside PHP's system temporary directory, not in this example folder. Uploading the same name again adds a numbered suffix. Remove those files when you no longer need them.

`index.php` provides the form and `upload.php` calls `FileUploader`. The example is restricted to localhost and is for development; a real application needs its own authentication, authorization and storage policy.
