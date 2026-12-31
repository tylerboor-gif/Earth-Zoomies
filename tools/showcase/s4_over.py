# How far each roof hangs over its walls, from the laser points that hit walls. Which low roofs are porches.
from facade import *; from s2_roofs import cKDTree
def over(r,X,GE=.35,GR=.08):
    h=Home(r,0.0); uv=(X[:,:2]-h.c)@h.M; ob=[]; per={0:[],1:[]}
    n=len(h.blocks); res=np.full((n,4),np.nan); kind=np.zeros((n,4),int)
    for bi,b in enumerate(h.blocks):
        for k,(ax,sg) in enumerate(SIDE): kind[bi,k]=0 if (abs(b.P[:,ax]).max()>.05 and any((p[ax]*sg<-.05) for p in b.P)) else 1
    for w in walls(h.blocks,h.base,0.):
        if w['poly'].area<2.5: continue
        t0,z0,t1,z1=w['poly'].bounds; ax=w['axis']; d=(w['line']-uv[:,ax])*w['sign']
        m=(uv[:,1-ax]>t0+.5)&(uv[:,1-ax]<t1-.5)&(X[:,2]>h.base+.6)&(X[:,2]<z1-.8)&(d>-.35)&(d<.95)&shapely.contains_xy(w['poly'].buffer(-.45),uv[:,1-ax],X[:,2])
        ob.append((w['block'],w['k'],d[m]))
    acc={}
    for b,k,d in ob: acc.setdefault((b,k),[]).append(d)
    for (b,k),l in acc.items():
        d=np.concatenate(l)
        if len(d)>=8:   # the densest 20 cm
            s=np.sort(d); c=[((s>=a-.1)&(s<=a+.1)).sum() for a in s]; a=s[int(np.argmax(c))]; q=d[abs(d-a)<.13]
            if len(q)>=.4*len(d): res[b,k]=np.median(q); per[kind[b,k]].append(res[b,k])
    glob=[np.median(per[0]) if len(per[0]) else GE,np.median(per[1]) if len(per[1]) else GR]
    res=np.where(np.isnan(res),np.take(glob,kind),res); return np.clip(res,.02,.75),kind,glob
if __name__=='__main__':
    L=np.load(O+'lidar.npy'); t=cKDTree(L[:,:2]); R=pickle.load(open(O+'blocks.pkl','rb')); np_=0
    for i,r in R.items():
        if not isinstance(r,dict): continue
        rad=max(np.hypot(*(np.abs(b['r'].reshape(2,2)).max(0))) for b in r['blocks'])+2
        ov,kind,g=over(r,L[t.query_ball_point(r['c'],rad)])
        for b,o,k in zip(r['blocks'],ov,kind):
            size=b['r'][2:]-b['r'][:2]; b['ov']=np.minimum(o,size.min()*.2); b['rake']=k; top=max(Block(b['r'],b['P'],0).H(np.array([[b['r'][0]+.05,b['r'][1]+.05],[b['r'][2]-.05,b['r'][3]-.05],(b['r'][:2]+b['r'][2:])/2])))-r['base']
            lo=min(Block(b['r'],b['P'],0).H(np.array([[b['r'][0]+.05,b['r'][1]+.05],[b['r'][2]-.05,b['r'][3]-.05]])))-r['base']
            b['kind']='porch' if (lo<3.3 and top<4.6 and size.min()<4.2 and np.prod(size)<34 and len(r['blocks'])>1) else 'house'; np_+=b['kind']=='porch'
            if b['kind']=='porch': b['ov']=np.minimum(b['ov'],.25)
    pickle.dump(R,open(O+'blocks2.pkl','wb')); print('porches',np_)
