import os
# Writes what the plugin reads: .zsm files of models and layout.bin. Unreal: centimetres, X east, Y south, Z up
from base import *; import struct, pickle, io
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
def octa(n):
    n=n/np.maximum(np.abs(n).sum(1,keepdims=True),1e-9); x,y,z=n.T; s=lambda v:np.where(v>=0,1.,-1.); a=np.where(z<0,(1-abs(y))*s(x),x); b=np.where(z<0,(1-abs(x))*s(y),y); q=lambda v:np.clip(np.round((v*.5+.5)*65535),0,65535).astype(np.uint32); return q(a)|(q(b)<<16)
def model(name,parts,flags,to=None,uv1=None):
    """parts: slot -> p,n,uv,c,t,a in metres with y north; to: 2x2 applied to east,north first"""
    sl=[s for s in parts if len(parts[s]['t'])]; cat=lambda k:np.concatenate([parts[s][k] for s in sl]); p=cat('p').astype(np.float64).copy(); n=cat('n').astype(np.float64).copy(); k=0; T=[];S=[]
    for i,s in enumerate(sl): T.append(parts[s]['t']+k); S.append(np.full(len(parts[s]['t']),i,np.uint16)); k+=len(parts[s]['p'])
    if to is not None: p[:,:2]=p[:,:2]@np.asarray(to).T; n[:,:2]=n[:,:2]@np.asarray(to).T
    p=p*[100,-100,100]; n=n*[1,-1,1]; n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9); c=np.clip(np.round(cat('c')*255),0,255).astype(np.uint8)[:,[2,1,0,3]]; has=uv1 is not None or all('uv1' in parts[s] for s in sl)
    tell=[q if has or q!='concrete' else 'slab' for q in sl]        # only the ground knows where it lies on the photo
    b=fstr(name)+struct.pack('<I',sum(FL[f] for f in flags))+struct.pack('<i',len(sl))+b''.join(map(fstr,tell))+struct.pack('<IIB',len(p),sum(len(t) for t in T),int(has))
    b+=p.astype('<f4').tobytes()+octa(n).astype('<u4').tobytes()+cat('uv').astype('<f4').tobytes()
    if has: b+=(uv1(p) if uv1 is not None else cat('uv1')).astype('<f4').tobytes()
    return b+c.tobytes()+np.concatenate(T).astype('<u4').tobytes()+np.concatenate(S).astype('<u2').tobytes()+cat('a').astype(np.uint8).tobytes()
def write(file,models):
    o=16-4+0; head=8+8*len(models); off=[]; q=head
    for m in models: off.append(q); q+=len(m)
    with open(file+'.new','wb') as f:     # someone may still be reading the old one
        f.write(struct.pack('<II',0x314d535a,len(models))+struct.pack(f'<{len(models)}Q',*off))
        for m in models: f.write(m)
    os.replace(file+'.new',file); return q
KIND=dict(ground=0,house=1,tree=2,car=3,prop=4,water=5,fence=6)
def layout(file,alt,groups,houses,lawn,spot,heading,half=512.):
    """groups: name, kind, reach cm, rows (n,7), data (n,k)"""
    f=io.BytesIO(); w=f.write; sl=lonlat(*spot); w(struct.pack('<I6d',0x314c535a,LON,LAT,alt,heading,*sl)); c=[lonlat(*q) for q in ((-half+1.5,-half+1.5),(half-1.5,-half+1.5),(half-1.5,half-1.5),(-half+1.5,half-1.5))]; w(struct.pack('<I',4)); [w(struct.pack('<2d',*q)) for q in c]
    w(struct.pack('<I',len(groups)))
    for name,kind,reach,rows,data in groups: rows=np.asarray(rows,'<f4').reshape(-1,7); data=np.zeros((len(rows),0)) if data is None else np.asarray(data).reshape(len(rows),-1); w(fstr(name)+struct.pack('<BBfI',KIND[kind],data.shape[1],reach,len(rows))+rows.tobytes()+data.astype('<f4').tobytes())
    w(struct.pack('<I',len(houses)))
    for h in houses: o=np.asarray(h['outline'],'<f4').reshape(-1,2); w(struct.pack('<Q3f4f',h['key'],*h['at'],h['yaw'],h['base'],h['eave'],h['storey'])+fstr(h['name'])+struct.pack('<I',len(o))+o.tobytes())
    if lawn is None: w(struct.pack('<if',0,50.))
    else: g,z,t=lawn; w(struct.pack('<if',g.shape[0],half*200/g.shape[0])); w(g.astype(np.uint8).tobytes()+z.astype('<i2').tobytes()+t.astype(np.uint8).tobytes())
    open(file,'wb').write(f.getvalue()); return f.tell()
if __name__=='__main__':
    print(LON,LAT,TE,np.degrees(TURN)); t=Transformer.from_crs(3089,4978,always_xy=True)
