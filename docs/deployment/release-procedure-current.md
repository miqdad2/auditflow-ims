# AuditFlow ISO — Release Procedure (current production layout)

| | |
|---|---|
| Deployed production commit | `e938e37` (Units 67–80) |
| Active release folder (rollback target, never modified) | `C:\AuditFlow_IMS\releases\e938e37` |
| Original repository (kept as is; not used to serve) | `C:\AuditFlow_IMS\app\auditflow-ims` |
| Next release folder | `C:\AuditFlow_IMS\releases\<new-commit>` (new sibling folder) |
| AuditFlow PM2 processes (the only ones touched) | `auditflow-api`, `auditflow-web` |

This replaces the `C:\RecafcoServer\...` paths in `company-server-update.md`. The backup, baseline and smoke-test checklists in this folder still apply.

## Release contents: Units 81–82 (this release)

- **Migrations:** none. The schema is identical to e938e37; e938e37 already contains `20261216000000_add_notification_preferences`.
- **Required environment variables:** none new. Optional (defaults in brackets): `EXPIRY_MONITOR_INTERVAL_MINUTES` [60; `0`/`off` disables] and `EXPIRY_MONITOR_STARTUP_DELAY_SECONDS` [20].
- **Behaviour on first start:** the API starts the automatic expiry monitor. About 20 s after start it sends the reminders that are currently due, once each (see step 4b for an exact read-only estimate).

---

## 0. Ground rules (every step)

- Only ever name `auditflow-api` or `auditflow-web` in PM2 commands. Never run `pm2 restart all`, `pm2 stop all`, `pm2 delete all`, `pm2 kill`, `pm2 update`, `pm2 reload all` or `pm2 resurrect`.
- Never kill Node globally (`taskkill /im node.exe`, `Stop-Process -Name node`). Never restart PostgreSQL, Caddy or the VM. FMP, MMS, HRMS and Factory Performance keep running untouched.
- Production keeps its own database, `.env` files and upload folder. Never copy a local database, dump, `.env`, test account, screenshot or `uploads` folder to the server. Only source code at the released commit is deployed.
- Never run `prisma migrate reset`, `prisma db push`, the seed, or destructive SQL.
- Never paste connection strings, passwords or tokens into tickets or chats. `pm2 describe` / `pm2 env` show environment variables. The scripts below print only safe fields.
- Do not modify `C:\AuditFlow_IMS\releases\e938e37` or `C:\AuditFlow_IMS\app\auditflow-ims`.

---

## 1. Read-only discovery (record before changing anything)

```powershell
New-Item -ItemType Directory -Force C:\AuditFlow_IMS\backups | Out-Null
$ts = Get-Date -Format 'yyyyMMdd-HHmm'
# The diagnostic is read-only (SELECT in a READ ONLY transaction; pm2 jlist/logs; scheduled-task listing).
powershell -NoProfile -ExecutionPolicy Bypass -File <new release>\scripts\diagnose-notifications.ps1 `
    -AppDir C:\AuditFlow_IMS\releases\e938e37 > "C:\AuditFlow_IMS\backups\diag-before-$ts.txt"
