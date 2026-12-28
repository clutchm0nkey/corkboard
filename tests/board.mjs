import fs from 'fs';
import http from 'http';
import path from 'path';
import { spawnSync } from 'child_process';
import { check, connect, data, exe, life, run, sleep, start } from './window.mjs';

const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'board.json'), 'utf8'));
const eventually = async (f, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) try { if (f()) return true; } catch {} return false; };

await run(async first => {
  let w = first;
  const { js, until, shot, click, drag, mouse, key } = w;
  check('the board opens', await until(`document.querySelectorAll('.item').length === 2`));
  await sleep(400); await shot('1-first');
  const [W] = await js('return [innerWidth]');
  check('saved at once', await eventually(() => saved().items.length === 2));

  // Pictures, dropped as files and from a web page.
  const drop = (x, y, make) => js(`const d=new DataTransfer();${make};document.querySelector('#items').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,clientX:${x},clientY:${y},dataTransfer:d}))`);
  const paint = (cw, ch, a, b) => `const c=new OffscreenCanvas(${cw},${ch}),g=c.getContext('2d'),q=g.createLinearGradient(0,0,${cw},${ch});q.addColorStop(0,'${a}');q.addColorStop(1,'${b}');g.fillStyle=q;g.fillRect(0,0,${cw},${ch});const b=await c.convertToBlob()`;
  await drop(W - 400, 260, `${paint(4000, 3000, '#1d4e89', '#f7b267')};d.items.add(new File([b],'sea.png',{type:'image/png'}))`);
  check('a dropped picture appears', await until(`document.querySelector('.image img')?.naturalWidth === 2560`, 9000));
  const items = () => js(`return JSON.parse(JSON.stringify([...document.querySelectorAll('.item')].map(n=>({id:n.dataset.id,c:n.className,w:n.offsetWidth,h:n.offsetHeight,t:n.style.transform}))))`);
  check('at the pointer, in proportion', await eventually(() => { const i = saved().items.at(-1); return i.type === 'image' && i.x === W - 400 && i.y === 260 && i.w === 340 && i.h === 255; }), saved().items.at(-1));
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'image/png'); r.end(fs.readFileSync('assets/icon.png')); }).listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
  await drop(W - 420, 640, `d.setData('text/html','<img src="http://127.0.0.1:${srv.address().port}/a.png">')`);
  check('a picture from a web page is fetched', await until(`document.querySelectorAll('.image').length === 2`, 8000)); srv.close();
  await drop(500, 500, `d.items.add(new File(['hello'],'notes.txt',{type:'text/plain'}))`);
  check('something else is refused, with the reason', await until(`/notes.txt/.test(document.querySelector('#toast').textContent)`));

  // Moving, resizing, turning.
  const photo = (await eventually(() => saved().items.filter(i => i.type === 'image').length === 2), saved().items.find(i => i.type === 'image' && i.w === 340));
  const now = () => saved().items.find(i => i.id === photo.id);
  await drag([photo.x, photo.y], [photo.x - 100, photo.y + 40]);
  check('moved', await eventually(() => now().x === photo.x - 100 && now().y === photo.y + 40), now());
  const handle = async h => js(`const r=document.querySelector('#sel .${h}').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`);
  let a = await handle('se'); await drag(a, [a[0] + 80, a[1] + 60]);
  check('a corner keeps the shape', await eventually(() => Math.abs(now().w - 420) < 1 && Math.abs(now().h - 315) < 1), now());
  a = await handle('e'); await drag(a, [a[0] - 60, a[1]]);
  check('an edge crops', await eventually(() => Math.abs(now().w - 360) < 1 && Math.abs(now().h - 315) < 1), now());

  // A pin on the picture goes where the picture goes, and turns with it.
  await click('[data-do=stickers]'); await sleep(300); await shot('3-stickers'); await click('.drawn button:nth-child(1)');
  check('the pin is added', await eventually(() => saved().items.at(-1).kind === 'pin'));
  const pin = () => saved().items.filter(i => i.kind === 'pin').at(-1), p0 = pin();
  await drag([p0.x, p0.y], [now().x, now().y - 130]);
  check('it sticks to the picture', await eventually(() => pin().on === photo.id), pin());
  const gap = () => [pin().x - now().x, pin().y - now().y], g0 = gap(), before = now();
  await drag([before.x, before.y + 40], [before.x - 90, before.y + 70]);
  check('and moves with it', await eventually(() => now().x === before.x - 90 && Math.hypot(gap()[0] - g0[0], gap()[1] - g0[1]) < .01), [g0, gap()]);
  a = await handle('turn'); await drag(a, [a[0] + 70, a[1] + 8]);
  check('and turns with it', await eventually(() => now().r > 5 && pin().r === now().r), [now().r, pin().r]);

  // String.
  const note = saved().items.find(i => i.type === 'note');
  await click('[data-do=string]'); await mouse('mousePressed', pin().x, pin().y); await mouse('mouseReleased', pin().x, pin().y); await mouse('mouseMoved', 700, 300, { buttons: 0 }); await drag([note.x, note.y + 60], [note.x, note.y + 60]);
  check('string joins two things', await eventually(() => saved().strings.length === 1 && saved().strings[0].a.id === pin().id && saved().strings[0].b.id === note.id), saved().strings);
  const d0 = await js(`return document.querySelector('.cord').getAttribute('d')`);
  await click('[aria-label="Let it hang"]');
  check('string can hang looser', await js(`return document.querySelector('.cord').getAttribute('d')`) !== d0);
  await shot('4-string');
  await mouse('mousePressed', 20, 20); await mouse('mouseReleased', 20, 20);

  // Remove and undo.
  const count = saved().items.length;
  await mouse('mousePressed', now().x, now().y + 40); await mouse('mouseReleased', now().x, now().y + 40); await key('Delete', 'Delete', 46);
  check('Delete takes the picture, its pin and its string', await eventually(() => saved().items.length === count - 2 && !saved().strings.length), saved().items.length);
  await click('#toast button');
  check('Undo brings all of it back', await eventually(() => saved().items.length === count && saved().strings.length === 1));

  // The board's own look.
  await click('[data-do=settings]'); await until(`document.querySelector('input[type=range]')`); await sleep(300); await shot('5-settings');
  await js(`const r=document.querySelector('input[type=range]');r.value=35;r.dispatchEvent(new Event('input'));r.dispatchEvent(new Event('change'))`);
  await click('#panel .swatches button:nth-child(7)');
  check('opacity and colour', await eventually(() => saved().bg.opacity === .35 && saved().bg.color === '#4a6fa0') && await js(`return document.querySelector('#look').style.opacity`) === '0.35', saved().bg);
  check('the pictures stay solid', await js(`return getComputedStyle(document.querySelector('.image')).opacity`) === '1');
  await js(`ipc.postMessage(JSON.stringify({do:'bounds',at:{x:200,y:100,w:900,h:600},done:true}))`);
  check('the board can be made smaller, and its contents fit', await until(`innerWidth < ${W} && [...document.querySelectorAll('.item')].every(n=>{const r=n.getBoundingClientRect();return r.right<=innerWidth&&r.bottom<=innerHeight})`), await js('return [innerWidth,innerHeight]'));
  await sleep(300); await shot('6-small');
  await js(`ipc.postMessage(JSON.stringify({do:'place',screen:'',mode:'icons'}))`);
  check('room for icons', await until(`innerWidth === ${W - 112}`), await js('return innerWidth'));
  await js(`ipc.postMessage(JSON.stringify({do:'place',screen:'',mode:'fill'}))`); await until(`innerWidth === ${W}`);
  const all = JSON.stringify(saved().items);
  check('no errors in the page', !w.errors.length, w.errors);

  // Off and on again. Written on just before closing, with no pause for the usual save.
  await js(`window.__n=document.querySelectorAll('.item').length`);
  await click('[data-do=note]'); await until(`document.querySelector('.editing')`); await w.type('Last words');
  spawnSync(exe, ['--quit'], { env: { ...process.env, CORKBOARD_DATA: data } });
  check('it closes when asked', await eventually(() => life.app.exitCode === 0, 6000), life.app.exitCode);
  check('and saved what was just written', /Last words/.test(saved().items.at(-1).html));
  life.app = start(); w = await connect();
  check('everything is back', await w.until(`document.querySelectorAll('.item').length === ${JSON.parse(all).length + 1} && [...document.images].every(i=>i.naturalWidth) && document.querySelectorAll('.cord').length === 1`, 8000));
  check('the same as it was', JSON.stringify(saved().items.slice(0, -1)) === all);
  await sleep(500); await w.shot('7-again');
  check('still no errors', !w.errors.length, w.errors);
});
