// Picks pictures through Windows' own file dialog, with the browser set up just as people have it.
process.env.AS_SHIPPED = '1';
import path from 'path';
import { spawn, spawnSync } from 'child_process';
const { check, run, sleep, life, data, exe } = await import('./window.mjs');
await run(async w => {
  await w.until(`document.querySelector('.item')`);
  const pick = (file, press) => new Promise(done => {
    const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tests/dialog.ps1', life.app.pid, path.resolve(file)]); let out = '', begun = false;
    p.stdout.on('data', d => { out += d; if (!begun && out.includes('watching')) { begun = true; press(); } }); p.on('exit', () => done(out.replace(/\s+/g, ' ')));
  });
  const forward = async () => { spawnSync(exe, [], { env: { ...process.env, CORKBOARD_DATA: data } }); await sleep(700); };
  const seen = () => w.js(`return document.visibilityState+' focus '+document.hasFocus()+' toast "'+document.querySelector('#toast').textContent+'"'`);
  await forward();
  let how = await pick('docs/icon.png', () => w.click('[data-do=image]').catch(() => {}));
  check('Picture puts the chosen file on the board', await w.until(`document.querySelector('.image img')?.naturalWidth`, 5000), [how, await seen()]);
  console.log(how, await seen());
  await forward(); await w.click('[data-do=settings]').catch(() => {});
  how = await pick('docs/mystery.png', () => w.click('#panel .seg button:nth-child(3)').catch(() => {}));
  check('Board, Picture sets the background', await w.until(`document.querySelector('#look').style.background.includes('images/')`, 5000), [how, await seen()]);
  console.log(how, await seen());
  check('no errors in the page', !w.errors.length, w.errors);
});
