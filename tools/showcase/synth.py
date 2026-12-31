# Made-up walls as an aerial photo would show them, with the answer beside them. Teaches the finder of windows and doors.
import numpy as np, cv2
S=256; RES=.04
def col(rng,lo,hi,sat=.12):
    g=rng.uniform(lo,hi); return np.clip(g*(1+rng.normal(0,sat,3)*[1,.4,1]),4,255)
def rect(im,lab,x0,y0,x1,y1,c,k=None,sh=4):
    p=(int(x0*2**sh),int(y0*2**sh)); q=(int(x1*2**sh),int(y1*2**sh)); cv2.rectangle(im,p,q,tuple(float(a) for a in c),-1,cv2.LINE_AA,sh)
    if k is not None: lab[max(int(round(y0)),0):max(int(round(y1)),0),max(int(round(x0)),0):max(int(round(x1)),0)]=k
def window(rng,im,lab,x,y,w,h,st):
    f=st['frame']; fw=st['fw']; k=1
    if st['shut'] and rng.random()<.9: rect(im,lab,x-w*.42,y,x-1,y+h,st['shutc']); rect(im,lab,x+w+1,y,x+w*1.42,y+h,st['shutc'])
    rect(im,lab,x,y,x+w,y+h,f,k); g=st['glass']*rng.uniform(.75,1.3); up=g+(f-g)*st['blind']*rng.uniform(.3,1)
    a,b,c,d=x+fw,y+fw,x+w-fw,y+h-fw
    if c-a<2 or d-b<2: return
    m=(b+d)/2; sash=h>1.05/RES and rng.random()<.9
    if sash: rect(im,lab,a,b,c,m-fw*.35,up if rng.random()<.7 else g,k); rect(im,lab,a,m+fw*.35,c,d,g if rng.random()<.8 else up,k)
    else: rect(im,lab,a,b,c,d,g if rng.random()<.6 else up,k)
    if st['grid']:
        nx=st['nx']; ny=max(1,int(round((d-b)/((c-a)/nx)*.8)))
        t=max(1.0,st['mt'])
        for i in range(1,nx): u=a+(c-a)*i/nx; rect(im,lab,u-t/2,b,u+t/2,d,(f+g)/2,k)
        for j in range(1,ny): v=b+(d-b)*j/ny; rect(im,lab,a,v-t/2,c,v+t/2,(f+g)/2,k)
