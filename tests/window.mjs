// Starts the real window on an empty board and drives it over the WebView2 debugging port.
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';
import path from 'path';

export const [exe, work] = process.argv.slice(2).map(p => path.resolve(p));
export const data = path.join(work, 'data-' + process.pid);
// One that Windows says is free: two suites on the same port would drive each other's window.
export const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
fs.mkdirSync(work, { recursive: true });
// Chromium stops drawing a window that is covered, which this one nearly always is.
export const start = () => spawn(exe, [], { env: { ...process.env, CORKBOARD_DATA: data, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}${process.env.AS_SHIPPED ? "" : " --disable-features=CalculateNativeWinOcclusion,msWebOOUI"}` } });
export const life = { app: start() };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0;
export const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(extra)); };

export async function connect() {
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await sleep(250);
    page = (await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).catch(() => [])).find(t => t.type === 'page' && t.url.includes('corkboard'));
  }
  if (!page) throw new Error('the window never appeared');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => { ws.onopen = r; });
  let n = 0; const waiting = new Map(), errors = [], requests = new Map();
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Network.requestWillBeSent') requests.set(d.params.requestId, { url: d.params.request.url });
    if (d.method === 'Network.loadingFailed' && requests.has(d.params.requestId)) requests.get(d.params.requestId).blocked = d.params.blockedReason;
    if (d.method === 'Network.responseReceived' && requests.has(d.params.requestId)) requests.get(d.params.requestId).answered = true;
  };
  // An answer that never comes fails the run, rather than holding it up for ever.
  const cdp = (method, params = {}) => new Promise((r, no) => {
    const late = setTimeout(() => no(new Error(`no answer to ${method} in 30 seconds`)), 30000);
    waiting.set(++n, d => { clearTimeout(late); r(d); });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const js = async code => {
    const r = (await cdp('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true })).result;
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description + '\n  in: ' + code);
    return r.result.value;
  };
  const until = async (code, ms = 4000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) if (await js(`return !!(${code})`).catch(() => false)) return true; return false; };
  const shot = async name => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(work, name + '.png'), Buffer.from(r.result.data, 'base64')); };
  const key = async (k, code, vk, mod = 0) => { for (const type of [k === 'Enter' ? 'keyDown' : 'rawKeyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mod, text: k === 'Enter' && type === 'keyDown' ? '\r' : undefined }); };
  const click = async sel => {
    const p = await js(`const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`);
    // The buttons hide until the mouse moves, and a real one always does before it clicks.
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p[0], y: p[1] });
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1 });
  };
  const mouse = (type, x, y, more = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
  const drag = async (a, b) => { await mouse('mousePressed', ...a); for (let k = 1; k <= 5; k++) await mouse('mouseMoved', a[0] + (b[0] - a[0]) * k / 5, a[1] + (b[1] - a[1]) * k / 5); await mouse('mouseReleased', ...b); };
  const type = text => cdp('Input.insertText', { text });
  await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('Page.enable');
  return { mouse, drag, type, cdp, js, until, shot, key, click, errors, requests };
}

/** Runs the checks, then closes the app and removes the demo data. */
export async function run(checks) {
  try { await checks(await connect()); } catch (e) { bad++; console.log('FAIL', e.message); } finally { life.app.kill(); }
  console.log(bad ? `${bad} failed` : 'all passed');
  setTimeout(() => { fs.rmSync(data, { recursive: true, force: true, maxRetries: 40, retryDelay: 100 }); process.exit(bad ? 1 : 0); }, 500);
}
