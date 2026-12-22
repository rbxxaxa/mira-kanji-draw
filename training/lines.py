# Turns every kanji and kana of a font into thin lines (its skeleton), written like the app's own strokes. Adds to what the
# output file already has.
# python lines.py <font file> <index in the file> <out.json> [weight, for a variable font]
import sys, os, json, math, numpy as np
from PIL import Image, ImageDraw, ImageFont
from entries import E
path,idx,out=sys.argv[1],int(sys.argv[2]),sys.argv[3]
Z=112; font=ImageFont.truetype(path,100,index=idx)
if len(sys.argv)>4: font.set_variation_by_axes([float(sys.argv[4])])
def draw(c):
    im=Image.new('L',(Z,Z),0); d=ImageDraw.Draw(im); b=d.textbbox((0,0),c,font=font); d.text(((Z-b[2]-b[0])/2,(Z-b[3]-b[1])/2),c,font=font,fill=255); return np.asarray(im)>110
def thin(A): # Zhang and Suen, on a stack of pictures
    A=A.copy()
    while True:
        changed=False
        for step in (0,1):
            P=np.pad(A,((0,0),(1,1),(1,1))); p2,p3,p4,p5,p6,p7,p8,p9=P[:,:-2,1:-1],P[:,:-2,2:],P[:,1:-1,2:],P[:,2:,2:],P[:,2:,1:-1],P[:,2:,:-2],P[:,1:-1,:-2],P[:,:-2,:-2]
            n=[p2,p3,p4,p5,p6,p7,p8,p9]; B=sum(x.astype(np.int8) for x in n); T=sum((~n[i]&n[(i+1)%8]).astype(np.int8) for i in range(8))
            k=A&(B>=2)&(B<=6)&(T==1)&((~(p2&p4&p6)&~(p4&p6&p8)) if step==0 else (~(p2&p4&p8)&~(p2&p6&p8)))
            if k.any(): A[k]=False; changed=True
        if not changed: return A
N8=[(0,1),(1,0),(0,-1),(-1,0),(1,1),(1,-1),(-1,1),(-1,-1)]
def lines(a):
    S={(y,x) for y,x in zip(*np.where(a))}
    def nb(p): # a diagonal step only counts where no straight one leads the same way
        y,x=p; o=[(y+d,x+e) for d,e in N8[:4] if (y+d,x+e) in S]
        return o+[(y+d,x+e) for d,e in N8[4:] if (y+d,x+e) in S and (y+d,x) not in S and (y,x+e) not in S]
    G={p:nb(p) for p in S}; used=set(); L=[]
    def walk(p,q):
        l=[p,q]; used.add((p,q)); used.add((q,p))
        while len(G[q])==2 and q!=l[0]:
            r=G[q][0] if G[q][0]!=l[-2] else G[q][1]
            if (q,r) in used: break
            used.add((q,r)); used.add((r,q)); l.append(r); q=r
        return l
    for p in S:
        if len(G[p])!=2:
            for q in G[p]:
                if (p,q) not in used: L.append(walk(p,q))
    for p in S:
        for q in G[p]:
            if (p,q) not in used: L.append(walk(p,q))
    lone=[[p,p] for p in S if not G[p]]
    ends=lambda l:(len(G[l[0]])==1)+(len(G[l[-1]])==1)
    return [l for l in L if len(l)>=6 or (ends(l)==0 and len(l)>=3) or ends(l)==2]+lone
def simple(l,eps=.9):
    if len(l)<3: return l
    (y0,x0),(y1,x1)=l[0],l[-1]; d=math.hypot(y1-y0,x1-x0); best,at=0,0
    for i,(y,x) in enumerate(l[1:-1],1):
        e=abs((x1-x0)*(y-y0)-(y1-y0)*(x-x0))/d if d>1e-6 else math.hypot(y-y0,x-x0)
        if e>best: best,at=e,i
    return [l[0],l[-1]] if best<=eps else simple(l[:at+1],eps)[:-1]+simple(l[at:],eps)
none=draw('\U000FFFF0'); res=json.load(open(out,encoding='utf8')) if os.path.exists(out) else {}; C=[e[0] for e in E if e[0] not in res]
for s in range(0,len(C),256):
    part=C[s:s+256]; A=np.stack([draw(c) for c in part]); T=thin(A)
    for c,a,t in zip(part,A,T):
        if a.sum()<20 or (a==none).all(): continue
        L=[simple(l) for l in lines(t)]
        if not L: continue
        ys=[p[0] for l in L for p in l]; xs=[p[1] for l in L for p in l]; y0,x0=min(ys),min(xs); k=90/max(90,max(ys)-y0,max(xs)-x0)
        res[c]=' '.join(''.join(chr(35+int(round(min(90,(v-o)*k)))) for p in l for v,o in ((p[1],x0),(p[0],y0))) for l in L)
json.dump(res,open(out,'w',encoding='utf8'),ensure_ascii=False); print(out,len(res),'of',len(E))
