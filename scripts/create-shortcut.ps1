# Adds "Made Studio" shortcuts to the desktop and Start menu, and repairs a taskbar pin
# that points at bare electron.exe (pinning the running window does that: it opens an
# empty Electron instead of the app).
# Every shortcut carries the app's AppUserModelID, so the pin and the open window share
# one taskbar button.
$root = Split-Path -Parent $PSScriptRoot
$appId = 'com.madebyollie.studio'
$electron = "$root\node_modules\electron\dist\electron.exe"

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ShortcutAppId {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink {}
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("0000010b-0000-0000-C000-000000000046")]
  interface IPersistFile {
    void GetClassID(out Guid id); [PreserveSig] int IsDirty();
    void Load([MarshalAs(UnmanagedType.LPWStr)] string file, int mode);
    void Save([MarshalAs(UnmanagedType.LPWStr)] string file, bool remember);
    void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string file);
    void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string file);
  }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropertyKey { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)] struct PropVariant { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
  interface IPropertyStore {
    void GetCount(out uint count); void GetAt(uint index, out PropertyKey key);
    void GetValue(ref PropertyKey key, out PropVariant value);
    void SetValue(ref PropertyKey key, ref PropVariant value); void Commit();
  }
  public static void Set(string path, string appId) {
    var link = new ShellLink();
    ((IPersistFile)link).Load(path, 2);
    var key = new PropertyKey { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
    var value = new PropVariant { vt = 31, p = Marshal.StringToCoTaskMemUni(appId) };
    var store = (IPropertyStore)link;
    store.SetValue(ref key, ref value);
    store.Commit();
    ((IPersistFile)link).Save(path, true);
    Marshal.FreeCoTaskMem(value.p);
    Marshal.ReleaseComObject(link);
  }
}
'@

function Write-Shortcut([string]$path) {
  $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($path)
  $shortcut.TargetPath = "$env:SystemRoot\System32\wscript.exe"
  $shortcut.Arguments = "`"$root\Made Studio.vbs`""
  $shortcut.WorkingDirectory = $root
  $shortcut.IconLocation = "$root\resources\icon.ico,0"
  $shortcut.Description = 'Made Studio - Editing made easy.'
  $shortcut.Save()
  [ShortcutAppId]::Set($path, $appId)
  Write-Host "Shortcut: $path"
}

Write-Shortcut (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Made Studio.lnk')
$programs = [Environment]::GetFolderPath('Programs')
Write-Shortcut (Join-Path $programs 'Made Studio.lnk')

# Repair pins and Start menu entries that launch this repo's electron.exe on its own.
$shell = New-Object -ComObject WScript.Shell
$pinned = "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
foreach ($folder in @($pinned, $programs)) {
  Get-ChildItem $folder -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {
    $link = $shell.CreateShortcut($_.FullName)
    if ($link.TargetPath -ieq $electron -and -not $link.Arguments) {
      if ($folder -eq $programs) { Remove-Item $_.FullName; Write-Host "Removed: $($_.FullName)" }
      else { Write-Shortcut $_.FullName }
    } elseif ($folder -eq $pinned -and $link.Arguments -like "*$root\Made Studio.vbs*") {
      Write-Shortcut $_.FullName  # an earlier repaired pin: refresh its icon
    }
  }
}
