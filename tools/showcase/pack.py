import os
# Writes what the plugin reads: .zsm files of models and layout.bin. Unreal: centimetres, X east, Y south, Z up
from base import *; import struct, pickle, io, zsm; from zsm import write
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
    return zsm.pack(name,sum(FL[f] for f in flags),tell,p,n,cat('uv'),sheet,c,np.concatenate(T),np.concatenate(S),cat('a'))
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
def grown(g,z,t,runs): return struct.pack('<if',g.shape[0],50.)+g.astype(np.uint8).tobytes()+z.astype('<i2').tobytes()+t.astype(np.uint8).tobytes()+runs
def layout(file,alt,groups,houses,lawn,spot,heading,height):
    """groups: name, kind, reach cm, rows (n,7), data (n,k); height: metres above the sea at points of the photo's grid"""
    half=CUT
    f=io.BytesIO(); w=f.write; sl=lonlat(*spot); w(struct.pack('<I6d',0x324c535a,LON,LAT,alt,heading,*sl)); c=[lonlat(*q) for q in ((-half,-half),(half,-half),(half,half),(-half,half))]; [w(struct.pack('<2d',*q)) for q in c]
    i=half-1.5; t=np.linspace(-i,i,4*int(i)+1)       # our ground along the south, east, north and west side, a metre and a half inside: where ordinary land begins if nobody lies beside us
    for P in (np.c_[t,0*t-i],np.c_[0*t+i,t],np.c_[-t,0*t+i],np.c_[0*t-i,-t]): z=height(P); k=bends(z); w(struct.pack('<I',len(k))+np.c_[np.stack(lonlat(*P[k].T),1),z[k]].astype('<f8').tobytes())
    w(struct.pack('<I',len(groups)))
    for name,kind,reach,rows,data in groups: rows=np.asarray(rows,'<f4').reshape(-1,7); data=np.zeros((len(rows),0)) if data is None else np.asarray(data).reshape(len(rows),-1); w(fstr(name)+struct.pack('<BBfI',KIND[kind],data.shape[1],reach,len(rows))+rows.tobytes()+data.astype('<f4').tobytes())
    w(struct.pack('<I',len(houses)))
    for h in houses: o=np.asarray(h['outline'],'<f4').reshape(-1,2); w(struct.pack('<Q3f4f',h['key'],*h['at'],h['yaw'],h['base'],h['eave'],h['storey'])+fstr(h['name'])+struct.pack('<I',len(o))+o.tobytes())
    if lawn is None: w(struct.pack('<if',0,50.))
    else: w(grown(*lawn))
    open(file,'wb').write(f.getvalue()); return f.tell()
if __name__=='__main__':
    print(LON,LAT,TE,np.degrees(TURN)); t=Transformer.from_crs(3089,4978,always_xy=True)
