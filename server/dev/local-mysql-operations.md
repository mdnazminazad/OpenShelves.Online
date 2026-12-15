# Local MySQL status and operations

Checked on 2026-12-10. MySQL 8.4.11 is listening on `127.0.0.1:3306` (PID 16320). The configured database connection passed `SELECT 1`; the schema contains 20 tables. The API health endpoint at `http://127.0.0.1:5000/health` returned HTTP 200 with `{"ok":true}`.

The tables are:

- `__drizzle_migrations`
- `activity_log`
- `authors`
- `book_authors`
- `book_documents`
- `book_files`
- `book_links`
- `book_tags`
- `books`
- `categories`
- `error_log`
- `homepage_versions`
- `media`
- `password_resets`
- `recovery_codes`
- `sessions`
- `settings`
- `tags`
- `users`
- `visual_versions`

## Start and stop without port conflicts

Double-click `run-local.bat` to start the local stack. It checks ports 3306, 5000, and 3000, reuses the expected MySQL/Node listeners, and starts only missing services. It stops with an error if a required port belongs to an unexpected process. The MySQL script also has its own duplicate-start guard.

To stop only MySQL, press **Ctrl+C once** in the `OpenShelves MySQL` PowerShell window and wait for MySQL to report `Shutdown complete`. Do not use `taskkill` or delete database files. After it has stopped, run `run-local.bat` again; the API and frontend will be left alone if they are still listening.

## Create a backup

From the repository folder, run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\server\dev\backup-local.ps1"
```

The script calls the project's backup routine. It writes a timestamped, gzipped SQL dump for every database table and mirrors uploaded media into `server\backups\`. It validates the new gzip file and keeps at least 14 dumps, increasing that limit when needed so it does not prune existing dumps. The SQL dump is compressed but not encrypted; keep the backup folder protected and copy backups to a separate encrypted drive or storage location.