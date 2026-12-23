$ErrorActionPreference = 'Stop'
$baseDir = Join-Path $env:USERPROFILE '.gemini\antigravity\winter-night'
$patcher = Join-Path $baseDir 'patch-asar.js'

Write-Host 'Installing Winter Night overlay into Antigravity...' -ForegroundColor Cyan

# Check if Antigravity is running (Windows locks app.asar while open)
$procs = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue
if ($procs) {
  Write-Host 'Closing Antigravity briefly so app.asar can be backed up and patched...' -ForegroundColor Yellow
  $procs | Stop-Process -Force
  Start-Sleep -Seconds 2
}

node $patcher install
if ($LASTEXITCODE -ne 0) {
  Write-Error "Install failed with exit code $LASTEXITCODE"
  exit $LASTEXITCODE
}

Write-Host 'Relaunching Antigravity...' -ForegroundColor Green
$exe = Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\Antigravity.exe'
if (Test-Path $exe) {
  Start-Process $exe
}
Write-Host 'Done! Winter Night overlay is installed.' -ForegroundColor Green
