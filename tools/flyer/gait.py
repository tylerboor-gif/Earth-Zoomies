"""Turns motion capture of real people into the looping cycles in src/flyer/gait-data.js.

pip install mujoco h5py numpy scipy
The recordings: https://storage.googleapis.com/dm_control/cmu_2020_dfe3e9e0.h5 (477 MB)
The skeleton they are fitted to: humanoid_CMU_V2020.xml, inside the dm_control package
(dm_control/locomotion/walkers/assets).

python3 gait.py humanoid_CMU_V2020.xml cmu_2020_dfe3e9e0.h5 ../../src/flyer/gait-data.js

Each cycle is the average of several clips of one person. It finds the step rate that fits
best, keeps five harmonics, evens out left and right, scales the legs to the flyer's, and
starts the cycle where the left foot lands.
"""
import sys
import h5py
import mujoco
import numpy as np
from scipy.spatial.transform import Rotation as R
m=mujoco.MjModel.from_xml_path(sys.argv[1])
d=mujoco.MjData(m);mujoco.mj_forward(m,d)
N=[m.body(i).name for i in range(1,32)];ix={n:i for i,n in enumerate(N)}
rest=np.array([d.xmat[i].reshape(3,3) for i in range(1,32)]);rp=np.array([d.xpos[i] for i in range(1,32)])
# rest: x=left(+), y=up, z=forward. character: x right, y up, -z forward
C=np.diag([-1.,1,-1])   # rest axes -> char axes
H=h5py.File(sys.argv[2])
norm=lambda v:v/np.linalg.norm(v,axis=-1,keepdims=True)
def frame(up,x):
    up=norm(up);x=norm(x-(x*up).sum(-1,keepdims=True)*up);z=np.cross(x,up);return np.stack([x,up,z],-1)
def scale(w):
    return w['scaling/subtree_0'].attrs['size_factor']
def clip(k,a=0,b=None):
    w=H[k+'/walkers/walker_0'];J=w['joints'][()].T[a:b];p0=w['position'][()].T[a:b];q0=w['quaternion'][()].T[a:b]
    SC=scale(w);P=[];W=[]
    for j,p,q in zip(J,p0,q0):
        d.qpos[:]=j;mujoco.mj_kinematics(m,d);R0=R.from_quat(q[[1,2,3,0]]).as_matrix()
        P.append((d.xpos[1:]*SC)@R0.T+p);W.append(R0@d.xmat[1:].reshape(31,3,3))
    P=np.array(P);W=np.array(W)
    v=(P[-1,0]-P[0,0])/((len(P)-1)*.03);speed=np.hypot(*v[:2]);f=np.array([v[0],v[1],0])/speed;r=np.array([f[1],-f[0],0])
    B=np.stack([r,[0,0,1],-f])            # world->char
    P=P@B.T
    # rotation of each body from rest, in char axes
    D=np.einsum('ij,tbjk,bkl,lm->tbim',B,W,np.transpose(rest,(0,2,1)),C.T)
    return P,D,speed
def pose(k,a=0,b=None):
    P,D,speed=clip(k,a,b);T=len(P);o={}
    p=lambda n:P[:,ix[n]];D_=lambda n:D[:,ix[n]]
    inv=lambda M:np.swapaxes(M,-1,-2);X=np.array([1.,0,0])
    rv=lambda M:R.from_matrix(M).as_rotvec()
    pel=D_('root');o['pelvis']=rv(pel)
    o['torso']=rv(inv(pel)@D_('upperback'));o['chest']=rv(inv(D_('upperback'))@D_('thorax'))
    o['head']=rv(D_('head'));o['neck']=rv(inv(D_('thorax'))@D_('lowerneck'))
    pos=p('root').copy();t=np.arange(T)*.03
    pos[:,2]+=speed*t;pos-=np.array([1,0,1])*pos.mean(0);o['place']=pos
    leg=.40+.417
    for s,S in(('l','L'),('r','R')):
        th=frame(p(s+'femur')-p(s+'tibia'),D_(s+'femur')@X);o['thigh'+S]=rv(inv(pel)@th)
        # knee
        u=norm(p(s+'tibia')-p(s+'femur'));c=norm(p(s+'foot')-p(s+'tibia'))
        o['knee'+S]=np.arccos(np.clip((u*c).sum(-1),-1,1))[:,None]
        F=D_(s+'foot');o['foot'+S]=rv(F)          # world foot tilt
        o['toe'+S]=np.arcsin(np.clip((inv(D_(s+'foot'))@D_(s+'toes'))[:,2,1],-1,1))[:,None]
        o['ankle'+S]=p(s+'foot')-p('root')
        hu=norm(p(s+'radius')-p(s+'humerus'));fo=norm(p(s+'wrist')-p(s+'radius'))
        ax=np.cross(hu,fo);bend=np.linalg.norm(ax,axis=1)
        o['elbow'+S]=np.arctan2(bend,(hu*fo).sum(-1))[:,None]
        th_=D_('thorax');o['arm'+S]=rv(inv(th_)@frame(-hu,ax))
        o['clav'+S]=rv(inv(th_)@D_(s+'clavicle'));o['_ub'+S]=bend[:,None]
    return o,speed
