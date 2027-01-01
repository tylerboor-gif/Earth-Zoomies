# Finds places to take pictures from, where no tree stands in the way: on a lawn beside a house, or on a street. usage: lookout.py <folder of the piece> lawn|street [how many] [seed]
import sys, struct, numpy as np, math
DIR,WHAT=sys.argv[1:3]; WANT=int(sys.argv[3]) if len(sys.argv)>3 else 4; rng=np.random.default_rng(int(sys.argv[4]) if len(sys.argv)>4 else 1)
def cstr(b,o): n,=struct.unpack_from('<i',b,o); return b[o+4:o+3+n].decode(),o+4+n
import os, re, shapely, geopandas as gpd; os.environ['PIECE']=re.search(r'p_(-?\d+_-?\d+)',DIR)[1]; from base import O; from pack import TE; WALLS=shapely.union_all(gpd.read_parquet(O+'foot.parquet').geometry.values)
L=open(DIR+'/layout.bin','rb').read(); lon,lat,alt,head,_,_=struct.unpack_from('<6d',L,4); o=4+48+64
for _ in range(4): nc,=struct.unpack_from('<I',L,o); o+=4+24*nc
ng,=struct.unpack_from('<I',L,o); o+=4; T=[]; H=[]
CROWN=dict(pear=3.5,maple=4.6,oak=5.5,locust=5.,tall=5.,linden=3.8,column=2.,crimson=4.,plum=2.4,crab=2.4,spruce=3.2,pine=3.6,wild=2.2,bush=1.3,yew=1.)
for _ in range(ng):
    nm,o=cstr(L,o); kind,k,reach,n=struct.unpack_from('<BBfI',L,o); o+=10; R=np.frombuffer(L,'<f4',n*7,o).reshape(n,7); o+=28*n+4*k*n; r=next((v for q,v in CROWN.items() if nm.lower().startswith(q)),0)
    if r: T.append(np.c_[R[:,0]/100,-R[:,1]/100,r*R[:,5]])
nh,=struct.unpack_from('<I',L,o); o+=4
for _ in range(nh): v=struct.unpack_from('<Q7f',L,o); o+=36; _,o=cstr(L,o); k,=struct.unpack_from('<I',L,o); o+=4+8*k; H.append((v[1]/100,-v[2]/100))
side,cell=struct.unpack_from('<if',L,o); o+=8; G=np.frombuffer(L,np.uint8,side*side,o).reshape(side,side); T=np.vstack(T); H=np.array(H); c=cell/100; n=0; print(len(T),'trees',len(H),'houses')
at=lambda x,y:G[int((side*c/2-y)/c),int((x+side*c/2)/c)]
for _ in range(200000):
    h=H[rng.integers(len(H))]; a=rng.uniform(0,2*np.pi); d=rng.uniform(13,19) if WHAT=='lawn' else rng.uniform(18,26); p=h+d*np.array([np.sin(a),np.cos(a)])
    if abs(p).max()>505 or (at(*p)==1)!=(WHAT=='lawn'): continue
    if WHAT=='street' and any(at(*(p+q))==1 for q in rng.uniform(-3,3,(12,2))): continue
    t=T[:,:2]-p; f=(h-p)/d; turn=.45*rng.choice([-1,1]); f=np.array([f[0]*np.cos(turn)+f[1]*np.sin(turn),-f[0]*np.sin(turn)+f[1]*np.cos(turn)]); s=t@f; w=abs(t@[f[1],-f[0]])
    if (np.hypot(*t.T)<T[:,2]+2.5).any() or ((s>0)&(s<22)&(w-T[:,2]<s*.35)).any() or np.hypot(*(H-p).T).min()<11: continue
    ahead=p+np.linspace(0,9,10)[:,None]*f; e=(ahead@TE); 
    if shapely.distance(WALLS,shapely.points(e)).min()<4.5 or shapely.distance(WALLS,shapely.points((p@TE)[None])).min()<6: continue
    la=lat+p[1]/111000; lo=lon+p[0]/(111320*math.cos(math.radians(lat))); print(f'still {la:.6f} {lo:.6f} {1.8 if WHAT=="lawn" else 2.2} {math.degrees(math.atan2(*f))%360:.0f} -3    # {p.round(1)}'); n+=1
    if n>=WANT: break
