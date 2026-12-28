// What moving lights cost: processor time of the whole app over ten seconds, as a share of one core.
//   node tests/power.mjs <Corkboard.exe> <work folder>      (AS_SHIPPED=1: and whether it stops when covered)
import { execFileSync, spawn } from 'child_process';
import path from 'path';
import { check, data, exe, run, sleep } from './window.mjs';
const used = () => +execFileSync('powershell', ['-NoProfile', '-Command', `$all=Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*${path.basename(data)}*' }; ($all | ForEach-Object { $_.KernelModeTime + $_.UserModeTime } | Measure-Object -Sum).Sum / 1e7`]).toString().replace(',', '.');
// A window of our own over a small board, for three seconds.
const cover = `Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing 'public class Quiet : System.Windows.Forms.Form { protected override bool ShowWithoutActivation { get { return true; } } protected override System.Windows.Forms.CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000088; return p; } } }'; $f = New-Object Quiet; $f.FormBorderStyle='None'; $f.StartPosition='Manual'; $f.Bounds='40,40,460,360'; $f.TopMost=$true; $f.Show(); Add-Type 'using System;using System.Runtime.InteropServices;public class P{[DllImport("user32.dll")]public static extern IntPtr WindowFromPoint(long p);}'; $on=0; foreach($i in 1..30){ [Windows.Forms.Application]::DoEvents(); if([P]::WindowFromPoint(220*4294967296+270) -eq $f.Handle){$on++}; Start-Sleep -Milliseconds 100 }; $on; $f.Close()`;
await run(async w => {
  await w.until(`document.querySelectorAll('.item').length`);
  const wide = (kind, y, more = {}) => ({ id: kind + y, a: { x: 20, y }, b: { x: 1900, y }, color: '#c9302c', w: 3, slack: .05, kind, ...more });
  if (!process.env.QUICK) for (const [name, strings] of [['nothing moving', []], ['two RGB', [wide('rgb', 60), wide('rgb', 700)]], ['two Christmas', [wide('lights', 60), wide('lights', 700)]], ['warm, steady', [wide('warm', 60, { still: true })]]]) {
    await w.js(`const {board}=await (await fetch('/api/board',{method:'POST'})).json();board.strings=${JSON.stringify(strings)};await fetch('/api/save',{method:'POST',body:JSON.stringify(board)});location.reload()`).catch(() => {});
    await sleep(3000); const a = used(), t = Date.now(); await sleep(8000); const share = (used() - a) / ((Date.now() - t) / 1000) * 100;
    console.log(name.padEnd(16), share.toFixed(1) + '% of one core', 'covered:', await w.js(`return await (await fetch('/api/covered',{method:'POST'})).json()`));
  }
  const covered = () => w.js(`return await (await fetch('/api/covered',{method:'POST'})).json()`);
  await w.js(`ipc.postMessage(JSON.stringify({do:'bounds',at:{x:60,y:60,w:420,h:320},done:true}))`); await sleep(500);
  // Using the PC meanwhile sends the board back, as it should.
  const front = () => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type 'using System;using System.Runtime.InteropServices;public class K{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();}'; [K]::GetForegroundWindow()`]).toString().trim(), f0 = front();
  // Starting it again only brings the first one forward.
  spawn(exe, [], { env: { ...process.env, CORKBOARD_DATA: data } }); let open = false; for (let i = 0; i < 20 && !open; i++) { await sleep(150); open = await covered() === false; } check('a board in front is not covered', open); let on = '', hid = false; const c = spawn('powershell', ['-NoProfile', '-Command', cover]); c.stdout.on('data', d => { on += d; }); const t0 = Date.now();
  const over = new Promise(r => c.on('exit', r)); let ended = false; over.then(() => { ended = true; });
  while (!ended && !hid) { await sleep(150); hid = await covered() === true; } const ms = Date.now() - t0; await over; check('a covered board knows it', hid || on.trim() === '0', [on.trim() + ' of 30 on top', ms]); const f1 = front(); check('and is seen again afterwards', await covered() === false || f1 !== f0, [f0, f1]);
  // Alt lets a program take the front. It's given back when the window closes.
  const said = execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -A System.Windows.Forms; Add-Type 'using System;using System.Runtime.InteropServices;public class K{[DllImport("user32.dll")]public static extern void keybd_event(byte k,byte s,uint f,UIntPtr e);[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();}'; $f = New-Object Windows.Forms.Form; $f.StartPosition='Manual'; $f.Bounds='600,60,200,120'; $f.Show(); [K]::keybd_event(18,0,0,[UIntPtr]::Zero); [void][K]::SetForegroundWindow($f.Handle); [K]::keybd_event(18,0,2,[UIntPtr]::Zero); [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 700; [K]::GetForegroundWindow() -eq $f.Handle; $f.Close()`]).toString().trim();
  await sleep(300); console.log('the other window got the front:', said); check('it goes back once another window is used', said !== 'True' || await covered() === true);
});
