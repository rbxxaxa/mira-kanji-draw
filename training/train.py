# Trains the network on endless distorted drawings, made on the graphics card from forms.npz -> <name>.pt
# python train.py <name> <million drawings> <channels of the five sizes> <numbers before the last layer> <how rough the drawings are>
#   <picture size> <layers per size> [<name of a network to start from>]
# The app's: python train.py n1 60 32,64,128,192,256 192 1.3 32 2,2,2,1, before kana, then the same with n2 and n1 at the end.
import sys, time, json, os; from common import *; from entries import E
if os.name=='nt': import ctypes; ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(),0x4000) # below normal, so the computer stays usable
many=lambda t:tuple(map(int,t.split(','))); name,total,w,emb,HARD,SZ,DEP=sys.argv[1],float(sys.argv[2])*1e6,many(sys.argv[3]),int(sys.argv[4]),float(sys.argv[5]),int(sys.argv[6]),many(sys.argv[7])
C=len(E); dev='cuda'; START=sys.argv[8] if len(sys.argv)>8 else None
D=np.load('forms.npz'); T=lambda k:torch.from_numpy(D[k]).to(dev); P=T('P')/45-1; I=T('I').long(); GR=T('G').long(); Y=T('Y'); Q=T('Q')/45-1; K=T('K')
rank=torch.tensor([e[4] for e in E],device=dev); cw=torch.where(rank<=2600,2.,1.); fw=torch.tensor([2.,1.,.3],device=dev)[K]; pw=cw[Y]*fw
gs=lambda *s:torch.randn(*s,device=dev)
# Where each end of each piece is along its own stroke (0 to 1), and the two ends of every stroke
def along(I):
    n=torch.zeros(len(I),64,device=dev).scatter_add_(1,I,torch.ones_like(I,dtype=torch.float)); first=n.cumsum(1)-n; pos=torch.arange(I.shape[1],device=dev)[None]-first.gather(1,I); m=n.gather(1,I); return pos/m,(pos+1)/m,first.long().clamp(max=I.shape[1]-1),(first+n-1).long().clamp(0,I.shape[1]-1)
TA,TB,F0,F1=along(I)
def field(x,amp,n): # a smooth random push: an n x n grid of pushes, blended in between
    B=x.shape[0]; g=gs(B,n*n,2)*amp[:,None,None]; u=((x+1.1)/2.2*(n-1)).clamp(0,n-1.001); i=u.long(); e=u-i; e=e*e*(3-2*e); at=lambda a,b:g.gather(1,((i[...,1]+b)*n+i[...,0]+a)[...,None].expand(-1,-1,2))
    return (at(0,0)*(1-e[...,:1])+at(1,0)*e[...,:1])*(1-e[...,1:])+(at(0,1)*(1-e[...,:1])+at(1,1)*e[...,:1])*e[...,1:]
def stretch(x,amp,n=6): # some stretches of the width (and of the height) get wider, others narrower
    B=x.shape[0]; s=torch.exp(gs(B,n,2)*amp[:,None,None]); c=torch.cat([torch.zeros(B,1,2,device=dev),s.cumsum(1)],1); c=c/c[:,-1:]*2-1; u=((x+1)/2*n).clamp(0,n-1e-3); i=u.long(); a=c.gather(1,i); b=c.gather(1,i+1); return a+(u-i)*(b-a)
