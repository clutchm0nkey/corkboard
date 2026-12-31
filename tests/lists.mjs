// Bullet points and numbered lists in notes.
import fs from 'fs';
import path from 'path';
import { check, data, run, sleep } from './window.mjs';
const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'board.json'), 'utf8'));
const eventually = async (f, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) try { if (f()) return true; } catch {} return false; };

await run(async w => {
  const { js, until, shot, click, mouse, type, key } = w;
  await until(`document.querySelectorAll('.item').length === 2`);
  const T = `[...document.querySelectorAll('.note .text')].at(-1)`, html = () => js(`return ${T}.innerHTML`);
  const cmd = c => click(`#ctx [data-cmd=${c}]`), UL = 'insertUnorderedList', OL = 'insertOrderedList', on = c => js(`return document.querySelector('#ctx [data-cmd=${c}]').getAttribute('aria-pressed')==='true'`);
  const enter = () => key('Enter', 'Enter', 13), esc = () => key('Escape', 'Escape', 27);
  const points = tag => js(`return [...${T}.querySelectorAll('${tag} > li')].map(k=>k.innerText.trim())`);
  const add = async (x, y) => { for (const c of [1, 2]) { await mouse('mousePressed', x, y, { clickCount: c }); await mouse('mouseReleased', x, y, { clickCount: c }); } await until(`document.querySelector('.note.editing')`); };

  await add(250, 150);
  await type('Shopping'); await enter(); await cmd(UL);
  check('the bullets button shows as on', await on(UL) && !await on(OL));
  await type('Milk'); await enter(); await type('Bread'); await enter(); await type('Eggs');
  check('Enter starts the next point', (await points('ul')).join() === 'Milk,Bread,Eggs', await html());
  check('the line above is left alone', await js(`return ${T}.innerText.startsWith('Shopping') && !${T}.querySelector('ul').innerText.includes('Shopping')`), await html());
  check('still writing', await js(`return document.activeElement===${T}`));
  await key('Tab', 'Tab', 9); check('Tab moves a point in', (await points('ul ul')).join() === 'Eggs', await html());
  check('and stays in the note', await js(`return document.activeElement===${T}`));
  await key('Tab', 'Tab', 9, 8); check('Shift+Tab moves it back', !(await points('ul ul')).length && (await points('ul')).length === 3, await html());
  await enter(); await enter(); await type('After');
  check('Enter on an empty point ends the list', !(await points('ul')).join().includes('After') && !await on(UL), await html());
  await esc();
  check('lists are saved', await eventually(() => /<ul.*Milk.*<\/ul>/s.test(saved().items.at(-1).html)), saved().items.at(-1).html);

  // Numbers, long ones and large ones.
  await add(560, 150); await cmd(OL);
  for (let i = 1; i <= 12; i++) { await type('Step ' + i); if (i < 12) await enter(); }
  check('numbers', (await points('ol')).length === 12 && await on(OL), await html());
  await js(`getSelection().selectAllChildren(${T})`); await click('#ctx .size'); await click('#pop button:nth-child(9)');
  await click('#ctx .ink'); await click('#pop button:nth-child(4)');
  const m = await js(`const li=${T}.querySelector('li'),c=getComputedStyle(li,'::marker');return [c.fontSize,c.color,parseFloat(getComputedStyle(${T}.querySelector('ol')).paddingLeft)]`);
  check('numbers take the size and colour of the words', m[0] === '32px' && m[1] === 'rgb(214, 54, 47)' && m[2] > 60, m);
  await esc(); await sleep(200);

  // A note that's picked, not written on, is changed whole.
  await mouse('mousePressed', 60, 700); await mouse('mouseReleased', 60, 700); await add(900, 620);
  await type('One'); await enter(); await type('Two'); await enter(); await type('Three'); await esc();
  await cmd(UL); check('a whole note becomes bullets', (await points('ul')).join() === 'One,Two,Three' && await on(UL), await html());
  await shot('b1-lists');
  await cmd(OL); check('then numbers', (await points('ol')).join() === 'One,Two,Three' && !(await points('ul')).length && await on(OL) && !await on(UL), await html());
  await cmd(OL); check('and then plain lines again', !await js(`return ${T}.querySelectorAll('li').length`) && await js(`return ${T}.innerText.trim().split(/\\n+/).join()`) === 'One,Two,Three', await html());
  await key('z', 'KeyZ', 90, 2); check('Undo brings the list back', (await points('ol')).length === 3, await html());

  // Shortcuts, then everything as it was after starting again.
  await add(1250, 150); await key('*', 'Digit8', 56, 10); await type('Quick'); check('Ctrl+Shift+8', (await points('ul')).join() === 'Quick', await html());
  await key('&', 'Digit7', 55, 10); check('Ctrl+Shift+7', (await points('ol')).join() === 'Quick', await html()); await esc();
  await sleep(700); const before = await js(`return [...document.querySelectorAll('.note .text')].map(t=>t.innerHTML)`);
  await js('location.reload()').catch(() => {}); await sleep(900); await until(`document.querySelectorAll('.note').length === 5`);
  const after = await js(`return [...document.querySelectorAll('.note .text')].map(t=>t.innerHTML)`);
  check('lists are the same after starting again', before.join('|') === after.join('|') && /<ol/.test(after.at(-1)), [before, after]);
  await sleep(200); await shot('b2-again');
  check('no errors in the page', !w.errors.length, w.errors);
});
