<#
  RECAFCO AuditFlow ISO - READ-ONLY comparison of two PM2 dump files (release safety check).

  PM2 restores processes at boot from its dump file (%USERPROFILE%\.pm2\dump.pm2, or $env:PM2_HOME\dump.pm2).
  `pm2 save` rewrites that file for ALL processes. Before saving during an AuditFlow release, copy the
  dump; after saving, run this script to prove that only auditflow-api / auditflow-web changed.

    Copy-Item "$env:USERPROFILE\.pm2\dump.pm2" C:\AuditFlow_IMS\backups\dump.pm2.before
    ... release steps, pm2 save ...
    powershell -NoProfile -ExecutionPolicy Bypass -File .\pm2-dump-compare.ps1 `
        -Before C:\AuditFlow_IMS\backups\dump.pm2.before -After "$env:USERPROFILE\.pm2\dump.pm2"

  Prints process names and the names of fields that differ - never values of environment variables.
  Exit code 0 = only AuditFlow entries changed; 2 = another application's startup entry differs
  (restore the copied dump file and investigate before going further).
#>
param(
  [Parameter(Mandatory = $true)][string]$Before,
  [Parameter(Mandatory = $true)][string]$After
)
$ErrorActionPreference = 'Stop'
$fields = @('pm_exec_path', 'pm_cwd', 'args', 'node_args', 'exec_interpreter', 'exec_mode', 'instances',
            'autorestart', 'watch', 'cron_restart', 'max_memory_restart', 'interpreter_args')

function Read-Dump([string]$file) {
  $map = @{}
  foreach ($p in (Get-Content -Raw -Path $file | ConvertFrom-Json)) { $map[[string]$p.name] = $p }
  return $map
}
function Get-Shape($p) {
  $o = [ordered]@{}
  foreach ($f in $fields) { $o[$f] = ($p.$f | ConvertTo-Json -Compress -Depth 4) }
  $o['env_keys'] = (($p.env.PSObject.Properties.Name | Sort-Object) -join ',')   # key names only
  return $o
}

$b = Read-Dump $Before
$a = Read-Dump $After
$problem = $false
foreach ($name in (@($b.Keys) + @($a.Keys) | Sort-Object -Unique)) {
  $mine = $name -like 'auditflow-*'
  if (-not $b.ContainsKey($name)) { Write-Host ("{0,-28} ADDED{1}" -f $name, $(if ($mine) { '' } else { '  <-- not AuditFlow' })); if (-not $mine) { $problem = $true }; continue }
  if (-not $a.ContainsKey($name)) { Write-Host ("{0,-28} REMOVED{1}" -f $name, $(if ($mine) { '' } else { '  <-- not AuditFlow' })); if (-not $mine) { $problem = $true }; continue }
  $sb = Get-Shape $b[$name]; $sa = Get-Shape $a[$name]
  $diff = @($sb.Keys | Where-Object { $sb[$_] -ne $sa[$_] })
  if ($diff.Count -eq 0) { Write-Host ("{0,-28} unchanged" -f $name) }
  else {
    Write-Host ("{0,-28} changed: {1}{2}" -f $name, ($diff -join ', '), $(if ($mine) { '' } else { '  <-- not AuditFlow' }))
    if (-not $mine) { $problem = $true }
  }
}
if ($problem) {
  Write-Host 'RESULT: another application''s PM2 startup entry differs. Restore the copied dump file and investigate before continuing.'
  exit 2
}
Write-Host 'RESULT: only AuditFlow entries changed. Other applications'' startup configuration is preserved.'
exit 0