def drawings(k): # k: which forms. Returns the ends of the pieces and which ones are there
    B=len(k); p=P[k]; a,b=p[...,:2],p[...,2:]; s=I[k]; hand=(K[k]<2).float(); gr=GR[k]; h=torch.rand(B,device=dev)**.8*HARD; N=a.shape[1]
    x=torch.cat([a,b],1); ss=torch.cat([s,s],1); one=torch.ones(B,2*N,1,device=dev)
    # the parts of the kanji move, turn and change size on their own
    u=torch.cat([gr,gr],1); on=h*hand*(torch.rand(B,device=dev)<.65); cnt=torch.zeros(B,16,1,device=dev).scatter_add_(1,u[...,None],one).clamp(min=1); c=torch.zeros(B,16,2,device=dev).scatter_add_(1,u[...,None].expand(-1,-1,2),x)/cnt
    G2=lambda v:v.gather(1,u[...,None].expand(-1,-1,2)); pm=gs(B,16,2)*(.16*on)[:,None,None]; pz=torch.exp(gs(B,16,1)*(.2*on)[:,None,None]+gs(B,16,2)*(.12*on)[:,None,None]); pr=gs(B,16)*(.05*on)[:,None]; d=x-G2(c); co,si=torch.cos(pr).gather(1,u),torch.sin(pr).gather(1,u); d=torch.stack([co*d[...,0]-si*d[...,1],si*d[...,0]+co*d[...,1]],-1)*G2(pz); x=G2(c)+G2(pm)+d; a,b=x[:,:N],x[:,N:]
    # some strokes come out straighter than they should, others rounder
    e0=a.gather(1,F0[k][...,None].expand(-1,-1,2)).gather(1,s[...,None].expand(-1,-1,2)); e1=b.gather(1,F1[k][...,None].expand(-1,-1,2)).gather(1,s[...,None].expand(-1,-1,2)); bow=(torch.rand(B,64,device=dev)<.45).float()*(torch.rand(B,64,device=dev)*1.5-.5).clamp(max=1)*(h+.2)[:,None].clamp(max=1); bow=bow.gather(1,s)[...,None]
    x=torch.cat([a+bow*(e0+(e1-e0)*TA[k][...,None]-a),b+bow*(e0+(e1-e0)*TB[k][...,None]-b)],1)
    n=torch.zeros(B,64,1,device=dev).scatter_add_(1,ss[...,None],one).clamp(min=1); c=torch.zeros(B,64,2,device=dev).scatter_add_(1,ss[...,None].expand(-1,-1,2),x)/n
    own=.25+.75*hand; mv=gs(B,64,2)*(.10*h*own)[:,None,None]; ro=gs(B,64)*(.22*h*own)[:,None]; sc=torch.exp(gs(B,64)*(.24*h*own)[:,None]); g=lambda v:v.gather(1,ss); gg=lambda v:v.gather(1,ss[...,None].expand(-1,-1,2))
    d=x-gg(c); co,si=torch.cos(g(ro))*g(sc),torch.sin(g(ro))*g(sc); x=gg(c)+gg(mv)+torch.stack([co*d[...,0]-si*d[...,1],si*d[...,0]+co*d[...,1]],-1)
    keep=(torch.rand(B,64,device=dev)>(.03*h*hand*(s.amax(1)>4))[:,None]).float().gather(1,s)
    # handwriting joins some strokes without lifting the pen: use up to 40 spare pieces for that
    q=Q[k]; there=(q[...,0]>=-1)&(q.abs().amax(-1)<=1)&(hand>0)[:,None]&((q[...,:2]-q[...,2:]).norm(dim=-1)<.9)&(q.abs().sum(-1)<3.999); j=(torch.rand(B,40,device=dev)<(.5*torch.rand(B,device=dev)**2)[:,None])&there
    X0,X1=x[:,:N],x[:,N:]; qa=X1.gather(1,F1[k][:,:40,None].expand(-1,-1,2)); qb=X0.gather(1,F0[k][:,1:41,None].expand(-1,-1,2)); tt=torch.linspace(0,1,5,device=dev)
    ja=torch.cat([qa+(qb-qa)*tt[i] for i in range(4)],1); jb=torch.cat([qa+(qb-qa)*tt[i+1] for i in range(4)],1); jw=j.float().repeat(1,4)
    a=torch.cat([x[:,:N],ja],1); b=torch.cat([x[:,N:],jb],1); wt=torch.cat([keep,jw],1); M=a.shape[1]; x=torch.cat([a,b],1)
    x=stretch(x,.5*h); x=x+field(x,.17*h,4)+field(x,.05*h,9)+field(x,.035*torch.rand(B,device=dev)**2*(h+.3),26) # the last one is a shaky hand
    side=(torch.rand(B,1,device=dev)<.5).float(); e=1/(1+torch.exp(-(x[...,0]*(1-side)+x[...,1]*side-gs(B,1)*.3)*14)); h1=h*(1-.7*hand); z=torch.exp(gs(B,1,2)*.18*h1[:,None,None]); x=x*(1+(z-1)*e[...,None])+(gs(B,1,2)*.16*h1[:,None,None])*e[...,None] # one side moved and resized
    asp=torch.exp(gs(B)*.22*h); r=gs(B)*.09*h; sh=gs(B)*.10*h; X,Yy=x[...,0]*asp[:,None],x[...,1]; x=torch.stack([X*torch.cos(r)[:,None]-Yy*torch.sin(r+sh)[:,None],X*torch.sin(r)[:,None]+Yy*torch.cos(r)[:,None]],-1)
    return x[:,:M],x[:,M:],wt
