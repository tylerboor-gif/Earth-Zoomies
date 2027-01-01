# The long lines on larger streets: edges, yellow middles, dashes between lanes. Every street is unrolled along its line on the map, so that its paint runs straight down the picture; the best
# tracks through it become lines as they were painted, worn or hidden stretches included. Adds to marks.pkl: 3 white, 4 yellow, 5 a dash. Writes lanes.pkl: the tracks.
from base import *; import cv2, shapely, pickle, time, geopandas as gpd; from shapely.ops import linemerge
BIG=['motorway','trunk','primary','secondary','tertiary']; DD=.125; ACROSS=15.; PERIOD=12.192; RAIL=[];  t0=time.time()
A=np.load(O+'mosaic.npy',mmap_mode='r'); N=N125
def take(a,p,o=cv2.INTER_LINEAR): return cv2.remap(a,((p[...,0]+EXT)*8-.5).astype(np.float32),((EXT-p[...,1])*8-.5).astype(np.float32),o,borderMode=cv2.BORDER_CONSTANT,borderValue=0)
def smooth(c,step=1.,s=6.):
    d=np.r_[0,np.cumsum(np.hypot(*np.diff(c,axis=0).T))]; n=max(int(d[-1]/step),2); t=np.linspace(0,d[-1],n+1); p=np.c_[np.interp(t,d,c[:,0]),np.interp(t,d,c[:,1])]; k=int(3*s/step)
    q=np.r_[2*p[0]-p[k:0:-1],p,2*p[-1]-p[-2:-k-2:-1]] if len(p)>k+1 else p; g=np.exp(-.5*(np.arange(-k,k+1)*step/s)**2); g/=g.sum()
    return np.stack([np.convolve(q[:,i],g,'valid') for i in (0,1)],1) if len(p)>k+1 else p
def tracks(E,least,near,turn=.45,most=12):
    """the best ways down a picture of what speaks for a line (+) and against it (-); each may start and end anywhere"""
    E=E.copy(); out=[]; n,m=E.shape
    for _ in range(most):
        V=np.zeros((n,m),np.float32); K=np.zeros((n,m),np.int8); v=np.zeros(m,np.float32)
        for i in range(n):
            P=np.stack([np.r_[-9,v[:-1]]-turn,v,np.r_[v[1:],-9]-turn]); k=P.argmax(0); b=P[k,np.arange(m)]; k=np.where(b>0,k-1,9); v=np.maximum(b,0)+E[i]; V[i]=v; K[i]=k
        i,j=np.unravel_index(V.argmax(),V.shape)
        if V[i,j]<least: break
        path=[(i,j)]
        while K[i,j]!=9 and i>0: j=j+K[i,j]; i-=1; path.append((i,j))
        path=np.array(path[::-1]); out.append((path,float(V.max())))
        for a,b in path: E[a,max(b-near,0):b+near+1]=-3.
    return out
def unpainted(T):
    """A neighbourhood's through street of concrete slabs has pale joints and gutters that run as straight as paint. Nobody paints white edges there without a middle line or lanes: a white line
    on such a street needs dashes or yellow beside it, else it goes"""
    from scipy.spatial import cKDTree
    P=[e['p'] for e in T if e['kind'] in (4,5)]; t=cKDTree(np.concatenate(P)) if P else None; alone=lambda e:t is None or (t.query(e['p'])[0]<13.).mean()<.5
    return [e for e in T if not(e['kind']==3 and e['street']=='tertiary' and alone(e))]