M=np.array([-1.,1,1]);MR=np.array([1.,-1,-1])  # mirror of positions / rotation vectors
def mirror(o):
    q={}
    for k,v in o.items():
        n=k[:-1]+({'L':'R','R':'L'}[k[-1]]) if k[-1] in'LR' else k
        q[n]=v*M if k=='place' or k.startswith('ankle') else v*MR if v.shape[1]==3 else v
    return q
def basis(ph,K):return np.concatenate([np.ones((len(ph),1))]+[f(2*np.pi*h*ph)[:,None] for h in range(1,K+1) for f in(np.cos,np.sin)],1)
def fit(clips,K=5,lo=.6,hi=2.4,sym=True):
    out=[]
    for k,a,b in clips:
        o,sp=pose(k,a,b);keys=sorted(o);T=len(o['place']);t=np.arange(T)*.03
        q=mirror(o);Y=np.concatenate([o[x] for x in keys],1);Z=np.concatenate([q[x] for x in keys],1)
        best=None
        for fr in np.arange(lo,hi,.004):
            A=np.concatenate([basis(t*fr,K),basis(t*fr+.5,K)]);y=np.concatenate([Y,Z])
            c,*_=np.linalg.lstsq(A,y,rcond=1e-3);e=np.sqrt(np.mean((A@c-y)**2))
            if best is None or e<best[0]:best=(e,fr,c)
        out.append((k,sp,best,keys,o));print(k,'v %.2f f %.3f stride %.2f resid %.3f'%(sp,best[1],sp/best[1],best[0]),'T*f %.1f'%(t[-1]*best[1]))
    return out
K=5;LEG=.851/(.817*1.2)
SETS={'walk':(['CMU_016_21','CMU_016_22'],.8,1.4),'jog':(['CMU_035_%d'%i for i in(19,20,21,22,23,24,25,26)],1.2,1.6),'run':(['CMU_016_45','CMU_016_46'],1.2,1.7)}
CH=['pelvis','torso','chest','head','place','thighL','ankleL','footL','toeL','clavL','armL','elbowL']
def pose2(k):
    P,D,sp=clip(k);o,sp=pose1(k)
    p=lambda n:P[:,ix[n]];D_=lambda n:D[:,ix[n]];inv=lambda M:np.swapaxes(M,-1,-2)
    for s,S in(('l','L'),('r','R')):
        o['ankle'+S]=(p(s+'foot')-p(s+'femur'))*LEG
        hu=norm(p(s+'radius')-p(s+'humerus'));fo=norm(p(s+'wrist')-p(s+'radius'));ax=np.cross(hu,fo)
        o['arm'+S]=R.from_matrix(inv(D_(s+'clavicle'))@frame(-hu,ax)).as_rotvec()
        o['place']=o['place'] if s=='r' else o['place']*LEG
        o.pop('_ub'+S);o.pop('knee'+S)
    return o,sp
pose1=pose;pose=lambda k,a=0,b=None:pose2(k)
def ev(c,ph):return basis(np.atleast_1d(ph),K)@c
def shift(c,s):   # f(ph+s)
    o=c.copy()
    for h in range(1,K+1):
        a,b=c[2*h-1],c[2*h];q=2*np.pi*h*s;o[2*h-1]=a*np.cos(q)+b*np.sin(q);o[2*h]=b*np.cos(q)-a*np.sin(q)
    return o
