// Героите на Тед. Копие от страницата на собственика (avatar.js и live.js), превърнато в модул:
// Av рисува героя като текст за HTML, Live оживява ледените герои в 3D, а hero() дава готов елемент.
const IMG=new URL('../img/',import.meta.url).href;
// Героите: тялото е предварително осветена картинка с обем (папка h, смята я bake/relief.js), лицето и аксесоарите са вектор с общи преливки. Без чужди картинки.
export const Av=(()=>{
const COLORS={ice:['Лед','#cfe9fb'],sky:['Небе','#8fd4ff'],azure:['Лазур','#58b3e6'],blue:['Синьо','#5b9bf3'],violet:['Лилаво','#a184f5'],pink:['Розово','#d873b0'],coral:['Корал','#e8606a'],orange:['Мида','#e0793a'],green:['Водорасло','#4fb76b']};
const polar=(f,sx=1,sy=1)=>'M'+Array.from({length:120},(_,i)=>{const t=i/120*Math.PI*2,r=f(t);return (Math.cos(t)*r*sx).toFixed(1)+','+(Math.sin(t)*r*sy).toFixed(1)}).join('L')+'Z';
const round=(p,k)=>{const n=p.length;let d='';p.forEach((c,i)=>{const a=p[(i+n-1)%n],b=p[(i+1)%n],q=(u,v)=>{const l=Math.hypot(v[0]-u[0],v[1]-u[1]);return[(u[0]+(v[0]-u[0])*k/l).toFixed(1),(u[1]+(v[1]-u[1])*k/l).toFixed(1)]};d+=(i?'L':'M')+q(c,a)+'Q'+c+' '+q(c,b)});return d+'Z'};
const ngon=(n,r,o)=>Array.from({length:n},(_,i)=>[Math.cos(o+i*2*Math.PI/n)*r,Math.sin(o+i*2*Math.PI/n)*r]);
const P=d=>`<path d="${d}"/>`;
// f: височина на очите, b: долу, t: горе, w: половин ширина
const SHX=(()=>{const c=x=>16+5.500*(1-(x/25)**2),b=x=>18+19*Math.sqrt(Math.max(0,1-(x/25)**2));let t='';for(let x=-21;x<21;x+=6)t+=`M${x},${c(x)-.6}L${x+6},${c(x+6)-.6}L${x+3},${c(x+3)+6.500-Math.abs(x+3)*.1}Z`;for(let x=-15;x<15;x+=6)t+=`M${x},${b(x)-1.200}L${x+6},${b(x+6)-1.200}L${x+3},${b(x+3)-6.500}Z`;
 return`<path d="M-26,14C-14,24 14,24 26,14C24,31 12,38.500 0,38.500C-12,38.500 -24,31 -26,14Z" fill="url(#aM)" stroke="#04264f" stroke-opacity=".45" stroke-width="1.200"/><path d="M-13,34C-8,28 8,28 13,34C6,38.500 -6,38.500 -13,34Z" fill="#d8566f"/><path d="${t}" fill="url(#aW)" stroke="#7fa6c4" stroke-width=".35" stroke-linejoin="round"/><path d="M-26,14C-14,24 14,24 26,14" fill="none" stroke="#04264f" stroke-opacity=".6" stroke-width="1.300" stroke-linecap="round"/><g fill="none" stroke="#04264f" stroke-opacity=".42" stroke-width="1.700" stroke-linecap="round"><path d="M-36,4q-3,6 -1,12M-32,6q-3,5 -1,10M36,4q3,6 1,12M32,6q3,5 1,10"/><path d="M-3.500,7.500l-1,1.500M3.500,7.500l1,1.500"/></g>`})();
const SHAPES={
 circle:{n:'Кръг',s:'<circle r="42"/>',f:-2,b:36,t:-40,w:42},
 tri:{n:'Триъгълник',s:P(round([[0,-56],[54,38],[-54,38]],26)),f:10,b:36,t:-38,w:30},
 pill:{n:'Хапче',s:'<rect x="-48" y="-30" width="96" height="60" rx="30"/>',f:-2,b:28,t:-29,w:48},
 octo:{n:'Октопод',s:'<path d="M-34,2C-50,20 -48,42 -34,41C-22,40 -20,26 -20,8Z"/><path d="M34,2C50,20 48,42 34,41C22,40 20,26 20,8Z"/><path d="M-22,8C-26,30 -24,48 -11,47C0,46 -1,30 0,10Z"/><path d="M22,8C26,30 24,48 11,47C0,46 1,30 0,10Z"/><path d="M-38,6C-48,-62 48,-62 38,6C36,24 -36,24 -38,6Z"/>',dp:[1,1,1,1,1],z:[2,2,0,0,-2],f:-6,b:26,t:-42,w:36},
 flower:{n:'Цвете',s:P(polar(t=>38+6*Math.cos(6*t+.5))),f:-2,b:35,t:-38,w:42},
 heart:{n:'Сърце',s:P('M0,46C-20,34 -48,8 -46,-16C-44,-42 -12,-46 0,-24C12,-46 44,-42 46,-16C48,8 20,34 0,46Z'),f:-8,b:32,t:-32,w:44},
 clover:{n:'Детелина',s:P(polar(t=>36-9*Math.cos(4*t),1.14,.96)),f:-2,b:30,t:-28,w:38},
 shark:{n:'Акула',s:'<path d="M-17,-26C-9,-54 6,-67 26,-65C18,-53 19,-40 24,-24Z"/><path d="M-32,0C-54,5 -63,21 -60,35C-48,29 -38,28 -26,29Z"/><path d="M32,0C54,5 63,21 60,35C48,29 38,28 26,29Z"/><ellipse cy="4" rx="41" ry="40"/>',dp:[.8,.75,.75,1],z:[-2,-1,-1,0],belly:1,x:SHX,f:-4,b:40,t:-36,w:41},
 scallop:{n:'Мида',s:P(polar(t=>38+5*Math.abs(Math.cos(6*t)))),f:-2,b:37,t:-40,w:42},
 hepta:{n:'Камък',s:P(round(ngon(7,46,-1.3),14)),f:-2,b:36,t:-39,w:41},
 diamond:{n:'Диамант',s:P(round([[0,-56],[56,0],[0,56],[-56,0]],18)),f:-2,b:36,t:-42,w:44}};
const K='#06203f',two=g=>`<g transform="translate(-13,0)">${g}</g><g transform="translate(13,0)">${g}</g>`;
const star='M0,-9L2.6,-3 9,-2.600 4.200,1.600 5.700,8 0,4.600 -5.700,8 -4.200,1.600 -9,-2.600 -2.600,-3Z';
const EYES={
 dots:['Точки',two('<ellipse rx="5" ry="6" fill="url(#aE)"/><ellipse cy="2.600" rx="3.200" ry="2.400" fill="#5fb4f0" opacity=".5"/><circle cx="-1.500" cy="-2.300" r="1.900" fill="#fff"/><circle cx="1.700" cy="1.500" r=".8" fill="#fff" opacity=".8"/>')],
 happy:['Усмихнати',two('<path d="M-6,3Q0,-7 6,3" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="3.600" stroke-linecap="round" transform="translate(0,1)"/><path d="M-6,3Q0,-7 6,3" fill="none" stroke="#06203f" stroke-width="3.600" stroke-linecap="round"/>')],
 big:['Големи',two('<circle r="9.600" fill="#04264f" opacity=".3" cy=".9"/><circle r="9" fill="url(#aW)"/><circle r="5.600" fill="url(#aI)"/><circle r="3.100" fill="#020d20"/><circle cx="-2" cy="-2.600" r="2" fill="#fff"/><circle cx="2" cy="2" r=".9" fill="#fff" opacity=".8"/>')],
 star:['Звезди',two(`<path d="${star}" fill="url(#aG)" stroke="#7a4b08" stroke-width="1.300" stroke-linejoin="round"/><path d="M-2,-3L0,-7L1,-3Z" fill="#fff" opacity=".7"/>`)],
 sleepy:['Сънливи',two('<path d="M-6.500,0H6.500A6.500,6.500 0 0 1 -6.500,0Z" fill="url(#aE)"/><path d="M-7,-.5H7" stroke="#06203f" stroke-width="2.200" stroke-linecap="round"/><circle cx="-2" cy="2" r="1.300" fill="#fff" opacity=".9"/>')],
 lines:['Чертички',two('<path d="M0,-5.500V5.500" stroke="url(#aL)" stroke-width="5" stroke-linecap="round"/><path d="M0,-5.500V5.500" stroke="#06203f" stroke-width="4.600" stroke-linecap="round"/><path d="M-.9,-5V-2.500" stroke="#fff" stroke-width="1.300" stroke-linecap="round"/>')],
 wink:['Намигване','<g transform="translate(-13,0)"><ellipse rx="5" ry="6" fill="url(#aE)"/><circle cx="-1.500" cy="-2.300" r="1.900" fill="#fff"/></g><path d="M7,1Q13,-5 19,1" fill="none" stroke="#06203f" stroke-width="3.600" stroke-linecap="round"/>'],
 sharp:['Хищни','<path d="M-22,-7L-4,1C-5,9 -19,9 -22,-7ZM22,-7L4,1C5,9 19,9 22,-7Z" fill="url(#aE)"/><circle cx="-13" cy="2.300" r="2.500" fill="#ffd36b"/><circle cx="13" cy="2.300" r="2.500" fill="#ffd36b"/><path d="M-13,.2V4.400M13,.2V4.400" stroke="#020d20" stroke-width="1.200"/>']};
const lens='<path d="M-19,-6.500L-11,-9L-20,2Z" fill="#fff" opacity=".5"/><path d="M7,-6.500L15,-9L6,2Z" fill="#fff" opacity=".5"/>';
const GL={
 none:['Без',''],
 round:['Кръгли',`<g fill="#ffffff1f" stroke="url(#aN)" stroke-width="2.800"><circle cx="-13" r="11.500"/><circle cx="13" r="11.500"/><path d="M-1.700,-1.500Q0,-4 1.700,-1.500M-24.500,-2L-31,-5M24.500,-2L31,-5" fill="none"/></g>${lens}`],
 square:['Квадратни',`<g fill="#ffffff1f" stroke="url(#aN)" stroke-width="3.200"><rect x="-26" y="-10" width="23" height="19" rx="5"/><rect x="3" y="-10" width="23" height="19" rx="5"/><path d="M-3,-3H3"/></g>${lens}`],
 sun:['Слънчеви','<path d="M-28,-10H-2C-2,7 -8,12 -15,12C-23,12 -28,6 -28,-10ZM28,-10H2C2,7 8,12 15,12C23,12 28,6 28,-10Z" fill="url(#aS)" stroke="#020d20" stroke-width="1.500"/><path d="M-3,-10H3V-5.500H-3Z" fill="#020d20"/><path d="M-24,-7L-14,-7L-23,3ZM6,-7L16,-7L7,3Z" fill="#fff" opacity=".42"/>'],
 mask:['Водолазна маска','<rect x="-33" y="-15" width="66" height="31" rx="15" fill="url(#aV)" stroke="url(#aN)" stroke-width="4.600"/><rect x="-30.500" y="-12.500" width="61" height="26" rx="12.500" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="1"/><path d="M-26,-4Q-22,-10 -12,-10.500L-20,9Q-26,5 -26,-4Z" fill="#fff" opacity=".42"/><path d="M-6,15Q0,6 6,15Z" fill="#06203f"/>'],
 mono:['Монокъл','<circle cx="13" r="11.500" fill="#ffffff24" stroke="url(#aG)" stroke-width="3"/><path d="M7,-6.500L15,-9L6,2Z" fill="#fff" opacity=".55"/><path d="M22,8Q29,20 24,34" fill="none" stroke="url(#aG)" stroke-width="1.700" stroke-dasharray="2.200 1.300"/>']};
const ACC={
 none:['Без',()=>''],
 bow:['Папийонка',s=>`<g transform="translate(0,${s.b})"><path d="M0,0C-6,-9 -17,-12 -20,-9C-22,-3 -22,5 -20,10C-16,12 -6,8 0,0ZM0,0C6,-9 17,-12 20,-9C22,-3 22,5 20,10C16,12 6,8 0,0Z" fill="url(#aB)" stroke="#04264f" stroke-width=".8"/><path d="M-6,-1L-16,-5M-6,2L-16,6M6,-1L16,-5M6,2L16,6" stroke="#04264f" stroke-opacity=".45" stroke-width="1.200" stroke-linecap="round"/><rect x="-5" y="-5" width="10" height="10.500" rx="3.500" fill="url(#aB)" stroke="#04264f" stroke-width=".8"/><path d="M-2.500,-3Q0,-4 2,-3" stroke="#fff" stroke-opacity=".6" stroke-width="1.200" fill="none" stroke-linecap="round"/></g>`],
 phones:['Слушалки',s=>`<path d="M${-s.w+1},${s.f+2}C${-s.w},${s.t-18} ${s.w},${s.t-18} ${s.w-1},${s.f+2}" fill="none" stroke="#54789b" stroke-width="7"/><path d="M${-s.w+1},${s.f+2}C${-s.w},${s.t-18} ${s.w},${s.t-18} ${s.w-1},${s.f+2}" fill="none" stroke="#f4fbff" stroke-width="4.600"/><g stroke="#04264f" stroke-width="1"><rect x="${-s.w-8}" y="${s.f-10}" width="16" height="27" rx="8" fill="url(#aB)"/><rect x="${s.w-8}" y="${s.f-10}" width="16" height="27" rx="8" fill="url(#aB)"/></g><path d="M${-s.w-4},${s.f-3}v9M${s.w-3},${s.f-3}v9" stroke="#bfe5fb" stroke-width="2.200" stroke-linecap="round"/>`],
 beret:['Барета',s=>`<g transform="translate(-6,${s.t+3}) rotate(-9)"><path d="M-29,3C-37,-20 26,-29 33,0C21,9 -15,10 -29,3Z" fill="url(#aR)" stroke="#5c1220" stroke-width=".8"/><path d="M-24,-4Q-14,-16 6,-15" stroke="#fff" stroke-opacity=".35" stroke-width="2.400" fill="none" stroke-linecap="round"/><path d="M-26,3Q2,10 30,1" stroke="#5c1220" stroke-opacity=".6" stroke-width="2.200" fill="none"/><path d="M2,-16L5,-24" stroke="#8d2134" stroke-width="3.500" stroke-linecap="round"/></g>`],
 cap:['Капитанска шапка',s=>`<g transform="translate(0,${s.t+5})"><path d="M-28,-7C-35,-27 35,-27 28,-7Z" fill="url(#aW)" stroke="#8fb0cb" stroke-width=".8"/><path d="M-23,-14Q-12,-21 2,-20.500" stroke="#fff" stroke-width="2.200" fill="none" stroke-linecap="round"/><path d="M-24,-9H24V0H-24Z" fill="url(#aN)"/><path d="M-24,-2.500H24" stroke="url(#aG)" stroke-width="1.700"/><path d="M-27,0Q0,-4 27,0Q19,10 0,8.500Q-19,10 -27,0Z" fill="url(#aE)"/><path d="M-18,3.500Q0,1 18,3.500" stroke="#8fd4ff" stroke-opacity=".6" stroke-width="1.500" fill="none" stroke-linecap="round"/><circle cy="-11" r="5" fill="url(#aG)" stroke="#7a4b08" stroke-width=".7"/><path d="M0,-14V-8.500M-2.500,-10Q0,-7 2.500,-10" stroke="#5c3a06" stroke-width="1" fill="none" stroke-linecap="round"/></g>`],
 scarf:['Шал',s=>`<g transform="translate(0,${s.b-4})"><path d="M11,4L26,2L24,26L10,23Z" fill="url(#aR)" stroke="#5c1220" stroke-width=".8"/><path d="M12.500,19L24.500,21" stroke="#fff" stroke-width="2" stroke-opacity=".75"/><path d="M-33,-9Q0,7 33,-9L31,4Q0,19 -31,4Z" fill="url(#aR)" stroke="#5c1220" stroke-width=".8"/><path d="M-20,-1L-22,9M-8,3L-9,13M5,3.500L6,13.500M18,0L20,9.500" stroke="#fff" stroke-opacity=".75" stroke-width="2.600"/></g>`],
 snorkel:['Шнорхел',s=>`<path d="M${s.w-6},${s.f+18}C${s.w+13},${s.f+18} ${s.w+9},${s.f-8} ${s.w+8},${s.t-12}" fill="none" stroke="#7d3510" stroke-width="7.500" stroke-linecap="round"/><path d="M${s.w-6},${s.f+18}C${s.w+13},${s.f+18} ${s.w+9},${s.f-8} ${s.w+8},${s.t-12}" fill="none" stroke="#f08a45" stroke-width="5.500" stroke-linecap="round"/><path d="M${s.w+9.500},${s.f+3}Q${s.w+8.500},${s.f-12} ${s.w+7},${s.t+4}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.500" stroke-linecap="round"/><path d="M${s.w+8},${s.t}V${s.t-12}" stroke="#f4fbff" stroke-width="6.500" stroke-linecap="round"/>`],
 crown:['Корона',s=>`<g transform="translate(0,${s.t+4})"><path d="M-20,0L-25,-20L-11,-10L0,-27L11,-10L25,-20L20,0Q0,5 -20,0Z" fill="url(#aG)" stroke="#8a5a10" stroke-width="1.200" stroke-linejoin="round"/><path d="M-19,-4Q0,1 19,-4" stroke="#8a5a10" stroke-opacity=".6" stroke-width="1.200" fill="none"/><circle cy="-27" r="2.600" fill="url(#aG)"/><circle cx="-25" cy="-20" r="2.300" fill="url(#aG)"/><circle cx="25" cy="-20" r="2.300" fill="url(#aG)"/><circle cy="-8" r="3.400" fill="#e8606a"/><circle cx="-1" cy="-9.200" r="1" fill="#fff"/><circle cx="-11.500" cy="-6.500" r="2.300" fill="#58b3e6"/><circle cx="11.500" cy="-6.500" r="2.300" fill="#58b3e6"/></g>`],
 star:['Морска звезда',s=>`<g transform="translate(${s.w*.6},${s.t+12}) scale(1.700) rotate(14)"><path d="${star}" fill="url(#aR)" stroke="#5c1220" stroke-width=".7" stroke-linejoin="round"/><g fill="#ffd9d0"><circle cy="-5" r=".8"/><circle cx="4.500" cy="-1" r=".7"/><circle cx="-4.500" cy="-1" r=".7"/><circle cx="3" cy="4" r=".7"/><circle cx="-3" cy="4" r=".7"/><circle r="1.100"/></g></g>`]};
const lg=(i,...c)=>`<linearGradient id="${i}" x1="0" y1="0" x2="0" y2="1">${c.map((k,n)=>`<stop offset="${n/(c.length-1)}" stop-color="${k}"/>`).join('')}</linearGradient>`;
// Преливките се слагат в страницата при първия нарисуван герой, не при зареждане на модула.
const defs=()=>{if(document.getElementById('avdefs'))return;document.body.insertAdjacentHTML('afterbegin',`<svg id="avdefs" class="avdefs" width="0" height="0" aria-hidden="true"><defs>${lg('aE','#04152d','#0a2f5e')}${lg('aM','#1b0618','#4a1230')}${lg('aW','#ffffff','#f4faff','#b9d3e6')}${lg('aN','#2b5c93','#06203f','#04152d')}${lg('aB','#5fb0f2','#1766b4','#0a3f7d')}${lg('aR','#ff8b8f','#d9485a','#8d2134')}${lg('aG','#fff0b3','#f3bd4e','#a86a14')}${lg('aS','#04152d','#0f3f77','#3d8fd1')}${lg('aL','#ffffff66','#ffffff22')}${lg('aV','#d6f1ff70','#6db8e83d')}<radialGradient id="aI"><stop offset="0" stop-color="#8fe0ff"/><stop offset=".7" stop-color="#1f7fd0"/><stop offset="1" stop-color="#083a78"/></radialGradient></defs></svg>`)};
const PETS={
 medusa:['Медуза',{a:'#a184f5',b:'#7a5fd6',c:'#d9ccff',p:'#ff9fc0'},'....aaaa/..aaaaaa/.aacaaaa/.acaaaaa/aacaaaaa/aaaakkaa/aaaakkaa/aaappaak/aaaaaaaa/.bb.bb.b/.b..b..b/.bb..b.b/..b.bb.b'],
 crab:['Раче',{a:'#e8606a',b:'#a83a49',c:'#ffb3b8'},'aa....../a.a...ww/aaa...kw/.aa...aa/..a.aaaa/..aaacca/.aaaaaaa/aaaakkaa/aaaakkaa/.aaaaaak/..aaaaaa/.b.bb.b./b..b..b.'],
 turtle:['Костенурка',{a:'#7fd49a',b:'#2f7d57',c:'#58b3e6'},'....aaaa/...aaaaa/...akaaa/...akaaa/...aaaak/..bbbbbb/.bbcbbcb/abbbbbbb/abcbbcbb/abbbbbbb/.bbcbbcb/..bbbbbb/..aa....'],
 penguin:['Пингвин',{b:'#0d57a8',w:'#f4fbff',o:'#ffb347'},'....bbbb/...bbbbb/..bbwwbb/..bwkwwb/..bwkwww/..bwwwoo/.bbwwwwo/bbbwwwww/b.bwwwww/..bwwwww/..bbwwww/...bbbbb/..ooo...']};
const hatch=()=>{const R=Math.random,hs=Object.values(COLORS).map(c=>c[1]),h=hs[1+Math.floor(R()*8)],rows=[];for(let y=0;y<12;y++){let l='';for(let x=0;x<8;x++){const d=Math.hypot((7.5-x)/7.4,(y-5.500)/6);l+=d<.62?'a':d<1&&R()<.62?(y>8?'b':'a'):d<1.15&&R()<.16?'b':'.'}rows.push(l)}
 const set=(y,x,c)=>rows[y]=rows[y].slice(0,x)+c+rows[y].slice(x+1);const ex=4+Math.floor(R()*2);for(const y of[4,5])set(y,ex,'k');set(3,ex,'c');set(7,7,'k');if(R()<.6)set(6,3,'p');
 return{rows:rows.join('/'),pal:{a:h,b:'#0a3f7d',c:'#ffffff',p:'#ff9fc0'}}};
const hex=l=>(COLORS[l&&l.color]||COLORS.sky)[1];
const mix=(h,t,k)=>'#'+[1,3,5].map(i=>Math.round(parseInt(h.slice(i,i+2),16)*(1-k)+parseInt(t.slice(i,i+2),16)*k).toString(16).padStart(2,'0')).join('');
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255),url=c=>{const u=c.toDataURL('image/webp',.92);return u.startsWith('data:image/webp')?u:c.toDataURL()},done=new Map,memo=(k,f)=>{if(!done.has(k)){if(done.size>40)done.clear();done.set(k,f())}return done.get(k)};
// Любимците: всяко квадратче е кубче със своя горна, лицева и странична стена.
function pet(rows,pal,px,ok,K){return memo('p'+rows+JSON.stringify(pal)+px,()=>{const L=rows.split('/').map(r=>r+[...r].reverse().join('')),u=Math.floor(px*.7/Math.max(16,L.length+2)),W=16*u,H=L.length*u,c=document.createElement('canvas');c.width=c.height=px;const g=c.getContext('2d'),ox=Math.round((px-W)/2),oy=Math.round(px*.53-H/2),d=Math.max(2,Math.round(u*.62)),M=(h,t,k)=>{const a=rgb(h),b=rgb(t);return'rgb('+a.map((v,i)=>Math.round((v+(b[i]-v)*k)*255)).join()+')'};
  const at=(x,y)=>(L[y]||'')[x]||'.',col=ch=>ch==='k'?K:ch==='w'?'#ffffff':ok(pal[ch]||'#58b3e6');g.shadowColor='#01081cb0';g.shadowBlur=px*.04;g.shadowOffsetY=px*.03;g.fillStyle='#04264f';L.forEach((r,y)=>[...r].forEach((ch,x)=>{if(ch!=='.')g.fillRect(ox+x*u+1,oy+y*u+1,u,u+d-2)}));g.shadowColor='transparent';
  L.forEach((r,y)=>[...r].forEach((ch,x)=>{if(ch==='.')return;const X=ox+x*u,Y=oy+y*u,b=col(ch),q=.5-(x/16*.35+y/L.length*.55);if(at(x,y+1)==='.'){g.fillStyle=M(b,'#04264f',.62);g.fillRect(X,Y+u,u,d)}
   g.fillStyle=q>0?M(b,'#ffffff',q*.42):M(b,'#04264f',-q*.75);g.fillRect(X,Y,u,u);const e=Math.max(1,Math.round(u*.13));if(ch==='k'){g.fillStyle='#ffffff';if(at(x-1,y)!=='k'&&at(x,y-1)!=='k')g.fillRect(X+e,Y+e,Math.ceil(u*.36),Math.ceil(u*.36));return}
   g.fillStyle='rgba(255,255,255,'+(at(x,y-1)==='.'?.62:.2)+')';g.fillRect(X,Y,u,e);g.fillStyle='rgba(255,255,255,.13)';g.fillRect(X,Y,e,u);g.fillStyle='rgba(2,18,48,'+(at(x,y+1)==='.'?.3:.15)+')';g.fillRect(X,Y+u-e,u,e);g.fillStyle='rgba(2,18,48,.13)';g.fillRect(X+u-e,Y,e,u)}));return url(c)})}
const okc=c=>/^#[0-9a-f]{6}$/i.test(c)?c:'#58b3e6',im=(u,c='')=>`<img class="bd ${c}" src="${u}" alt="" draggable="false">`;
const svg=(c,x)=>`<svg class="${c}" viewBox="-66 -70 132 132" aria-hidden="true">${x}</svg>`;
// Готовият герой. state: idle | work | sleep | talk | hear
function html(l,state='idle',rich=true){defs();l=l||{};const c=hex(l),ck=COLORS[l.color]?l.color:'sky',px=rich?420:180;let b,f='';
 if(l.kind==='ted')b=`<img class="bd face" src="${IMG}avatar.webp" alt="" draggable="false">`;
 else if(l.kind==='ice'){const u=`${IMG}h/ice-${ICE[l.ice]?l.ice:'shark'}.webp`;b=im(u)+(rich?`<canvas class="lv" data-ice="${ICE[l.ice]?l.ice:'shark'}" data-c="${rgb(c).map(v=>v.toFixed(2)).join()}" aria-hidden="true"></canvas>`:'')}
 else if(l.kind==='pet'){const p=l.pet&&l.pet.rows?l.pet:{rows:(PETS[l.petId]||PETS.medusa)[2],pal:(PETS[l.petId]||PETS.medusa)[1]};b=im(pet(String(p.rows).slice(0,400),p.pal||{},px,okc,K))}
 else if(l.kind==='char'){const s=SHAPES[l.shape]||SHAPES.circle,e=(EYES[l.eyes]||EYES.dots)[1];b=im(`${IMG}h/${SHAPES[l.shape]?l.shape:'circle'}-${ck}.webp`);
  f=`${s.x||''}<g transform="translate(0,${s.f})"><g class="look"><g class="eye">${e}</g><g class="shut">${two(`<path d="M-6,-1Q0,6 6,-1" fill="none" stroke="${K}" stroke-width="3.200" stroke-linecap="round"/>`)}</g></g>${(GL[l.glasses]||GL.none)[1]}</g>${(ACC[l.acc]||ACC.none)[1](s)}`}
 else{b=im(`${IMG}h/ring-${ck}.webp`,'r0')+im(`${IMG}h/thin-${ck}.webp`,'r1');f=`<g class="look ringeye">${two(`<path d="M-5,2.500Q0,-6 5,2.500" fill="none" stroke="${c}" stroke-width="4.200" stroke-linecap="round"/>`)}</g>`}
 return`<span class="av ${state} k-${l.kind||'ring'}">${b}${f?svg('fc',f):''}<i class="zz">z</i></span>`}
// Леденият отбор: 25-те героя на DeepShark и акулата (картинките ги прави bake/ice.html).
const ICE={shark:['Акула','azure'],fox:['Лисица'],owl:['Бухал'],panther:['Пантера','blue'],wolf:['Вълк'],dragon:['Дракон'],bear:['Мечка'],eagle:['Орел'],chameleon:['Хамелеон','green'],otter:['Видра'],lion:['Лъв'],hedgehog:['Таралеж'],octopus:['Октопод','violet'],rabbit:['Заек'],penguin:['Пингвин','azure'],deer:['Елен'],jelly:['Желирано мече'],squirrel:['Катерица'],elephant:['Слон'],robot:['Робокуче','azure'],turtle:['Костенурка','azure'],cat:['Котка'],redpanda:['Червена панда'],koala:['Коала'],whale:['Кит','blue'],lynx:['Рис']};
const PRE=[{shape:'shark',color:'azure',eyes:'dots',glasses:'none',acc:'none'},{shape:'octo',color:'violet',eyes:'big',glasses:'none',acc:'cap'},{shape:'flower',color:'blue',eyes:'dots',glasses:'none',acc:'beret'},{shape:'tri',color:'orange',eyes:'lines',glasses:'round',acc:'bow'},{shape:'heart',color:'pink',eyes:'dots',glasses:'sun',acc:'none'},{shape:'circle',color:'green',eyes:'dots',glasses:'mask',acc:'snorkel'},{shape:'scallop',color:'coral',eyes:'star',glasses:'none',acc:'phones'}].map(x=>({kind:'char',...x}));
return{html,hex,mix,hatch,COLORS,SHAPES,EYES,GL,ACC,PETS,PRE,ICE}})();
// Живите 3D герои. Всяка картинка h/ice-*.webp става обемна мрежа: дълбочината се смята от силуета, лицето и релефа ѝ.
// После главата се върти, дишат, мигат, местят поглед и отварят уста, а ледът се осветява на всеки кадър.
// Едно общо WebGL платно рисува всички; canvas.lv в страницата само показват кадъра си. Без WebGL остава картинката.
const makeLive=R=>{
// Мерки в десети от картинката. e: очи [x,y,rx,ry], m: уста [x,y,половин ширина,наклон], n: муцуна [x,y,радиус,височина], c: глава [x,y,радиус], f: уши, криле, опашки [x,y,радиус,сила]
const B={
 shark:{e:[[4.71,5.2,.2,.23]],m:[6.5,6.02,1.45,-.09],n:[7.3,4.7,1.7,.09],c:[5.6,5,2.6],f:[[2.6,2.4,1.1,.4],[8.7,6.7,1,1]],w:'swim'},
 fox:{e:[[3.45,5.45,.47,.37],[5.88,5.5,.45,.37]],m:[4.65,7.84,.8,0],n:[4.65,7,1.1,.12],c:[4.65,5.2,2.7],f:[[2.1,2,1.4,1],[7.2,2,1.4,-1]]},
 owl:{l:1.28,e:[[2.88,4.45,.86,.9],[5.92,4.45,.86,.9]],m:[4.42,5.85,.34,0],n:[4.4,5.5,.8,.08],c:[4.4,4.6,3],f:[[1.6,6.9,.1,0],[7.9,8,1.5,.5]]},
 panther:{e:[[1.6,4.2,.33,.32],[3.55,4.22,.44,.34]],m:[2.35,6.2,.72,.06],n:[2.2,5.6,.9,.1],c:[3.2,4.6,2.2],f:[[1.7,2.4,.9,.8],[5.2,2.6,1,-1]]},
 wolf:{e:[[2.5,5.15,.45,.36],[4.72,5.15,.45,.36]],m:[3.6,7.72,.62,0],n:[3.6,6.7,1,.12],c:[3.6,5.2,2.6],f:[[1.6,2.6,1.2,1],[5.6,2.6,1.2,-1]]},
 dragon:{e:[[2.2,5.05,.32,.26]],m:[1.75,6.12,.95,-.3],n:[1,5.8,.9,.07],c:[2.2,5,1.8],f:[[7.6,4.6,2.6,1.3],[5.5,4,1.2,.6]]},
 bear:{e:[[3.75,4.5,.36,.4],[6.22,4.5,.36,.4]],m:[5,5.78,.55,0],n:[5,5.4,1.2,.09],c:[5,4.4,2.6],f:[[2.8,2.8,1,.7],[7.2,2.8,1,-.7]]},
 eagle:{e:[[3.25,3.22,.5,.44]],m:[2.2,4.34,1.05,-.05],n:[1.3,4,1,.07],c:[3,3.6,2.1],f:[[7,7.6,1.9,.6],[1,7.6,.8,-.4]]},
 chameleon:{e:[[2.5,4.7,.52,.52]],m:[2.1,5.8,1.55,.04],n:[1,5.2,1,.05],c:[2.4,4.8,1.9],f:[[3.6,3.2,1,.5],[8.7,6,1.4,.4]]},
 otter:{e:[[2.45,3.7,.4,.42],[4.72,3.35,.37,.4]],m:[4.05,4.84,.95,-.12],n:[4,4.3,1,.09],c:[3.3,3.9,2.4],f:[[.8,3.6,.5,.7],[5.4,2.9,.5,-.7]]},
 lion:{e:[[1.45,4.6,.27,.23],[2.82,4.65,.37,.28]],m:[1.9,6.28,.62,.08],n:[1.8,5.6,.9,.08],c:[2.8,4.8,2.3],f:[[4.4,3.8,.8,-.8],[1,3.7,.5,.7]]},
 hedgehog:{e:[[.92,6.5,.17,.38],[2.58,6.62,.45,.46]],m:[1.65,7.82,.65,-.18],n:[1.1,7.2,.9,.07],c:[2.5,6.6,1.8],f:[[4,5.5,.7,-.8],[7.6,4.6,2,.35]]},
 octopus:{e:[[4.07,5.45,.34,.46],[5.92,5.42,.34,.46]],n:[5,4.2,1.8,.08],c:[5,4.6,2.2],f:[],w:'tent'},
 rabbit:{e:[[3.36,6.42,.6,.58]],m:[1.95,7.95,.55,.2],n:[1.8,7.2,.9,.07],c:[3,6.7,1.9],f:[[2.4,2.6,1.9,.8],[5.7,2.7,2,-.9]]},
 penguin:{e:[[3.68,4.15,.46,.46],[6.32,4.15,.46,.46]],m:[5,5.06,.55,0],n:[5,4.9,.8,.06],c:[5,4,2.6],f:[[1.5,8,1.2,.7],[8.5,8,1.2,-.7]]},
 deer:{e:[[3.27,5.8,.32,.28]],m:[2.3,6.94,.45,.05],n:[2.1,6.5,.7,.06],c:[3,6,1.4],f:[[1.8,5,.6,1],[4.8,5.1,.7,-1]]},
 jelly:{e:[[3.64,4.9,.44,.54],[6.36,4.9,.44,.54]],m:[5,5.58,.62,0],n:[5,5,2,.05],c:[5,4.8,2.8],f:[[1.2,7,1.2,.9],[8.8,7,1.2,-.9]],w:'jell'},
 squirrel:{e:[[7.35,4.5,.45,.5]],m:[8.1,5.84,.5,.12],n:[8.3,5.3,.8,.06],c:[7.3,4.6,1.5],f:[[2.6,4,2.2,.7],[6.1,3,.8,.9]]},
 elephant:{e:[[4.55,4.65,.34,.3],[2.12,4.6,.13,.26]],n:[2.9,5.6,1.1,.1],c:[3.6,4.4,2.2],f:[[7,4.2,1.9,1.1],[1.5,3.8,1.2,-.8]],w:'trnk'},
 robot:{e:[[1.52,4.5,.5,.56],[3.8,4.75,.6,.56]],m:[2.55,6.62,.85,0],n:[2.1,5.7,.9,.07],c:[3.2,4.8,2.3],f:[[1.8,2.1,1,.8],[8.9,5.6,1.3,1.5]]},
 turtle:{e:[[1.75,4.65,.4,.34]],m:[1.2,5.42,.75,.08],n:[.9,4.9,.7,.05],c:[1.8,4.9,1.3],f:[[1.2,7,.9,.5],[9,7,.9,.4]]},
 cat:{e:[],g:[[2.72,4.42,.24,.3],[3.52,4.12,.24,.3]],n:[2.4,3.4,1,.04],c:[2.6,3.8,1.8],f:[[8.2,5.4,2,1.2],[4,2,.9,-.7]]},
 redpanda:{e:[[3.42,5,.5,.55],[6.25,5,.5,.55]],m:[4.85,6.62,.9,0],n:[4.85,6.2,1.2,.1],c:[4.85,4.9,3],f:[[2,2.2,1.2,.8],[7.8,2.2,1.2,-.8]]},
 koala:{e:[[3.42,4.55,.36,.4],[5.85,4.55,.36,.4]],m:[4.7,5.98,.62,0],n:[4.7,4.9,.9,.1],c:[4.7,4.6,2.3],f:[[1.8,3.1,1.3,.9],[7.6,3.1,1.3,-.9]]},
 whale:{e:[[3.5,5.35,.22,.18]],m:[1.7,4.78,1.2,.1],n:[1.6,5,1.4,.05],c:[2.8,5.1,2.2],f:[[5,7,1.1,1],[8.4,3.6,.1,0]],w:'whal'},
 lynx:{e:[[2.48,5.28,.47,.38],[4.9,5.28,.47,.38]],m:[3.7,7.44,.62,0],n:[3.7,6.6,1,.11],c:[3.7,5.4,2.5],f:[[1.4,2.6,1.3,1],[6,2.6,1.3,-1]]}};
const MODE={swim:1,whal:2,tent:3,jell:4,trnk:5};R.B=B;
const still=matchMedia('(prefers-reduced-motion:reduce)').matches,cv=document.createElement('canvas');cv.width=cv.height=512;
const gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'low-power'});if(!gl)return R;
const VS=`attribute vec3 a;attribute vec2 n;varying vec2 u;varying vec3 N;varying vec3 P;uniform vec3 A,C;uniform vec4 F0,F1;uniform vec4 X;uniform vec3 sp;uniform float T,W,Z,Y,fl,bk;
vec3 ry(vec3 p,float t){float c=cos(t),s=sin(t);return vec3(p.x*c+p.z*s,p.y,p.z*c-p.x*s);}vec3 rx(vec3 p,float t){float c=cos(t),s=sin(t);return vec3(p.x,p.y*c-p.z*s,p.y*s+p.z*c);}vec3 rz(vec3 p,float t){float c=cos(t),s=sin(t);return vec3(p.x*c-p.y*s,p.x*s+p.y*c,p.z);}
void flap(inout vec3 p,vec4 f,float t){if(f.w==0.)return;vec2 e=(a.xy-f.xy)/f.z;float k=smoothstep(1.35,.1,length(e));vec2 d=normalize(f.xy-C.xy+vec2(.0001));float o=clamp(dot(a.xy-f.xy,d)/f.z*.5+.6,0.,1.4);p.xy+=vec2(d.y,d.x)*t*f.w*k*o*f.z*.3;p.z+=abs(t)*k*o*f.z*.18;}
void main(){u=a.xy;vec3 p=vec3(a.x-.5,.5-a.y,bk>.5?-a.z*.8:a.z);vec3 m=normalize(vec3(n*(bk>.5?.2:1.),bk>.5?-1.:1.));
flap(p,F0,fl);flap(p,F1,fl*.8+.12*sin(T*1.1+2.));
float r=distance(a.xy,C.xy)/C.z,w=mix(.22,1.,(1.-smoothstep(.85,2.1,r))*(1.-smoothstep(C.y+C.z*.8,1.,a.y)*.8));
if(W==1.){float t=max(0.,.62-a.x);p.z+=sin(T*2.3-t*7.)*t*t*.75;p.y+=sin(T*1.15-t*3.)*t*.05;w=mix(w,1.,.5);}
if(W==2.){float t=max(0.,a.x-.3);p.y+=sin(T*1.7-t*4.5)*t*t*.24;p.z+=cos(T*1.7-t*4.)*t*.05;w=mix(w,1.,.5);}
if(W==3.){float k=smoothstep(.1,.45,distance(a.xy,vec2(.5,.5)))*smoothstep(.42,.6,a.y);k+=.8*smoothstep(.22,.4,abs(a.x-.5));p.xy+=vec2(sin(T*1.7+a.y*13.+a.x*5.),cos(T*1.4+a.x*11.))*.02*k;p.y*=1.+.02*sin(T*2.1);p.x*=1.-.018*sin(T*2.1);}
if(W==4.){float h=clamp(.9-a.y,0.,1.);p.y+=h*.045*sin(T*2.6);p.x*=1.-.045*sin(T*2.6)*h;p.x+=sin(T*1.9)*h*h*.05;}
if(W==5.){float k=smoothstep(.45,.8,a.y)*smoothstep(.13,.03,abs(a.x-.26));p.x+=sin(T*1.3+a.y*4.)*.05*k;p.z+=.05*k*(1.+sin(T*1.1));}
float b=sin(T*1.5)*.5+.5;p.z*=1.+b*.1*Y;p.xy*=1.+b*.012*Y;
vec3 c=vec3(C.x-.5,.5-C.y-C.z*.55,0.);p-=c;p=rz(ry(rx(p,A.y*w),A.x*w),A.z*w);p+=c;m=ry(rx(m,A.y*w),A.x*w);
vec2 bs=vec2(0.,-.4);p.xy=(p.xy-bs)*X.zw+bs;vec3 ax=vec3((C.x-.5)*.6,sp.y==0.?0.:-.03,0.);p-=ax;p=rx(ry(p,sp.x),sp.y);m=rx(ry(m,sp.x),sp.y);p+=ax;N=m;P=p;float q=1.9/(1.9-p.z-sp.z);gl_Position=vec4((p.xy*q+X.xy)*Z*2.,-p.z*.5,1.);}`;
const FS=`varying vec2 u;varying vec3 N;varying vec3 P;uniform sampler2D t;uniform vec4 E0,E1,M,G0,G1;uniform float T,op,gap,glow,slp,ge,ls,bk,fo;uniform vec2 gz,px;uniform vec3 L,K;
vec4 S(vec2 q){vec4 c=texture2D(t,q);return vec4(c.rgb/max(c.a,.004),c.a);}
float lum(vec2 q){return dot(texture2D(t,q).rgb,vec3(.33));}
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float cau(vec2 q){float w=sin(q.x+T*.9+sin(q.y*1.3-T*.6)*1.5)+sin(q.y*1.4-T*.8+sin(q.x*.9+T*.7)*1.6);return pow(1.-min(abs(w)*.6,1.),4.);}
void main(){vec2 q=u;float dk=0.,em=0.,ln=0.,wet=0.;vec3 lid=vec3(0.);float ld=0.;
if(M.z>0.&&gap>.001){vec2 d=q-M.xy;d.y-=d.x*M.w;float k=1.-d.x*d.x/(M.z*M.z);if(k>0.){float g=gap*M.z*sqrt(k);if(d.y>0.){if(d.y<g){dk=smoothstep(0.,.006,d.y)*smoothstep(0.,.006,g-d.y);em=smoothstep(.2,1.,d.y/g);}q.y-=min(g*(1.-smoothstep(g,g+M.z*1.5,d.y)),d.y);}else q.y+=min(-d.y,g*.16*(1.-smoothstep(0.,M.z*.8,-d.y)));}}
for(int i=0;i<2;i++){vec4 E=i==0?E0:E1;if(E.z<=0.)continue;vec2 d=(u-E.xy)/E.zw;float r=length(d);if(r>1.35)continue;
 float in_=1.-smoothstep(.85,1.1,r);q-=gz*E.zw*.34*max(0.,1.-r*r);
 float up=-sqrt(max(0.,1.21-d.x*d.x*.9))+ (1.-op)*1.86*sqrt(max(0.,1.-d.x*d.x*.7));
 float lo=1.-smoothstep(up-.06,up+.06,d.y);float inn=1.-smoothstep(1.02,1.2,r);ld=max(ld,lo*inn*(1.-step(.995,op)));lid=mix(lid,texture2D(t,vec2(E.x+d.x*E.z*.7,E.y+E.w*ls+d.y*E.w*.12),2.).rgb*(.8+.22*(1.-r*r)),step(.001,inn));
 ln=max(ln,(1.-smoothstep(.03,.17,abs(d.y-up)))*inn*(1.-op)*step(.001,1.-op));wet=max(wet,in_*(1.-lo));}
vec4 c=S(q);if(c.a<(bk>.5?.4:.012))discard;vec3 k=c.rgb;if(bk>.5){vec4 z=texture2D(t,u,6.);k=z.rgb/max(z.a,.12)*vec3(.82,.98,1.12);}else k+=(k-texture2D(t,q,1.6).rgb)*.4*step(.97,c.a);
vec2 g=vec2(lum(q+vec2(px.x,0.))-lum(q-vec2(px.x,0.)),lum(q+vec2(0.,px.y))-lum(q-vec2(0.,px.y)));
g*=1.-bk;vec3 n=normalize(N+vec3(-g.x,g.y,0.)*2.2);
vec3 V=normalize(vec3(-P.xy*.6,1.)),H=normalize(L+V);
float nl=dot(n,L),df=nl*.5+.5,fr=pow(1.-clamp(dot(n,V),0.,1.),2.6);
vec3 in3=S(q+n.xy*.035).rgb*.55+texture2D(t,q-n.xy*.05,2.5).rgb*.45;k=mix(k,in3,.22*(1.-wet)*(1.-bk));
k=mix(k,k*k*(3.-2.*k),.55);k*=mix(vec3(.4,.52,.72),vec3(1.2,1.17,1.12),df*df);
float s1=pow(max(dot(n,H),0.),26.),s2=pow(max(dot(n,H),0.),130.);
k+=vec3(.75,.93,1.)*(s1*.16+s2*.9)*(1.-ld*.7);
k+=mix(vec3(.45,.85,1.),K,.4)*fr*.5;
k+=(.5+.5*cos(6.283*(dot(n,V)*1.5+T*.03+vec3(0.,.33,.67))))*fr*.2*(1.-bk*.8);
k+=vec3(.5,.85,1.)*cau(P.xy*17.+vec2(0.,P.z*9.))*max(n.y+.25,0.)*.17;
vec2 cl=floor(u*150.);float sp=h2(cl);sp=step(.985,sp)*pow(max(0.,sin(T*1.6+h2(cl+3.)*40.)),12.);k+=sp*vec3(.9,1.,1.)*(.35+s1);
float br=max(k.b-.55,0.);k+=wet*(k*br*(.3+glow*.65)+vec3(.06,.4,.5)*br*glow);
k+=K*glow*.11*(.5+.5*sin(P.y*16.-T*5.));
k=mix(k,lid*mix(vec3(.62,.72,.84),vec3(1.05),df),ld);k=mix(k,vec3(.01,.06,.13),clamp(ln*.75,0.,1.));
k=mix(k,mix(vec3(.008,.03,.07),mix(vec3(.05,.25,.36),K*.75,.4),em*.8),dk);
for(int i=0;i<2;i++){vec4 G=i==0?G0:G1;if(G.z<=0.)continue;vec2 d=(u-G.xy)/G.zw;d.y/=max(op,.06);float r=length(d);k+=vec3(.45,.95,1.)*ge*((1.-smoothstep(.55,1.,r))*1.1+exp(-r*r*.7)*.35);}
float gr=dot(k,vec3(.33));k=mix(k,vec3(gr)*vec3(.72,.84,1.)*.86,slp*.5);
k=k/(1.+max(k-.92,0.)*.55);k=mix(k,vec3(.03,.2,.42),fo*.85);c.a*=1.-fo*fo;gl_FragColor=vec4(clamp(k,0.,1.)*c.a,c.a);}`;
const pr=gl.createProgram();for(const[t,s]of[[gl.VERTEX_SHADER,VS],[gl.FRAGMENT_SHADER,FS]]){const o=gl.createShader(t);gl.shaderSource(o,'precision highp float;\n'+s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)){console.error(gl.getShaderInfoLog(o));return R}gl.attachShader(pr,o)}
gl.bindAttribLocation(pr,0,'a');gl.bindAttribLocation(pr,1,'n');gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS)){console.error(gl.getProgramInfoLog(pr));return R}gl.useProgram(pr);
const U={};for(let i=gl.getProgramParameter(pr,gl.ACTIVE_UNIFORMS);i--;){const n=gl.getActiveUniform(pr,i).name;U[n]=gl.getUniformLocation(pr,n)}
const Q=84,idx=[];for(let y=0;y<Q;y++)for(let x=0;x<Q;x++){const i=y*(Q+1)+x;idx.push(i,i+1,i+Q+1,i+Q+1,i+1,i+Q+2)}const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(idx),gl.STATIC_DRAW);
const blur=(a,n,r,k=3)=>{let s=a;for(;k--;){for(const v of[1,n]){const d=new Float32Array(n*n),w=v===1?n:1;for(let l=0;l<n;l++){let o=0;const at=i=>s[l*w+Math.min(n-1,Math.max(0,i))*v];for(let i=-r;i<=r;i++)o+=at(i);for(let i=0;i<n;i++){d[l*w+i*v]=o/(2*r+1);o+=at(i+r+1)-at(i-r)}}s=d}}return s};
// Дълбочината: купол от силуета, кълбо за главата, издадена муцуна и дребният релеф от светлото и тъмното.
function solid(img,b){const n=128,c=document.createElement('canvas');c.width=c.height=n;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0,n,n);const d=g.getImageData(0,0,n,n).data,A=new Float32Array(n*n),D=new Float32Array(n*n),Y=new Float32Array(n*n);
 for(let i=0;i<n*n;i++){A[i]=d[i*4+3]/255;Y[i]=(d[i*4]+d[i*4+1]+d[i*4+2])/765*A[i];D[i]=A[i]>.5?1e3:0}
 const f=(i,j,w)=>{if(D[j]+w<D[i])D[i]=D[j]+w};for(let y=1;y<n-1;y++)for(let x=1;x<n-1;x++){const i=y*n+x;f(i,i-1,1);f(i,i-n,1);f(i,i-n-1,1.41);f(i,i-n+1,1.41)}for(let y=n-2;y>0;y--)for(let x=n-2;x>0;x--){const i=y*n+x;f(i,i+1,1);f(i,i+n,1);f(i,i+n+1,1.41);f(i,i+n-1,1.41)}
 let h=new Float32Array(n*n);for(let i=0;i<n*n;i++){const k=1-Math.min(1,Math.min(D[i],99)/27);h[i]=Math.sqrt(1-k*k)*.15}h=blur(h,n,2,2);const l1=blur(Y,n,1,2),l2=blur(Y,n,6,2);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*n+x,X=x/n*10,Z=y/n*10,q=(p,r)=>((X-p[0])**2+(Z-p[1])**2)/(r*r),k=Math.min(1,D[i]/9);h[i]+=k*(.085*Math.exp(-q(b.c,b.c[2])*1.1)+b.n[3]*Math.exp(-q(b.n,b.n[2]))+(l1[i]-l2[i])*.1);for(const e of b.e)h[i]-=.012*k*Math.exp(-q(e,Math.max(e[2],e[3])*1.3))}
 h=blur(h,n,1,2);const at=(x,y)=>{x=Math.min(n-1.01,Math.max(0,x));y=Math.min(n-1.01,Math.max(0,y));const i=x|0,j=y|0,a=x-i,e=y-j,o=j*n+i;return(h[o]*(1-a)+h[o+1]*a)*(1-e)+(h[o+n]*(1-a)+h[o+n+1]*a)*e},v=[];
 for(let y=0;y<=Q;y++)for(let x=0;x<=Q;x++){const a=x/Q*n,e=y/Q*n;v.push(x/Q,y/Q,at(a,e),-(at(a+1.5,e)-at(a-1.5,e))*n/3,(at(a,e+1.5)-at(a,e-1.5))*n/3)}
 const vb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.STATIC_DRAW);
 const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);const pot=!(img.width&img.width-1);if(pot)gl.generateMipmap(gl.TEXTURE_2D);
 for(const[a,e]of[[gl.TEXTURE_MIN_FILTER,pot?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,a,e);return{vb,t,w:img.width}}
const M3={},need=k=>{if(!M3[k]){const o=M3[k]={};const i=new Image;i.onload=()=>{try{Object.assign(o,solid(i,B[k]))}catch(e){console.error(e)}};i.src=`${IMG}h/ice-${k}.webp`}return M3[k].vb?M3[k]:null};
const els=document.getElementsByClassName('lv'),me=new WeakMap,rnd=Math.random;let lx=0,ly=0,lt=-1e9,ex=null;
const s10=(e,z=1)=>e?[e[0]/10,e[1]/10,e[2]/10*z,e[3]/10*z]:[0,0,0,0];

// Жестовете: всеки е функция на напредъка p (0..1), която добавя към позата r.
const PI=Math.PI,bump=p=>Math.sin(PI*p),ez=p=>p<.5?4*p*p*p:1-(-2*p+2)**3/2,hold=(p,a=.2,b=.75)=>p<a?ez(p/a):p>b?ez((1-p)/(1-b)):1;
const G={
 hello:[1.7,(p,r)=>{const e=1-(1-p)**3;r.z=-4.2*(1-e);r.sy-=2*PI*(1-e);r.g+=bump(Math.max(0,p*2-1))*.3;r.f+=Math.sin(p*20)*(1-p)}],
 spin:[1.25,(p,r)=>{r.sy+=2*PI*ez(p);r.h+=.07*bump(p);r.f+=1.4*bump(p);r.b+=.06*bump(p)}],
 jump:[1.05,(p,r)=>{if(p<.22)r.b-=.15*bump(p/.44);else if(p<.72){const a=(p-.22)/.5;r.h+=.15*bump(a);r.b+=.1*Math.cos(PI*a);r.f-=1.5*bump(a);r.g+=.2*bump(a)}else r.b-=.13*bump((p-.72)/.28)*(1-(p-.72)/.4)}],
 happy:[1.7,(p,r)=>{r.h+=.06*Math.abs(Math.sin(p*3*PI))*(1-p*.5);r.r+=.2*Math.sin(p*4*PI)*(1-p);r.l*=1-.6*hold(p);r.g+=.3*hold(p);r.f+=Math.sin(p*30)*.8*(1-p);r.b+=.05*Math.sin(p*6*PI)*(1-p)}],
 sad:[2.2,(p,r)=>{const k=hold(p);r.p+=.36*k;r.b-=.05*k;r.l*=1-.5*k;r.f-=1.1*k;r.y+=.14*Math.sin(p*3*PI)*k}],
 nod:[.95,(p,r)=>{r.p+=.26*Math.sin(p*4*PI)*(1-p*.6)}],
 shake:[1,(p,r)=>{r.y+=.5*Math.sin(p*6*PI)*(1-p);r.f+=Math.sin(p*6*PI+1)*(1-p)}],
 tilt:[1.9,(p,r)=>{const k=hold(p);r.r+=.3*k;r.y+=.12*k;r.f+=.6*k}],
 peek:[2.6,(p,r)=>{r.y+=.62*Math.sin(p*2*PI);r.x+=.035*Math.sin(p*2*PI);r.r-=.08*Math.sin(p*2*PI)}],
 yawn:[2.6,(p,r)=>{const k=hold(p,.35,.7);r.p-=.24*k;r.b+=.07*k;r.l*=1-.85*k;r.g+=.55*k;r.f-=.8*k}],
 roar:[2,(p,r,o)=>{const k=hold(p,.25,.8);r.p-=.24*k;r.z+=.25*k;r.g+=.7*k;r.b+=.06*k;r.y+=.035*Math.sin(p*90)*k;r.r+=.02*Math.sin(p*70)*k;r.f+=1.2*k;if(k>.8)puff(o,'frost',2,.34)}],
 howl:[2.6,(p,r,o)=>{const k=hold(p,.25,.8);r.p-=.46*k;r.b+=.08*k;r.g+=.42*k;r.l*=1-.75*k;r.f-=.8*k;if(k>.9)puff(o,'frost',.5,.16)}],
 bite:[1.35,(p,r,o)=>{const k=p<.55?ez(p/.55):0;r.z+=.55*bump(Math.min(1,p*1.15));r.g+=.72*k;r.y+=(p>.55?.4*Math.sin((p-.55)*28)*(1-p)*2:0);r.p-=.16*k;if(p>.54&&p<.6)puff(o,'bub',6,.3)}],
 roll:[1.6,(p,r,o)=>{r.sx+=2*PI*ez(p);r.x+=.06*Math.sin(p*2*PI);r.h+=.03*bump(p);if(rnd()<.5)puff(o,'bub',1,.12)}],
 hop:[1.8,(p,r)=>{const a=p*3%1,k=1-p*.35;r.h+=.12*bump(a)*k;r.b+=(a<.18||a>.86?-.1:.06)*k;r.f+=(a<.5?-1:1)*1.1*k;r.x+=.05*Math.sin(p*2*PI)}],
 dance:[3,(p,r,o)=>{const k=hold(p,.1,.9),b=p*6*PI;r.r+=.2*Math.sin(b)*k;r.x+=.05*Math.sin(b)*k;r.h+=.035*Math.abs(Math.sin(b))*k;r.b+=.05*Math.cos(2*b)*k;r.y+=.3*Math.sin(b/2)*k;r.f+=1.3*Math.sin(b)*k;if(rnd()<.05)puff(o,'note',1,.1)}],
 fly:[2.4,(p,r,o)=>{const k=hold(p,.2,.8);r.f+=1.9*Math.sin(p*13*PI)*k;r.h+=(.085+.02*Math.sin(p*13*PI+1.5))*k;r.r+=.09*Math.sin(p*4*PI)*k;r.p-=.1*k;if(rnd()<.12)puff(o,'ice',1,.12)}],
 frost:[2.4,(p,r,o)=>{const k=hold(p,.3,.8);r.p-=.14*k;r.g+=.5*k;r.f+=.9*Math.sin(p*9*PI)*k;r.z+=.18*k;if(k>.85){puff(o,'frost',2,.42);if(rnd()<.5)puff(o,'ice',1,.4)}}],
 spout:[2.4,(p,r,o)=>{const k=hold(p);r.p-=.2*k;r.r-=.16*k;r.h+=.05*k;if(k>.7&&rnd()<.8)o.ps.push({k:'bub',x:.5+(B[o.k].c[0]/10-.62)*.8,y:.36,vx:(rnd()-.5)*.14,vy:-.36-rnd()*.14,g:.55,s:.012+rnd()*.014,t:0,d:1.1})}],
 turn:[3,(p,r)=>{const k=hold(p,.22,.78);r.y+=.86*k*(p<.5?1:1-2*ez((p-.5)*2>1?1:(p-.5)*2));r.r+=.1*k}],
 wag:[2,(p,r)=>{const k=hold(p,.1,.85);r.f+=2.2*Math.sin(p*18*PI)*k;r.x+=.012*Math.sin(p*18*PI)*k;r.r+=.14*Math.sin(p*4*PI)*k;r.g+=.25*k;r.h+=.03*Math.abs(Math.sin(p*6*PI))*k}]};
const SG={shark:['bite','roll'],fox:['tilt','hop'],owl:['turn','fly'],panther:['roar','peek'],wolf:['howl','shake'],dragon:['frost','fly'],bear:['dance','roar'],eagle:['fly','howl'],chameleon:['peek','tilt'],otter:['happy','spin'],lion:['roar','shake'],hedgehog:['spin','shake'],octopus:['dance','spin'],rabbit:['hop','jump'],penguin:['dance','hop'],deer:['nod','hop'],jelly:['jump','dance'],squirrel:['hop','wag'],elephant:['nod','dance'],robot:['wag','spin'],turtle:['nod','yawn'],cat:['wag','tilt'],redpanda:['happy','jump'],koala:['yawn','dance'],whale:['spout','roll'],lynx:['shake','roar']};
const play=(o,g)=>{if(G[g]){o.ge=g;o.gt=0}};
// Частици: мехурчета, скреж от устата, ледени кристали, ноти.
function puff(o,k,n,v){const b=B[o.k],m=b.m||[b.c[0],b.c[1]+1],c=b.c,dx=m[0]-c[0],mid=Math.abs(dx)<1;if(o.ps.length>70)return;for(n=rnd()<n%1?Math.ceil(n):Math.floor(n);n-->0;){const top=k==='note'||k==='ice'&&v<.2,a=mid?PI*(.2+rnd()*.6):dx<0?PI*(.92+rnd()*.2):-PI*.08+rnd()*PI*.2,q=v*(.6+rnd()*.7);
 o.ps.push({k,x:.5+((top?1.5+rnd()*7:m[0])/10-.5)*.865,y:.5+((top?2+rnd()*3:m[1]+.2)/10-.5)*.865,vx:top?(rnd()-.5)*.08:Math.cos(a)*q,vy:top?-v:Math.sin(a)*q*(k==='bub'?-.4:.8),g:k==='bub'?-.25:k==='ice'?.22:0,s:k==='frost'?.03+rnd()*.03:.008+rnd()*.012,t:0,d:k==='frost'?.9:1.3+rnd()*.6,a:rnd()*6,w:(rnd()-.5)*5})}}
const burst=(o,n)=>{for(;n--;){const a=rnd()*2*PI,q=.18+rnd()*.3;o.ps.push({k:'ice',x:.5,y:.48,vx:Math.cos(a)*q,vy:Math.sin(a)*q-.12,g:.35,s:.01+rnd()*.016,t:0,d:.9+rnd()*.6,a:rnd()*6,w:(rnd()-.5)*8})}};
function dot(x,px,p){const u=1-p.t/p.d,X=p.x*px,Y=p.y*px,s=p.s*px;x.save();x.translate(X,Y);if(p.k==='frost'){const z=s*(1+p.t*3.4),g=x.createRadialGradient(0,0,0,0,0,z);g.addColorStop(0,'rgba(225,246,255,'+.3*u+')');g.addColorStop(1,'rgba(190,232,255,0)');x.fillStyle=g;x.fillRect(-z,-z,2*z,2*z)}
 else if(p.k==='bub'){x.globalAlpha=Math.min(1,u*2);x.fillStyle='rgba(180,228,255,.18)';x.strokeStyle='rgba(225,247,255,.9)';x.lineWidth=Math.max(1,s*.16);x.beginPath();x.arc(0,0,s,0,7);x.fill();x.stroke();x.fillStyle='#fff';x.beginPath();x.arc(-s*.35,-s*.35,s*.22,0,7);x.fill()}
 else if(p.k==='note'){x.globalAlpha=Math.min(1,u*2);x.fillStyle='#d8ff4a';x.font='700 '+px*.085+'px sans-serif';x.fillText('♪',0,0)}
 else{x.globalAlpha=Math.min(1,u*2);ice(x,s,p.a)}x.restore()}
function ice(x,s,a){x.rotate(a);const w=s*(.35+.35*Math.abs(Math.cos(a*1.7)));x.beginPath();x.moveTo(0,-s*1.5);x.lineTo(w,0);x.lineTo(0,s*1.5);x.closePath();x.fillStyle='#ffffff';x.fill();x.beginPath();x.moveTo(0,-s*1.5);x.lineTo(-w,0);x.lineTo(0,s*1.5);x.closePath();x.fillStyle='#8fd4ff';x.fill()}
const spr=(o,k,v,to,dt,f,d)=>{o[v]+=((to-o[k])*f-o[v]*d)*dt;o[k]+=o[v]*dt};
function step(o,st,dt,n,box){const a=st==='sleep';o.t+=dt*(a?.55:st==='work'?1.3:1);const big=box.width>40;
 // поглед: към пръста или мишката, иначе сам си избира накъде
 if(n-lt<2600){const cx=box.left+box.width/2,cy=box.top+box.height/2,v=Math.max(260,innerWidth*.5);o.gx=Math.max(-1,Math.min(1,(lx-cx)/v));o.gy=Math.max(-1,Math.min(1,(ly-cy)/Math.max(300,innerHeight*.6)));o.ng=n+900}
 else if(n>o.ng){o.ng=n+(st==='work'?900:1100)+rnd()*2400;const z=rnd();o.gx=z<.3?0:(rnd()*2-1)*.95;o.gy=st==='work'?-.45-rnd()*.4:(rnd()*2-1)*.5;if(st==='hear'||st==='talk'){o.gx*=.45;o.gy*=.3}}
 if(a){o.gx=0;o.gy=.85}
 if(st!==o.st){if(o.st&&big){if(o.st==='sleep')play(o,'yawn');else if(st==='hear')play(o,'tilt')}o.st=st;o.ni=n+3500}
 if(!a&&big&&!o.ge&&n>o.ni){o.ni=n+(st==='idle'?5200+rnd()*5200:7000+rnd()*5000);const L=st==='idle'?[...SG[o.k],'tilt','peek','yawn','nod']:st==='talk'?['nod','tilt']:st==='work'?['tilt','peek']:['nod'];play(o,L[rnd()*L.length|0])}
 const r=o.r;r.y=r.p=r.r=r.x=r.h=r.b=r.sy=r.sx=r.z=r.g=r.f=0;r.l=1;if(o.ge){const g=G[o.ge];o.gt+=dt/g[0];if(o.gt>=1)o.ge='';else g[1](o.gt,r,o)}
 const e=1-Math.exp(-dt*14),sl=a?.35:1,T=o.t;o.ix+=(o.gx-o.ix)*e;o.iy+=(o.gy-o.iy)*e;
 // уста: срички с различна сила; главата кима на ударените
 let g=0;if(st==='talk'){if(n>o.ns){o.ns=n+75+rnd()*115;o.sy=rnd()<.16?0:.14+rnd()*.52;if(o.sy>.52)o.vp+=1.5;if(rnd()<.12)o.vr+=(rnd()-.5)*2.4}g=o.sy}o.gp+=(g-o.gp)*(1-Math.exp(-dt*20));
 const lean=st==='hear'?1:0,wk=st==='work'?1:0;
 spr(o,'yw','vy',(o.gx*.46+Math.sin(T*.53)*.09+(st==='talk'?Math.sin(T*1.7)*.1:0))*sl,dt,44,8.5);
 spr(o,'pt','vp',o.gy*(a?.34:.27)+Math.sin(T*.71+1)*.04+(wk?Math.sin(T*1.6)*.05-.06:0),dt,52,9);
 spr(o,'rl','vr',Math.sin(T*.44+2)*.045*sl+lean*.17+wk*.1*Math.sin(T*.9)-o.gx*.07,dt,40,7.5);
 // ушите, крилете и опашката изостават след главата
 spr(o,'fk','vf',-o.vy*.55-o.vp*.25+r.f,dt,150,11);
 if(a)o.lid+=(0-o.lid)*(1-Math.exp(-dt*3));else{if(n>o.nb){o.bl=1;o.nb=n+(rnd()<.18?260:1900+rnd()*3800)}if(o.bl>0){o.bl-=dt*5.6;o.lid=Math.abs(o.bl*2-1);if(o.bl<=0)o.lid=1}else o.lid+=(1-o.lid)*(1-Math.exp(-dt*9))}
 const w=st==='talk'||st==='hear'?.65:st==='work'?1:0;o.gl+=(w*(.7+.3*Math.sin(T*4))-o.gl)*(1-Math.exp(-dt*4));o.sl+=((a?1:0)-o.sl)*(1-Math.exp(-dt*2));o.or+=(wk-o.or)*(1-Math.exp(-dt*3));
 o.fl=o.fk+Math.sin(T*1.4)*.22*sl+(wk?Math.sin(T*4.5)*.3:0)+(lean?.35:0);
 const sw=B[o.k].w==='swim'||B[o.k].w==='whal';o.hx=Math.sin(T*.62)*(sw?.03:.008)*sl;o.hy=Math.sin(T*(sw?1.1:1.5))*(sw?.022:.008)*sl;if(sw&&big&&rnd()<dt*.7)puff(o,'bub',1,.1);
 for(const q of o.ps){q.t+=dt;q.vy+=q.g*dt;q.x+=q.vx*dt;q.y+=q.vy*dt;q.vx*=1-dt*.9;if(q.w)q.a+=q.w*dt}if(o.ps.length)o.ps=o.ps.filter(q=>q.t<q.d)}
function paint(c,k,m,o,px,tint){if(cv.width<px){cv.width=cv.height=px}gl.viewport(0,cv.height-px,px,px);gl.enable(gl.SCISSOR_TEST);gl.scissor(0,cv.height-px,px,px);gl.clearColor(0,0,0,0);gl.clearDepth(1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
 const b=B[k],r=o.r;gl.bindTexture(gl.TEXTURE_2D,m.t);gl.bindBuffer(gl.ARRAY_BUFFER,m.vb);gl.enableVertexAttribArray(0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,12);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);
 const v4=(n,a)=>U[n]&&gl.uniform4f(U[n],...a),f=(n,x)=>U[n]&&gl.uniform1f(U[n],x),fx=e=>e?[e[0]/10,e[1]/10,e[2]/10,e[3]]:[0,0,1,0],O=[0,0,0,0],lim=(x,v)=>Math.max(-v,Math.min(v,x));
 gl.uniform3f(U.A,lim(o.yw+r.y,.9),lim(o.pt+r.p,.55),o.rl+r.r);gl.uniform3f(U.C,b.c[0]/10,b.c[1]/10,b.c[2]/10);v4('F0',fx(b.f[0]));v4('F1',fx(b.f[1]));
 v4('X',[o.hx+r.x,o.hy+r.h,1-r.b*.7,1+r.b]);gl.uniform3f(U.sp,r.sy,r.sx,r.z);f('fo',Math.min(1,Math.max(0,-r.z/4.2)));
 f('T',o.t+o.o);f('W',MODE[b.w]||0);f('Z',.8);f('Y',o.sl>.5?1.9:1.25);f('fl',lim(o.fl,2.4));f('op',Math.max(0,o.lid*r.l));f('ls',b.l||-1.5);f('glow',o.gl);f('slp',o.sl);f('ge',Math.min(1,o.gl*1.4));gl.uniform2f(U.gz,o.ix,o.iy);gl.uniform2f(U.px,1.6/m.w,1.6/m.w);
 const L=[-.35+o.ix*.35+.12*Math.sin(o.t*.6),.72,.62],q=Math.hypot(...L);gl.uniform3f(U.L,L[0]/q,L[1]/q,L[2]/q);gl.uniform3f(U.K,...tint);const go=()=>gl.drawElements(gl.TRIANGLES,idx.length,gl.UNSIGNED_SHORT,0);
 if(Math.abs(r.sy)>.02||Math.abs(r.sx)>.02){f('bk',1);f('gap',0);for(const e of['E0','E1','G0','G1','M'])v4(e,O);go()}
 f('bk',0);v4('E0',s10(b.e[0]));v4('E1',s10(b.e[1]));v4('G0',s10(b.g&&b.g[0]));v4('G1',s10(b.g&&b.g[1]));v4('M',b.m?[b.m[0]/10,b.m[1]/10,b.m[2]/10,b.m[3]]:O);f('gap',Math.min(.78,o.gp+r.g));go();
 if(c.width!==px)c.width=c.height=px;const x=c.getContext('2d');x.clearRect(0,0,px,px);
 // кристалите обикалят главата, докато мисли: едните минават отзад, другите отпред
 const orb=z=>{if(o.or<.03)return;for(let i=0;i<6;i++){const a=o.t*1.5+i*PI/3,d=Math.sin(a);if(d>0!==z)continue;x.save();x.globalAlpha=o.or*(.55+.45*d);x.translate(px*(.5+(b.c[0]/10-.5)*.8+Math.cos(a)*.4),px*(.5+(b.c[1]/10-.5)*.8+d*.1+Math.sin(o.t*2+i)*.015));ice(x,px*(.017+.008*d)*o.or,a*2);x.restore()}};
 orb(false);x.drawImage(cv,0,0,px,px,0,0,px,px);orb(true);for(const p of o.ps)dot(x,px,p)}
let last=0,slow=0,ql=1,dead=false;
function frame(n){if(!still)requestAnimationFrame(frame);if(dead||R.off||document.hidden)return;const g=n-last;if(g<30&&!still)return;last=n;const dt=still?0:Math.min(.06,g/1000);if(g>75&&g<400){if(++slow>30&&ql>.6){ql*=.82;slow=0;document.documentElement.classList.add('lite')}}else if(slow)slow-=.4;
 for(const c of els){const b=c.getBoundingClientRect();if(b.width<8||b.bottom<0||b.top>innerHeight||b.right<0||b.left>innerWidth||c.checkVisibility&&!c.checkVisibility({visibilityProperty:true}))continue;const k=c.dataset.ice,m=need(k);if(!m)continue;
  let o=me.get(c);if(!o){const p=ex&&ex.k===k?ex:null;me.set(c,o=p?{...p,ps:[],r:{...p.r}}:{k,t:0,o:rnd()*30,gx:0,gy:0,ix:0,iy:0,yw:0,pt:0,rl:0,vy:0,vp:0,vr:0,fk:0,vf:0,lid:1,bl:0,gp:0,sy:0,gl:0,sl:0,fl:0,or:0,hx:0,hy:0,ng:0,nb:n+1500,ns:0,ni:n+4200,ge:still?'':'hello',gt:0,st:'',ps:[],r:{l:1,y:0,p:0,r:0,x:0,h:0,b:0,sy:0,sx:0,z:0,g:0,f:0}})}
  const p=c.parentElement.classList,st=['work','talk','hear','sleep'].find(s=>p.contains(s))||'idle';step(o,st,dt,n,b);if(still){o.lid=o.sl=st==='sleep'?1:0;o.lid=1-o.lid;o.or=st==='work'?1:0}if(b.width>60)ex=o;
  const px=Math.max(48,Math.min(720,Math.round(b.width*Math.min(devicePixelRatio||1,2.5)*ql/8)*8));paint(c,k,m,o,px,(c.dataset.c||'').split(',').length===3?c.dataset.c.split(',').map(Number):[.56,.83,1]);if(!p.contains('live'))p.add('live')}}
cv.addEventListener('webglcontextlost',()=>{dead=true;document.querySelectorAll('.av.live').forEach(e=>e.classList.remove('live'))});
R.look=(x,y)=>{lx=x;ly=y;lt=performance.now()};R.poke=c=>{const o=me.get(c);if(o&&o.st!=='sleep'){const L=[...SG[o.k],'spin','jump','happy'];o.tn=((o.tn??-1)+1)%L.length;play(o,L[o.tn]);if(o.tn>1)burst(o,12)}};R.play=(g,b)=>{for(const c of els){const o=me.get(c);if(o&&c.isConnected&&o.st!=='sleep'){play(o,g);if(b)burst(o,b)}}};R.G=G;R.SG=SG;R.on=true;R.redraw=()=>still&&setTimeout(()=>frame(performance.now()+100),400);
addEventListener('pointermove',e=>R.look(e.clientX,e.clientY),{passive:true});addEventListener('pointerdown',e=>{R.look(e.clientX,e.clientY);const a=e.target.closest&&e.target.closest('.hh,.da,.ps,.me .av,.st .av,.er .av');const c=a&&(a.matches('canvas')?a:a.querySelector('.lv'));if(c)R.poke(c)},{passive:true});
R.state=c=>me.get(c);if(still)setInterval(()=>frame(performance.now()),1500);else requestAnimationFrame(frame);return R};

