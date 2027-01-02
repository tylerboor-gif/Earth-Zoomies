# One piece into the plugin's files. usage: PIECE=i_j assemble.py <Content/Place> [homes,ground]; what is not named is taken from the last run
import os; os.environ['OPENBLAS_NUM_THREADS']=os.environ['OMP_NUM_THREADS']='1'
from facade import *; import rules, hints, pack, edges, rasterio.features, sys, time, multiprocessing as mp, geopandas as gpd
OUT=f"{sys.argv[1] if len(sys.argv)>1 else '/tmp/place'}/p_{PIECE}"; DO=(sys.argv[2] if len(sys.argv)>2 else 'homes,ground').split(','); ALT=305.; KITFAR=90000.; ROOF=pickle.load(open(O+'roofcolor.pkl','rb')) if os.path.exists(O+'roofcolor.pkl') else {}; CHIM=pickle.load(open(O+'chimneys.pkl','rb')) if os.path.exists(O+'chimneys.pkl') else {}; SEEN=pickle.load(open(O+'wallcolor.pkl','rb')) if os.environ.get('SEEN') else {}; SPOT,HEAD=((-67.0,54.8),60.) if PIECE=='0_0' else ((0.,0.),0.)   # open lawn beside the pond, no tree within 15 m; nobody is sent to the other pieces
sg=gpd.read_parquet(O+'streets.parquet'); LN=[q for g in sg.geometry[sg['class'].isin(['residential','tertiary','unclassified','service','secondary'])] for q in (g.geoms if hasattr(g,'geoms') else [g])]; TR=shapely.STRtree(LN)
def tones(kind):
    """Blades take the colour of the ground below them, worked out as the ground's material does (SOIL in ZoomiesShowcase_setup.py), or they stand on it like a stain. 128 leaves a blade as it is. Blue first, as Unreal keeps colours."""
    import cv2; half=lambda a:cv2.resize(a,(int(CUT*4),int(CUT*4)),interpolation=cv2.INTER_AREA)[...,::-1].astype(np.float32); K=half(cv2.imread(OUT+'/T_ground_kind.png'))/255; W=np.clip(cv2.GaussianBlur(half(cv2.imread(OUT+'/T_ground_tint.jpg')),(0,0),1.)/128,.45,1.7)
    li=W@np.array([.3,.59,.11],np.float32); lush=np.clip((W[...,1]/np.maximum(W[...,0],.05)-.96)*5,0,1); mix=lambda a,b,t:np.array(a,np.float32)+(np.array(b,np.float32)-np.array(a,np.float32))*t[...,None]; G=mix((.086,.118,.040),(.040,.079,.023),np.clip(.5+.6*lush,0,1))*(1+.45*(li-1))[...,None]
    K=np.clip((K-.38)/.24,0,1); crop=np.minimum(K[...,0],K[...,1]); long=K[...,1]-crop; G=G+(np.array([.090,.104,.036],np.float32)*(1+.4*(li-1))[...,None]-G)*long[...,None]; G=G+(mix((.026,.056,.012),(.070,.122,.028),np.clip(.5+(li-1)*1.25,0,1))-G)*crop[...,None]
    m=(len(kind)-len(G))//2; G=np.pad(G,((m,m),(m,m),(0,0)),mode='edge'); G[kind==3]=(.050,.078,.024); blade=np.where((kind>1)[...,None],np.array([.131,.158,.056],np.float32),np.array([.088,.138,.043],np.float32)); T=np.clip(G*1.4/blade*128,40,250)[...,::-1].astype(np.uint8)//8*8+4; T[kind==0]=128; return np.dstack([T,np.full(kind.shape,255,np.uint8)])      # in steps of 8, a third of the size when packed