pm2 list > "C:\AuditFlow_IMS\backups\pm2-before-$ts.txt"
$pm2Home = if ($env:PM2_HOME) { $env:PM2_HOME } else { "$env:USERPROFILE\.pm2" }
Copy-Item "$pm2Home\dump.pm2" "C:\AuditFlow_IMS\backups\dump.pm2.before-$ts"   # copy only
```

You can run the diagnostic from step 3's new folder once it is cloned, or copy just the script to a temp folder first.

Record:

| Item | Shown in | Used in |
|---|---|---|
| `cwd`, `script`, `runs-this-release=True` of both AuditFlow processes | PM2 processes | step 6 (start commands) |
| Port of each process (`PORT` in `apps\api\.env`; web `-p` argument) | `.env` / start arguments | step 6 |
| Resolved upload folder + file count; WARNING if inside the release folder | Upload storage | steps 3, 7 |
| Scheduled task(s) mentioning AuditFlow (daily backup) and whether they refer to `releases\e938e37` | Scheduled tasks | step 6b |
| `notification_preferences` present | last DB section | step 5 |
| Status and restart count of every other PM2 application | PM2 processes | step 7 |

---

## 2. Backups (mandatory)

```powershell
pg_dump -U postgres -d auditflow_ims -F c -f "C:\AuditFlow_IMS\backups\auditflow_ims-$ts.dump"
pg_restore --list "C:\AuditFlow_IMS\backups\auditflow_ims-$ts.dump" | Select-Object -First 5
robocopy "<upload folder from step 1>" "C:\AuditFlow_IMS\backups\uploads-$ts" /E /NFL /NDL /NJH /NJS
```

Stop if the dump is empty, if `pg_restore --list` fails, or if the file counts differ. Use the database name the diagnostic reported.

---

## 3. Prepare the new release folder (the live site keeps running)

```powershell
$new = '<new-commit>'                       # e.g. the short hash of the approved commit
$rel = "C:\AuditFlow_IMS\releases\$new"
$origin = git -C C:\AuditFlow_IMS\app\auditflow-ims remote get-url origin   # read-only
git clone $origin $rel
git -C $rel checkout $new
git -C $rel log --oneline -1                # must show the approved commit

# Production configuration: COPY from the active release (never move, never edit the originals)
Copy-Item C:\AuditFlow_IMS\releases\e938e37\apps\api\.env   "$rel\apps\api\.env"
Copy-Item C:\AuditFlow_IMS\releases\e938e37\packages\db\.env "$rel\packages\db\.env" -ErrorAction SilentlyContinue
Get-ChildItem C:\AuditFlow_IMS\releases\e938e37\apps\web -Filter '.env*' | Copy-Item -Destination "$rel\apps\web\"
```

**Shared upload storage.** If step 1 warned that uploads live inside `releases\e938e37`, set an absolute `UPLOAD_DIR` in the new copy `$rel\apps\api\.env` only. Example: `UPLOAD_DIR=C:\AuditFlow_IMS\releases\e938e37\uploads`, using the exact resolved path from step 1. Never copy, move or delete the upload folder.

---

## 4. Install and build in the new folder

```powershell
cd $rel
pnpm install --frozen-lockfile
pnpm --filter @auditflow/db exec prisma generate
pnpm --filter @auditflow/shared build
pnpm --filter api build
pnpm --filter web build
```

Stop on any error.

### 4b. Exact first-scan estimate (read-only)

```powershell
cd "$rel\apps\api"
node dist/scripts/expiry-dry-run.js
```

This runs the real monitor rules against production data through a connection opened with `default_transaction_read_only=on`, so PostgreSQL rejects any write. It starts no server or scheduler and prints counts only:

- "WOULD SEND NOW": the number of reminders the first automatic scan will create;
- by milestone, by record type and by recipient role;
- the most reminders any single user will get.

Each reminder is stored per user, record, milestone and expiry date. Later scans therefore send nothing again; they only send when a record reaches its next milestone or its expiry date changes.

Confirm the numbers are acceptable before continuing. If they are not, set `EXPIRY_MONITOR_INTERVAL_MINUTES=0` in `$rel\apps\api\.env` to release without the scheduler for now.

Run the diagnostic against `$rel` too, and confirm the same upload folder and file count as step 1.

---

## 5. Database migrations

```powershell
cd "$rel\packages\db"
pnpm exec prisma migrate status
```

Expected for Units 81–82: "Database schema is up to date". If an additive migration from an earlier release is unexpectedly pending, apply it with `pnpm exec prisma migrate deploy`, and only after step 2. Never reset, push or seed.

---

## 6. Switch only the two AuditFlow processes

Reproduce the start commands recorded in step 1; only the folder changes. Example, when step 1 showed `script=…\apps\api\dist\main.js` / `cwd=…\apps\api` and the web process runs `next start -p 3000`:

```powershell
pm2 stop auditflow-web
pm2 stop auditflow-api
pm2 delete auditflow-api
pm2 delete auditflow-web
pm2 start "$rel\apps\api\dist\main.js" --name auditflow-api --cwd "$rel\apps\api"
pm2 start "$rel\apps\web\node_modules\next\dist\bin\next" --name auditflow-web --cwd "$rel\apps\web" -- start -p 3000
```

Persist the new AuditFlow entries for reboot, and prove that nothing else changed:

```powershell
pm2 save
powershell -NoProfile -ExecutionPolicy Bypass -File "$rel\scripts\pm2-dump-compare.ps1" `
    -Before "C:\AuditFlow_IMS\backups\dump.pm2.before-$ts" -After "$pm2Home\dump.pm2"
```