/** Живите герои. Преди startLive() (и без WebGL) функциите не правят нищо и остава картинката. */
export const Live={on:false,off:false,look(){},poke(){},play(){},redraw(){},state(){}};
let started=false;
export function startLive(){if(started||typeof document==='undefined')return Live;started=true;return makeLive(Live)}

const STATES=['idle','work','sleep','talk','hear'];
/** Видът на агента във формата на Av: цветът стои отделно в agent.color. */
export const lookOf=agent=>{const l=agent&&agent.look&&agent.look.kind?agent.look:{kind:'ted'};return{...l,color:(agent&&agent.color)||l.color||(l.kind==='ice'&&(Av.ICE[l.ice]||[])[1])||'sky'}};
/**
 * Герой като елемент. el.setState('work') и el.setLook(look) го сменят, без движението да прескача.
 * @param {{look?:object, color?:string, state?:'idle'|'work'|'sleep'|'talk'|'hear', size?:string, live?:boolean, label?:string, class?:string}} o
 */
export function hero({look,color,state='idle',size,live=true,label,class:cls=''}={}){
 const el=document.createElement('span');el.className=('hero '+cls).trim();if(size)el.style.setProperty('--s',size);
 if(label){el.setAttribute('role','img');el.setAttribute('aria-label',label)}else el.setAttribute('aria-hidden','true');
 let key='',st=STATES.includes(state)?state:'idle';
 el.setLook=(l,c)=>{const full=lookOf({look:l,color:c||(l&&l.color)}),k=JSON.stringify(full);if(k===key)return;key=k;el.innerHTML=Av.html(full,st,live);Live.redraw()};
 el.setState=s=>{if(!STATES.includes(s)||s===st)return;const a=el.firstElementChild;if(a&&a.classList){a.classList.remove(...STATES);a.classList.add(s)}st=s;Live.redraw()};
 el.setLook(look,color);return el}
