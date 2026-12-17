<#
  RECAFCO AuditFlow ISO - READ-ONLY notification and expiry diagnostic (Unit 81).

  Active production release (2026-12-17): C:\AuditFlow_IMS\releases\e938e37
  Run on the server (from any folder):
    powershell -NoProfile -ExecutionPolicy Bypass -File <path>\diagnose-notifications.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File <path>\diagnose-notifications.ps1 -AppDir C:\AuditFlow_IMS\releases\e938e37

  What it does (and does not do):
    - Writes nothing under the application folder (a temporary helper goes to %TEMP% and is removed).
    - Reads DATABASE_URL from apps\api\.env and runs SELECT statements only, inside a
      READ ONLY transaction. Nothing is inserted, updated or deleted.
    - Never prints the connection string, passwords, tokens, e-mail addresses or PM2 environment variables.
    - Does not restart, stop, reload or save any service or PM2 process (pm2 jlist / logs --nostream only).
    - Reports: which release folder PM2 actually runs for auditflow-api / auditflow-web, scheduled
      tasks that mention AuditFlow (backup source paths, secrets masked), the upload
      folder the API is configured with, notification counts, expiry notification counts, current
      file/document expiry counts, recipient coverage (counts only), whether the deployed API
      contains the automatic expiry monitor, and its last log lines.
#>
param(
  [string]$AppDir = 'C:\AuditFlow_IMS\releases\e938e37'
)
$ErrorActionPreference = 'Stop'

$envFile = Join-Path $AppDir 'apps\api\.env'
if (-not (Test-Path $envFile)) { Write-Host "Not found: apps\api\.env under $AppDir" ; exit 1 }
$apiDir = Join-Path $AppDir 'apps\api'