Exit code 0 / "only AuditFlow entries changed" is required. If another application is reported as changed, it had unsaved runtime changes that `pm2 save` would make permanent. In that case:

1. Copy `dump.pm2.before-$ts` back over `$pm2Home\dump.pm2`.
2. Leave the running processes as they are.
3. Resolve it with that application's owner before saving.

The running AuditFlow processes are unaffected either way.

### 6b. Daily backup source paths (AuditFlow only)

The diagnostic lists the scheduled tasks whose action mentions AuditFlow. `scripts\backup.ps1` defaults its uploads source to `<script folder>\..\uploads`. If the AuditFlow backup task runs a script or folder inside `releases\e938e37`, update **only that task**:

- point it at the new release's `scripts\backup.ps1`;
- pass the shared upload folder explicitly: `-UploadsDir "<upload folder from step 1>"`.

```powershell
$task = Get-ScheduledTask -TaskName '<AuditFlow backup task name>'
$task.Actions[0].Arguments   # review the current arguments first
# Build the new arguments from the reviewed ones, replacing only the AuditFlow paths:
Set-ScheduledTask -TaskName '<AuditFlow backup task name>' `
    -Action (New-ScheduledTaskAction -Execute $task.Actions[0].Execute -Argument '<reviewed arguments with the new paths>' -WorkingDirectory "$rel")
```

Do not change the schedule, account, other actions, or any task belonging to other applications. Run the task once (`Start-ScheduledTask`) and check that its log shows both the database dump and the uploads archive.

---

## 7. Verify

1. `pm2 list`: `auditflow-api` and `auditflow-web` are online. Every other application has the **same status and restart count** as in `pm2-before-$ts.txt`.
2. The diagnostic against `$rel` shows:
   - `runs-this-release=True`;
   - the same upload folder and file count;
   - "automatic expiry monitor PRESENT";
   - "Duplicate automatic reminders" = 0.
3. Within ~30 s, `pm2 logs auditflow-api --nostream --lines 200` shows:
   - `[ExpiryMonitor] Automatic expiry monitoring every 60 min`;
   - `Expiry scan (startup): … N sent, … 0 failures`, where N ≈ the step 4b estimate (lower if users opted out of optional reminders).
4. Running `node dist/scripts/expiry-dry-run.js` again shows "WOULD SEND NOW: 0".
5. Smoke test (`post-deploy-smoke-test.md`) plus:
   - **Login page:** "RECAFCO Internal ISO Audit System", no logo above Sign in, current year in the copyright.
   - **Header and sidebar:** the bell shows the unread count; the sidebar has no Notifications item.
   - **Alerts:** the System Administrator sees the expired-file alerts; opening one lands on the exact file.
   - **Files:** download one existing uploaded file.

---

## 8. Rollback (the e938e37 folder was never modified)

```powershell
pm2 stop auditflow-web; pm2 stop auditflow-api
pm2 delete auditflow-api; pm2 delete auditflow-web
# Start both exactly as recorded in step 1, from C:\AuditFlow_IMS\releases\e938e37
pm2 save
powershell -NoProfile -ExecutionPolicy Bypass -File C:\AuditFlow_IMS\releases\<new-commit>\scripts\pm2-dump-compare.ps1 `
    -Before "C:\AuditFlow_IMS\backups\dump.pm2.before-$ts" -After "$pm2Home\dump.pm2"   # expect "unchanged" for every process
```

- If the backup task was changed in 6b, set its action back to the arguments recorded in step 1.
- No database restore is needed: Units 81–82 add no migration. Reminders already created are ordinary notification rows, readable on e938e37's Notifications page.
- To stop only the scheduler without rolling back: set `EXPIRY_MONITOR_INTERVAL_MINUTES=0` in `$rel\apps\api\.env`, then run `pm2 restart auditflow-api`.
