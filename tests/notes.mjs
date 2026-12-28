import fs from 'fs';
import path from 'path';
import { check, data, run, sleep } from './window.mjs';

const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'board.json'), 'utf8'));
const eventually = async (f, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) try { if (f()) return true; } catch {} return false; };

await run(async first => {
  const { js, until, shot, click, drag, mouse, type, key } = first;
  check('the board opens', await until(`document.querySelectorAll('.item').length === 2`));
  await sleep(400); await shot('n1-first');
  check('saved at once', await eventually(() => saved().items.length === 2));
  const [W, H] = await js('return [innerWidth, innerHeight]');

  // Notes and writing.
  await mouse('mousePressed', 300, 150); await mouse('mouseReleased', 300, 150); await mouse('mousePressed', 300, 150, { clickCount: 2 }); await mouse('mouseReleased', 300, 150, { clickCount: 2 });
  check('double-click adds a note, ready to write on', await until(`document.querySelector('.note.editing') && document.activeElement.className === 'text'`));
  await type('Plain ');
  const cmd = c => click(`#ctx [data-cmd=${c}]`), html = () => js(`return document.querySelector('.note.editing .text').innerHTML`);
  for (const [c, word] of [['bold', 'Bold'], ['italic', 'Slanted'], ['underline', 'Under'], ['strikeThrough', 'Struck']]) {
    await cmd(c); check(`${c} shows as on`, await js(`return document.querySelector('[data-cmd=${c}]').getAttribute('aria-pressed')`) === 'true');
    await type(word); await cmd(c); await type(' ');
  }
  const styleOf = word => js(`const t=document.querySelector('.note.editing .text')||[...document.querySelectorAll('.note .text')].at(-1);const k=document.createTreeWalker(t,4);let n;while((n=k.nextNode()))if(n.data.includes(${JSON.stringify(word)})){const c=getComputedStyle(n.parentElement);let d='';for(let e=n.parentElement;e!==t.parentElement;e=e.parentElement)d+=getComputedStyle(e).textDecorationLine+' ';return {b:c.fontWeight,i:c.fontStyle,d,s:c.fontSize,f:c.fontFamily,c:c.color}}`);
  check('bold', +(await styleOf('Bold')).b >= 600, await html());
  check('italic', (await styleOf('Slanted')).i === 'italic');
  check('underline', (await styleOf('Under')).d.includes('underline'));
  check('strike through', (await styleOf('Struck')).d.includes('line-through'));
  check('and plain text stays plain', +(await styleOf('Plain')).b < 600);
  const pick = async (button, choice) => { await click(button); check(`${button} opens`, await until(`!document.querySelector('#pop').hidden`)); await click(choice); };
  await pick('#ctx .size', '#pop button:nth-child(9)'); await type('Big ');
  check('size while writing', (await styleOf('Big')).s === '32px', await styleOf('Big'));
  await pick('#ctx .font', '#pop button:nth-child(10)'); await type('Georgia ');
  check('font while writing', /Georgia/.test((await styleOf('Georgia')).f), await html());
  await pick('#ctx .ink', '#pop button:nth-child(4)'); await type('Red');
  check('colour while writing', (await styleOf('Red')).c === 'rgb(214, 54, 47)', await styleOf('Red'));
  await js(`const t=document.querySelector('.note.editing .text');getSelection().selectAllChildren(t)`);
  if (!await js(`return document.querySelector('#pop').hidden`)) await click('#ctx .ink');
  await click('#ctx [title="Smaller text"]');
  const sizes = await js(`const t=document.querySelector('.note.editing .text'),k=document.createTreeWalker(t,4),s=new Set();let n;while((n=k.nextNode()))if(n.data.trim())s.add(getComputedStyle(n.parentElement).fontSize);return [...s]`);
  check('one size for a mixed selection', sizes.length === 1, sizes);
  await shot('n2-writing');
  await key('Escape', 'Escape', 27);
  check('Esc ends writing, still selected', await js(`return !document.querySelector('.editing') && !document.querySelector('#sel').hidden`));
  await pick('#ctx [title="Border"]', '#pop .swatches button:nth-child(5)'); await click('#pop .widths button:nth-child(5)');
  await click('#ctx [title="Border"]');
  await pick('#ctx [title="Paper colour"]', '#pop button:nth-child(5)'); await click('#ctx [title="Paper colour"]');
  await cmd('bold');
  check('a picked note is formatted whole', +(await styleOf('Plain')).b >= 600);
  check('border and paper are saved', await eventually(() => { const n = saved().items.at(-1); return n.edge === '#4e95cf' && n.bw === 8 && n.paper === '#bfe0fb' && /Slanted/.test(n.html); }), saved().items.at(-1));
  await js(`document.querySelector('#stage').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`);

  check('no errors in the page', !first.errors.length, first.errors);
});