def laid(z):
    """the lawn's height as its triangles lie: beside a slab, where the ground dips, they span the dip, and blades that stood on the true ground were buried up to their tips"""
    G=pickle.load(open(O+'ground_tiles.pkl','rb')); z=z.copy(); r=.25; N=len(z); S=np.zeros(N*N); W=np.zeros(N*N); rng=np.random.default_rng(1)
    for i in range(16):
        K=[];V=[]
        for (a,_),g in G.items():
            if a!=i or 'soil' not in g: continue
            P=g['soil']['p'].astype(np.float64)[g['soil']['t']]; A,B,C=P[:,0],P[:,1]-P[:,0],P[:,2]-P[:,0]; n=np.cross(B,C); k=abs(n[:,2])>.2*np.linalg.norm(n,axis=1); A,B,C,n=A[k],B[k],C[k],n[k]; c=np.ceil(abs(n[:,2])*.5*48).astype(int)+1; h=np.repeat(np.arange(len(c)),c); u,v=rng.random((2,len(h))); f=u+v>1; u[f],v[f]=1-u[f],1-v[f]; q=A[h]+u[:,None]*B[h]+v[:,None]*C[h]
            x=np.floor((q[:,0]+EXT)/r).astype(int); y=np.floor((EXT-q[:,1])/r).astype(int); k=(x>=0)&(y>=0)&(x<N)&(y<N); h,q,x,y=h[k],q[k],x[k],y[k]; K.append(y*N+x); V.append(q[:,2]-n[h,0]/n[h,2]*((x+.5)*r-EXT-q[:,0])-n[h,1]/n[h,2]*(EXT-(y+.5)*r-q[:,1]))
        K=np.concatenate(K); S+=np.bincount(K,np.concatenate(V),N*N); W+=np.bincount(K,minlength=N*N)
    k=(W>0).reshape(N,N); m=(S/np.maximum(W,1)).reshape(N,N); d=(m-z)[k]; print('the lawn lies above the ground by, cm',[round(float(v)*100,1) for v in np.percentile(d,[1,10,50,90,97,99])]); z[k]=m[k]; return z
