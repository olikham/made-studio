# Adds a "Made Studio" shortcut to your desktop.
$root = Split-Path -Parent $PSScriptRoot
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Made Studio.lnk'))
$shortcut.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$shortcut.Arguments = "`"$root\Made Studio.vbs`""
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = "$root\node_modules\electron\dist\electron.exe,0"
$shortcut.Description = 'Made Studio - Editing made easy.'
$shortcut.Save()
Write-Host 'Shortcut created on your desktop.'
