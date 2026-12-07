"""Model and keyframe the Arroyo's critical-hit fireball for the WebGL race."""
from math import cos, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
scene.frame_end = 58
rng = Random(2704)


def flame(name, rgb, energy):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb, 1)
    shader.inputs['Emission Color'].default_value = (*rgb, 1)
    shader.inputs['Emission Strength'].default_value = energy
    return mat


gold = flame('Hot gold', (1, .44, .035), 2.7)
orange = flame('Burnt orange', (.93, .13, .012), 1.25)
white = flame('Core white', (1, .83, .47), 4.8)
shock = flame('Sand shock rim', (.65, .23, .05), .78)
soot = flame('Charcoal vapor', (.135, .087, .068), 0)


def key(obj, frame, position, scale):
    obj.location = position
    obj.scale = scale
    obj.keyframe_insert(data_path='location', frame=frame)
    obj.keyframe_insert(data_path='scale', frame=frame)


def lobe(name, mat, angle, stretch, reach, delay, size, smoke=False):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1.16)
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = True
    outward = Vector((cos(angle)*reach, sin(angle)*reach, stretch))
    key(obj, 1, (0,0,.05), (.001,)*3)
    key(obj, delay, (0,0,.05), (.001,)*3)
    key(obj, delay+(10 if smoke else 4), outward*(.49 if smoke else .67),
        (size*(.95 if smoke else 1.15),size*.86,size*1.18))
    key(obj, delay+(24 if smoke else 11), outward, (size*1.23,size,size*1.37))
    key(obj,58 if smoke else delay+24,outward*1.51,
        (size*1.61,size*1.35,size*1.40) if smoke else (.001,)*3)


lobe('Core ignition', white, 0, .87, .13, 2, 1.45)
for i in range(7):
    lobe(f'Flame pocket {i+1:02}', gold if i%3 else orange, tau*i/7+rng.uniform(-.24,.24),
         rng.uniform(.79,2.93),rng.uniform(1.07,2.06),rng.randrange(2,7),rng.uniform(.78,1.28))
for i in range(4):
    lobe(f'Smoke roll {i+1:02}',soot,tau*i/4+.24,rng.uniform(2.4,4.22),
         rng.uniform(.92,1.72),5+i,rng.uniform(.98,1.46),True)

bpy.ops.mesh.primitive_torus_add(major_radius=1,minor_radius=.024,major_segments=64,minor_segments=6)
ring=bpy.context.object
ring.name='Expanding pressure ring'
ring.data.materials.append(shock)
key(ring,1,(0,0,-.27),(.04,.04,.6))
key(ring,7,(0,0,-.31),(2.65,2.65,.77))
key(ring,18,(0,0,-.38),(5.8,5.8,.04))
key(ring,34,(0,0,-.38),(6.1,6.1,.001))

scene.frame_set(1)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'Wreckline Critical Blast.blend'))
bpy.ops.export_scene.gltf(filepath=str(root/'dist/assets/critical-blast.glb'),
                          export_animations=True,export_animation_mode='SCENE')
