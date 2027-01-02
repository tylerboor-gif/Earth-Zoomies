# Looks at one finished piece the way the game reads it, with Blender. usage: see.py <folder of the piece, Shared beside it> <out.jpg> ex ey ez tx ty tz [fov] [reach m] [samples] [width]
# Metres east, north from the middle; heights above the ground there. Materials are plain stand-ins for the ones in Unreal.
import sys, struct, numpy as np, cv2, math, preview as V, bpy
from mathutils import Matrix, Euler; from zsm import Models
A=sys.argv; DIR,OUT=A[1:3]; E=np.array([float(v) for v in A[3:9]]); ABS=bool(__import__('os').environ.get('SEE_ABS')); Q0=E[3:5] if ABS else E[:2]; FOV,REACH,SPP,WIDE=[float(a) if a else b for a,b in zip((A[9:13]+['']*4)[:4],(62,170,32,1280))]
def cstr(b,o): n,=struct.unpack_from('<i',b,o); return b[o+4:o+3+n].decode(),o+4+n
def load(m): return m['name'],m['slots'],m['place']*[.01,-.01,.01],m['uv'],m['uv1'],m['colour'][:,[2,1,0,3]]/255.,m['triangles'],m['wears']
KINDS=['soil','asphalt']; LEAF=[((.030,.070,.015),(.085,.155,.030)),((.036,.074,.016),(.110,.172,.036)),((.032,.064,.017),(.088,.142,.034)),((.055,.095,.018),(.150,.210,.040)),((.026,.056,.014),(.080,.135,.030)),((.034,.072,.016),(.095,.165,.034)),((.017,.040,.018),(.045,.085,.032)),((.026,.050,.020),(.070,.110,.042)),((.020,.046,.012),(.060,.115,.026)),((.020,.046,.012),(.060,.115,.026)),((.034,.072,.016),(.095,.165,.034)),((.034,.072,.016),(.095,.165,.034))]
ART=DIR+'/'; TI=cv2.imread(ART+'T_ground_tint.jpg')[...,::-1]/255.; KI=cv2.imread(ART+'T_ground_kind.png')[...,::-1]/255.
def tint(a,uv): h,w=a.shape[:2]; return a[np.clip((uv[:,1]*h).astype(int),0,h-1),np.clip((uv[:,0]*w).astype(int),0,w-1),:3]
def shade(slot,c,uv,uv1):
    lin=np.clip(c[:,:3],0,1)**2.2
    if slot=='leaves': k=np.clip((c[:,3]*16).astype(int),0,13); L=np.array(LEAF+[((.034,.011,.016),(.098,.032,.036)),((.026,.066,.020),(.090,.165,.050))]); t=np.clip(c[:,0]*.55+c[:,1]**2*.5,0,1)[:,None]; lin=L[k,0]+(L[k,1]-L[k,0])*t
    elif slot=='grass': lin=np.array([.052,.108,.020])+(np.array([.125,.190,.045])-[.052,.108,.020])*c[:,2:3]**2; lin=(lin+(np.array([.23,.185,.085])-lin)*c[:,1:2]*.8)*c[:,:1]*1.25
    elif slot in('soil','concrete','asphalt'):
        w=tint(TI,uv1)*2; li=w@[.3,.59,.11]
        if slot=='asphalt': lin=np.array([.185,.182,.172])*np.clip(li,.2,1.4)[:,None]
        elif slot=='concrete': lin=np.array([.47,.435,.37])*lin*(1+.65*(np.clip(w,.45,1.5)-1))
        else:
            lush=np.clip((w[:,1]/np.maximum(w[:,0],.05)-.96)*5,0,1)[:,None]; lin=np.array([.15,.168,.05])+(np.array([.058,.112,.024])-[.15,.168,.05])*np.clip(.35+.65*lush,0,1); lin=lin*(1+.45*(np.clip(li,.45,1.7)-1))[:,None]; m=tint(KI,uv1); S=lambda v:np.clip((v-.38)/.24,0,1)[:,None]
            crop=S(np.minimum(m[:,0],m[:,1])); leaf=np.array([.026,.056,.012])+(np.array([.070,.122,.028])-[.026,.056,.012])*np.clip(.5+(li-1)*1.25,0,1)[:,None]; m=m-np.minimum(m[:,:1],m[:,1:2])*[1,1,0]
            for q,col in ((m[:,1],(.12,.13,.046)),(m[:,2],(.07,.061,.028)),(m[:,0],(.06,.034,.02))): lin=lin+(np.array(col)*(1+.4*(np.clip(li,.45,1.7)-1))[:,None]-lin)*S(q)
            lin=lin+(leaf-lin)*crop
    elif slot=='slab': lin=np.array([.47,.435,.37])*lin
    elif slot in('water','pool'): lin=lin*0+(np.array([.012,.02,.014]) if slot=='water' else [.10,.36,.42])
    elif slot=='carpaint': lin=lin*.86
    elif slot=='carglass': lin=lin*0+.012
    elif slot.startswith('car1'): lin=lin*0+.05
    elif slot.startswith('car4'): lin=lin*0+.35
    return np.c_[lin,np.ones(len(lin))]
