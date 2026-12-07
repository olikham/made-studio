# Draws the Made Studio mark (the title bar's M on an amber tile) into resources\icon.ico
# and resources\icon.png. Re-run after changing the mark or its colours.
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'resources'
New-Item -ItemType Directory -Force $out | Out-Null

# The app's default amber accent in dark mode, converted from styles.css:
# --accent oklch(0.79 0.135 68) and --on-accent oklch(0.18 0.02 68).
$accent = [System.Drawing.Color]::FromArgb(255, 243, 169, 81)
$onAccent = [System.Drawing.Color]::FromArgb(255, 24, 16, 8)

function New-Mark([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'
  $k = $size / 18.0
  # Same geometry as the Mark in src/renderer/src/shell.tsx (18x18 box, 4 radius).
  $r = 4 * $k; $d = 2 * $r
  $tile = New-Object System.Drawing.Drawing2D.GraphicsPath
  $tile.AddArc(0, 0, $d, $d, 180, 90); $tile.AddArc($size - $d, 0, $d, $d, 270, 90)
  $tile.AddArc($size - $d, $size - $d, $d, $d, 0, 90); $tile.AddArc(0, $size - $d, $d, $d, 90, 90)
  $tile.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush $accent), $tile)
  # Thicker stroke at tiny sizes so the M survives 16px.
  $width = if ($size -le 24) { 2.2 * $k } else { 1.7 * $k }
  $pen = New-Object System.Drawing.Pen $onAccent, $width
  $pen.LineJoin = 'Round'; $pen.StartCap = 'Flat'; $pen.EndCap = 'Flat'
  $pts = @(@(4, 13), @(4, 5.2), @(7.4, 9.3), @(9, 7.4), @(10.6, 9.3), @(14, 5.2), @(14, 13)) |
    ForEach-Object { New-Object System.Drawing.PointF ([float]($_[0] * $k)), ([float]($_[1] * $k)) }
  $g.DrawLines($pen, [System.Drawing.PointF[]]$pts)
  $g.Dispose()
  $bmp
}

# ICO with PNG-compressed entries (supported since Vista).
$sizes = 16, 20, 24, 32, 40, 48, 64, 128, 256
$images = foreach ($s in $sizes) {
  $bmp = New-Mark $s; $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  , $ms.ToArray()
}
$file = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $file
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]; $dim = if ($s -ge 256) { 0 } else { $s }
  $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
  $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$images[$i].Length); $w.Write([uint32]$offset)
  $offset += $images[$i].Length
}
foreach ($img in $images) { $w.Write($img) }
$w.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $out 'icon.ico'), $file.ToArray())
$big = New-Mark 512; $big.Save((Join-Path $out 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png); $big.Dispose()
Write-Host "Wrote $out\icon.ico and icon.png"
