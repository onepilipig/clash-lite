# 截取指定标题窗口（临时置顶后屏幕抓取，无需抢焦点）
param([string]$Title = 'Clash Lite', [string]$Out = (Join-Path $PSScriptRoot '..\..\mockups\verify\app.png'))
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class W32 {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
}
"@
# 让本进程按物理像素工作（PER_MONITOR_AWARE_V2 = -4），避免高 DPI 下坐标/截图被虚拟化
try { [W32]::SetProcessDpiAwarenessContext([IntPtr]-4) | Out-Null } catch {}
$p = Get-Process | Where-Object { $_.MainWindowTitle -eq $Title } | Select-Object -First 1
if (-not $p) { Write-Output "window not found: $Title"; exit 1 }
$h = $p.MainWindowHandle
# HWND_TOPMOST=-1, SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE = 0x13
[W32]::SetWindowPos($h, [IntPtr]-1, 0, 0, 0, 0, 0x13) | Out-Null
Start-Sleep -Milliseconds 500
$r = New-Object W32+RECT
[W32]::GetWindowRect($h, [ref]$r) | Out-Null
$w = $r.Right - $r.Left; $h2 = $r.Bottom - $r.Top
Write-Output "rect: $($r.Left),$($r.Top) ${w}x${h2} visible=$([W32]::IsWindowVisible($h))"
$bmp = New-Object System.Drawing.Bitmap $w, $h2
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.Left, $r.Top, 0, 0, $bmp.Size)
[System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName([System.IO.Path]::GetFullPath($Out))) | Out-Null
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
# HWND_NOTOPMOST=-2
[W32]::SetWindowPos($h, [IntPtr]-2, 0, 0, 0, 0, 0x13) | Out-Null
Write-Output "saved $Out"