V.ROUGH.update(water=.05,pool=.05,carglass=.04,carpaint=.2,leaves=.5,grass=.55); made={}
def mesh(name,sl,p,uv,uv1,c,t,s):
    me=bpy.data.meshes.new(name); C=np.zeros((len(p),4),np.float32)
    for i,q in enumerate(sl):
        u=np.unique(t[s==i]); C[u]=shade(q,c[u],uv[u],uv1[u] if uv1 is not None else None); base='carpaint' if q.startswith('car1') or q.startswith('car4') else q; m=V.mat(base); me.materials.append(m)
        if q in('leaves','grass') and not m.get('t'):
            m['t']=1; b=m.node_tree.nodes['Principled BSDF']; tr=m.node_tree.nodes.new('ShaderNodeBsdfTranslucent'); mx=m.node_tree.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value=.4; a=[n for n in m.node_tree.nodes if n.type=='VERTEX_COLOR'][0]; L=m.node_tree.links; L.new(a.outputs[0],tr.inputs[0]); L.new(b.outputs[0],mx.inputs[1]); L.new(tr.outputs[0],mx.inputs[2]); L.new(mx.outputs[0],m.node_tree.nodes['Material Output'].inputs[0])
        if q=='carpaint' and not m.get('t'): m['t']=1; m.node_tree.nodes['Principled BSDF'].inputs['Coat Weight'].default_value=1
    me.vertices.add(len(p)); me.vertices.foreach_set('co',p.astype(np.float32).ravel()); me.loops.add(t.size); me.loops.foreach_set('vertex_index',t.ravel().astype(np.int32)); me.polygons.add(len(t)); me.polygons.foreach_set('loop_start',np.arange(0,t.size,3,dtype=np.int32)); me.polygons.foreach_set('material_index',s.astype(np.int32)); ca=me.color_attributes.new('c','FLOAT_COLOR','POINT'); ca.data.foreach_set('color',C.ravel()); l=me.uv_layers.new(name='UVMap'); l.data.foreach_set('uv',uv[t.ravel()].astype(np.float32).ravel()); me.update(); return me
L=open(DIR+'/layout.bin','rb').read(); o=4+48+64
for _ in range(4): nc,=struct.unpack_from('<I',L,o); o+=4+24*nc
ng,=struct.unpack_from('<I',L,o); o+=4; need={}
for _ in range(ng):
    nm,o=cstr(L,o); kind,k,reach,n=struct.unpack_from('<BBfI',L,o); o+=10; R=np.frombuffer(L,'<f4',n*7,o).reshape(n,7); D=np.frombuffer(L,'<f4',n*k,o+28*n).reshape(n,k); o+=28*n+4*k*n; d=np.hypot(R[:,0]/100-Q0[0],-R[:,1]/100-Q0[1]); r=dict([(0,REACH+45),(1,REACH+25),(5,REACH+45)]).get(kind,REACH if kind!=2 or R[:,6].size==0 else REACH); i=d<r
    if i.any(): need[nm]=R[i] if kind!=7 else np.c_[R[i],D[i]]
