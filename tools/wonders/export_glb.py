"""Bakes ambient occlusion into vertex colours and writes a GLB. Usage: export_glb.py in.npz out.glb [ao distance]"""
import sys
import numpy as np
import bpy
d = np.load(sys.argv[1]); v = d['v'][:, [0, 2, 1]] * [1, -1, 1]; f = d['f']
bpy.ops.wm.read_factory_settings(use_empty=True)
m = bpy.data.meshes.new('mesh')
m.vertices.add(len(v)); m.vertices.foreach_set('co', v.astype('f').ravel())
m.loops.add(f.size); m.loops.foreach_set('vertex_index', f.ravel().astype('i'))
m.polygons.add(len(f)); m.polygons.foreach_set('loop_start', np.arange(0, f.size, 3, dtype='i'))
m.update(calc_edges=True); m.shade_smooth()
o = bpy.data.objects.new('mesh', m); s = bpy.context.scene; s.collection.objects.link(o)
c = m.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); m.color_attributes.active_color = c
bpy.context.view_layer.objects.active = o; o.select_set(True)
bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, -.02)); bpy.context.object.select_set(False)
o.select_set(True); bpy.context.view_layer.objects.active = o
w = bpy.data.worlds.new('w'); s.world = w; w.light_settings.distance = float(sys.argv[3]) if len(sys.argv) > 3 else 6
s.render.engine = 'CYCLES'; s.cycles.samples = 48
bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
bpy.ops.export_scene.gltf(filepath=sys.argv[2], use_selection=True, export_format='GLB', export_materials='NONE',
                          export_vertex_color='ACTIVE', export_texcoords=False)