def n8_(a,m): return a.reshape(-1,8,m)
def main():
    sg=gpd.read_parquet(O+'streets.parquet'); q=pickle.load(open(O+'plan.pkl','rb')); R=q['R']; old=pickle.load(open(O+'marks.pkl','rb')); old=old[old[:,5]<3]
    Q=np.zeros((N,N),np.uint8); f=lambda c:np.round((np.array(c.coords)[:,:2]*[1,-1]+EXT)*8*16-8).astype(np.int32)
    import s9b_bridge as B; D=B.decks()
    for g in B.polys(R.buffer(-.5)): cv2.fillPoly(Q,[f(g.exterior)]+[f(h) for h in g.interiors],255,shift=4)
    for d in D: cv2.fillPoly(Q,[f(d.P.exterior)],255,shift=4)
    # what stands up from the street, knee-high to waist-high, in long rows: median walls and guard rails
    P=np.load(O+'lidar.npy',mmap_mode='r'); G_=np.load(O+'ground.npy'); z=np.asarray(P[:,3])!=17; P=np.array(P[z][:,:3]); P=P[(abs(P[:,:2])<EXT-.3).all(1)]; h=P[:,2]-G_[((P[:,1]+HALF+50)*2).astype(int),((P[:,0]+HALF+50)*2).astype(int)]; P=P[(h>.38)&(h<1.5)]; wall=np.zeros((N//2,N//2),np.uint8); wall[((EXT-P[:,1])*4).astype(int),((P[:,0]+EXT)*4).astype(int)]=255; wall=cv2.resize(cv2.dilate(wall,np.ones((3,3))),(N,N),interpolation=cv2.INTER_NEAREST)
    L=cv2.cvtColor(np.array(A),cv2.COLOR_RGB2GRAY); car=np.zeros((N,N),np.uint8)
    for c in np.load(O+'cars.npy'): cv2.circle(car,(int((c[0]+EXT)*8),int((EXT-c[1])*8)),20,255,-1)
    yel=np.clip((np.array(A[...,0]).astype(np.int16)+A[...,1])//2-A[...,2]+40,0,255).astype(np.uint8); out=[]; T=[]; lines=[]
    for c in BIG:
        for l_ in (False,True):
            g=sg[(sg['class']==c)&((sg.subclass.astype(str)=='link')==l_)].geometry; g=[x for y in g for x in getattr(y,'geoms',[y])]
            if g: w=linemerge(g) if len(g)>1 else g[0]; lines+=[(c,l_,x) for x in getattr(w,'geoms',[w]) if x.length>30]
    taken=np.zeros((N,N),np.uint8); both=[(c,x) for c,_,x in lines]
    for c,link,l in lines:
        l=l.intersection(shapely.box(-EXT,-EXT,EXT,EXT))
        for l in getattr(l,'geoms',[l]):
            if l.length<30: continue
            p=smooth(np.array(l.coords)[:,:2]); t=np.gradient(p,axis=0); t/=np.hypot(*t.T)[:,None]; n=np.c_[-t[:,1],t[:,0]]; d=np.arange(-ACROSS,ACROSS+.01,DD)
            # eight looks to the metre along, then their middle
            G=p[:,None,None]+t[:,None,None]*((np.arange(8)-3.5)/8)[None,:,None,None]+n[:,None,None]*d[None,None,:,None]; G=G.reshape(-1,len(d),2); I=take(L,G).astype(np.float32); Y=take(yel,G).astype(np.float32); M=take(Q,G,cv2.INTER_NEAREST)>0; X=take(car,G,cv2.INTER_NEAREST)>0; up=n8_(take(wall,G,cv2.INTER_NEAREST)>0,len(d)).mean(1); Z=take(taken,G,cv2.INTER_NEAREST)>0
            under=np.zeros(len(G),bool)
            for k in D:
                if not(abs(t@k.e)>.82).any() or np.median(abs(t[shapely.contains_xy(k.P,p)]@k.e) if shapely.contains_xy(k.P,p).any() else 1.)<.82: under|=shapely.contains_xy(k.ring(3.,3.),G[:,len(d)//2])
            bg=cv2.medianBlur(I.astype(np.uint8),15).astype(np.float32); by=cv2.medianBlur(Y.astype(np.uint8),15).astype(np.float32); W=I-bg; U=Y-by; dark=(bg<70)|under[:,None]; blind=dark|X; n8=lambda a:a.reshape(len(p),8,len(d)); 
            w=np.where(blind,np.nan,np.clip((W-5)/22,0,1)); u=np.where(blind,np.nan,np.clip((U-5)/16,0,1)); import warnings; warnings.simplefilter('ignore'); seen=(~n8(blind)).mean(1); w1=np.nan_to_num(np.nanmean(n8(w),1)); u1=np.nan_to_num(np.nanmean(n8(u),1)); on=n8(M).mean(1)>.5; free=~(n8(Z).mean(1)>.5); k=np.maximum(w1,u1)
            tone=n8(np.where(blind,0,U)).mean(1); tone=np.maximum(np.maximum(tone,np.roll(tone,1,1)),np.roll(tone,-1,1)); b=cv2.blur(k,(9,1)); E=np.where(seen>.4,np.clip(k-b*.8,0,1)*1.35-.52,np.where(n8(under[:,None]&np.ones_like(X)).any(1),-.02,-.12)); stand=cv2.blur(up.astype(np.float32),(5,25))>.16; E[~on|~free|stand]=-1.5
            for path,sc in tracks(E,14.,3):
                if len(path)<18: continue
                i,j=path.T; s_=seen[i,j]>.4; ev=np.clip(k[i,j]-b[i,j]*.8,0,1); win=np.ones(25); part=np.convolve(ev*s_,win,'same')/np.maximum(np.convolve(s_,win,'same'),1); known=np.convolve(s_,win,'same')/np.convolve(np.ones(len(i)),win,'same')
                good=(part>.30)|(known<.35); tv=np.where(s_,tone[i,j],np.nan); yl=np.array([np.nanmedian(tv[max(a-15,0):a+16]) if s_[max(a-15,0):a+16].any() else -1. for a in range(len(i))]); yl=np.where(yl<0,np.median(tv[s_]) if s_.any() else 0,yl)>4.5
                x=p[i]+n[i]*d[cv2.blur(j.astype(np.float32),(1,15)).ravel().round().astype(int)][:,None]; a=0
                while a<len(i):
                    z=a+1
                    while z<len(i) and good[z]==good[a] and yl[z]==yl[a]: z+=1
                    if good[a] and z-a>=12 and s_[a:z].any(): T.append(dict(p=x[a:min(z+1,len(i))],kind=4 if yl[a] else 3,street=c,link=link,score=float(part[a:z].mean())))
                    a=z
                for a,b_ in path: E[a,max(b_-5,0):b_+6]=-3.
            # walls between the carriageways and guard rails beside them: what the scan sees standing in a row
            if c in ('motorway','trunk','primary') :
                H_=cv2.blur(up.astype(np.float32),(3,7)); H_[n8(under[:,None]&np.ones_like(X)).any(1)]=.36
                for path,sc in tracks(H_*1.4-.5,16.,10,turn=.5,most=5):
                    i,j=path.T; RAIL.append(dict(p=p[i]+n[i]*d[cv2.blur(j.astype(np.float32),(1,13)).ravel().round().astype(int)][:,None],score=sc/len(path)))
            # dashes: three metres of paint, nine without
            V=cv2.filter2D(np.where(blind,0,np.clip((W-7)/18,0,1)).astype(np.float32),-1,np.ones((24,1),np.float32)/24); V=V-np.maximum(np.roll(V,5,1),np.roll(V,-5,1))*.7; V8=n8(V).max(1); H=cv2.dilate(V8,np.ones((13,1))); E2=np.where(cv2.dilate((seen>.4).astype(np.uint8),np.ones((13,1)))>0,np.clip(H,0,1)*1.3-.42,-.04); E2[~on|~free|stand]=-1.5
            E2=np.where(E<=-2.9,-3.,E2)     # not where a whole line runs already
            for path,sc in tracks(E2,14.,8):
                if len(path)<36: continue
                i,j=path.T; j=cv2.blur(j.astype(np.float32),(1,21)).ravel().round().astype(int); y=V.reshape(len(p)*8,len(d)); s=np.arange(i[0]*8,(i[-1]+1)*8); v=y[s,np.repeat(j,8)]*(np.maximum(y[s,np.clip(np.repeat(j,8)+1,0,len(d)-1)],0)*0+1); x=s/8.; ph=(np.clip(v,0,1)**2*np.exp(2j*np.pi*x/PERIOD)); tot=np.clip(v,0,1)**2; k=int(8*45); run=lambda q:np.convolve(q,np.ones(2*k+1),'same') if len(q)>2*k+1 else np.full(len(q),q.sum()); z=run(ph); sure=float(np.median(abs(z)/np.maximum(run(tot),1e-6)))
                if sure<.45: continue
                a=np.unwrap(np.angle(z))/(2*np.pi)*PERIOD; m=np.round((x-a)/PERIOD); mid=[x[m==o][np.abs((x-a-m*PERIOD)[m==o]).argmin()] for o in np.unique(m) if np.abs((x-a-m*PERIOD)[m==o]).min()<.3]; q_=p[i]+n[i]*d[j][:,None]; ii=np.arange(len(i))+i[0]; c_=[np.array([np.interp(o,ii+.0,q_[:,0]),np.interp(o,ii+.0,q_[:,1])]) for o in mid]; T.append(dict(p=q_,kind=5,street=c,link=link,score=sure,mid=np.array(c_)))
            wd=np.zeros_like(taken); cv2.polylines(taken,[np.round((p*[1,-1]+EXT)*8).astype(np.int32)],False,255,int(8*(5. if c=='motorway' else 9.)))
    T=unpainted(T)
    for e in T:
        c=e['p']
        if e['kind']==5:
            for m in e.get('mid',[]):
                i=int(np.argmin(np.hypot(*(c-m).T))); a=c[max(i-2,0)]; b=c[min(i+2,len(c)-1)]; out.append((*m,1.52,.075,np.arctan2(*(b-a)[::-1]),5.))
        else:
            k=c[::3] if (len(c)-1)%3==0 else np.r_[c[::3],c[-1:]]
            for a,b in zip(k,k[1:]):
                h=np.hypot(*(b-a))/2; an=np.arctan2(*(b-a)[::-1]); o=np.array([-np.sin(an),np.cos(an)])
                for s in ((-.13,.13) if e['kind']==4 and e['street']!='motorway' and not e['link'] else (0.,)): m=(a+b)/2+o*s; out.append((*m,h+.02,.07,an,float(e['kind'])))
    out=np.array(out).reshape(-1,6)
    if len(T):           # what looked like a stop line but lies along one of these tracks was part of it
        P=np.concatenate([e['p'] for e in T]); G=np.concatenate([np.gradient(e['p'],axis=0) for e in T]); from scipy.spatial import cKDTree; d,i=cKDTree(P).query(old[:,:2]); an=np.arctan2(G[i,1],G[i,0]); old=old[~((d<.9)&(old[:,5]==0)&(abs(np.sin(old[:,4]-an))<.3))]
    pickle.dump(np.r_[old,out],open(O+'marks.pkl','wb')); pickle.dump(T,open(O+'lanes.pkl','wb')); W_=[]
    for e in sorted(RAIL,key=lambda e:-len(e['p'])):         # two carriageways see the same wall
        g=shapely.LineString(e['p']); g=g if not W_ else g.difference(shapely.union_all([w['line'].buffer(2.) for w in W_]))
        for q in getattr(g,'geoms',[g]):
            if q.length<14: continue
            x=np.array(q.coords); m=np.array([q.interpolate(v,normalized=True).coords[0] for v in np.linspace(.05,.95,19)]); deep=np.median(shapely.distance(shapely.points(m),R.boundary)*np.where(shapely.contains_xy(R,m[:,0],m[:,1]),1,-1)); W_.append(dict(line=q,wall=bool(deep>2.2)))
    pickle.dump(W_,open(O+'rails.pkl','wb')); print('walls',round(sum(w['line'].length for w in W_ if w['wall'])),'m, guard rails',round(sum(w['line'].length for w in W_ if not w['wall'])),'m'); print('lines',{k:(sum(e['kind']==k for e in T),round(sum(len(e['p']) for e in T if e['kind']==k))) for k in (3,4,5)},'m, marks',len(old),len(out),round(time.time()-t0),'s')
if __name__=='__main__': main()