def lawn():
    # where grass grows: half a metre, and along slabs and walls a quarter of one, so that the blades follow an edge instead of stopping short of it in steps
    F=dict(np.load(O+'fields.npz')); cl=np.load(O+'class.npy'); soil=np.load(O+'soil.npy') if os.path.exists(O+'soil.npy') else F['soil']; soil=laid(soil); n=N25//2; _,lab,st,_=cv2.connectedComponentsWithStats(F['conc'].astype(np.uint8)); small=(st[:,4]/16<8)[lab]&(cv2.dilate((F['hm']!=0).astype(np.uint8),np.ones((11,11)))==0); ok=~(F['road']|(F['conc']&~small)|F['water'])&(F['hm']==0)&(F['dR']>.35)&((F['dC']>.08)|small); red=lambda a:a.reshape(n,2,n,2).transpose(0,2,1,3).reshape(n,n,4); some=red(ok).any(-1); k=red(cl); kind=np.where(some,np.where(np.isin(k,[5]).mean(-1)>.5,2,np.where(np.isin(k,[0,1,2,7]).mean(-1)>.5,1,0)),0).astype(np.uint8)
    g=red(ok); z=np.where(some,(red(soil)*g).sum(-1)/np.maximum(g.sum(-1),1),red(soil).mean(-1)); z=np.clip((z-ALT)*100,-32000,32000).astype(np.float32); tint=np.full((n,n,4),255,np.uint8)
    if os.path.exists(O+'country.npy'): c=np.load(O+'country.npy')[::2,::2][:n,:n]; kind[(c==3)&(kind>0)]=2; kind[(c==2)&(kind>0)]=1; kind[(c==4)&(kind>0)]=2        # crops stand knee-high, a mown field is short
    K=cv2.resize(cv2.imread(OUT+'/T_ground_kind.png'),(int(CUT*4),)*2,interpolation=cv2.INTER_AREA); m=(n-len(K))//2; K=np.pad(K,((m,m),(m,m),(0,0)),mode='edge'); kind[(K[...,0]>127)&(kind!=2)&some]=3        # leaves below trees: here and there a tuft
    kind[some&(kind==0)&(K.max(-1)<110)]=1       # where the ground is drawn as lawn there are blades, whatever the photo took it for
    kind[(K[...,2]>140)&(K[...,1]<100)]=0        # no blade in the bark of a planted bed
    kind[~some&(cv2.dilate((kind==1).astype(np.uint8),np.ones((3,3)))>0)]=1       # the finer look below decides there
    tint=tones(np.where((kind==0)&(cv2.dilate((kind==1).astype(np.uint8),np.ones((3,3)))>0),1,kind))       # beside a slab stand the blades of its edge
    # what one stands on, for the ordinary land that begins at the edge of the built one: the street, as deep as it lies, a metre beyond its kerb too, the slabs, else the lawn
    top=np.where(F['conc'],F['zc'],soil); top=np.where(cv2.dilate(F['road'].astype(np.uint8),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(11,11)))>0,F['zr'],top)
    # the map lies along the grid, not along true north: turn it. 16 m wider, so that the corners of the turned square lie in it
    W_=CUT+16; n=int(W_*4); X=(np.arange(n)+.5)/2-W_; x,y=np.meshgrid(X,-X); iv=np.linalg.inv(pack.TE); u=((iv[0,0]*x+iv[0,1]*y)+EXT)*2-.5; v=(EXT-(iv[1,0]*x+iv[1,1]*y))*2-.5; u=u.astype(np.float32); v=v.astype(np.float32); kind=cv2.remap(kind,u,v,cv2.INTER_NEAREST,borderValue=0); tint=cv2.remap(tint,u,v,cv2.INTER_NEAREST,borderMode=cv2.BORDER_REPLICATE); kind[(abs(iv[0,0]*x+iv[0,1]*y)>=CUT)|(abs(iv[1,0]*x+iv[1,1]*y)>=CUT)]=0; z=np.rint(cv2.remap(z,u,v,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)).astype(np.int16)
    q=np.stack(np.meshgrid((np.arange(2*n)+.5)/4-W_,W_-(np.arange(2*n)+.5)/4)).astype(np.float32); u=((iv[0,0]*q[0]+iv[0,1]*q[1])+EXT)*4-.5; v=(EXT-(iv[1,0]*q[0]+iv[1,1]*q[1]))*4-.5; u=u.astype(np.float32); v=v.astype(np.float32); on=lambda a:cv2.remap(a.astype(np.float32),u,v,cv2.INTER_LINEAR,borderValue=0)
    # the grid's squares stay clear of slabs, kerbs and bark by half their own size; what is left between is the edge's own row (edges.py)
    E=edges.Edge(); inside=rasterio.features.rasterize([(E.G,1)],out_shape=(N25,N25),transform=rasterio.transform.from_origin(-EXT,EXT,.25,.25),dtype=np.uint8); D=np.where(on(inside)>.5,-.7,.7).astype(np.float32); rim=on(cv2.morphologyEx(inside,cv2.MORPH_GRADIENT,np.ones((7,7),np.uint8)))>0; d=E.off(np.stack([iv[0,0]*q[0]+iv[0,1]*q[1],iv[1,0]*q[0]+iv[1,1]*q[1]],-1)[rim]); D[rim]=np.where(np.isnan(d),D[rim],d)
    B=cv2.imread(OUT+'/T_ground_kind.png'); m=int((EXT-CUT)*4); bark=on(np.pad(B[...,2],m,mode='edge'))
    four=lambda a:a.reshape(n,2,n,2).transpose(0,2,1,3).reshape(n,n,4); fine=four((on((F['hm']==0)&~F['water'])>.5)&(D>.18)&(bark<150))@np.array([1,2,4,8]); close=four(D).min(-1)<.33; lawn_=cv2.dilate((kind==1).astype(np.uint8),np.ones((3,3)))>0; kind[(fine==0)|((kind!=1)&((fine<15)|close))]=0; bit=(kind==1)&((fine<15)|close); kind[bit]|=(fine[bit]<<4).astype(np.uint8)     # which quarters of a lawn's half metre have blades; none named: one patch for all of it
    def good(p):
        g=p@pack.TE.T; i=((g[:,0]+W_)*2).astype(int); j=((W_-g[:,1])*2).astype(int); a=((p[:,0]+EXT)*4).astype(int); b=((EXT-p[:,1])*4).astype(int); k=(abs(p)<CUT-.2).all(1); a,b,i,j=[np.clip(v,0,m-1) for v,m in ((a,N25),(b,N25),(i,n),(j,n))]; s=np.clip((p[:,0]+CUT)*4,0,len(B)-1).astype(int); t=np.clip((CUT-p[:,1])*4,0,len(B)-1).astype(int); return k&lawn_[j,i]&(F['hm'][b,a]==0)&~F['water'][b,a]&(B[t,s,0]<127)&(B[t,s,2]<190)
    runs=E.rows(good); print('rows along edges',len(runs),'with',sum(map(len,runs)),'patches'); del q,u,v,D,bark,B; return (kind,z,tint,edges.packed(runs)),top
