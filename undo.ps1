$ErrorActionPreference = 'Stop'
$baseDir = Join-Path $env:USERPROFILE '.gemini\antigravity\winter-night'
$patcher = Join-Path $baseDir 'patch-asar.js'
$pluginDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\winter-night'

Write-Host 'Undoing Winter Night theme and overlay...' -ForegroundColor Cyan

$procs = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue
if ($procs) {
  Write-Host 'Closing Antigravity briefly so original app.asar can be restored...' -ForegroundColor Yellow
  $procs | Stop-Process -Force
  Start-Sleep -Seconds 2
}

if (Test-Path $patcher) {
  node $patcher undo
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Undo failed with exit code $LASTEXITCODE"
    exit $LASTEXITCODE
  }
}

if (Test-Path $pluginDir) {
  Remove-Item -LiteralPath $pluginDir -Recurse -Force
  Write-Host "Removed theme plugin: $pluginDir" -ForegroundColor Gray
}

Write-Host 'Relaunching Antigravity...' -ForegroundColor Green
$exe = Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\Antigravity.exe'
if (Test-Path $exe) {
  Start-Process $exe
}
Write-Host 'Done! Antigravity is fully restored to its original state.' -ForegroundColor Green
