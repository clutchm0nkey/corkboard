// A board larger than its window.
import fs from 'fs';
import path from 'path';
import { check, data, run, sleep } from './window.mjs';
const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'board.json'), 'utf8'));
const eventually = async (f, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) try { if (f()) return true; } catch {} return false; };
const near = (a, b, d = 2) => Math.abs(a - b) <= d;

await run(async w => {
  const { js, until, shot, click, drag, mouse, type, key, cdp } = w;
  await until(`document.querySelectorAll('.item').length === 2`);
  const size = () => js(`const v=document.querySelector('#view'),s=document.querySelector('#stage');return {x:v.scrollLeft,y:v.scrollTop,w:s.offsetWidth,h:s.offsetHeight,iw:innerWidth,ih:innerHeight}`);
  const press = async (x, y) => { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
  const wheel = (dx, dy, x = 100, y = 500) => cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy });
  let s = await size();
  check('a board that fits has nothing to scroll', s.w === s.iw && s.h === s.ih && await js(`return document.querySelector('#down').hidden && document.querySelector('#across').hidden`), s);
  await js(`ipc.postMessage(JSON.stringify({do:'bounds',at:{x:100,y:60,w:1000,h:700},done:true}))`); await until('innerWidth===1000&&innerHeight===700'); await sleep(200);
  s = await size(); check('a smaller window scrolls to what no longer fits', s.w > 1100, s);
  await js(`document.querySelector('#view').scrollTo(0,0)`);

  // A long note.
  await click('[data-do=note]'); await until(`document.querySelector('.editing')`);
  for (let i = 0; i < 40; i++) { await type('Line ' + i); await key('Enter', 'Enter', 13); }
  await type('The end');
  check('a note grows with what is written', await eventually(() => saved().items.at(-1).h > 1000), saved().items.at(-1).h);
  s = await size(); check('and the board with it', s.h > 1000, s);
  const caret = await js(`const r=getSelection().getRangeAt(0).getBoundingClientRect();return [r.top,r.bottom]`);
  check('and the writing stays in sight', s.y > 300 && caret[0] > 0 && caret[1] <= s.ih - 80, [s, caret]);
  check('none of it is cut off', await js(`const t=document.querySelector('.editing .text');return t.scrollHeight<=t.clientHeight+1`)); await sleep(200); await shot('s1-long');
  await key('Escape', 'Escape', 27);
  check('its buttons are in the window', await js(`const r=document.querySelector('#ctx').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight-60`));

  // Getting around.
  await press(60, 300); await js(`document.querySelector('#view').scrollTo(0,0)`);
  await wheel(0, 300); check('the wheel scrolls down', await until(`document.querySelector('#view').scrollTop > 200`));
  await wheel(80, 0); check('and sideways', await until(`document.querySelector('#view').scrollLeft > 40`));
  await sleep(300); const cork = await js(`return document.querySelector('#look').style.backgroundPosition`); s = await size();
  check('the cork moves with it', cork === `${-s.x}px ${-s.y}px`, [cork, s]);
  await key('Home', 'Home', 36); await sleep(300); s = await size(); check('Home goes back to the start', s.x === 0 && s.y === 0, s);
  await drag([60, 500], [60, 300]); s = await size(); check('pulling the empty board moves it', near(s.y, 200), s);
  const bar = await js(`const r=document.querySelector('#down').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,r.height]`);
  await drag(bar.slice(0, 2), [bar[0], bar[1] + 80]); s = await size(); check('and so does its bar', s.y > 260, s);

  // Everything still lands where the pointer is.
  await js(`document.querySelector('#view').scrollTo(0,400)`); await sleep(100);
  await mouse('mousePressed', 150, 300); await mouse('mouseReleased', 150, 300); await mouse('mousePressed', 150, 300, { clickCount: 2 }); await mouse('mouseReleased', 150, 300, { clickCount: 2 });
  await until(`document.querySelector('.editing')`); await type('Low'); await key('Escape', 'Escape', 27);
  check('a double-click adds a note where it was, scrolled', await eventually(() => { const i = saved().items.at(-1); return near(i.x, 150) && near(i.y, 770); }), saved().items.at(-1));
  await js(`const c=new OffscreenCanvas(100,80);c.getContext('2d').fillRect(0,0,100,80);const d=new DataTransfer();d.items.add(new File([await c.convertToBlob()],'a.png'));document.querySelector('#items').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,clientX:120,clientY:120,dataTransfer:d}))`);
  check('and a picture', await eventually(() => { const i = saved().items.at(-1); return i.type === 'image' && near(i.x, 120) && near(i.y, 520); }), saved().items.at(-1));

  // Making room by dragging to the edge.
  const pic = saved().items.at(-1), before = await size();
  await mouse('mousePressed', 120, 120); await mouse('mouseMoved', 500, 300); await mouse('mouseMoved', 992, 300); await sleep(1100);
  s = await size(); check('holding something at the edge scrolls on', s.x > before.x + 200 && s.w > before.w, [before, s]);
  await mouse('mouseMoved', 700, 300); const held = await size(); await mouse('mouseReleased', 700, 300); await sleep(400);
  s = await size(); const find = () => saved().items.find(i => i.id === pic.id);
  const dropped = await eventually(() => near(find().x, s.x + 700, 3) && near(find().y, s.y + 300, 3)), now = find();
  check('and the view stays still', near(s.x, held.x), [held, s]);
  check('and it is dropped where the pointer is', dropped, [now, s]);
  await sleep(200); await shot('s2-far');
  await press(now.x - s.x, now.y - s.y); const h = await js(`const r=document.querySelector('#sel .e').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`);
  await mouse('mousePressed', ...h); await mouse('mouseMoved', 900, h[1]); await mouse('mouseMoved', 990, h[1]); await sleep(900); await mouse('mouseReleased', 990, h[1]);
  check('something can be made wider than the window', await eventually(() => saved().items.find(i => i.id === pic.id).w > 500), saved().items.find(i => i.id === pic.id));
  await key('Delete', 'Delete', 46); await sleep(300); await key('Home', 'Home', 36); await sleep(400); const after = await size(); check('the room goes when nothing needs it', after.w < s.w, [after, s]);
  await js(`ipc.postMessage(JSON.stringify({do:'place',screen:'',mode:'fill'}))`); await until('innerWidth>1100'); await sleep(200); s = await size();
  check('a window with room for it all has nothing to scroll sideways', s.w === s.iw && s.x === 0, s);
  check('no errors in the page', !w.errors.length, w.errors);
});