def front(h):
    p=shapely.Point(h.c); l=LN[TR.nearest(p)]; q=l.interpolate(l.project(p)); d=np.array([q.x,q.y])-h.c; f=h.M.T@d; k=np.argmax(abs(f)); o=np.zeros(2); o[k]=np.sign(f[k]); return o
def house(a):
    i,r=a
    try:
        h=Home(r); sp=rules.guess(h,front(h),i,ROOF[i]['rgb'] if i in ROOF else None,SEEN.get(i),hints.of(h),hints.tie(h,CHIM.get(i,()))); g,bits=rules.build(h,sp,i); bits=[(n,p-np.array([0,0,h.base]),*q) for n,p,*q in bits]; 
        for e in g.values(): e['p']=e['p']-np.array([0,0,h.base],np.float32)
        z=max(float(b.H(np.array([[(b.r[0]+b.r[2])/2,(b.r[1]+b.r[3])/2]])).max()) for b in h.blocks)-h.base; lo=[]
        for b in h.blocks:
            if b.kind=='house': c=np.array([[b.r[0],b.r[1]],[b.r[2],b.r[1]],[b.r[2],b.r[3]],[b.r[0],b.r[3]]]); lo.append(float(b.H(c).min())-h.base)
        eave=max(lo) if lo else z*.7; f=unary_union([b.R for b in h.blocks if b.kind=='house'] or [b.R for b in h.blocks]); f=max(polys(f),key=lambda q:q.area); o=np.array(f.exterior.coords)[:-1]*[100,-100]
        return i,pack.model(f'House_{i}',g,('nanite','solid')),dict(name=f'House_{i}',h=h,eave=eave*100,storey=280. if eave<9 else 300.,outline=o,bits=bits),sum(len(e['t']) for e in g.values())
    except Exception as e:
        import traceback; return i,None,traceback.format_exc()[-400:],0