ph=np.arange(200)/200
out={}
def contact(c,off,phs):
    an=ev(c[:,off['ankleL']],phs);ft=ev(c[:,off['footL']],phs);h=ev(c[:,off['place']],phs)[:,1]
    F=R.from_rotvec(ft).as_matrix();pel=R.from_rotvec(ev(c[:,off['pelvis']],phs)).as_matrix()
    hip=pel@np.array([-.107,-.004,-.009])
    A=an+hip;A[:,1]+=h
    heel=A+F@np.array([0,-.065,.055]);ball=A+F@np.array([0,-.038,-.139])-[0,.027,0]
    return A,heel,ball
for g,(ks,lo,hi) in SETS.items():
    fs=fit([(k,0,None) for k in ks],K=K,lo=lo,hi=hi);acc=0;V=0;Fq=0
    for k,sp,(e,fr,c),keys,o in fs:
        off={};i=0
        for x in keys:off[x]=slice(i,i+o[x].shape[1]);i+=o[x].shape[1]
        z=c[:,off['ankleL']][:,2];s=np.arctan2(z[2],z[1])/(2*np.pi)   # peak of backward reach
        acc=acc+shift(c,s);V+=sp;Fq+=fr
    c=acc/len(fs);V/=len(fs);Fq/=len(fs)
    # flat foot in mid stance
    for it in range(3):
        A,he,ba=contact(c,off,ph);low=np.minimum(he[:,1],ba[:,1]);i=np.argmin(np.where(abs(A[:,2])<.12,A[:,1],9))
        c[0,off['footL'].start]-=ev(c[:,off['footL']],ph)[i,0];c[0,off['footR'].start]=c[0,off['footL'].start]
    A,he,ba=contact(c,off,ph);low=np.minimum(he[:,1],ba[:,1]);both=np.minimum(low,np.roll(low,100))
    c[0,off['place'].start+1]-=np.percentile(both,12 if g!='walk' else 40);c[0,off['place'].start]=0
    A,he,ba=contact(c,off,ph);low=np.minimum(he[:,1],ba[:,1])
    s=np.argmin(np.where(low<.05,he[:,2],9))/200
    c=shift(c,s);A,he,ba=contact(c,off,ph);low=np.minimum(he[:,1],ba[:,1]);down=(low<.02)&(np.gradient(ba[:,2])*200*Fq>.5*V*LEG)
    print(g,'v',round(V,2),'f',round(Fq,3),'stride',round(V/Fq*LEG,3),'duty',down.mean(),'height',c[0,off['place']][1])
    print(' low',np.round(low[::8]*100,1));print(' tilt',np.round(np.degrees(ev(c[:,off['footL']],ph)[::8,0])));print(' z   ',np.round(ba[::8,2]*100))
    dz=np.gradient(ba[:,2])*200*Fq;print(' ballv',np.round(dz[::8],1))
    print(' elbow',np.round(np.degrees(ev(c[:,off['elbowL']],ph)[::20,0])),'arm',np.round(ev(c[:,off['armL']],ph)[::25],2).tolist())
    print(' pelvis',np.round(ev(c[:,off['pelvis']],ph)[::50],2).tolist(),'torso',np.round(c[0,off['torso']],2),np.round(c[0,off['chest']],2),'head',np.round(c[0,off['head']],2),'clav',np.round(c[0,off['clavL']],2))
    out[g]=(c,off,V*LEG,Fq,down.mean())
if len(sys.argv)>3:
    L=["// Real people walking and running, worked out from Carnegie Mellon University's motion","// capture library by tools/flyer/gait.py. See assets/licenses/CMU-MOCAP.md.","// Each row is one number of the pose over a cycle: its middle, then a cosine and a sine","// for each of five harmonics. Only the left side is kept; the right is its mirror half a","// cycle later. Turns are rotation vectors in radians, places are metres.","","export const GAITS = {"]
    for g,(c,off,V,Fq,du) in out.items():
        L.append(f"  {g}: {{\n    speed: {V:.3f}, stride: {V/Fq:.3f}, stance: {du:.3f},")
        for x in CH:
            n=x[:-1] if x[-1]=='L' else x;n={'clav':'clavicle'}.get(n,n)
            L.append(f"    {n}: ["+", ".join("["+", ".join(('%.4f'%v).rstrip('0').rstrip('.').replace('-0.','-.').replace('0.','.',1) if abs(v)<1 else ('%.4f'%v).rstrip('0').rstrip('.') for v in r)+"]" for r in c[:,off[x]].T)+"],")
        L.append("  },")
    L.append("}")
    open(sys.argv[3],'w').write("\n".join(L)+"\n")
