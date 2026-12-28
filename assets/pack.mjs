// Draws icon.svg (and icon-small.svg, for the small sizes) into icon.ico, icon.png and the
// window's icon.rgba, with the Edge that's on every Windows PC.   node assets/pack.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
const here = path.resolve('assets'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'icon-'));
const uri = f => 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(here, f)).toString('base64');
fs.writeFileSync(path.join(tmp, 'p.html'), `<pre id="o"></pre><script>(async()=>{const out={};
for(const n of [16,20,24,32,40,48,64,128,256]){const i=new Image();i.width=i.height=n;i.src=n<=32?'${uri('icon-small.svg')}':'${uri('icon.svg')}';await i.decode();
const c=document.createElement('canvas');c.width=c.height=n;const x=c.getContext('2d');x.drawImage(i,0,0,n,n);out[n]=c.toDataURL().split(',')[1];
if(n===32)out.rgba=btoa(String.fromCharCode(...x.getImageData(0,0,n,n).data));}
o.textContent='@@'+JSON.stringify(out)+'@@';})()</script>`);
const dom = execFileSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless', '--disable-gpu', '--user-data-dir=' + path.join(tmp, 'edge'), '--virtual-time-budget=5000', '--dump-dom', 'file:///' + path.join(tmp, 'p.html').replaceAll('\\', '/')], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const got = JSON.parse(dom.match(/>@@(\{.*?\})@@/s)[1]), rgba = Buffer.from(got.rgba, 'base64'); delete got.rgba;
const pics = Object.entries(got).map(([n, b]) => [+n, Buffer.from(b, 'base64')]);
const head = Buffer.alloc(6 + 16 * pics.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(pics.length, 4);
let at = head.length;
pics.forEach(([n, b], i) => { const o = 6 + i * 16; head[o] = head[o + 1] = n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(at, o + 12); at += b.length; });
fs.writeFileSync(path.join(here, 'icon.ico'), Buffer.concat([head, ...pics.map(p => p[1])]));
fs.writeFileSync(path.join(here, 'icon.png'), pics.at(-1)[1]);
fs.writeFileSync(path.join(here, 'icon.rgba'), rgba);
console.log('sizes', pics.map(p => p[0]).join(), 'rgba', rgba.length);
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
