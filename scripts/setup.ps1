# One-time (and repeatable) setup: dependencies, Electron, render browser, build.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$env:ELECTRON_CACHE = Join-Path $root '.cache\electron'
$env:HYPERFRAMES_NO_TELEMETRY = '1'
foreach ($tool in 'node', 'git', 'ffmpeg', 'ffprobe') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool was not found on PATH. See docs\SETUP.md." }
}
function Invoke-Step($name, $command) {
  Write-Host "== $name"
  & cmd /c $command
  if ($LASTEXITCODE -ne 0) { throw "$name failed (exit $LASTEXITCODE)." }
}
Invoke-Step 'Installing dependencies' 'npm install --no-audit'
if (-not (Test-Path 'node_modules\electron\dist\electron.exe')) { Invoke-Step 'Downloading Electron' 'node node_modules\electron\install.js' }
Invoke-Step 'Preparing the render browser' 'node node_modules\hyperframes\bin\hyperframes.mjs browser ensure'
Invoke-Step 'Building Made Studio' 'npm run build'
Write-Host 'Setup complete. Start the app with "Made Studio.vbs".'
