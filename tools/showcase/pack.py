import os
# Writes what the plugin reads: .zsm files of models and layout.bin. Unreal: centimetres, X east, Y south, Z up
from base import *; import struct, pickle, io, zsm, loose, joints; from zsm import write
from pyproj import Transformer, Geod
FL=dict(nanite=1,solid=2,twosided=4,nofield=8,precise=16,trunk=32)
def true_east():
    """state plane grid -> true east and north at the middle"""
    t=Transformer.from_crs(3089,4326,always_xy=True); lon0,lat0=t.transform(E0,N0); a=np.radians(lat0); e2=.00669437999014; k=6378137/np.sqrt(1-e2*np.sin(a)**2); M=k*(1-e2)/(1-e2*np.sin(a)**2)
    f=lambda e,n:(lambda l:np.array([(l[0]-lon0)*np.pi/180*k*np.cos(a),(l[1]-lat0)*np.pi/180*M]))(t.transform(*to_sp(e,n))); q=np.stack([f(100,0),f(0,100)],1)/100; return lon0,lat0,q
LON,LAT,TE=true_east(); TURN=np.arctan2(TE[1,0],TE[0,0])
def lonlat(e,n):
    t=Transformer.from_crs(3089,4326,always_xy=True); return t.transform(*to_sp(e,n))
def fstr(s): b=s.encode('ascii')+b'\0'; return struct.pack('<i',len(b))+b
def model(name,parts,flags,to=None,uv1=None):
    """parts: slot -> p,n,uv,c,t,a in metres with y north; to: 2x2 applied to east,north first"""
    sl=[s for s in parts if len(parts[s]['t'])]; cat=lambda k:np.concatenate([parts[s][k] for s in sl]); p=cat('p').astype(np.float64).copy(); n=cat('n').astype(np.float64).copy(); k=0; T=[];S=[]
    for i,s in enumerate(sl): T.append(parts[s]['t']+k); S.append(np.full(len(parts[s]['t']),i,np.uint16)); k+=len(parts[s]['p'])
    if to is not None: p[:,:2]=p[:,:2]@np.asarray(to).T; n[:,:2]=n[:,:2]@np.asarray(to).T
    p=p*[100,-100,100]; n=n*[1,-1,1]; n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9); c=np.clip(np.round(cat('c')*255),0,255).astype(np.uint8)[:,[2,1,0,3]]; has=uv1 is not None or all('uv1' in parts[s] for s in sl)
    tell=[q if has or q!='concrete' else 'slab' for q in sl]        # only the ground knows where it lies on the photo
    sheet=(uv1(p) if uv1 is not None else cat('uv1')) if has else None
    uv,t,s,grid=cat('uv').astype(np.float64),np.concatenate(T),np.concatenate(S),0
    if name.startswith('Ground') and 'soil' in tell: p,(uv,sheet),grid=loose.snap(p,n,t,s==tell.index('soil'),(uv,sheet))
    a=cat('a')
    if name.startswith('House'):
        k=s.astype(np.int64)*256+a; p,(n,uv,c),t,k=joints.mend(p,[n,uv,c],t,k,np.isin(np.array(tell)[s],SKIN)); s,a=(k>>8).astype(np.uint16),(k&255).astype(np.uint8)
    return zsm.pack(name,sum(FL[f] for f in flags),tell,p,n,uv,sheet,c,t,s,a,grid=grid)
SKIN=('brick','siding','stucco','stone','foundation','shingle','roofflat')        # the shell of a house, which has to be tight
KIND=dict(ground=0,house=1,tree=2,car=3,prop=4,water=5,fence=6,kit=7)
def bends(z,off=.015,far=32):
    """the points of a line of heights that are needed to follow it to a centimetre and a half: kerbs to the hand's breadth, a lawn every few metres (never more than `far` steps apart)"""
    k=[0]
    while k[-1]<len(z)-1:
        a=k[-1]; b=a+1
        for e in range(a+2,min(a+far,len(z)-1)+1):
            if np.abs(z[a]+(z[e]-z[a])*np.arange(1,e-a)/(e-a)-z[a+1:e]).max()>off: break
            b=e
        k.append(b)
    return np.array(k)
# how finely a thing of each kind is put down: centimetres, degrees of turn, of lean, share of its size, and the numbers it carries
FINE=dict(ground=(.05,.002,.05,.001,.004),water=(.05,.002,.05,.001,.004),house=(.05,.002,.05,.001,.004),kit=(.1,.02,.05,.001,.004),fence=(.25,.05,.05,.002,.004),car=(.5,.1,.05,.005,.004),prop=(.5,.2,.05,.005,.004),tree=(1.,1.,.25,.02,.02))
def near(p,cell=800.):
    """an order in which neighbours follow each other"""
    q=np.floor((p-p.min(0))/cell).astype(np.int64); k=np.zeros(len(p),np.int64)
    for i in range(12): k|=((q[:,0]>>i&1)<<2*i)|((q[:,1]>>i&1)<<2*i+1)
    return np.lexsort((p[:,0],k))