tests={n[5:-2]:(T(n)/45-1,T(n[:-1]+'Y')) for n in D.files if n.startswith('test-') and n.endswith('_P')}
net=Net(C,w,emb,DEP,SZ).to(dev).to(memory_format=torch.channels_last)
if START: # what an earlier network learned. Anything new to it starts from nothing
    with torch.no_grad():
        for k,v in torch.load(START+'.pt',weights_only=True,map_location=dev)['state'].items(): p=net.state_dict()[k]; p[:len(v)].copy_(v) if v.ndim else p.copy_(v)
ema=Net(C,w,emb,DEP,SZ).to(dev); ema.load_state_dict(net.state_dict()); n=sum(p.numel() for p in net.parameters()); print(name,w,emb,f'{n/1e6:.2f}M weights',flush=True)
BS=2048; steps=int(total/BS); dec=[p for p in net.parameters() if p.ndim>1]; nod=[p for p in net.parameters() if p.ndim<=1]; opt=torch.optim.AdamW([{'params':dec,'weight_decay':.02},{'params':nod,'weight_decay':0}],lr=3e-3); sch=torch.optim.lr_scheduler.OneCycleLR(opt,2e-3 if START else 4e-3,total_steps=steps,pct_start=.08,anneal_strategy='cos',final_div_factor=200)
def fonts(): # right kanji first / in the first 8, for lightly distorted shapes from fonts it never saw
    ema.eval(); o=[]; st=torch.random.get_rng_state(); cs=torch.cuda.get_rng_state(); torch.manual_seed(5)
    with torch.no_grad():
        for t,(p,y) in tests.items():
            hit=np.zeros(2); m=0
            for i in range(0,len(y),2048):
                x=p[i:i+2048]; hh=torch.full((len(x),),.5,device=dev); z=torch.cat([x[...,:2],x[...,2:]],1); z=stretch(z,.4*hh); z=z+field(z,.15*hh,4); N=x.shape[1]; l=ema(picture(z[:,:N],z[:,N:],torch.ones(len(x),N,device=dev),SZ)).topk(8).indices==y[i:i+2048,None]; hit+=[l[:,0].sum().item(),l.any(1).sum().item()]; m+=len(x)
            o.append(f'{t} {100*hit[0]/m:.1f}/{100*hit[1]/m:.1f}')
    torch.random.set_rng_state(st); torch.cuda.set_rng_state(cs); return ' '.join(o)
t0=time.time()
for s in range(steps):
    k=torch.multinomial(pw,BS,replacement=True); y=Y[k]
    with torch.no_grad(): x=picture(*drawings(k),SZ).to(memory_format=torch.channels_last)
    net.train()
    with torch.autocast('cuda',dtype=torch.bfloat16): loss=F.cross_entropy(net(x).float(),y,label_smoothing=.02)
    opt.zero_grad(set_to_none=True); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(),5.); opt.step(); sch.step()
    with torch.no_grad():
        m=min(.999,(s+1)/(s+10))
        for a,b in zip(ema.parameters(),net.parameters()): a.lerp_(b,1-m)
        for a,b in zip(ema.buffers(),net.buffers()): a.copy_(b) if a.dtype==torch.long else a.lerp_(b,1-m)
    if s in (100,500) or (s+1)%max(1,steps//16)==0: print(f'{s+1}/{steps} loss {loss.item():.3f} {time.time()-t0:.0f}s {(s+1)*BS/(time.time()-t0)/1000:.1f}k/s | {fonts()}',flush=True); torch.save({'w':w,'emb':emb,'depth':DEP,'size':SZ,'state':ema.state_dict()},f'{name}.pt')
