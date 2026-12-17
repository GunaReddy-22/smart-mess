<#
.SYNOPSIS
  One-command Mess Pass local dev pipeline:
  1) WSL Ubuntu PostgreSQL 16 (5433) + Redis 7 (6379)
  2) Backend API & WebSocket server (4000)
  3) Frontend Vite dev server (5173, LAN + tunnel host enabled)
  4) localhost.run SSH HTTPS Tunnel (mobile testing link)
#>
$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir 'backend'
$FrontendDir = Join-Path $RootDir 'frontend'

$procs = @()
try {
  Write-Host '[1/4] Starting WSL Ubuntu PostgreSQL (5433) and Redis (6379)...' -ForegroundColor Cyan
  $wslKeepAlive = Start-Process -FilePath 'wsl.exe' -ArgumentList @(
    '-d', 'Ubuntu', '-u', 'root', '--', 'bash', '-c',
    'systemctl start redis-server postgresql@16-main; exec sleep infinity'
  ) -PassThru -WindowStyle Hidden
  $procs += $wslKeepAlive

  for ($i = 0; $i -lt 20; $i++) {
    $pg = wsl -d Ubuntu -u root -- pg_isready -h 127.0.0.1 -p 5433 2>$null
    $rd = wsl -d Ubuntu -u root -- redis-cli ping 2>$null
    if ($LASTEXITCODE -eq 0 -and $rd -eq 'PONG') { break }
    Start-Sleep -Seconds 1
  }
  Write-Host '      PostgreSQL & Redis ready.' -ForegroundColor Green

  Write-Host '[2/4] Starting Backend API & WS (http://localhost:4000)...' -ForegroundColor Cyan
  $backendProc = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npm run dev' -WorkingDirectory $BackendDir -PassThru -WindowStyle Minimized
  $procs += $backendProc

  for ($i = 0; $i -lt 20; $i++) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing 'http://localhost:4000/api/health' -TimeoutSec 2
      if ($r.StatusCode -eq 200) { break }
    } catch {}
    Start-Sleep -Seconds 1
  }
  Write-Host '      Backend ready.' -ForegroundColor Green

  Write-Host '[3/4] Starting Frontend Vite server (http://localhost:5173)...' -ForegroundColor Cyan
  $frontendProc = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npm run dev' -WorkingDirectory $FrontendDir -PassThru -WindowStyle Minimized
  $procs += $frontendProc

  for ($i = 0; $i -lt 20; $i++) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing 'http://localhost:5173/' -TimeoutSec 2
      if ($r.StatusCode -eq 200) { break }
    } catch {}
    Start-Sleep -Seconds 1
  }
  Write-Host '      Frontend ready.' -ForegroundColor Green

  Write-Host '[4/4] Opening HTTPS Mobile Tunnel via localhost.run (SSH)...' -ForegroundColor Cyan
  $tunnelLog = Join-Path $RootDir 'tunnel.log'
  $tunnelErr = Join-Path $RootDir 'tunnel.err.log'
  if (Test-Path $tunnelLog) { Remove-Item $tunnelLog -Force }
  if (Test-Path $tunnelErr) { Remove-Item $tunnelErr -Force }
  $tunnelProc = Start-Process -FilePath 'ssh.exe' -ArgumentList @(
    '-o', 'StrictHostKeyChecking=no',
    '-o', 'UserKnownHostsFile=NUL',
    '-o', 'ServerAliveInterval=30',
    '-R', '80:localhost:5173',
    'nokey@localhost.run'
  ) -RedirectStandardOutput $tunnelLog -RedirectStandardError $tunnelErr -PassThru -WindowStyle Hidden
  $procs += $tunnelProc

  $publicUrl = $null
  for ($i = 0; $i -lt 30; $i++) {
    foreach ($f in @($tunnelLog, $tunnelErr)) {
      if (Test-Path $f) {
        $match = Select-String -Path $f -Pattern 'https://[a-z0-9.-]+\.(lhr\.life|localhost\.run)' -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($match) {
          $publicUrl = $match.Matches[0].Value
          break
        }
      }
    }
    if ($publicUrl) { break }
    Start-Sleep -Seconds 1
  }

  Write-Host ''
  Write-Host '=== Mess Pass Dev Pipeline Ready ===' -ForegroundColor Green
  Write-Host 'Local:          http://localhost:5173'
  if ($publicUrl) {
    Write-Host "Mobile HTTPS:   $publicUrl" -ForegroundColor Yellow
    Write-Host "  Student:      $publicUrl/student"
    Write-Host "  Vendor Scan:  $publicUrl/vendor"
    Write-Host "  OCW Admin:    $publicUrl/admin/login"
  } else {
    Write-Host "Tunnel starting... check $tunnelLog for the public URL." -ForegroundColor Yellow
  }
  Write-Host 'Press Ctrl+C to stop all pipeline processes.'
  while ($true) { Start-Sleep -Seconds 5 }
}
finally {
  Write-Host 'Stopping pipeline processes...' -ForegroundColor Yellow
  foreach ($p in $procs) {
    if ($p -and -not $p.HasExited) {
      Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
    }
  }
}