Write-Host '=== AuditFlow notification / expiry diagnostic (read-only) ==='
Write-Host ("Time: {0}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz'))
Write-Host ("Release folder checked: {0}" -f $AppDir)
$head = $null
try { $head = (git -C $AppDir rev-parse --short HEAD 2>$null) } catch { }
if ($head) { Write-Host ("Git HEAD: {0}" -f $head) } else { Write-Host ("Git HEAD: (not a git checkout - release folder name '{0}')" -f (Split-Path $AppDir -Leaf)) }

# --- Which folder does PM2 actually run? (selected fields only; never the env block) ---
Write-Host ''
Write-Host '--- PM2 processes (read-only) ---'
try {
  $list = (pm2 jlist 2>$null) | ConvertFrom-Json
  foreach ($pr in $list) {
    $e = $pr.pm2_env
    $line = '{0,-28} status={1,-9} restarts={2}' -f $pr.name, $e.status, $e.restart_time
    if ($pr.name -like 'auditflow-*') {
      $cwd = [string]$e.pm_cwd
      $inRelease = [bool]$cwd -and $cwd.TrimEnd('\').ToLower().StartsWith($AppDir.TrimEnd('\').ToLower())
      $line += ('  cwd={0}  script={1}  runs-this-release={2}' -f $cwd, $e.pm_exec_path, $inRelease)
    }
    Write-Host $line
  }
  Write-Host '(Only auditflow-api / auditflow-web belong to AuditFlow; every other process must be left untouched.)'
} catch { Write-Host '(pm2 jlist not available to this user)' }

# --- Upload folder the API is configured with (path and file count only) ---
Write-Host ''
Write-Host '--- Upload storage ---'
$uploadLine = Select-String -Path $envFile -Pattern '^\s*UPLOAD_DIR\s*=' | Select-Object -First 1
if ($uploadLine) { $uploadRaw = ($uploadLine.Line -split '=', 2)[1].Trim().Trim('"'); $uploadNote = '' }
else { $uploadRaw = '../../uploads'; $uploadNote = ' (not set - API default)' }
if ([System.IO.Path]::IsPathRooted($uploadRaw)) { $uploadPath = $uploadRaw } else { $uploadPath = [System.IO.Path]::GetFullPath((Join-Path $apiDir $uploadRaw)) }
Write-Host ("UPLOAD_DIR = {0}{1}" -f $uploadRaw, $uploadNote)
Write-Host ("Resolved   = {0}" -f $uploadPath)
if (Test-Path $uploadPath) {
  $count = (Get-ChildItem -Path $uploadPath -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count
  Write-Host ("Files      = {0}" -f $count)
} else { Write-Host 'Folder does not exist.' }
if ($uploadPath.ToLower().StartsWith($AppDir.TrimEnd('\').ToLower())) {
  Write-Host 'WARNING: uploads live INSIDE this release folder. A new release must point UPLOAD_DIR at this same absolute path (never copy, move or delete the folder).'
}

# --- Scheduled tasks that mention AuditFlow (e.g. the daily backup) - read-only, secrets masked ---
Write-Host ''
Write-Host '--- Scheduled tasks mentioning AuditFlow (backup source paths) ---'
try {
  $found = $false
  foreach ($t in (Get-ScheduledTask -ErrorAction Stop)) {
    foreach ($act in $t.Actions) {
      $text = ('{0} {1} {2}' -f $act.Execute, $act.Arguments, $act.WorkingDirectory)
      if ($text -match '(?i)auditflow') {
        $found = $true
        $masked = $text -replace '(?i)((pass(word)?|pwd|secret|token)\S*\s*[=: ]\s*)\S+', '$1***'
        Write-Host ('{0}{1}  state={2}' -f $t.TaskPath, $t.TaskName, $t.State)
        Write-Host ('    action: {0}' -f $masked.Trim())
        if ($text -match [regex]::Escape($AppDir)) { Write-Host '    NOTE: refers to this release folder - a new release must keep it pointing at the shared upload folder / correct script.' }
      }
    }
  }
  if (-not $found) { Write-Host '(no scheduled task action mentions AuditFlow)' }
} catch { Write-Host '(scheduled tasks not readable by this user)' }

# --- Is the automatic monitor in the deployed build? ---
Write-Host ''
$dist = Join-Path $apiDir 'dist'
$monitor = Get-ChildItem -Path $dist -Recurse -Filter 'expiry-monitor.service.js' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($monitor) { Write-Host 'Deployed API build: automatic expiry monitor PRESENT' }
else { Write-Host 'Deployed API build: automatic expiry monitor ABSENT (expiry notifications are only created by a manual POST /file-attachments/expiry-check, which the UI never calls)' }

$js = @'
const fs = require('fs');
const path = require('path');
const apiDir = process.argv[2];
const envText = fs.readFileSync(path.join(apiDir, '.env'), 'utf8');
const m = /^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m.exec(envText);
if (!m) { console.log('DATABASE_URL not found in apps/api/.env'); process.exit(1); }
const url = m[1];
let host = '?', db = '?';
try { const u = new URL(url); host = u.hostname; db = u.pathname.replace('/', '').split('?')[0]; } catch {}
console.log(`\nDatabase: host=${host} db=${db} (credentials not shown)`);
const { Client } = require('module').createRequire(path.join(apiDir, 'package.json'))('pg');
const c = new Client({ connectionString: url });
const q = async (title, sql) => {
  const r = await c.query(sql);
  console.log(`\n--- ${title} ---`);
  if (!r.rows.length) { console.log('(none)'); return; }
  console.table(r.rows);
};
(async () => {
  await c.connect();
  await c.query('BEGIN TRANSACTION READ ONLY');
  try {
    await q('Notifications overall', `
      SELECT count(*)::int AS total, count(*) FILTER (WHERE "readAt" IS NULL)::int AS unread,
             to_char(max("createdAt"), 'YYYY-MM-DD HH24:MI') AS newest
      FROM notifications`);
    await q('Notifications by category', `
      SELECT category, count(*)::int AS total, count(*) FILTER (WHERE "readAt" IS NULL)::int AS unread,
             to_char(max("createdAt"), 'YYYY-MM-DD HH24:MI') AS newest
      FROM notifications GROUP BY category ORDER BY total DESC`);
    await q('Expiry notifications (automatic reminders carry reminder= in the link)', `
      SELECT category, (("deepLink" LIKE '%reminder=%'))::text AS automatic, "entityType", count(*)::int AS n
      FROM notifications WHERE category IN ('FILE_EXPIRED','FILE_EXPIRING')
      GROUP BY 1,2,3 ORDER BY 1,2`);
    await q('Duplicate automatic reminders (must be 0)', `
      SELECT count(*)::int AS duplicate_groups FROM (
        SELECT 1 FROM notifications WHERE "deepLink" LIKE '%reminder=%'
        GROUP BY "recipientId", category, "deepLink" HAVING count(*) > 1) d`);
    await q('Notifications per recipient role (counts only)', `
      SELECT r.name AS role, count(DISTINCT u.id)::int AS active_users,
             count(n.id)::int AS notifications, count(n.id) FILTER (WHERE n."readAt" IS NULL)::int AS unread
      FROM users u JOIN user_roles ur ON ur."userId" = u.id JOIN roles r ON r.id = ur."roleId"
      LEFT JOIN notifications n ON n."recipientId" = u.id
      WHERE u."isActive" GROUP BY r.name ORDER BY r.name`);
    await q('Current task-file expiry state (not superseded)', `
      SELECT CASE WHEN f."expiryDate" IS NULL THEN 'no expiry date'
                  WHEN f."expiryDate" < now() THEN 'expired'
                  WHEN f."expiryDate" <= now() + interval '30 days' THEN 'expiring within 30 days'
                  ELSE 'valid > 30 days' END AS state, count(*)::int AS files
      FROM file_attachments f WHERE f."entityType" = 'TASK' AND NOT f."isSuperseded" GROUP BY 1 ORDER BY 1`);
    await q('Task files by reminder setting ("remind N days before"; none = 30-day notification window)', `
      SELECT coalesce("reminderDays"::text, 'none') AS reminder_days, count(*)::int AS files
      FROM file_attachments WHERE "entityType" = 'TASK' AND NOT "isSuperseded" AND "expiryDate" IS NOT NULL
      GROUP BY 1 ORDER BY 1`);
    await q('Expired / expiring task files per workspace', `
      SELECT w.name AS workspace, w.status,
             count(*) FILTER (WHERE f."expiryDate" < now())::int AS expired,
             count(*) FILTER (WHERE f."expiryDate" >= now() AND f."expiryDate" <= now() + interval '30 days')::int AS expiring_30d
      FROM file_attachments f JOIN tasks t ON t.id = f."entityId" JOIN workspaces w ON w.id = t."workspaceId"
      WHERE f."entityType" = 'TASK' AND NOT f."isSuperseded" AND f."expiryDate" <= now() + interval '30 days'
      GROUP BY w.name, w.status ORDER BY expired DESC`);
    await q('Expired files still without an automatic EXPIRED reminder (the first scan after deployment sends these)', `
      SELECT count(*)::int AS files
      FROM file_attachments f JOIN tasks t ON t.id = f."entityId" JOIN workspaces w ON w.id = t."workspaceId"
      WHERE f."entityType" = 'TASK' AND NOT f."isSuperseded" AND f."expiryDate" < now()
        AND t.status <> 'CANCELLED' AND t.approval_status = 'APPROVED' AND w.status <> 'ARCHIVED'
        AND NOT EXISTS (SELECT 1 FROM notifications n
                        WHERE n.category = 'FILE_EXPIRED' AND n."deepLink" LIKE '%fileId=' || f.id || '&reminder=EXPIRED-%')`);
    await q('Controlled documents with expiry', `
      SELECT status, count(*) FILTER (WHERE "expiryDate" < now())::int AS expired,
             count(*) FILTER (WHERE "expiryDate" >= now() AND "expiryDate" <= now() + interval '30 days')::int AS expiring_30d,
             count(*)::int AS with_expiry
      FROM documents WHERE "expiryDate" IS NOT NULL AND "archivedAt" IS NULL GROUP BY status`);
    await q('Recipient coverage for expired/expiring task files', `
      SELECT count(*)::int AS files,
             count(*) FILTER (WHERE up."isActive")::int AS uploader_active,
             count(*) FILTER (WHERE t."assigneeId" IS NOT NULL)::int AS has_assignee,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM workspace_members m WHERE m."workspaceId" = t."workspaceId" AND m."roleInWorkspace" IN ('OWNER','MANAGER')))::int AS has_ws_manager,
             count(*) FILTER (WHERE t.status = 'CANCELLED' OR t.approval_status <> 'APPROVED')::int AS not_applicable_task
      FROM file_attachments f JOIN tasks t ON t.id = f."entityId" JOIN users up ON up.id = f."uploadedById"
      WHERE f."entityType" = 'TASK' AND NOT f."isSuperseded" AND f."expiryDate" <= now() + interval '30 days'`);
    await q('System-wide critical recipients (active SUPER_ADMIN / ISO_MANAGER)', `
      SELECT r.name AS role, count(DISTINCT u.id)::int AS active_users
      FROM users u JOIN user_roles ur ON ur."userId" = u.id JOIN roles r ON r.id = ur."roleId"
      WHERE u."isActive" AND r.name IN ('SUPER_ADMIN','ISO_MANAGER') GROUP BY r.name`);
    const pref = await c.query(`SELECT to_regclass('public.notification_preferences') AS t`);
    if (pref.rows[0].t) {
      await q('Users who switched off optional expiry reminders (critical ones still delivered)', `
        SELECT count(*)::int AS users FROM notification_preferences WHERE 'expiry' = ANY("disabledGroups")`);
    } else console.log('\nnotification_preferences table: not present (migration 20261216000000 not applied yet)');
  } finally {
    await c.query('ROLLBACK');
    await c.end();
  }
})().catch((e) => { console.log('Diagnostic query failed: ' + e.message); process.exit(1); });
'@

# The helper script lives in the user's TEMP folder - nothing is written under the application folder.
$tmp = Join-Path $env:TEMP ('auditflow-diag-notifications-' + [guid]::NewGuid().ToString('N') + '.cjs')
try {
  Set-Content -Path $tmp -Value $js -Encoding utf8
  node $tmp $apiDir
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host '--- Recent expiry monitor log lines (pm2, read-only) ---'
try {
  $lines = pm2 logs auditflow-api --nostream --lines 400 2>$null | Select-String -Pattern 'ExpiryMonitor'
  if ($lines) { $lines | Select-Object -Last 10 | ForEach-Object { $_.Line } } else { Write-Host '(no ExpiryMonitor lines in the last 400 log lines)' }
} catch { Write-Host '(pm2 not available to this user)' }
Write-Host ''
Write-Host 'Done. No data, file, process or service was changed.'
