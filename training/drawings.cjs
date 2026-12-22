// Drawings to judge by, made by another program than the ones the network trains on -> tests.json or tune.json: [{ set, i, strokes }]
// node drawings.cjs tests   for the tests: from the app's own strokes, and from four fonts the network never saw (lines/test-*.json)
// node drawings.cjs tune    for fitting the weights in recogniser.js: the same from four of the training fonts
const fs=require('fs'),path=require('path'),what=process.argv[2],tests=what==='tests',{distort,resplit,LEVELS,start}=require('./distort.cjs'),E=[...require('../docs/kanji.json'),...require('../docs/kana.json')],parts=JSON.parse(fs.readFileSync('parts.json')),SAMPLES=path.join(__dirname,'../test');start(tests?4242:777);
const FONTS=tests?['test-kyokasho','test-yugoth','test-meiryo','test-yumin']:['KleeOne-Regular','Yomogi-Regular','KiwiMaru-Regular','NotoSansJP'];
let sd=tests?20261216:5551212;const rnd=()=>{sd=(sd+0x6D2B79F5)|0;let t=Math.imul(sd^sd>>>15,1|sd);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296},gs=s=>s*Math.sqrt(-2*Math.log(1-rnd()))*Math.cos(2*Math.PI*rnd());
const dec=e=>e.split(' ').map(q=>{const p=[];for(let k=0;k<q.length;k++)p.push(q.charCodeAt(k)-35);return p}),en=S=>{const f=S.flat(),lo=Math.min(...f),k=90/Math.max(90,Math.max(...f)-lo);return S.map(s=>s.map(v=>String.fromCharCode(35+Math.max(0,Math.min(90,Math.round((v-lo)*k))))).join('')).join(' ')};
// Move and resize the parts of a kanji on their own. of(stroke index, x, y) says which part a point belongs to.
function apart(S,of,A){const T={},own={};S.forEach((s,k)=>{for(let q=0;q<s.length;q+=2){const p=of(k,s[q],s[q+1]);(own[p]??=[]).push([s[q],s[q+1]])}});
 for(const p in own){const z=Math.exp(gs(A.size)),m=own[p].length;T[p]=[own[p].reduce((a,v)=>a+v[0],0)/m,own[p].reduce((a,v)=>a+v[1],0)/m,gs(A.move),gs(A.move),z*Math.exp(gs(A.asp)),z*Math.exp(gs(A.asp))]}
 return S.map((s,k)=>{const c=[0,0];for(let q=0;q<s.length;q+=2){c[0]+=2*s[q]/s.length;c[1]+=2*s[q+1]/s.length}const t=T[of(k,c[0],c[1])]??Object.values(T)[0];return s.map((v,q)=>q%2?t[1]+t[3]+(v-t[1])*t[5]:t[0]+t[2]+(v-t[0])*t[4])})}
const A={move:9,size:.2,asp:.12},calm=(L)=>({...L,join:0,split:0,drop:0,pos:L.pos*.4,srot:L.srot*.5,scale:L.scale*.4}); // a font's lines are cut at every crossing, so they mustn't wander far on their own
const common=E.map((e,i)=>i).filter(i=>E[i][4]<=2600),pick=()=>rnd()<.7?common[rnd()*common.length|0]:rnd()*E.length|0,out=[];
const add=(set,n,f)=>{for(let k=0;k<n;){const i=pick(),s=f(i);if(s){out.push({set,i,strokes:s.map(q=>q.map(v=>Math.round(v*10)/10))});k++}}};
add('handwritten, messy',300,i=>distort(E[i][1],LEVELS.messy));add('handwritten, uneven',300,i=>distort(E[i][1],LEVELS.uneven));add('handwritten, awful',300,i=>distort(E[i][1],LEVELS.awful));
add('handwritten, parts moved',300,i=>parts[E[i][0]]&&distort(en(apart(dec(E[i][1]),k=>parts[E[i][0]][k],A)),LEVELS.messy));
const small=E.map((e,i)=>i).filter(i=>E[i][1].split(' ').length<=3);for(let k=0;k<(tests?200:500);k++){const i=small[rnd()*small.length|0];out.push({set:'1 to 3 strokes',i,strokes:distort(E[i][1],LEVELS.messy).map(q=>q.map(v=>Math.round(v*10)/10))})}
for(const f of FONTS){const F=JSON.parse(fs.readFileSync(`lines/${f}.json`));add('font '+f,150,i=>F[E[i][0]]&&distort(F[E[i][0]],calm(LEVELS.messy)));add('font '+f+', parts moved',150,i=>{const e=F[E[i][0]];if(!e)return;const S=dec(e),ax=rnd()<.6?0:1,cut=30+rnd()*30;return distort(en(apart(S,(k,x,y)=>(ax?y:x)<cut?0:1,A)),calm(LEVELS.messy))})}
sd=tests?99:98;for(const f of FONTS){const F=JSON.parse(fs.readFileSync(`strokes/${f}.json`));add('print, messy',100,i=>F[E[i][0]]&&distort(F[E[i][0]],LEVELS.messy));add('print, parts moved',100,i=>{const e=F[E[i][0]];return e&&parts[E[i][0]]&&distort(en(apart(dec(e),k=>parts[E[i][0]][k],A)),LEVELS.messy)})}
sd=tests?71:72;add('strokes joined or split',300,i=>resplit(E[i][1],LEVELS.resplit));add('strokes joined or split, messy',300,i=>resplit(E[i][1],{...LEVELS.messy,join:0,split:0}));
sd=tests?41:42;add('curves drawn straight',tests?300:500,i=>distort(E[i][1],{...LEVELS.uneven,straight:.75,bend:40}));
for(const f of fs.readdirSync(SAMPLES).filter(f=>/^sample-/.test(f))){const s=JSON.parse(fs.readFileSync(path.join(SAMPLES,f)));out.push({set:'Mira',name:f.slice(7,-5),i:E.findIndex(e=>e[0]===s.char),strokes:s.strokes})}
fs.writeFileSync(what+'.json',JSON.stringify(out));const c={};for(const t of out)c[t.set]=(c[t.set]||0)+1;console.log(out.length,c);
