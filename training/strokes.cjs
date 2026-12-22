// Redraws every kanji's own strokes (KanjiVG) in the shape a font gives them, so that print forms come with real strokes too.
// node strokes.cjs <font name> : lines/<font>.json -> strokes/<font>.json
const fs=require('fs'),R=require('../src/recogniser.js'),E=[...require('../docs/kanji.json'),...require('../docs/kana.json')],g={...R.debug,...require('./pairs.cjs')};try{require('os').setPriority(10)}catch{}
fs.mkdirSync('strokes',{recursive:true});const name=process.argv[2],L=JSON.parse(fs.readFileSync(`lines/${name}.json`)),out={},bad=[];
for(const e of E){const c=e[0];if(!L[c])continue;const font=g.decode(L[c]),own=g.decode(e[1]),A=g.ink(font),P=g.ink(own),id=g.owners(own),S=own.length,idA=g.owners(font),toB=new Int32Array(A.length/4),toA=new Int32Array(P.length/4),d=g.polylines(A,idA,font.length);let best,low=9;
 for(const start of [0,1]){let G=P;g.inkCost(A,G,toB,toA);for(let k=0;k<2;k++){G=g.inkFit(A,G,toB,toA);g.inkCost(A,G,toB,toA)}if(start)g.inkCost(A,g.onPairs(d,G,id,S),toB,toA);let Z;
  for(let t=0;t<10;t++){const u=t/9,T=g.strokeFit(A,G,id,S,toB,toA,20*(2/20)**u,10*(1/10)**u);Z=g.place(G,id,T);g.inkCost(A,Z,toB,toA)}
  for(const soft of [.5,.35,.25,.18]){Z=g.inkBend(A,Z,toB,toA,soft);g.inkCost(A,Z,toB,toA)}
  const m=g.misfit(g.thicken(A,idA),g.thicken(Z,id),font.length,S),v=m[0]+m[1]+.3*m[3]+.3*m[4];if(v<low){low=v;best=Z}}
 bad.push(low);if(low>.75)continue;const s=Array.from({length:S},()=>[]);id.forEach((k,j)=>s[k].push(best[4*j],best[4*j+1]));
 // the points are the middles of short pieces, so stretch each stroke by half a piece at both ends
 for(const q of s)if(q.length>=4){const n=q.length,a=[q[0]-(q[2]-q[0])/2,q[1]-(q[3]-q[1])/2],b=[q[n-2]+(q[n-2]-q[n-4])/2,q[n-1]+(q[n-1]-q[n-3])/2];q[0]=a[0];q[1]=a[1];q[n-2]=b[0];q[n-1]=b[1]}else q.push(q[0]+.02,q[1]+.02);
 const xs=s.flatMap(q=>q.filter((_,j)=>!(j&1))),ys=s.flatMap(q=>q.filter((_,j)=>j&1)),x0=Math.min(...xs),y0=Math.min(...ys),z=90/Math.max(Math.max(...xs)-x0,Math.max(...ys)-y0);out[c]=s.map(q=>q.map((v,j)=>String.fromCharCode(35+Math.max(0,Math.min(90,Math.round((v-(j&1?y0:x0))*z))))).join('')).join(' ')}
bad.sort((a,b)=>a-b);fs.writeFileSync(`strokes/${name}.json`,JSON.stringify(out));console.log(name,Object.keys(out).length,'of',bad.length,'| misfit at 10, 50, 90, 97%',[.1,.5,.9,.97].map(q=>bad[bad.length*q|0].toFixed(2)).join(' '));
