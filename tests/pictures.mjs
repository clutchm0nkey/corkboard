// Takes the pictures for the GitHub page, of made-up boards.
//   node tests/pictures.mjs <Corkboard.exe> <work folder> <folder with .svg scenes>
import fs from 'fs';
import path from 'path';
import { check, connect, run, sleep } from './window.mjs';
const scenes = process.argv[4] && path.resolve(process.argv[4]);
const note = (id, x, y, w, h, r, paper, edge, html, bw = 2) => ({ id, type: 'note', x, y, w, h, r, paper, edge, bw, html });
const pic = (id, src, x, y, w, h, r, frame = 'polaroid', edge = '#fdfcf8') => ({ id, type: 'image', src, x, y, w, h, r, frame, edge });
const st = (kind, x, y, w, h, r, color, on, id = kind + x) => ({ id, type: 'sticker', kind, x, y, w, h, r, color, ...(on ? { on } : {}) });
const pin = (id, x, y, on, color = '#e8483f') => st('pin', x, y, 34, 49.3, 0, color, on, id);
const emoji = (char, x, y, s, r, on) => ({ ...st('emoji', x, y, s, s, r, '', on, 'e' + x), char });
const cord = (a, b, color = '#c9302c', slack = .12) => ({ id: a + b, a: { id: a, u: .5, v: .6 }, b: { id: b, u: .5, v: .6 }, color, w: 3, slack });
const size = (px, t) => `<span style="font-size:${px}px">${t}</span>`, face = (f, t) => `<span style="font-family:${f}">${t}</span>`;

