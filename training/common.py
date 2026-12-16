import math, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
O,R=4,2.2
def norm(a,b,w): # a, b: ends of each piece (B,N,2), w: 1 for pieces that are there. Centre, and scale by the spread, as in Shape mode
    d=b-a; l=(d.pow(2).sum(-1).sqrt()+1e-4)*w; L=l.sum(1,keepdim=True); m=(a+b)/2; c=(l[...,None]*m).sum(1)/L
    v=(l[...,None]*((m-c[:,None])**2+d*d/12)).sum(1)/L; s=v.sqrt()+1e-3; big=s.max(1).values; r=s.min(1).values/big
    u=((r-.2)/.3).clamp(0,1); r2=r+u*u*(3-2*u)*(torch.sqrt(torch.sin(math.pi/2*r))-r)
    k=torch.where(s>=big[:,None]-1e-9,torch.ones_like(s),r2[:,None].expand_as(s))/s; return (a-c[:,None])*k[:,None],(b-c[:,None])*k[:,None]
def picture(a,b,w,S=24,sub=2): # (B,O,S,S): how much line runs through each cell, in 4 directions
    a,b=norm(a,b,w); B,N,_=a.shape; G=S/(2*R); d=b-a; l=d.pow(2).sum(-1).sqrt()*w; t=(torch.atan2(d[...,1],d[...,0])/math.pi*O)%O; t0=t.floor().long()%O; ft=t-t.floor(); t1=(t0+1)%O
    f=torch.zeros(B,O*S*S,device=a.device)
    for q in range(sub):
        p=((a+(q+.5)/sub*d+R)*G-.5).clamp(0,S-1.001); i=p.long(); e=p-i; v=l*G/sub
        for dx in (0,1):
            for dy in (0,1):
                g=v*(e[...,0] if dx else 1-e[...,0])*(e[...,1] if dy else 1-e[...,1]); c=(i[...,1]+dy)*S+i[...,0]+dx
                f.scatter_add_(1,t0*S*S+c,g*(1-ft)); f.scatter_add_(1,t1*S*S+c,g*ft)
    return (1-torch.exp(-1.2*f)).view(B,O,S,S)
class Block(nn.Module):
    def __init__(s,i,o,stride=1):
        super().__init__(); s.c=nn.Conv2d(i,o,3,stride,1,bias=False); s.b=nn.BatchNorm2d(o); s.skip=i==o and stride==1
    def forward(s,x): y=s.b(s.c(x)); return F.relu(x+y if s.skip else y)
class Net(nn.Module):
    def __init__(s,classes,w=(32,64,96,160,192),emb=160,depth=(1,2,2,1),size=24):
        super().__init__(); s.size=size; L=[Block(O,w[0])]
        for k in range(4): L+=[Block(w[k],w[k+1],2)]+[Block(w[k+1],w[k+1]) for _ in range(depth[k]-1)]
        s.body=nn.Sequential(*L); s.emb=nn.Linear(w[4]*4,emb,bias=False); s.bn=nn.BatchNorm1d(emb); s.out=nn.Linear(emb,classes); s.drop=nn.Dropout(.1)
    def forward(s,x): return s.out(s.drop(F.relu(s.bn(s.emb(s.body(x).flatten(1))))))
