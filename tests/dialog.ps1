# Answers the trial copy's file dialog: waits for it, types the path and presses Open.
param($AppPid, $File, $Wait = 1200)
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public class W { public delegate bool P(IntPtr h, IntPtr l);
[DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
[DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr w, P p, IntPtr l);
[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
[DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
public static string C(IntPtr h){var s=new StringBuilder(99);GetClassName(h,s,99);return s.ToString();}
public static uint Pid(IntPtr h){uint p;GetWindowThreadProcessId(h,out p);return p;}
public static List<IntPtr> All(){var r=new List<IntPtr>();EnumWindows((h,l)=>{if(IsWindowVisible(h))r.Add(h);return true;},IntPtr.Zero);return r;}
public static List<IntPtr> Kids(IntPtr w){var r=new List<IntPtr>();EnumChildWindows(w,(h,l)=>{r.Add(h);return true;},IntPtr.Zero);return r;} }
"@
'watching'
$d = $null
for ($i = 0; $i -lt 32 -and -not $d; $i++) { Start-Sleep -Milliseconds 250
  foreach ($h in [W]::All()) { if ([W]::C($h) -eq '#32770' -and [W]::Pid([W]::GetAncestor($h, 3)) -eq $AppPid) { $d = $h; break } } }
if (-not $d) { 'NO DIALOG'; exit 1 }
Start-Sleep -Milliseconds $Wait
$all = [W]::All(); $b = [W]::GetAncestor($d, 3)
"dialog $($all.IndexOf($d) + 1), board $($all.IndexOf($b) + 1), of $($all.Count) windows"
$edit = [W]::Kids($d) | Where-Object { [W]::C($_) -eq 'Edit' -and [W]::GetDlgCtrlID($_) -eq 1148 } | Select-Object -First 1
[void][W]::SendMessage($edit, 0x000C, [IntPtr]::Zero, $File)
[void][W]::PostMessage($d, 0x0111, [IntPtr]1, [IntPtr]::Zero)