await run(async w => {
  await w.until(`document.querySelector('.item')`);
  const src = {};
  if (scenes) for (const n of ['arctic', 'forest', 'midnight', 'sand']) {
    const svg = fs.readFileSync(path.join(scenes, n + '.svg')).toString('base64');
    src[n] = await w.js(`const i=new Image();i.width=1200;i.height=900;i.src='data:image/svg+xml;base64,${svg}';await i.decode();const c=document.createElement('canvas');c.width=1200;c.height=900;c.getContext('2d').drawImage(i,0,0,1200,900);const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.92));return (await (await fetch('/api/picture',{method:'POST',body:b})).json()).name`);
  }
  const show = async (board, name, more) => {
    await w.js(`await fetch('/api/save',{method:'POST',body:${JSON.stringify(JSON.stringify(board))}});location.reload()`).catch(() => {});
    await sleep(900); check(name, await w.until(`document.querySelectorAll('.item').length===${board.items.length}&&[...document.images].every(i=>i.naturalWidth)`, 8000));
    if (more) await more(); else await w.js(`document.body.classList.add('idle')`);
    await sleep(500); await w.shot(name);
  };
  const bg = (color, more = {}) => ({ style: 'cork', color, opacity: 1, image: '', fit: 'cover', ...more });
  const run2 = (kind, a, b, slack, w = 3, more = {}) => ({ id: kind + a + b, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, color: '#c9302c', w, slack, kind, ...more });
  const party = { v: 1, bg: bg('#2c3947', { frame: 'wood', frameColor: '#6b4329', frameWidth: 16 }), items: [
    note('n1', 480, 470, 330, 250, -3, '#ffe88a', '#e0bd3f', `<b>${size(26, 'Party, Saturday!')}</b><br><s>Send the invitations</s><br>Order the cake<br>Hang up the lights`), note('n2', 1440, 480, 300, 220, 3, '#ffc2cf', '#d9728a', `<b>Bring</b><br>Something to eat<br>A warm jumper<br>Music`),
    note('n3', 960, 660, 300, 190, 1, '#c4ecd0', '#55a86d', `${face('Georgia', `<i>${size(24, 'Everybody is welcome')}</i>`)}`, 4),
    st('bow', 960, 545, 110, 84, 0, '#d6362f', 'n3'), st('heartpin', 480, 340, 40, 62, 0, '#e2507a', 'n1'), st('flowerpin', 1440, 362, 44, 64, 0, '#ff9ec4', 'n2'), st('bouquet', 250, 790, 168, 208, -6, '#f0628a'), st('sunflower', 1660, 800, 120, 120, 0, '#f8b826'), st('tulip', 1540, 800, 74, 148, -6, '#f0628a'), st('lavender', 1775, 810, 76, 166, 6, '#9a7bd0'),
    st('blossom', 1690, 300, 200, 130, 0, '#ffb7cf'), st('rosette', 640, 750, 90, 129, 4, '#2f6fd0'), st('daisy', 215, 330, 80, 80, 0, '#ffffff'), st('rose', 215, 440, 84, 84, 0, '#d8324a'), st('bunting', 960, 300, 420, 118, 0, '#e8483f'), st('pearl', 752, 254, 24, 24, 0, '#f3ece2'), st('pearl', 1168, 254, 24, 24, 0, '#f3ece2'),
  ], strings: [run2('lights', [20, 40], [960, 60], .09), run2('lights', [960, 60], [1900, 40], .09), run2('warm', [20, 170], [960, 170], .06, 3, { still: true }), run2('warm', [960, 170], [1900, 170], .06, 3, { still: true }), run2('rgb', [30, 930], [1890, 930], .02, 4)] };
  await show(party, 'lights');
  await show(party, 'stickers', () => w.click('[data-do=stickers]'));
  if (!scenes) return;
  const trip = { v: 1, bg: bg('#cf9d61'), items: [
    pic('p1', src.arctic, 420, 330, 390, 340, -4), pic('p2', src.sand, 990, 270, 370, 325, 3), pic('p3', src.forest, 1510, 350, 390, 340, -2.5), pic('p4', src.midnight, 1130, 740, 400, 345, -3),
    note('n1', 610, 750, 330, 270, 3, '#ffe88a', '#e0bd3f', `<b>${size(26, 'The big trip')}</b><br><s>Book the train</s><br><s>Find the good boots</s><br>Ask Sam about the cabin<br><u>Passport!</u>`),
    note('n2', 1595, 770, 270, 200, 4, '#bfe0fb', '#4e95cf', `<i>${face('Georgia', size(24, 'Not all who wander are lost'))}</i>`, 4),
    note('n3', 210, 740, 220, 180, -5, '#ffc2cf', '#d9728a', `<b>Pack</b><br>Camera<br>Warm socks<br>Maps`),
    pin('a', 432, 172, 'p1'), pin('b', 982, 122, 'p2', '#3a86d8'), pin('c', 1520, 192, 'p3', '#3f9e58'), pin('d', 1124, 584, 'p4', '#f6c12f'),
    st('tape', 615, 614, 130, 34, 2, '#8fc9bd', 'n1'), st('clip', 1690, 676, 32, 85, 8, '#aab3bb', 'n2'), st('tack', 206, 660, 30, 30, 0, '#8b5cc4', 'n3'),
    st('heart', 575, 455, 54, 50, 14, '#e2507a', 'p1'), st('star', 1690, 480, 60, 58, 12, '#f6c12f', 'p3'), st('arrow', 830, 610, 120, 62, -32, '#d6362f'), emoji('📷', 285, 800, 46, 8, 'n3'),
  ], strings: [cord('a', 'b'), cord('b', 'c'), cord('c', 'd')] };
  await show(trip, 'board');
  await show(trip, 'note', async () => {
    const p = await w.js(`const r=[...document.querySelectorAll('.note')][0].getBoundingClientRect();return [r.x+r.width/2,r.bottom-40]`);
    await w.mouse('mousePressed', ...p); await w.mouse('mouseReleased', ...p); await w.until(`document.querySelector('.editing')`);
    await w.click('#ctx .ink'); await sleep(200);
  });
  const night = { v: 1, bg: bg('#2c3947'), items: [
    pic('p1', src.midnight, 960, 420, 520, 400, 0, 'white'), pic('p2', src.forest, 1560, 300, 320, 250, 4, 'white'), pic('p3', src.sand, 370, 720, 320, 250, -4, 'white'),
    note('n1', 370, 290, 280, 220, -3, '#ffffff', '#2b2622', `${face('Courier New', `<b>${size(24, 'WHO TOOK THE LAST BISCUIT?')}</b><br><br>${size(18, 'Tuesday, 3:15 pm')}`)}`, 4),
    note('n2', 1540, 740, 300, 220, 3, '#ffe88a', '#d6362f', `<b>Suspects</b><br><s>The dog</s><br><s>Grandma</s><br><span style="color:#d6362f">The cat?</span>`, 4),
    note('n3', 930, 830, 260, 170, -2, '#c4ecd0', '#55a86d', `Crumbs found <i>on the sofa</i>`),
    pin('a', 375, 192, 'n1'), pin('b', 960, 232, 'p1'), pin('c', 1552, 188, 'p2'), pin('d', 362, 606, 'p3'), pin('e', 1534, 642, 'n2'), pin('f', 926, 756, 'n3'),
    st('ring', 1452, 741, 128, 52, 3, '#d6362f', 'n2'), st('question', 1150, 520, 58, 88, 10, '#d6362f', 'p1'), emoji('🐱', 1640, 745, 60, 8, 'n2'), emoji('👀', 1130, 860, 60, -8),
  ], strings: [cord('a', 'b', '#d6362f', .1), cord('b', 'c', '#d6362f', .1), cord('b', 'e', '#d6362f', .06), cord('d', 'b', '#d6362f', .06), cord('d', 'f', '#d6362f', .16)] };
  await show(night, 'mystery');
});
