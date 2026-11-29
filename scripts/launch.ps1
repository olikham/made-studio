# Starts Made Studio. Sets up or rebuilds first only when needed.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
try {
  Set-Location $root
  $electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
  $built = Join-Path $root 'out\main\index.js'
  $needsSetup = -not (Test-Path $electron)
  $stale = -not (Test-Path $built)
  if (-not $stale) {
    $newest = Get-ChildItem (Join-Path $root 'src') -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    $stale = $newest.LastWriteTime -gt (Get-Item $built).LastWriteTime
  }
  if ($needsSetup -or $stale) {
    # Show progress: this takes a while and should not look like nothing happened.
    $script = if ($needsSetup) { "& '$PSScriptRoot\setup.ps1'" } else { "Set-Location '$root'; npm run build; if (`$LASTEXITCODE) { Read-Host 'Build failed. Press Enter'; exit 1 }" }
    $process = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "`"$script`"" -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw 'Setup or build failed. Run scripts\setup.ps1 in a terminal to see why.' }
  }
  $env:ELECTRON_RUN_AS_NODE = $null
  Start-Process -FilePath $electron -ArgumentList "`"$root`"" -WorkingDirectory $root
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Made Studio could not start') | Out-Null
  exit 1
}
