# Fits what each measure counts for on the tuning drawings (node measure.cjs tune), writes that into src/recogniser.js, and scores
# it on the tests (node measure.cjs tests). python weights.py
import re, os, json, torch, numpy as np
NAMES='net rare cnt gap cost A1 B1 A2 B2 rms2A worstB worstA move turn size'.split()
def read(what):
    T=json.load(open(what+'.json',encoding='utf8')); o=[]
    for e in json.load(open(f'measures-{what}.json')): o.append((e['mode'],T[e['k']]['set'],T[e['k']].get('name'),e['at'],np.array([r[1:] for r in e['f']],np.float32)))
    return o
tune,tests=read('tune'),read('tests')
def fit(mode,cols):
    R=[r for r in tune if r[0]==mode and r[3]>=0 and r[1]!='Mira']; X=torch.tensor(np.stack([r[4][:,cols] for r in R])); y=torch.tensor([r[3] for r in R]); sd=X.reshape(-1,len(cols)).std(0).clamp(min=1e-3); u=torch.zeros(len(cols),requires_grad=True); opt=torch.optim.LBFGS([u],max_iter=300,line_search_fn='strong_wolfe')
    def loss(): opt.zero_grad(); w=torch.nn.functional.softplus(u*3)/3/sd; l=torch.nn.functional.cross_entropy(-(X*w).sum(-1),y)+1e-3*(w*sd).pow(2).sum(); l.backward(); return l
    opt.step(loss); w=(torch.nn.functional.softplus(u*3)/3/sd).detach().numpy(); loss(); return w
def score(mode,cols,w): # right kanji first / in the first 8, in percent
    g={}
    for m,s,n,at,f in tests:
        if m!=mode: continue
        c=f[:,cols]@w; r=int((c<c[at]).sum())+1 if at>=0 else 999
        for q in ([s] if s!='Mira' else ['Mira '+n])+(['ALL FONTS'] if s.startswith('font') else ['ALL HANDWRITTEN'] if s.startswith('hand') else []): g.setdefault(q,[]).append(r)
    return {q:(str(v[0]) if q.startswith('Mira') else f'{100*np.mean(np.array(v)==1):.1f}/{100*np.mean(np.array(v)<=8):.1f}') for q,v in g.items()}

short=lambda v:('%g'%round(float(v),2)).replace('0.','.',1) if 0<round(float(v),2)<1 else '%g'%round(float(v),2)
text=lambda cols,w,n:'{ '+', '.join(f'{NAMES[c]}: {short(dict(zip(cols,w)).get(c,0))}' for c in range(n))+' }'
p=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','src','recogniser.js'); code=open(p,encoding='utf8',newline='').read()
for mode in ('strokes','shape'):
    A={'network':score(mode,[0],np.ones(1,np.float32))}
    for const,n in (('QUICK',5),('W',len(NAMES))):
        cols=[c for c in range(n) if mode!='shape' or NAMES[c]!='cost']; w=fit(mode,cols); A[const]=score(mode,cols,w); a=code.index(f'const {const} = '); b=code.index(f'    {mode}: ',a); code=code[:b]+f'    {mode}: {text(cols,w,n)},'+code[min(x for x in (code.find('\r',b),code.find('\n',b)) if x>0):]
    for s in sorted(A['network']): print(f'{mode:8}{s:32}',f"network {A['network'][s]:12} quick {A['QUICK'][s]:12} final {A['W'][s]}")
open(p,'w',encoding='utf8',newline='').write(code)
for what,S in (('tune',tune),('tests',tests)): print(what,'right kanji among the network\'s picks: %.1f%%'%(100*np.mean([r[3]>=0 for r in S])))
