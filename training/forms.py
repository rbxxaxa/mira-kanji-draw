# Every form of every kanji as evenly spaced pieces of line -> forms.npz: the app's own strokes (0), those strokes in the shape
# of each font (1) and the font's plain lines (2). Files that start with test- are kept apart. python forms.py
import json, numpy as np, glob, os
E=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','docs','kanji.json'),encoding='utf8')); N=256; J=40
C={e[0]:i for i,e in enumerate(E)}
def decode(enc): return [np.array([[ord(q[i])-35,ord(q[i+1])-35] for i in range(0,len(q),2)],np.float32) for q in enc.split(' ')]
def cut(S,n):
    L=[float(np.hypot(*(np.diff(s,axis=0).T)).sum())+.5 for s in S]; tot=sum(L); k=[max(1,round(n*l/tot)) for l in L]
    while sum(k)>n: k[int(np.argmax(k))]-=1
    while sum(k)<n: k[int(np.argmax([l/c for l,c in zip(L,k)]))]+=1
    P,I=[],[]
    for j,(s,m) in enumerate(zip(S,k)):
        if len(s)<2: s=np.concatenate([s,s+.5])
        d=np.concatenate([[0],np.cumsum(np.hypot(*(np.diff(s,axis=0).T)))]); t=np.linspace(0,d[-1],m+1); p=np.stack([np.interp(t,d,s[:,0]),np.interp(t,d,s[:,1])],1)
        P.append(np.concatenate([p[:-1],p[1:]],1)); I+=[min(j,63)]*m
    return np.concatenate(P),np.array(I,np.uint8)
parts=json.load(open('parts.json',encoding='utf8'))
def build(src,real): # real: strokes as a person writes them, with the parts they belong to
    P,I,G,Y,Q=[],[],[],[],[]
    for c,enc in src:
        S=decode(enc); p,i=cut(S,N); P.append(p); I.append(i); Y.append(C[c]); g=parts.get(c) if real else None; g=g if g and len(g)==len(S) else [0]*len(S); G.append(np.array([min(v,15) for v in g],np.uint8)[np.minimum(i,len(S)-1)])
        q=np.full((J,4),-1,np.float32)
        if real:
            for j in range(min(J,len(S)-1)): q[j]=[*S[j][-1],*S[j+1][0]]
        Q.append(q)
    return [np.stack(P).astype(np.float32),np.stack(I),np.stack(G),np.array(Y,np.int64),np.stack(Q)]
if __name__=='__main__':
    L=[]; K=[]; T={}
    L.append(build([(e[0],e[1]) for e in E],True)); K.append(np.zeros(len(L[-1][3]),np.int64))
    for d,kind in (('strokes',1),('lines',2)):
        for f in sorted(glob.glob(d+'/*.json')):
            part=build(list(json.load(open(f,encoding='utf8')).items()),kind==1); n=os.path.basename(f)[:-5]
            if n.startswith('test-'):
                if kind==2: T[n+'_P'],T[n+'_Y']=part[0],part[3]
                continue
            L.append(part); K.append(np.full(len(L[-1][3]),kind)); print(f,len(K[-1]),flush=True)
    np.savez('forms.npz',P=np.concatenate([l[0] for l in L]),I=np.concatenate([l[1] for l in L]),G=np.concatenate([l[2] for l in L]),Y=np.concatenate([l[3] for l in L]),Q=np.concatenate([l[4] for l in L]),K=np.concatenate(K),**T)