if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True); t=time.time(); keep=O+'built.homes.pkl'; keepg=O+'built.ground.pkl'; groups=[]
    if 'homes' in DO:
        R=pickle.load(open(O+'blocks2.pkl','rb')); J=[(i,r) for i,r in R.items() if isinstance(r,dict) and inside(*r['c'])]
        if os.environ.get('NEAR'): X,Y,D_=map(float,os.environ['NEAR'].split(',')); J=[(i,r) for i,r in J if np.hypot(r['c'][0]-X,r['c'][1]-Y)<D_]   # a try-out: only the houses around one spot
        with mp.Pool(3) as p: H=sorted(p.imap_unordered(house,J,chunksize=4),key=lambda a:a[0])
        bad=[h for h in H if h[1] is None]; H=[h for h in H if h[1] is not None]; print('houses',len(H),'bad',len(bad),bad[:1],'triangles',sum(h[3] for h in H),max(h[3] for h in H),round(time.time()-t))
        pack.write(OUT+'/Homes.zsm',[h[1] for h in H]); D=[(i,d) for i,_,d,_ in H]; pickle.dump(D,open(keep,'wb')); del H
    D=pickle.load(open(keep,'rb')); houses=[]
    bits={}      # windows, doors and the like, from the shared set: each copy with the colours of its house, and its number, as they fall together
    for i,d in D:
        c=pack.TE@d['h'].c*100; at=(c[0],-c[1],(d['h'].base-ALT)*100); yaw=-np.degrees(np.arctan2(d['h'].M[1,0],d['h'].M[0,0])+pack.TURN); houses.append(dict(key=(0x5a<<56)|((PI+128)<<48)|((PJ+128)<<40)|(0xffff<<24)|(i+1),at=at,yaw=yaw,base=0.,eave=d['eave'],storey=d['storey'],name=d['name'],outline=d['outline'])); groups.append((d['name'],'house',0.,[[*at,yaw,0,1,1]],None)); w=np.radians(yaw); w=np.array([[np.cos(w),-np.sin(w)],[np.sin(w),np.cos(w)]])
        for n,p,turn,across,up,look in d['bits']: bits.setdefault(n,[]).append(([*(w@np.array([p[0],-p[1]])*100+at[:2]),p[2]*100+at[2],yaw-np.degrees(turn),0,across,up],[*look,len(houses)-1]))
    groups+=[(n,'kit',KITFAR,[a for a,_ in q],[b for _,b in q]) for n,q in sorted(bits.items())]
    print('pieces of the set',sum(map(len,bits.values())),'of',len(bits),'kinds')
    if 'ground' in DO:
        G=pickle.load(open(O+'ground_tiles.pkl','rb')); M=[]; gg=[]
        for (i,j),g in sorted(G.items()):
            c=pack.TE@np.array([-CUT+64*i+32,CUT-64*j-32.]); c=np.round(c*400)/400; 
            for kind,names,fl in (('ground',('soil','asphalt','concrete','paint'),('nanite','solid','precise')),('water',('water','pool'),('nofield',))):
                q={s:dict(e,p=e['p']-np.array([0,0,ALT],np.float32)) for s,e in g.items() if s in names and len(e['t'])}
                if not q: continue
                for e in q.values():
                    xy=e['p'][:,:2]; e['uv1']=np.c_[(xy[:,0]+CUT)/(2*CUT),(CUT-xy[:,1])/(2*CUT)].astype(np.float32); p=e['p'].astype(np.float64); p[:,:2]=p[:,:2]@pack.TE.T-c; e['p']=p; n=e['n'].astype(np.float64); n[:,:2]=n[:,:2]@pack.TE.T; e['n']=n
                nm=f'{"Ground" if kind=="ground" else "Water"}_{i}_{j}'; M.append(pack.model(nm,q,fl)); gg.append((nm,kind,0.,[[c[0]*100,-c[1]*100,0,0,0,1,1]],None))
        print('ground',pack.write(OUT+'/Ground.zsm',M)>>20,'MB'); pickle.dump(gg,open(keepg,'wb')); del M,G
    groups+=pickle.load(open(keepg,'rb'))
    import place; groups+=place.everything([(d['h'],front(d['h'])) for _,d in D])
    LAWN,top=lawn(); pack.zsm.picture(OUT+'/T_ground_kind.zpic',cv2.imread(OUT+'/T_ground_kind.png'),2)
    print('layout',pack.layout(OUT+'/layout.bin',ALT,groups,houses,LAWN,SPOT,HEAD,lambda P:place.at(top,P))>>10,'KB',np.bincount(LAWN[0].ravel()&15),'at edges',int((LAWN[0]>15).sum()),round(time.time()-t))