def make(rng):
    im=np.zeros((S,S,3),np.float32); lab=np.zeros((S,S),np.uint8); im[:]=col(rng,40,170,.15)
    # what surrounds the wall: roof above, ground below
    top=rng.integers(-60,70); x0=rng.integers(-90,40); x1=rng.integers(S-90,S+120); zb=rng.integers(120,S+40)
    roofc=col(rng,30,150,.1); im[:max(top+30,0)]=roofc; gr=col(rng,60,170,.1)*[.95,1.05,.75] ; im[max(zb,0):]=gr
    im+=cv2.GaussianBlur(rng.normal(0,1,(S,S,1)).astype(np.float32),(0,0),1.0)[...,None]*rng.uniform(4,25)
    brick=rng.random()<.42; wall=col(rng,60,250,.05) if not brick else col(rng,70,190,.05)*np.array([1.18,.95,.82])
    if rng.random()<.3: wall=np.full(3,rng.uniform(215,250))
    lay=np.zeros_like(im); lay[:]=wall
    if brick: lay+=cv2.resize(rng.normal(0,1,(S//2,S//3,3)).astype(np.float32),(S,S))*rng.uniform(4,16); lay*=1+.05*np.sin(np.arange(S)[:,None,None]*rng.uniform(1.5,2.2))
    else: lay*=1+rng.uniform(0,.03)*np.sin(np.arange(S)[:,None,None]*rng.uniform(1.2,2.6)+rng.uniform(0,6)); lay+=rng.normal(0,1,(S,S,1))*rng.uniform(0,4)
    if rng.random()<.3:   # two materials
        y=rng.integers(40,200); w2=col(rng,60,250,.06)*(np.array([1.15,.95,.82]) if rng.random()<.5 else 1); lay[y:]=w2+rng.normal(0,1,(S-y,S,1))*rng.uniform(0,9)
    gable=rng.random()<.45; ap=rng.uniform(x0+40,x1-40); sl=rng.uniform(.3,1.0)
    X=np.arange(S)[None]; Y=np.arange(S)[:,None]; roofline=(top+(np.abs(X-ap)*sl if gable else 0)); m=(Y>roofline)&(X>x0)&(X<x1)&(Y<zb); im[m]=lay[m]
    d=Y-roofline; fas=(d>-rng.uniform(4,8))&(d<=0)&(X>x0-8)&(X<x1+8); im[fas]=col(rng,150,250,.03) if rng.random()<.75 else col(rng,40,120,.05)
    sh=(d>0)&(d<rng.uniform(0,12))&m; im[sh]*=rng.uniform(.4,1)
    st=dict(frame=np.full(3,rng.uniform(190,250)) if rng.random()<.85 else col(rng,40,190,.1),fw=rng.uniform(1.3,3.2),glass=col(rng,25,140,.12)*[.95,1,1.06],blind=rng.uniform(0,.95) if rng.random()<.7 else 0,grid=rng.random()<.5,nx=int(rng.integers(2,4)),mt=rng.uniform(.6,1.4),shut=rng.random()<.2,shutc=col(rng,20,110,.2))
    boxes=[]
    def ok(b,g=4):
        if b[0]<x0+3 or b[2]>x1-3: return False
        rl=top+(max(abs(b[0]-ap),abs(b[2]-ap))*sl if gable else 0)
        return b[1]>rl+3 and all(b[2]+g<c[0] or b[0]-g>c[2] or b[3]+g<c[1] or b[1]-g>c[3] for c in boxes)
    floor=zb-rng.uniform(2,16); storey=rng.uniform(2.6,3.1)/RES
    n=rng.integers(0,8)
    if rng.random()<.42:    # garage
        w=rng.choice([4.9,2.6,2.75])/RES*rng.uniform(.95,1.06); h=rng.uniform(2.05,2.4)/RES; x=rng.uniform(x0+5,max(x1-w-5,x0+6)); b=(x,floor-h,x+w,floor)
        if ok(b,6):
            boxes.append(b); c=np.full(3,rng.uniform(170,250)) if rng.random()<.75 else np.clip(wall*rng.uniform(.6,1.2),10,250) ; tr=np.full(3,rng.uniform(190,250)); rect(im,lab,b[0]-3,b[1]-3,b[2]+3,b[3],tr); rect(im,lab,*b,c,3)
            for j in range(1,4): y=b[1]+h*j/4; rect(im,lab,b[0],y-.4,b[2],y+.4,c*rng.uniform(.8,.97),3)
            if rng.random()<.25:
                q=8 if w>80 else 4
                for i in range(q): xx=b[0]+w*(i+.18)/q; rect(im,lab,xx,b[1]+3,xx+w/q*.64,b[1]+h*.22,st['glass'],3)
            if rng.random()<.5: rect(im,lab,b[0],b[1],b[2],b[1]+rng.uniform(2,h*.6),c*rng.uniform(.4,.75),3)
    for q in range(n):
        r=rng.random(); fl=floor-storey*rng.integers(0,3)
        if r<.17:
            w=rng.uniform(.85,1.05)/RES; h=rng.uniform(2.0,2.2)/RES; x=rng.uniform(x0+4,x1-w-4); b=(x,floor-h,x+w,floor)
            if ok(b):
                boxes.append(b); c=col(rng,25,235,.35); rect(im,lab,b[0]-2,b[1]-2,b[2]+2,b[3],st['frame']); rect(im,lab,*b,c,2)
                if rng.random()<.5: rect(im,lab,b[0]+w*.2,b[1]+h*.08,b[2]-w*.2,b[1]+h*rng.uniform(.4,.9),st['glass'],2)
        elif r<.27:
            w=rng.uniform(1.6,2.0)/RES; h=rng.uniform(1.98,2.15)/RES; x=rng.uniform(x0+4,x1-w-4); b=(x,floor-h,x+w,floor)
            if ok(b):
                boxes.append(b); rect(im,lab,*b,st['frame'],4); f=st['fw']*1.3
                for a in (0,1): rect(im,lab,b[0]+w/2*a+f,b[1]+f,b[0]+w/2*(a+1)-f,b[3]-f,st['glass']*rng.uniform(.7,1.4),4)
        else:
            w=rng.uniform(.6,1.15)/RES; h=rng.uniform(.6,1.75)/RES if rng.random()<.3 else rng.uniform(1.25,1.75)/RES; k=int(rng.choice([1,1,1,2,2,3])); gap=rng.uniform(1.0,5)
            x=rng.uniform(x0+4,max(x1-w*k-4,x0+5)); y=fl-2.12/RES*rng.uniform(.9,1.08); 
            if gable and rng.random()<.2: x=ap-w*k/2; y=top+rng.uniform(1.5,4)/RES
            b=(x,y,x+w*k+gap*(k-1),y+h)
            if y+h<zb-3 and ok(b,4+(12 if st['shut'] else 0)):
                boxes.append(b)
                if rng.random()<.6: rect(im,lab,b[0]-2,b[1]-2,b[2]+2,b[3]+2,st['frame'])
                for j in range(k): window(rng,im,lab,x+j*(w+gap),y,w,h,st)
    # things in front of the wall
    for q in range(rng.integers(0,4)):
        r=rng.random()
        if r<.25: x=rng.uniform(x0,x1); w=rng.uniform(1.5,4); rect(im,lab,x,rng.uniform(top,120),x+w,zb,np.full(3,rng.uniform(170,250)),0)
        elif r<.45:
            x,y=rng.uniform(0,S),zb+rng.uniform(-14,5); a,b=rng.uniform(8,28),rng.uniform(6,24); mk=np.zeros((S,S),np.uint8); cv2.ellipse(mk,(int(x),int(y)),(int(a),int(b)),0,0,360,255,-1); mk=mk>0; im[mk]=col(rng,30,110,.15)*[.95,1.05,.7]+rng.normal(0,14,(mk.sum(),1)); lab[mk]=0
        elif r<.62:   # neighbour's roof or a porch roof in front
            y=rng.uniform(60,S); x=rng.uniform(-40,S); w=rng.uniform(50,160); p=np.array([[x,y],[x+w/2,y-rng.uniform(0,60)],[x+w,y+rng.uniform(-10,30)],[x+w,S+9],[x,S+9]],np.int32); 
            if rng.random()<.5: p[3:,1]=(y+rng.uniform(20,50))
            mk=np.zeros((S,S),np.uint8); cv2.fillPoly(mk,[p],255); mk=mk>0; im[mk]=col(rng,30,140,.08)+rng.normal(0,6,(mk.sum(),1)); lab[mk]=0
        elif r<.8:
            x=rng.uniform(x0,x1); w=rng.uniform(1.0,1.8)/RES; c=np.clip(wall*rng.uniform(.8,1.15),0,255); rect(im,lab,x,-5,x+w,zb+5,c,0); rect(im,lab,x+w,-5,x+w+rng.uniform(0,9),zb,c*.6,0)
        else: rect(im,lab,*(lambda x,y:(x,y,x+rng.uniform(8,22),y+rng.uniform(8,22)))(rng.uniform(0,S),zb-20),col(rng,60,190,.05),0)
    keep=lab.copy()
    if rng.random()<.45:   # shadow with a straight edge
        a=rng.uniform(0,np.pi); o=rng.uniform(20,S-20,2); s=((X-o[0])*np.cos(a)+(Y-o[1])*np.sin(a))>0; im=np.where(s[...,None],im*np.array([.42,.48,.58])*rng.uniform(.8,1.5),im)
    if rng.random()<.4:    # bare branches
        ov=im.copy()
        for q in range(rng.integers(3,40)):
            p=rng.uniform(0,S,2); a=rng.uniform(-2.6,-.5); l=rng.uniform(10,90); cv2.line(ov,(int(p[0]),int(p[1])),(int(p[0]+np.cos(a)*l),int(p[1]+np.sin(a)*l)),tuple(col(rng,40,170,.05)),int(rng.integers(1,3)),cv2.LINE_AA)
        im=im+(ov-im)*rng.uniform(.3,.95)
    im=im.astype(np.float32); v=rng.uniform(.0,1.4); im=cv2.GaussianBlur(im,(0,0),sigmaX=rng.uniform(.5,1.3),sigmaY=rng.uniform(.6,1.3)+v*.6)
    if rng.random()<.4: d=rng.integers(0,3,2); im=(im+np.roll(im,tuple(d),(0,1)))/2
    im=im*rng.uniform(.6,1.25)*(1+rng.normal(0,.05,3)); im=np.clip(im+rng.normal(0,rng.uniform(1,6),im.shape),0,255)
    if rng.random()<.5: im=im[:,::-1]; keep=keep[:,::-1]
    # border between openings
    e=np.zeros((S,S),np.uint8)
    return im.astype(np.uint8).copy(),keep.copy()
def norm(im):
    x=im.astype(np.float32); m=x.reshape(-1,3).mean(0).mean(); s=x.std()+12; return (x-m)/s
if __name__=='__main__':
    r=np.random.default_rng(3); a=[make(r) for _ in range(12)]; P=np.array([[0,0,0],[0,255,255],[0,0,255],[0,255,0],[255,0,255]],np.uint8)
    cv2.imwrite('/tmp/y.jpg',np.vstack([np.vstack([np.hstack([x[0][...,::-1] for x in a[k:k+6]]),np.hstack([P[x[1]] for x in a[k:k+6]])]) for k in (0,6)]))
