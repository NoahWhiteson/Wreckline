"""Export the editable garage as a batched glTF plus its authored light rig."""
from collections import defaultdict
from pathlib import Path
import json

import bpy
from mathutils import Vector

project=Path(__file__).resolve().parent
assets=project/'dist/assets'
def three(vector):
    return [round(vector.x,5),round(vector.z,5),round(-vector.y,5)]

scene=bpy.context.scene
car=bpy.data.objects['Wreckline Arroyo 27']
bounds=set([car,*car.children_recursive])
lights=[]
for obj in scene.objects:
    if obj.type!='LIGHT' or obj.data.type!='AREA':
        continue
    light=obj.data
    direction=obj.matrix_world.to_quaternion()@Vector((0,0,-1))
    lights.append({
        'name':obj.name,
        'position':three(obj.matrix_world.translation),
        'target':three(obj.matrix_world.translation+direction),
        'color':list(light.color),
        'power':light.energy,
        'width':light.size,
        'height':light.size_y if light.shape=='RECTANGLE' else light.size
    })
camera=scene.camera
settings={
    'lights':lights,
    'camera':{'position':three(camera.location),
              'target':three(Vector((.04,.13,1.30))), 'lens':camera.data.lens},
    'car':{'position':three(car.location),'yaw':car.rotation_euler.z},
    'materials':{}
}

def read_surface(mat):
    if not mat.use_nodes:
        return
    nodes=mat.node_tree.nodes
    ramps=[node for node in nodes if node.type=='VALTORGB']
    noises=[node for node in nodes if node.type=='TEX_NOISE']
    bumps=[node for node in nodes if node.type=='BUMP']
    if not ramps or not noises or not bumps:
        return
    stops=ramps[0].color_ramp.elements
    settings['materials'][mat.name]={
        'dark':list(stops[0].color)[:3],
        'light':list(stops[-1].color)[:3],
        'scale':noises[0].inputs['Scale'].default_value,
        'relief':bumps[0].inputs['Strength'].default_value,
    }

# Evaluate authored bevels and text before batching. Material groups stay
# editable in the source scene and become one draw call per surface in glTF.
depsgraph=bpy.context.evaluated_depsgraph_get()
batches=defaultdict(list)
for obj in list(scene.objects):
    if obj in bounds or obj.type not in {'MESH','FONT','CURVE'}:
        continue
    evaluated=obj.evaluated_get(depsgraph)
    mesh=bpy.data.meshes.new_from_object(evaluated,depsgraph=depsgraph)
    if not mesh.materials:
        bpy.data.meshes.remove(mesh)
        continue
    mat=mesh.materials[0]
    read_surface(mat)
    mesh.transform(obj.matrix_world)
    batch=bpy.data.objects.new(mat.name,mesh)
    scene.collection.objects.link(batch)
    batches[mat.name].append(batch)

exported=[]
for name,parts in batches.items():
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts: part.select_set(True)
    bpy.context.view_layer.objects.active=parts[0]
    if len(parts)>1:
        bpy.ops.object.join()
    result=bpy.context.view_layer.objects.active
    result.name=name
    exported.append(result)
bpy.ops.object.select_all(action='DESELECT')
for part in exported: part.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(assets/'garage-stage.glb'),use_selection=True,
                          export_animations=False)
(assets/'garage-lighting.json').write_text(json.dumps(settings,separators=(',',':'))+'\n')
