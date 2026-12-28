// Updates from a pretend GitHub on this PC, on a copy of the program. Needs the release key, and a
// newer build in target/next (test.sh makes it).
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
const from = path.resolve(process.argv[2]), home = path.resolve(process.argv[3], 'update ' + process.pid), exe = path.join(home, 'Corkboard.exe');
fs.mkdirSync(home, { recursive: true });
fs.copyFileSync(from, exe);
fs.copyFileSync(path.join(path.dirname(from), 'WebView2Loader.dll'), path.join(home, 'WebView2Loader.dll'));
process.argv[2] = exe;
const ours = crypto.createPrivateKey(fs.readFileSync(path.join(os.homedir(), '.corkboard/release-key.pem')));
const other = crypto.generateKeyPairSync('ed25519').privateKey;
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const oldExe = fs.readFileSync(from), newExe = fs.readFileSync('target/next/debug/corkboard.exe');
const asked = []; let note, body, drops = 0;
const serve = (version, b, key = ours, claimed = b) => { body = b; const h = hash(claimed); note = `version=${version}\nsha256=${h}\nsignature=${crypto.sign(null, Buffer.from(`corkboard ${version} ${h}`), key).toString('hex')}\n`; };
const server = http.createServer((q, r) => { asked.push(q); if (drops-- > 0) return q.socket.destroy(); const f = q.url.split('/').pop(); r.end(f === 'latest.txt' ? note : f === 'corkboard.exe' ? body : ''); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
process.env.CORKBOARD_UPDATE_PORT = server.address().port;
serve('9.9.9', newExe, other);
const { run, connect, check, sleep, data } = await import('./window.mjs');

await run(async w => {
  const now = () => hash(fs.readFileSync(exe)), tidy = () => fs.readdirSync(home).length === 2;
  const ask = p => p.js(`const r=await fetch('/api/check',{method:'POST'}),v=await r.json();return v.error||v.ready||'latest'`);
  await w.until(`document.querySelector('.item')`);
  for (let i = 0; i < 50 && !asked.length; i++) await sleep(100);
  check('it checks by itself', asked[0]?.url === '/clutchm0nkey/corkboard/releases/latest/download/latest.txt', asked.map(a => a.url));
  check('and sends nothing about the person', Object.keys(asked[0].headers).sort().join() === 'connection,host,user-agent' && asked[0].headers['user-agent'] === 'corkboard', asked[0].headers);
  let r = await ask(w); check('a release signed by someone else is refused', r.includes("isn't signed"), r);
  serve('9.9.9', oldExe, ours, newExe); r = await ask(w); check('a changed program is refused', r.includes('damaged'), r);
  serve('9.9.9', oldExe); r = await ask(w); check('the wrong program is refused', r.includes("doesn't run"), r);
  serve('9.9.9', Buffer.from('MZ nonsense')); r = await ask(w); check('a broken program is refused', r.includes("doesn't run"), r);
  serve('0.0.1', newExe); r = await ask(w); check('an older version is ignored', r === 'latest', r);
  check('nothing has changed by then', now() === hash(oldExe) && tidy(), fs.readdirSync(home));
  check('no news on a first start', await w.js(`return document.querySelector('#toast').hidden`));

  serve('9.9.9', newExe); drops = 1;
  await w.click('[data-do=settings]'); await w.until(`document.querySelector('#check')`); await w.click('#check');
  check('a good one is installed, even after a dropped connection', await w.until(`/9.9.9 is ready/.test(document.querySelector('#toast').textContent)`, 20000) && now() === hash(newExe));
  check('and shows under Board', await w.until(`document.querySelector('#restart')`)); await sleep(300); await w.shot('u1-ready');
  await w.click('#toast button:last-child');
  check('Later puts it away', await w.js(`return document.querySelector('#toast').hidden && !!document.querySelector('#restart')`));
  await w.click('[data-do=note]'); await w.until(`document.querySelector('.editing')`); await w.type('Half written');
  await w.click('[data-do=settings]'); await w.click('#restart'); await sleep(2500);
  const b = await connect(), kill = () => b.js(`ipc.postMessage('{"do":"quit"}')`).catch(() => {});
  try {
    check('the new version takes over, and says so', await b.until(`/updated to 9.9.9/.test(document.querySelector('#toast').textContent)`, 10000));
    check('with everything on the board', await b.until(`[...document.querySelectorAll('.note .text')].some(t=>t.textContent==='Half written')`));
    await b.click('#toast button'); check('it says what is new', await b.until(`document.querySelectorAll('#panel li').length > 0`)); await sleep(300); await b.shot('u2-news');
    check('only once', await b.until(`(await (await fetch('/api/window',{method:'POST'})).json()).news.length === 0`));
    r = await ask(b); check('it does not update again', r === 'latest', r);
    check('the old program is gone', now() === hash(newExe) && tidy(), fs.readdirSync(home));
    await b.click('[data-do=settings]'); await b.js(`[...document.querySelectorAll('#panel input[type=checkbox]')].at(-1).click()`); await sleep(400);
    check('it can be turned off', JSON.parse(fs.readFileSync(path.join(data, 'settings.json'))).auto === false); await b.shot('u3-board');
    check('no errors in the page', !w.errors.length && !b.errors.length, [...w.errors, ...b.errors]);
  } finally { await kill(); await sleep(1200); server.close(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }); }
});
