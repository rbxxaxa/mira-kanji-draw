# The network as the app reads it, with every weight as a whole number from -127 to 127. python export.py <name> <network.bin>
import sys, json; from common import *
c=torch.load(f'{sys.argv[1]}.pt',weights_only=True,map_location='cpu'); s=c['state']; B=16; L=[]; data=b''; kanji=s['out.weight'].shape[0]
def add(w,bias,info): # w: (outputs, inputs in the order the app reads them)
    global data
    o=-w.shape[0]%B; w=np.pad(w,((0,o),(0,0))); bias=np.pad(bias,(0,o)); z=np.maximum(np.abs(w).max(1),1e-8)/127; q=np.round(w/z[:,None]).astype(np.int8); q=q.reshape(len(q)//B,B,-1).transpose(0,2,1)
    data+=z.astype('<f4').tobytes()+bias.astype('<f4').tobytes()+q.tobytes(); data+=b'\0'*(-len(data)%4); L.append({'in':info.pop('inputs'),'out':len(w),**info})
n=len({k.split('.')[1] for k in s if k.startswith('body')}); size=c.get('size',24)
for i in range(n):
    w=s[f'body.{i}.c.weight'].numpy(); g,b,m,v=[s[f'body.{i}.b.{k}'].numpy() for k in ('weight','bias','running_mean','running_var')]; d=np.sqrt(v+1e-5); w=w*(g/d)[:,None,None,None]; b=b-m*g/d
    stride=2 if w.shape[0]!=w.shape[1] and i>0 else 1; add(w.transpose(0,2,3,1).reshape(len(w),-1),b,{'inputs':w.shape[1],'side':3,'stride':stride,**({'skip':1} if w.shape[0]==w.shape[1] and stride==1 else {})})
w=s['emb.weight'].numpy(); ch=w.shape[1]//4; w=w.reshape(-1,ch,4).transpose(0,2,1).reshape(len(w),-1); g,b,m,v=[s[f'bn.{k}'].numpy() for k in ('weight','bias','running_mean','running_var')]; d=np.sqrt(v+1e-5); add(w*(g/d)[:,None],b-m*g/d,{'inputs':w.shape[1]})
add(s['out.weight'].numpy(),s['out.bias'].numpy(),{'inputs':len(w),'kanji':kanji})
h=json.dumps({'size':size,'layers':L},separators=(',',':')).encode(); open(sys.argv[2],'wb').write(len(h).to_bytes(4,'little')+h+b'\0'*(-(4+len(h))%4)+data); print(sys.argv[2],4+len(h)+len(data),'bytes',L)
