# Which strokes of each kanji belong to which part, from KanjiVG's top-level groups -> parts.json. python parts.py <kanjivg.xml>
import sys, os, json, xml.etree.ElementTree as ET
K='{http://kanjivg.tagaini.net}'; s=open(sys.argv[1],encoding='utf8').read()
E=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','docs','kanji.json'),encoding='utf8')); root=ET.fromstring(s)
def paths(g): return sum(1 for e in g.iter() if e.tag=='path')
P={}
for k in root.iter('kanji'):
    g=k.find('g'); c=g.get(K+'element') or chr(int(k.get('id').split('_')[1],16))
    while len(g)==1 and g[0].tag=='g': g=g[0]
    lab=[]; n=0
    for ch in g:
        m=1 if ch.tag=='path' else paths(ch); lab+= [n]*m; n+=1
    P.setdefault(c,lab)
out={}; bad=0
for e in E:
    l=P.get(e[0]); 
    if l and len(l)==len(e[1].split(' ')): out[e[0]]=l
    else: bad+=1
json.dump(out,open('parts.json','w',encoding='utf8'),ensure_ascii=False); print(len(out),'kanji,',bad,'left out')
