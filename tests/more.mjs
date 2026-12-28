// The board's border, loose string, resizing by the edges, and the less usual kinds of picture.
import fs from 'fs';
import path from 'path';
import { check, data, run, sleep } from './window.mjs';
const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'board.json'), 'utf8'));
const place = () => JSON.parse(fs.readFileSync(path.join(data, 'window.json'), 'utf8'));
const eventually = async (f, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) try { if (f()) return true; } catch {} return false; };
const near = (a, b) => Math.abs(a - b) < 2;

await run(async w => {
  const { js, until, shot, click, drag, mouse, key } = w;
  await until(`document.querySelectorAll('.item').length === 2`);
  const press = async (x, y) => { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };

  // Border.
  check('a new board has a wooden border', await js(`return getComputedStyle(document.querySelector('#frame')).borderTopWidth`) === '16px');
  await click('[data-do=settings]'); await until(`document.querySelector('#panel')`);
  const seg = t => js(`[...document.querySelectorAll('#panel .seg button')].find(b=>b.textContent===${JSON.stringify(t)}).click()`);
  await seg('Wide'); check('it can be wider', await eventually(() => saved().bg.frameWidth === 28)); await sleep(300); await shot('m1-wood');
  await js(`const s=document.querySelectorAll('#panel .swatches')[1];s.children[10].click()`);
  await seg('Plain'); check('or plain, in another colour', await eventually(() => saved().bg.frame === 'plain' && saved().bg.frameColor === '#2b4a78')); await sleep(200); await shot('m2-plain');
  await seg('None'); check('or not there', await js(`return document.querySelector('#frame').hidden`) && await eventually(() => saved().bg.frame === 'none'));
  await seg('Wood'); await key('Escape', 'Escape', 27);

  // String on the board itself.
  await click('[data-do=string]'); await press(200, 200); await press(500, 260);
  check('string from board to board', await eventually(() => { const s = saved().strings[0]; return s.a.x === 200 && s.a.y === 200 && s.b.x === 500 && !s.a.id && !s.b.id; }), saved().strings);
  await sleep(200); await shot('m3-string');
  const note = saved().items[0];
  await drag([500, 260], [note.x, note.y + 70]);
  check('an end can be dragged onto a note', await eventually(() => saved().strings[0].b.id === note.id), saved().strings);
  await press(60, 700); await drag([note.x, note.y + 100], [note.x + 80, note.y + 150]);
  const tipAt = () => js(`const k=document.querySelectorAll('#strings g circle');return [+k[1].getAttribute('cx'),+k[1].getAttribute('cy')]`), t0 = await tipAt();
  check('then it follows the note', near(t0[0], note.x + 80) && near(t0[1], note.y + 120), [t0, note.x, note.y]);
  await press(60, 700); const mid = await js(`const p=document.querySelector('#strings .cord'),q=p.getPointAtLength(p.getTotalLength()*.3);return [q.x,q.y]`);
  await press(...mid); await drag(t0, [300, 640]);
  check('and can be put back on the board', await eventually(() => { const b = saved().strings[0].b; return !b.id && near(b.x, 300) && near(b.y, 640); }), saved().strings);
  await drag([300, 640], [201, 201]); await sleep(500);
  check('it cannot be dragged down to nothing', near(saved().strings[0].b.x, 300), saved().strings);
  await click('[data-do=string]'); await drag([700, 760], [1100, 800]);
  check('string by dragging', await eventually(() => saved().strings.length === 2 && saved().strings[1].b.x === 1100), saved().strings);
  await key('Delete', 'Delete', 46); check('Delete removes only that string', await eventually(() => saved().strings.length === 1 && saved().items.length === 2));

  // Pictures.
  const drop = (name, bytes) => js(`const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob('${Buffer.from(bytes).toString('base64')}'),c=>c.charCodeAt(0))],'${name}'));document.querySelector('#items').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,clientX:1300,clientY:400,dataTransfer:d}))`);
  const W = 64, H = 48, tags = [[256, 3, W], [257, 3, H], [258, 3, 8], [259, 3, 1], [262, 3, 2], [273, 4, 8], [277, 3, 3], [278, 3, H], [279, 4, W * H * 3]];
  const tiff = Buffer.alloc(8 + W * H * 3 + 2 + tags.length * 12 + 4, 120); tiff.write('II*\0', 0, 'latin1'); let o = 8 + W * H * 3; tiff.writeUInt32LE(o, 4); tiff.writeUInt16LE(tags.length, o); o += 2;
  for (const [a, b, v] of tags) { tiff.writeUInt16LE(a, o); tiff.writeUInt16LE(b, o + 2); tiff.writeUInt32LE(1, o + 4); tiff.writeUInt32LE(v, o + 8); o += 12; } tiff.writeUInt32LE(0, o);
  const count = n => until(`document.querySelectorAll('.image img').length===${n}&&[...document.images].every(i=>i.naturalWidth)`, 6000);
  await drop('scan.tif', tiff); check('a scan (TIFF)', await count(1), await js(`return document.querySelector('#toast').textContent`));
  await drop('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><circle cx="10" cy="10" r="9" fill="red"/></svg>'); check('a drawing (SVG)', await count(2), await js(`return document.querySelector('#toast').textContent`));
  let n = 2; if (fs.existsSync('target/photo.heic')) { await drop('IMG_0001.HEIC', fs.readFileSync('target/photo.heic')); check('an iPhone photo (HEIC)', await count(++n), await js(`return document.querySelector('#toast').textContent`)); }
  // Rarer kinds, through the same door. One with nothing in the file to tell it by (TGA) goes by its name.
  const tga = Buffer.alloc(18 + 30 * 20 * 3, 90); tga.fill(0, 0, 18); tga[2] = 2; tga.writeUInt16LE(30, 12); tga.writeUInt16LE(20, 14); tga[16] = 24;
  await drop('old game.TGA', tga); check('a TGA, known by its name', await count(++n), await js(`return document.querySelector('#toast').textContent`));
  const ico = fs.readFileSync('assets/icon.ico'); await drop('app.ico', ico); check('an icon', await count(++n), await js(`return document.querySelector('#toast').textContent`));
  const psd = Buffer.concat([Buffer.from('8BPS\0\x01\0\0\0\0\0\0\0\x03\0\0\0\x10\0\0\0\x10\0\x08\0\x03', 'latin1'), Buffer.alloc(14), Buffer.alloc(16 * 16 * 3, 160)]);
  await drop('poster.psd', psd); check('a Photoshop file', await count(++n), await js(`return document.querySelector('#toast').textContent`));
  const srv = (await import('http')).createServer((q, r) => r.end(tiff)).listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
  await js(`const d=new DataTransfer();d.setData('text/html','<img src="http://127.0.0.1:${srv.address().port}/scan.tif">');document.querySelector('#items').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,clientX:900,clientY:700,dataTransfer:d}))`);
  check('a rare kind from a web page', await count(++n), await js(`return document.querySelector('#toast').textContent`)); srv.close();
  await js(`Object.defineProperty(document,'hasFocus',{value:()=>false,configurable:true});dispatchEvent(new Event('blur'));await new Promise(r=>setTimeout(r,700))`);
  await drop('IMG_0002.HEIC', '\0\0\0\x18ftypheic broken'); await until(`/iPhone photo/.test(document.querySelector('#toast').textContent)`); await sleep(400);
  check('a refusal can be seen while another window is in use', await js(`const t=document.querySelector('#toast');return document.body.classList.contains('away')&&!t.hidden&&getComputedStyle(t).opacity==='1'`)); await shot('m4-refused');
  await js(`delete document.hasFocus;dispatchEvent(new Event('focus'))`);

  // Size and place, with no mode to go into first.
  await js(`ipc.postMessage(JSON.stringify({do:'bounds',at:{x:200,y:100,w:1200,h:760},done:true}))`); await until('innerWidth===1200'); await js('await onScreens()');
  await drag([1198, 300], [1098, 300]); check('the right edge resizes', await until('innerWidth===1100') && await eventually(() => place().rect.w === 1100), place());
  await sleep(300); await drag([500, 758], [500, 708]); check('the bottom edge too', await until('innerHeight===710'), await js('return innerHeight'));
  await sleep(300); await drag([1095, 705], [1135, 735]); check('and a corner', await until('innerWidth===1140&&innerHeight===740'), await js('return [innerWidth,innerHeight]'));
  await sleep(300); const grip = await js(`const r=document.querySelector('#grip').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`), p0 = place().rect;
  await mouse('mousePressed', ...grip); await mouse('mouseMoved', grip[0] + 60, grip[1] + 30); await sleep(200); await mouse('mouseReleased', grip[0], grip[1]);
  await sleep(500); check('the handle moves it, at the same size', place().rect.w === 1140 && place().rect.h === 740 && (place().rect.x !== p0.x || place().rect.y !== p0.y), [p0, place().rect]);
  await sleep(200); await shot('m5-window');
  check('no errors in the page', !w.errors.length, w.errors);
});
