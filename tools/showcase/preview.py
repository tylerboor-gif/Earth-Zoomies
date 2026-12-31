# Quick look with Blender's path tracer. usage: scene from meshes in world metres
import bpy, numpy as np, math
def reset(sun=(200,36),res=(960,540),spp=48):
    bpy.ops.wm.read_factory_settings(use_empty=True); s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.samples=spp; s.cycles.use_denoising=True; s.render.resolution_x,s.render.resolution_y=res; s.cycles.max_bounces=5; s.render.threads_mode='FIXED'; s.render.threads=4
    w=bpy.data.worlds.new('w'); s.world=w; w.use_nodes=True; nt=w.node_tree; sk=nt.nodes.new('ShaderNodeTexSky')
    for a in ('MULTIPLE_SCATTERING','NISHITA','SINGLE_SCATTERING'):
        try: sk.sky_type=a; break
        except TypeError: pass
    sk.sun_elevation=math.radians(sun[1]); sk.sun_rotation=math.radians(sun[0]); sk.sun_disc=True; sk.sun_size=math.radians(.6); nt.links.new(sk.outputs[0],nt.nodes['Background'].inputs[0]); nt.nodes['Background'].inputs[1].default_value=.12; s.view_settings.view_transform='AgX'; s.view_settings.look='AgX - Medium High Contrast'; return s
_m={}
ROUGH=dict(glass=.04,metal=.35,paint=.45,trim=.5,concrete=.85,frost=.3)
def mat(slot):
    if slot in bpy.data.materials: return bpy.data.materials[slot]
    m=bpy.data.materials.new(slot); m.use_nodes=True; nt=m.node_tree; b=nt.nodes['Principled BSDF']; a=nt.nodes.new('ShaderNodeVertexColor'); a.layer_name='c'
    b.inputs['Roughness'].default_value=ROUGH.get(slot,.9)
    if slot=='glass': b.inputs['Base Color'].default_value=(.02,.025,.03,1); b.inputs['Specular IOR Level'].default_value=.9
    elif slot in('brick','shingle'):
        uv=nt.nodes.new('ShaderNodeUVMap'); t=nt.nodes.new('ShaderNodeTexBrick'); nt.links.new(uv.outputs[0],t.inputs[0]); t.inputs['Scale'].default_value=1
        t.inputs['Brick Width'].default_value,t.inputs['Row Height'].default_value,t.inputs['Mortar Size'].default_value=(.203,.0677,.006) if slot=='brick' else (.17,.14,.004)
        t.inputs['Color1'].default_value=(.82,.82,.82,1); t.inputs['Color2'].default_value=(1.15,1.15,1.15,1); t.inputs['Mortar'].default_value=(1.35,1.35,1.3,1) if slot=='brick' else (.55,.55,.55,1)
        x=nt.nodes.new('ShaderNodeMixRGB'); x.blend_type='MULTIPLY'; x.inputs[0].default_value=1; nt.links.new(a.outputs[0],x.inputs[1]); nt.links.new(t.outputs[0],x.inputs[2]); nt.links.new(x.outputs[0],b.inputs['Base Color'])
    else: nt.links.new(a.outputs[0],b.inputs['Base Color'])
    if slot=='metal': b.inputs['Metallic'].default_value=.6
    return m
def add(parts,name='o',tf=None):
    """parts: slot -> dict p,n,uv,c,t"""
    for slot,e in parts.items():
        me=bpy.data.meshes.new(name+slot); p=e['p'] if tf is None else tf(e['p']); k=len(p); t=e['t']
        me.vertices.add(k); me.vertices.foreach_set('co',p.astype(np.float32).ravel()); me.loops.add(t.size); me.loops.foreach_set('vertex_index',t.ravel().astype(np.int32)); me.polygons.add(len(t)); me.polygons.foreach_set('loop_start',np.arange(0,t.size,3,dtype=np.int32))
        ca=me.color_attributes.new('c','FLOAT_COLOR','POINT'); ca.data.foreach_set('color',e['c'].astype(np.float32).ravel()); uv=me.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv',e['uv'][t.ravel()].astype(np.float32).ravel())
        me.materials.append(mat(slot)); me.update(); o=bpy.data.objects.new(name+slot,me); bpy.context.scene.collection.objects.link(o)
def cam(eye,at,fov=60):
    from mathutils import Vector
    c=bpy.data.cameras.new('c'); c.angle=math.radians(fov); c.clip_end=5000; o=bpy.data.objects.new('c',c); o.location=eye; o.rotation_euler=(Vector(at)-Vector(eye)).to_track_quat('-Z','Y').to_euler(); bpy.context.scene.collection.objects.link(o); bpy.context.scene.camera=o
def shot(f): bpy.context.scene.render.filepath=f; bpy.context.scene.render.image_settings.file_format='JPEG'; bpy.ops.render.render(write_still=True)
