from base import *
import pandas as pd, geopandas as gpd, warnings, os
warnings.filterwarnings('ignore')
class Cam:
    def __init__(s,r):
        s.id=r.id; s.kind=r.id.split('_')[0]; s.file=D+'obl/'+r.id+'.tif'; s.time=str(r.FlightTime)
        s.C=np.array([(r.X-E0)*F,(r.Y-N0)*F,r.Z*F]); s.w,s.h=int(r.CamWidthPx),int(r.CamHeighPx)
        s.f=r.CamFocalMm; s.p=r.CamCCDResU/1000; s.pp=(r.CamPpxMm,r.CamPpyMm)
        o,p,k=np.radians([r.Omega,r.Phi,r.Kappa]); so,co,sp,cp,sk,ck=np.sin(o),np.cos(o),np.sin(p),np.cos(p),np.sin(k),np.cos(k)
        # photogrammetric rotation, ground to image
        s.R=np.array([[cp*ck, co*sk+so*sp*ck, so*sk-co*sp*ck],[-cp*sk, co*ck-so*sp*sk, so*ck+co*sp*sk],[sp,-so*cp,co*cp]])
        s.dx=s.dy=0.0
    def project(s,P):
        q=(np.asarray(P,float)-s.C)@s.R.T; d=-q[...,2]
        x=s.f*q[...,0]/d; y=s.f*q[...,1]/d
        return np.stack([(x+s.pp[0])/s.p+s.w/2+s.dx,s.h/2-(y+s.pp[1])/s.p+s.dy],-1),d
    def ray(s,uv):
        uv=np.asarray(uv,float); x=(uv[...,0]-s.w/2-s.dx)*s.p-s.pp[0]; y=(s.h/2+s.dy-uv[...,1])*s.p-s.pp[1]
        v=np.stack([x,y,np.full_like(x,-s.f)],-1)@s.R; return v/np.linalg.norm(v,axis=-1,keepdims=True)
def load():
    d=pd.read_parquet(D+'eo.parquet') if False else gpd.read_parquet(D+'eo.parquet')
    return {r.id:Cam(r) for r in d.itertuples()}