nh,=struct.unpack_from('<I',L,o); o+=4
for _ in range(nh): o+=8+28; _n,o=cstr(L,o); k,=struct.unpack_from('<I',L,o); o+=4+8*k
side,cell=struct.unpack_from('<if',L,o); o+=8; GR=np.frombuffer(L,np.uint8,side*side,o).reshape(side,side); o+=side*side; HZ=np.frombuffer(L,'<i2',side*side,o).reshape(side,side)/100
def ground(x,y): c=int((x+side*cell/200)/(cell/100)); r=int((side*cell/200-y)/(cell/100)); return HZ[r,c]
S=V.reset((205,42),(int(WIDE),int(WIDE*9/16)),int(SPP)); S.render.threads=2; S.cycles.max_bounces=4; S.view_settings.look='AgX - Medium High Contrast'; col=S.collection; n=0; rng=np.random.default_rng(1)
def put(me,x,y,z,yaw=0,pitch=0,sx=1,sz=1): 
    ob=bpy.data.objects.new(me.name,me); ob.matrix_world=Matrix.Translation((x,y,z))@Euler((0,math.radians(-pitch),math.radians(-yaw)),'XYZ').to_matrix().to_4x4()@Matrix.Diagonal((sx,sx,sz,1)); col.objects.link(ob)
import os; BARE=bool(os.environ.get('BARE'))      # only ground and houses, much faster
for f in ('../Shared/Small','../Shared/Kit','../Shared/Trees','Ground','Homes'):
    if not os.path.exists(f'{DIR}/{f}.zsm') or (BARE and f.endswith(('Small','Trees'))): continue
    for m in Models(f'{DIR}/{f}.zsm'):
        nm=m['name']
        if nm in need and need[nm].shape[1]>7:       # from the shared set: in the colours of its house
            a=load(m); new={}; slot=np.zeros(len(a[2]),int); slot[a[6].ravel()]=np.repeat(a[7],3); t_=np.array([q=='trim' for q in a[1]])[slot]; p_=np.array([q=='paint' for q in a[1]])[slot]
            for r in need[nm]:
                w=tuple(np.round(r[7:13],3))
                if w not in new: c=a[5].copy(); c[t_,:3]*=w[:3]; c[p_,:3]*=w[3:]; new[w]=mesh(*a[:5],c,*a[6:])
                put(new[w],r[0]/100,-r[1]/100,r[2]/100,*r[3:7]); n+=1
        elif nm in need:
            me=mesh(*load(m))
            for r in need[nm]: put(me,r[0]/100,-r[1]/100,r[2]/100,*r[3:]); n+=1
        elif nm in('Lawn','Rough'): made[nm]=mesh(*load(m))
near=26; c0=int((E[0]+side*cell/200)/(cell/100)); r0=int((side*cell/200-E[1])/(cell/100)); k=0 if ABS or BARE else int(near/(cell/100)); g=0
for r in range(max(r0-k,0),min(r0+k,side)):
    for c in range(max(c0-k,0),min(c0+k,side)):
        v=GR[r,c]
        if v and math.hypot(r-r0,c-c0)<k: put(made['Lawn' if v==1 else 'Rough'],(c+.5+rng.uniform(-.15,.15))*cell/100-side*cell/200,side*cell/200-(r+.5+rng.uniform(-.15,.15))*cell/100,HZ[r,c],rng.uniform(0,360),0,1.15,rng.uniform(.8,1.2)); g+=1
print(n,'things',g,'patches of grass'); z,z2=(0,0) if ABS else (ground(E[0],E[1]),ground(E[3],E[4])); V.cam((E[0],E[1],z+E[2]),(E[3],E[4],z2+E[5]),FOV); V.shot(OUT)
