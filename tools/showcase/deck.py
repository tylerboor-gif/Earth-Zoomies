# A bridge's deck, fitted to the points that the laser scan marks as one
import numpy as np; from shapely.geometry import Polygon
class Deck:
    """a deck in a frame of its own: s along, d across from a middle line that may bend, both in metres"""
    def __init__(a,P):
        P=P[np.argsort(P[:,0])]; c=P[:,:2].mean(0)
        if len(P)>40000: P=P[::len(P)//40000+1]
        q=MultiRect(P[:,:2]); a.c,a.e=c,q; a.n=np.array([-q[1],q[0]]); s,d=(P[:,:2]-c)@a.e,(P[:,:2]-c)@a.n
        # the middle line: half way between the two sides, away from the slanted ends
        L=np.percentile(s,[12,88]); b=np.linspace(*L,9); m=[(x,np.percentile(d[abs(s-x)<4],[2,98]).mean()) for x in b if (abs(s-x)<4).sum()>30]; a.bend=np.polyfit(*np.array(m).T,2 if len(m)>5 else 0) if len(m)>1 else np.array([0.]); d=d-np.polyval(a.bend,s); a.lo,a.hi=np.percentile(d,.4)-.05,np.percentile(d,99.6)+.05
        # the ends, which may be slanted
        k=np.linspace(a.lo,a.hi,9); E=[((u+v)/2,*np.percentile(s[(d>=u)&(d<v)],[.3,99.7])) for u,v in zip(k,k[1:]) if ((d>=u)&(d<v)).sum()>20]; E=np.array(E); a.e0=np.polyfit(E[:,0],E[:,1],1 if len(E)>3 else 0); a.e1=np.polyfit(E[:,0],E[:,2],1 if len(E)>3 else 0)
        a.hs=max(abs(s).max(),1.); M=a._m(s,d); w=np.ones(len(s),bool)
        for _ in range(4): a.f=np.linalg.lstsq(M[w],P[w,2],rcond=None)[0]; e=P[:,2]-M@a.f; w=abs(e)<max(2.5*e[w].std(),.04)
        a.err=float(e[w].std()); a.P=a.ring(0.)
    def _m(a,s,d): t=s/a.hs; return np.stack([np.ones_like(t),t,t*t,t**3,d,abs(d)],1)
    def sd(a,p): p=np.atleast_2d(p)-a.c; s=p@a.e; return s,p@a.n-np.polyval(a.bend,s)
    def xy(a,s,d): s,d=np.broadcast_arrays(np.asarray(s,float),np.asarray(d,float)); return a.c+s[...,None]*a.e+(d+np.polyval(a.bend,s))[...,None]*a.n
    def z(a,p): s,d=a.sd(p); return a._m(s,d)@a.f
    def ends(a,d): return np.polyval(a.e0,d),np.polyval(a.e1,d)
    def ring(a,grow,side=0.):
        o=[]
        for d,back in ((a.lo-side,0),(a.hi+side,1)): x,y=a.ends(d); t=np.linspace(x-grow,y+grow,25); o.append(a.xy(t[::-1] if back else t,d))
        return Polygon(np.concatenate(o)).buffer(0)
def MultiRect(p):
    """the long direction: that in which the strip is narrowest across"""
    t=np.radians(np.arange(0,180,1.)); best=min(t,key=lambda a:np.subtract(*np.percentile(p@[-np.sin(a),np.cos(a)],[97,3]))); u=np.linspace(best-.02,best+.02,41); best=min(u,key=lambda a:np.subtract(*np.percentile(p@[-np.sin(a),np.cos(a)],[97,3]))); return np.array([np.cos(best),np.sin(best)])