def things(name,kind,reach,rows,data):
    rows=np.asarray(rows,np.float64).reshape(-1,7); data=np.zeros((len(rows),0)) if data is None else np.asarray(data,np.float64).reshape(len(rows),-1); at,turn,lean,size,own=FINE[kind]
    if len(rows) and kind in ('tree','car','prop'): k=near(rows[:,:2]); rows,data=rows[k],data[k]
    return fstr(name)+struct.pack('<BBfI',KIND[kind],data.shape[1],reach,len(rows))+zsm.table(np.c_[rows,data],[at,at,at,turn,lean,size,size]+[own]*data.shape[1])
def grown(g,z,t,runs):
    """growth of each cell, and only where something grows its height, to a centimetre, and its tint, to a metre; then the rows along edges"""
    import cv2
    n=len(g); what,g=np.unique(g,return_inverse=True); g=g.reshape(n,n); bare=cv2.dilate((what[g]>0).astype(np.uint8),np.ones((3,3)))==0; f=struct.pack('<ifI',n,50.,len(what))+what.astype(np.uint8).tobytes()
    half=~cv2.dilate((~bare).reshape(n//2,2,n//2,2).any((1,3)).astype(np.uint8),np.ones((3,3))).astype(bool); s=np.round(cv2.resize(t[...,:3].astype(np.float32),(n//2,n//2),interpolation=cv2.INTER_AREA)).astype(int)
    f+=zsm.chart(g,few=len(what))[0]+zsm.chart(z,bare,1)[0]; green,G=zsm.chart(s[...,1],half,2); f+=green+zsm.chart(s[...,0]-G,half,2)[0]+zsm.chart(s[...,2]-G,half,2)[0]; first,length,step=runs
    return f+struct.pack('<II',len(length),int(length.sum()))+zsm.table(np.c_[first,length],[1,1,1])+zsm.table(step,[1,1])
def layout(file,alt,groups,houses,lawn,spot,heading,height):
    """groups: name, kind, reach cm, rows (n,7), data (n,k); height: metres above the sea at points of the photo's grid"""
    half=CUT
    f=io.BytesIO(); w=f.write; sl=lonlat(*spot); w(struct.pack('<I6d',0x334c535a,LON,LAT,alt,heading,*sl)); c=[lonlat(*q) for q in ((-half,-half),(half,-half),(half,half),(-half,half))]; [w(struct.pack('<2d',*q)) for q in c]
    i=half-1.5; t=np.linspace(-i,i,4*int(i)+1)       # our ground along the south, east, north and west side, a metre and a half inside: where ordinary land begins if nobody lies beside us
    for P in (np.c_[t,0*t-i],np.c_[0*t+i,t],np.c_[-t,0*t+i],np.c_[0*t-i,-t]): z=height(P); k=bends(z); w(struct.pack('<I',len(k))+np.c_[np.stack(lonlat(*P[k].T),1),z[k]].astype('<f8').tobytes())
    w(struct.pack('<I',len(groups)))
    for g in groups: w(things(*g))
    w(struct.pack('<I',len(houses)))
    for h in houses: o=np.asarray(h['outline'],'<f4').reshape(-1,2); w(struct.pack('<Q3f4f',h['key'],*h['at'],h['yaw'],h['base'],h['eave'],h['storey'])+fstr(h['name'])+struct.pack('<I',len(o))+o.tobytes())
    if lawn is None: w(struct.pack('<ifI',0,50.,0))
    else: w(grown(*lawn))
    open(file,'wb').write(f.getvalue()); return f.tell()
def read(file):
    """layout.bin again, for the tools: groups (name, kind, reach, rows, data), houses (name, x, y, yaw, base, eave), growth and heights (metres) of the lawn, its cell in metres, and the numbers in front"""
    import cv2
    L=open(file,'rb').read(); get=lambda f,o:(struct.unpack_from(f,L,o),o+struct.calcsize(f)); (magic,*front),o=get('<I6d',0); assert magic==0x334c535a,'an older layout'; o+=64
    def word(o): (n,),o=get('<i',o); return L[o:o+n-1].decode(),o+n
    for _ in range(4): (n,),o=get('<I',o); o+=24*n
    (n,),o=get('<I',o); G=[]; H=[]
    for _ in range(n): name,o=word(o); (kind,k,reach,m),o=get('<BBfI',o); R,o=zsm.rows(L,o,m,7+k); G.append((name,kind,reach,R[:,:7],R[:,7:]))
    (n,),o=get('<I',o)
    for _ in range(n): v,o=get('<Q3f4f',o); name,o=word(o); (k,),o=get('<I',o); o+=8*k; H.append((name,v[1]/100,-v[2]/100,v[4],v[5],v[6]))
    (n,cell,k),o=get('<ifI',o)
    if not n: return G,H,None,None,cell/100,front
    what=np.frombuffer(L,np.uint8,k,o); o+=k; g,o=zsm.unchart(L,o,n,few=k); bare=cv2.dilate((what[g]>0).astype(np.uint8),np.ones((3,3)))==0; z,o=zsm.unchart(L,o,n,bare,1); return G,H,what[g],z/100,cell/100,front
if __name__=='__main__':
    print(LON,LAT,TE,np.degrees(TURN)); t=Transformer.from_crs(3089,4978,always_xy=True)
