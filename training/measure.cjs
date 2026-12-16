// The measures of the kanji the network picks for each drawing, for weights.py -> measures-tests.json or
// measures-tune.json. It shares the work between processes.
// node measure.cjs tests|tune     Uses docs/network.bin.
const fs=require('fs'),path=require('path'),os=require('os'),{fork}=require('child_process');const [,,what,part,of]=process.argv;try{os.setPriority(10)}catch{}
if(!of){const n=Math.max(1,os.cpus().length-4),all=[];let left=n;for(let k=0;k<n;k++)fork(__filename,[what,k,n]).on('message',o=>{all.push(...o);if(!--left)fs.writeFileSync(`measures-${what}.json`,JSON.stringify(all.sort((a,b)=>a.k-b.k)))})}
else{
  const R=require('../src/recogniser.js'),d=fs.readFileSync(path.join(__dirname,'../docs/network.bin')),net=require('../src/network.js')(d.buffer.slice(d.byteOffset,d.byteOffset+d.length),R.fast),r=new R(require('../docs/kanji.json'),net),o=[];
  const go=g=>{for(;;){const x=g.next();if(x.done)return x.value}};
  JSON.parse(fs.readFileSync(what+'.json')).forEach((t,k)=>{if(k%of!=part)return;const all=net(t.strokes);for(const mode of t.set.startsWith('font')?['shape']:['shape','strokes']){ // a font's lines are no strokes
    const q=r.quick(t.strokes,{mode}),f=new Map(go(r.redraws(t.strokes,{mode,list:q.map(e=>e.i)})));o.push({k,mode,at:q.findIndex(e=>e.i===t.i),net:1+all.reduce((n,v)=>n+(v>all[t.i]),0),f:q.map(e=>[e.i,...e.f,...f.get(e.i)].map(v=>Math.round(v*1e4)/1e4))})}});
  process.send(o,()=>process.disconnect());
}
