// String tied to anything, the kinds of string, and the decorations.
import fs from 'fs';
import path from 'path';
import { check, data, run, sleep } from './window.mjs';
const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'board.json'), 'utf8'));
const eventually = async (f, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) try { if (f()) return true; } catch {} return false; };
const near = (a, b, d = 2) => Math.abs(a - b) <= d;

await run(async w => {
  const { js, until, shot, click, drag, mouse, key } = w;
  await until(`document.querySelectorAll('.item').length === 2`);
  const press = async (x, y) => { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
  const kind = t => js(`[...document.querySelectorAll('#kinds button')].find(b=>b.textContent===${JSON.stringify(t)}).click()`);
  const str = async (a, b, t) => { await click('[data-do=string]'); if (t) await kind(t); await press(...a); if (t === 'Christmas lights') { await mouse('mouseMoved', 700, 420, { buttons: 0 }); await sleep(150); await shot('l0-choosing'); } await press(...b); };
  const point = (n, t) => js(`const p=document.querySelectorAll('#strings .cord')[${n}],q=p.getPointAtLength(p.getTotalLength()*${t});return [q.x,q.y]`);
  const ends = n => js(`return ['k1','k2'].map(k=>{const c=document.querySelectorAll('#strings > g')[${n}].parts[k];return [+c.getAttribute('cx'),+c.getAttribute('cy')]})`);
  const strings = n => eventually(() => saved().strings.length === n);

  // Anywhere.
  await str([150, 150], [900, 150]); await strings(1);
  let on = await point(0, .4); await str(on, [500, 640]);
  check('a string can be tied to another string', await eventually(() => { const s = saved().strings[1]; return s.a.id === saved().strings[0].id && s.a.t > .3 && s.a.t < .5; }), saved().strings);
  await press(60, 700); on = await point(0, .8); await press(...on); await drag([900, 150], [900, 350]); await sleep(300);
  const [a] = await ends(1), t = saved().strings[1].a.t, p = await js(`const p=document.querySelector('#strings .cord'),l=p.getTotalLength();let b=1e9;for(let i=0;i<=400;i++){const q=p.getPointAtLength(l*i/400);b=Math.min(b,Math.hypot(q.x-${a[0]},q.y-${a[1]}))}return b`);
  check('and stays on it when that one moves', p < 3 && a[1] > 180, [a, t, p]);
  await press(60, 700); const own = await point(1, .5); await press(...own); await sleep(100); const e = (await ends(1))[1]; await drag(e, [a[0] + 60, a[1] + 30]); await sleep(400);
  check('a string is never tied to itself', saved().strings[1].b.id !== saved().strings[1].id, saved().strings);
  await press(60, 700); await press(...await point(0, .8)); const b0 = (await ends(0))[1]; await drag(b0, await point(1, .5)); await sleep(500);
  check('nor two to each other', saved().strings[0].b.id !== saved().strings[1].id, saved().strings);
  await key('Delete', 'Delete', 46); check('what hung on a removed string stays where it was', await eventually(() => saved().strings.length === 1 && !saved().strings[0].a.id && saved().strings[0].a.x > 100), saved().strings);
  await key('z', 'KeyZ', 90, 2); check('and undo ties it back', await eventually(() => saved().strings.length === 2 && saved().strings[1].a.id === saved().strings[0].id), saved().strings);
  await click('[data-do=string]'); await press(2, 420); await press(400, 3);
  check('it can start on the very edge, border and all', await eventually(() => { const s = saved().strings[2]; return s && near(s.a.x, 2) && near(s.b.y, 3); }), saved().strings);
  for (let i = 0; i < 3; i++) { await press(60, 700); const n = await js(`return document.querySelectorAll('#strings .cord').length-1`); await press(...await point(n, .5)); await key('Delete', 'Delete', 46); await sleep(80); }
  check('all gone again', await strings(0), saved().strings);

  // Kinds. The page is told that it's in view here, whatever covers the real window.
  await js(`window.hid=false;const f=window.fetch;window.fetch=(u,o)=>u==='/api/covered'?Promise.resolve(new Response(String(hid))):f(u,o)`); await sleep(100);
  await str([150, 120], [1000, 120], 'RGB glow'); await str([150, 250], [1000, 250], 'Christmas lights'); await str([150, 380], [1000, 380], 'Warm lights');
  check('the kinds are kept', await eventually(() => saved().strings.map(s => s.kind).join() === 'rgb,lights,warm'), saved().strings);
  check('Christmas lights in five colours', await js(`return new Set([...document.querySelectorAll('#strings > g')[1].querySelectorAll('.bulbs path:nth-of-type(2)')].map(k=>k.getAttribute('fill'))).size`) === 5);
  check('and their glass shows', await js(`return getComputedStyle(document.querySelector('#strings .bulbs path:nth-of-type(2)')).fill`) === 'rgb(255, 65, 54)');
  const wave = () => js(`return document.querySelector('#strings linearGradient').getAttribute('gradientTransform')`), w0 = await wave(); await sleep(400);
  check('the rainbow moves', w0 && w0 !== await wave(), w0);
  const beat = () => js(`return document.querySelector('#strings').dataset.beat`), b1 = await beat(); await sleep(1200); check('the lights twinkle', b1 !== await beat(), b1);
  check('warm lights are steady', await js(`return !document.querySelectorAll('#strings > g')[2].classList.contains('moving')`) && saved().strings[2].still === true);
  await js('hid=true'); await sleep(3200); const w3 = await wave(), b3 = await beat(); await sleep(1200); check('nothing moves while the board is covered', w3 === await wave() && b3 === await beat());
  await js('hid=false'); await sleep(3200); check('and it goes on afterwards', w3 !== await wave());
  await press(1100, 700); await sleep(200); await shot('l1-kinds');
  await press(...await point(0, .5)); await js(`document.querySelector('#ctx [title="Moving lights"],#ctx [aria-label="Moving lights"]').click()`); await sleep(100); const w1 = await wave(); await sleep(300);
  check('and the rainbow can be held still', w1 === await wave() && await eventually(() => saved().strings[0].still === true), w1);
  await js(`document.querySelector('#ctx .which').click()`); await sleep(100); await shot('l2-ctx'); await js(`document.querySelectorAll('#pop button')[1+1].click()`);
  check('a string can change its kind', await eventually(() => saved().strings[0].kind === 'lights' && !saved().strings[0].still), saved().strings[0]);
  await js(`document.querySelector('#ctx .which').click()`); await js(`document.querySelectorAll('#pop button')[0].click()`);
  check('and go back to plain', await eventually(() => !('kind' in saved().strings[0]) && saved().strings[0].color === '#c9302c') && await js(`return document.querySelectorAll('#strings > g')[0].querySelectorAll('.bulbs *').length`) === 0, saved().strings[0]);

  // Decorations.
  await press(1100, 700); await click('[data-do=stickers]'); await sleep(200); await shot('l3-panel');
  const all = await js(`return [...document.querySelectorAll('#panel .drawn button')].map(b=>[b.title,b.querySelector('svg,.tape')?.getBoundingClientRect().width>5])`);
  check('every decoration is drawn', all.length === 36 && all.every(k => k[1]), all.filter(k => !k[1]).concat(all.length));
  await js(`document.querySelector('#panel [title=Bow]').click()`); check('a bow goes on the board', await eventually(() => saved().items.at(-1).kind === 'bow'), saved().items.at(-1));
  // All of them at once, to look at.
  await js(`const {DRAWN,GROUPS}=await import('/stickers.js');let x=20,y=0,h=0,html='';for(const k of Object.values(GROUPS).flat()){const d=DRAWN[k],z=1.5*(d.size||1.15);if(x+d.w*z>1500){x=20;y+=h+24;h=0}html+='<div class="sticker" style="position:absolute;left:'+x+'px;top:'+(y+20)+'px;width:'+d.w*z+'px;height:'+d.h*z+'px">'+d.svg(d.color)+'</div>';x+=d.w*z+26;h=Math.max(h,d.h*z)}const s=document.createElement('div');s.style.cssText='position:fixed;inset:0;z-index:99;background:#cf9d61';s.innerHTML=html;document.body.append(s)`); await sleep(200); await shot('l4-all');
  check('no errors in the page', !w.errors.length, w.errors);
});
