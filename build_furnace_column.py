"""Editable Furnace Column shot for Wreckline. Run with Blender in background."""
from math import cos, pi, sin, tau
from pathlib import Path
from random import Random
import os
import bpy
from mathutils import Vector

PROJECT = Path(__file__).resolve().parent
OUTPUT = PROJECT/'Wreckline Furnace Column.blend'
rng = Random(871027)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 5
scene.cycles.volume_bounces = 2
scene.cycles.volume_step_rate = .77
scene.render.resolution_x = 1440
scene.render.resolution_y = 920
scene.render.resolution_percentage = 100
scene.render.fps = 24
scene.frame_start, scene.frame_end = 1, 94
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

def collection(name):
    group = bpy.data.collections.new(name)
    scene.collection.children.link(group)
    return group


vehicle = collection('01  Arroyo rally car')
stage = collection('02  Red Basin stage')
pyro = collection('03  Furnace volume and field controls')
debris = collection('04  Blast debris and embers')
lighting = collection('05  Lighting and camera')

def move_to(obj, group):
    for existing in list(obj.users_collection):
        existing.objects.unlink(obj)
    group.objects.link(obj)
    return obj


with bpy.data.libraries.load(str(PROJECT/'Wreckline Arroyo 27.blend'), link=False) as (library, local):
    local.objects = library.objects
for obj in local.objects:
    if obj:
        vehicle.objects.link(obj)
car = bpy.data.objects['Wreckline Arroyo 27']
car.location.z = -.247

def key_transform(obj, frame, loc, scale=(1,1,1), rotation=None, linear=False):
    obj.location = loc
    obj.scale = scale
    obj.keyframe_insert(data_path='location', frame=frame)
    obj.keyframe_insert(data_path='scale', frame=frame)
    if rotation is not None:
        obj.rotation_euler = rotation
        obj.keyframe_insert(data_path='rotation_euler', frame=frame)
    if linear:
        for slot in obj.animation_data.action.layers[0].strips[0].channelbags:
            if slot.slot == obj.animation_data.action_slot:
                for curve in slot.fcurves:
                    for key in curve.keyframe_points:
                        key.interpolation = 'LINEAR'


def blast_panel(name, motion):
    panel = bpy.data.objects.get(name) or bpy.data.objects.get(name.replace(' ','_'))
    if panel is not None:
        for frame,loc,rot in motion:
            key_transform(panel,frame,loc,rotation=rot)


blast_panel('Hood assembly',[
    (1,(0,0,0),(0,0,0)),(12,(0,0,0),(0,0,0)),(15,(.00,0,.18),(.06,-.16,-.03)),
    (22,(.34,.19,1.06),(.27,-.42,-.16)),(34,(.94,.59,1.45),(1.12,-.58,-.50)),
    (45,(1.98,1.38,.30),(2.84,-.35,-.69)),(50,(2.24,1.88,.25),(3.05,-.25,-.78)),
    (60,(2.36,2.08,.23),(3.08,-.26,-.82))])
blast_panel('Front bumper assembly',[
    (1,(0,0,0),(0,0,0)),(14,(0,0,0),(0,0,0)),(21,(.13,-.025,.005),(.05,.03,-.01)),
    (37,(.21,-.048,-.11),(.07,.09,-.03)),(52,(.18,-.06,-.13),(.07,.09,-.035))])

# Retain tint before the hit, then remove fractured panes when the debris is emitted.
for name in ['GlassPane_Windshield','GlassPane_DoorL','GlassPane_DoorR']:
    pane=bpy.data.objects.get(name)
    if pane:
        pane.hide_render=False
        pane.keyframe_insert(data_path='hide_render',frame=15)
        pane.hide_render=True
        pane.keyframe_insert(data_path='hide_render',frame=16)


def surface_material(name, color, roughness):
    material=bpy.data.materials.new(name)
    material.diffuse_color=(*color,1)
    material.use_nodes=True
    shader=material.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=(*color,1)
    shader.inputs['Roughness'].default_value=roughness
    return material,shader


sand, sand_shader=surface_material('Red Basin · wind-patterned sand',(.32,.117,.048),.83)
n=sand.node_tree.nodes
l=sand.node_tree.links
large=n.new('ShaderNodeTexNoise')
large.inputs['Scale'].default_value=.72
large.inputs['Detail'].default_value=3.2
mapping=n.new('ShaderNodeTexCoord')
l.new(mapping.outputs['Object'],large.inputs['Vector'])
ramp=n.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].position=.14
ramp.color_ramp.elements[0].color=(.155,.048,.012,1)
ramp.color_ramp.elements[1].position=.83
ramp.color_ramp.elements[1].color=(.54,.205,.063,1)
l.new(large.outputs['Fac'],ramp.inputs[0])
l.new(ramp.outputs[0],sand_shader.inputs['Base Color'])
grain=n.new('ShaderNodeTexNoise')
grain.inputs['Scale'].default_value=31
grain.inputs['Detail'].default_value=2.4
l.new(mapping.outputs['Object'],grain.inputs['Vector'])
bump=n.new('ShaderNodeBump')
bump.inputs['Strength'].default_value=.26
bump.inputs['Distance'].default_value=.060
l.new(grain.outputs['Fac'],bump.inputs['Height'])
l.new(bump.outputs['Normal'],sand_shader.inputs['Normal'])
bpy.ops.mesh.primitive_plane_add(size=350)
ground=move_to(bpy.context.object,stage)
ground.name='Red Basin sand'
ground.data.materials.append(sand)

bpy.ops.import_scene.gltf(filepath=str(PROJECT/'dist/assets/basin-sandstone.glb'))
rocks=[obj for obj in bpy.context.selected_objects if obj.type=='MESH' and '_LOD_' not in obj.name and ' LOD ' not in obj.name]
originals=rocks[:5]
for obj in bpy.context.selected_objects[:]:
    if obj not in originals:
        bpy.data.objects.remove(obj,do_unlink=True)
rock_mat,rock_shader=surface_material('Distant sienna sandstone',(.39,.157,.075),.94)
for i,obj in enumerate(originals):
    move_to(obj,stage)
    obj.name=f'Basin escarpment {i+1:02}'
    obj.location=[(-83,79,-7),(-30,85,-11),(-100,38,-6),(-110,117,-10),(-46,113,-12)][i]
    factor=[.75,.50,.64,.99,.61][i]
    obj.scale=(factor,factor,factor)
    obj.rotation_euler.z=i*.77
    obj.data.materials.clear()
    obj.data.materials.append(rock_mat)

# Wind-rolled lobe controls, editable as objects in the Outliner.
def field(name, keys):
    control=bpy.data.objects.new(name,None)
    pyro.objects.link(control)
    control.empty_display_type='SPHERE'
    control.empty_display_size=1
    control.hide_set(True)
    for frame,position,scale in keys:
        key_transform(control,frame,position,scale)
    return control


tiny=(.007,)*3
plumes=[]
for i in range(7):
    turn=i*2.395
    start=13+i*2
    spread=.25+.46*rng.random()
    px=1.06+cos(turn)*spread
    py=sin(turn)*spread
    lift=.26*i
    plumes.append(field(f'Smoke lobe {i+1:02}',[
        (1,(1.18,0,.94),tiny),
        (start,(px,py,1.11),tiny),
        (start+6,(px,py,1.8+lift),(.91+spread,.79+spread,1.09+spread)),
        (start+18,(px-.21,py+.37,2.47+lift),(.98+spread,.96+spread,1.30+spread)),
        (start+34,(px-.56,py+.79,3.55+lift),(1.17+spread,1.21+spread,1.45+spread)),
        (94,(px-1.51,py+1.61,5.58+lift),(1.31+spread,1.36+spread,1.58+spread))]))
ember_fire=field('Engine-bay fire control',[
    (1,(1.41,0,.66),tiny),(12,(1.41,0,.66),tiny),(16,(1.41,0,.90),(1.03,.65,.68)),
    (24,(1.37,0,1.17),(1.10,.66,1.05)),(35,(1.39,0,.91),(.87,.63,.73)),
    (57,(1.39,0,.91),(.84,.64,.64)),(94,(1.39,0,.86),(.62,.48,.56))])
flash_field=field('Fast ignition control',[
    (1,(1.21,0,1.01),tiny),(12,(1.21,0,1.01),tiny),
    (14,(1.21,-.13,1.42),(1.23,1.03,1.12)),(18,(1.12,-.08,2.32),(1.33,1.14,1.62)),
    (27,(1.03,.13,3.00),(1.04,.99,1.39)),(39,(.83,.22,3.42),tiny)])

bpy.ops.mesh.primitive_cube_add(size=2,location=(.45,.57,3.65))
domain=move_to(bpy.context.object,pyro)
domain.name='Furnace Column · heterogeneous volume domain'
domain.scale=(3.67,3.13,3.73)
domain.hide_render=True
domain.keyframe_insert(data_path='hide_render',frame=11)
domain.hide_render=False
domain.keyframe_insert(data_path='hide_render',frame=12)
domain.display_type='WIRE'
mat=bpy.data.materials.new('Furnace Column · smoke, temperature and flame')
mat.use_nodes=True
domain.data.materials.append(mat)
nodes=mat.node_tree.nodes
nodes.clear()
links=mat.node_tree.links
graph_steps=0

def operation(op,a,b=None,c=None):
    global graph_steps
    node=nodes.new('ShaderNodeMath')
    node.operation=op
    node.location=(-1020+(graph_steps//9)*170,1200-(graph_steps%9)*163)
    graph_steps+=1
    for i,value in enumerate((a,b,c)):
        if value is None:
            continue
        if hasattr(value,'is_output'):
            links.new(value,node.inputs[i])
        else:
            node.inputs[i].default_value=value
    return node.outputs[0]


def value_control(label, keyframes):
    node=nodes.new('ShaderNodeValue')
    node.label=label
    for frame,value in keyframes:
        node.outputs[0].default_value=value
        node.outputs[0].keyframe_insert(data_path='default_value',frame=frame)
    return node.outputs[0]


def envelope(control):
    coordinates=nodes.new('ShaderNodeTexCoord')
    coordinates.label=control.name
    coordinates.object=control
    vector=nodes.new('ShaderNodeVectorMath')
    vector.operation='LENGTH'
    links.new(coordinates.outputs['Object'],vector.inputs[0])
    return operation('SUBTRACT',1,vector.outputs['Value'])


smoke=envelope(plumes[0])
for control in plumes[1:]:
    smoke=operation('SMOOTH_MAX',smoke,envelope(control),.22)
engine=envelope(ember_fire)
ignition=envelope(flash_field)

geometry=nodes.new('ShaderNodeNewGeometry')
wind=nodes.new('ShaderNodeVectorMath')
wind.operation='ADD'
links.new(geometry.outputs['Position'],wind.inputs[0])
for frame,offset in [(1,(0,0,0)),(94,(1.28,-.69,-4.78))]:
    wind.inputs[1].default_value=offset
    wind.inputs[1].keyframe_insert(data_path='default_value',frame=frame)
large=nodes.new('ShaderNodeTexNoise')
large.label='Rolling cauliflower billows'
large.inputs['Scale'].default_value=2.0
large.inputs['Detail'].default_value=4.4
large.inputs['Roughness'].default_value=.61
links.new(wind.outputs[0],large.inputs['Vector'])
small=nodes.new('ShaderNodeTexNoise')
small.label='Frayed flame edges'
small.inputs['Scale'].default_value=5.1
small.inputs['Detail'].default_value=3.1
small.inputs['Roughness'].default_value=.62
links.new(wind.outputs[0],small.inputs['Vector'])
noise=operation('ADD',operation('MULTIPLY',large.outputs['Fac'],.77),operation('MULTIPLY',small.outputs['Fac'],.23))
turbulence=operation('MULTIPLY',operation('SUBTRACT',noise,.53),1.25)
field_strength=operation('SUBTRACT',operation('ADD',smoke,operation('MULTIPLY',turbulence,1.31)),.079)
thickness=operation('MULTIPLY',operation('MAXIMUM',0,field_strength),5.1)
opacity=value_control('Smoke thickness',[(1,0),(13,.03),(20,.52),(30,1),(63,.88),(94,.50)])
fuel=value_control('Fireball cooling',[(1,0),(12,0),(14,8),(17,4.4),(25,2.20),(39,.52),(53,.18),(76,0)])
burn=value_control('Engine fire strength',[(1,0),(12,0),(18,3.6),(27,4.6),(44,2.75),(66,3.62),(94,2.3)])

# Heat follows turbulent fuel pockets. Keeping pockets near the plume surface
# lets the dark smoke occlude them without hiding the orange seams completely.
heat_noise=operation('POWER',operation('MAXIMUM',0,operation('MULTIPLY',operation('SUBTRACT',noise,.498),3.65)),1.39)
fuel_zone=operation('MAXIMUM',0,operation('ADD',ignition,operation('MULTIPLY',turbulence,1.53)))
seams=operation('MULTIPLY',operation('MINIMUM',1,operation('MAXIMUM',0,operation('ADD',.75,operation('MULTIPLY',field_strength,1.05)))),heat_noise)
pocket=operation('MULTIPLY',fuel_zone,operation('ADD',.145,operation('MULTIPLY',heat_noise,1.37)))
fuel_heat=operation('MULTIPLY',operation('ADD',pocket,operation('MULTIPLY',seams,.17)),fuel)
fire_detail=operation('ADD',engine,operation('MULTIPLY',operation('SUBTRACT',small.outputs['Fac'],.53),2.65))
engine_heat=operation('MULTIPLY',operation('POWER',operation('MAXIMUM',0,fire_detail),1.54),burn)
heat=operation('ADD',fuel_heat,engine_heat)
heat_color=nodes.new('ShaderNodeValToRGB')
heat_color.label='Deep ember → orange → white-hot ignition'
stops=heat_color.color_ramp.elements
stops[0].position=.0
stops[0].color=(.065,.002,.0006,1)
stops[1].position=1.
stops[1].color=(1.,.80,.48,1)
for at,color in [(.14,(.64,.043,.0022,1)),(.33,(1.,.137,.007,1)),(.62,(1.,.31,.037,1))]:
    stops.new(at).color=color
links.new(operation('MULTIPLY',heat,.29),heat_color.inputs[0])

volume=nodes.new('ShaderNodeVolumePrincipled')
volume.label='Self-shadowed smoke and radiant fuel'
volume.location=(930,470)
volume.inputs['Color'].default_value=(.075,.065,.065,1)
volume.inputs['Anisotropy'].default_value=.27
links.new(operation('MULTIPLY',thickness,opacity),volume.inputs['Density'])
links.new(heat_color.outputs['Color'],volume.inputs['Emission Color'])
links.new(operation('MULTIPLY',heat,1.85),volume.inputs['Emission Strength'])
out=nodes.new('ShaderNodeOutputMaterial')
out.location=(1160,470)
links.new(volume.outputs['Volume'],out.inputs['Volume'])

# Paint chars in place around the engine bay, preserving the original textures.
scorched={}
for obj in vehicle.objects:
    if obj.type!='MESH':
        continue
    for slot in obj.material_slots:
        source=slot.material
        if source is None or not source.use_nodes or not any(word in source.name for word in
                ('enamel','charcoal','steel','primer','Reflector')):
            continue
        if source not in scorched:
            char=source.copy()
            char.name=source.name+' · heat damage'
            tree=char.node_tree
            shader=tree.nodes.get('Principled BSDF')
            if shader is None:
                continue
            source_rgb=shader.inputs['Base Color']
            mix=tree.nodes.new('ShaderNodeMixRGB')
            mix.label='Animated soot and blistered paint'
            if source_rgb.is_linked:
                tree.links.new(source_rgb.links[0].from_socket,mix.inputs[1])
            else:
                mix.inputs[1].default_value=source_rgb.default_value
            mix.inputs[2].default_value=(.025,.018,.016,1)
            position=tree.nodes.new('ShaderNodeNewGeometry')
            distance=tree.nodes.new('ShaderNodeVectorMath')
            distance.operation='DISTANCE'
            distance.inputs[1].default_value=(1.26,0,.93)
            tree.links.new(position.outputs['Position'],distance.inputs[0])
            falloff=tree.nodes.new('ShaderNodeMapRange')
            falloff.inputs['From Min'].default_value=.38
            falloff.inputs['From Max'].default_value=2.63
            falloff.inputs['To Min'].default_value=1
            falloff.inputs['To Max'].default_value=0
            tree.links.new(distance.outputs['Value'],falloff.inputs['Value'])
            amount=tree.nodes.new('ShaderNodeMath')
            amount.operation='MULTIPLY'
            tree.links.new(falloff.outputs['Result'],amount.inputs[0])
            for frame,strength in [(1,0),(14,0),(24,.54),(52,.92),(94,1)]:
                amount.inputs[1].default_value=strength
                amount.inputs[1].keyframe_insert(data_path='default_value',frame=frame)
            tree.links.new(amount.outputs[0],mix.inputs[0])
            tree.links.new(mix.outputs[0],source_rgb)
            scorched[source]=char
        slot.material=scorched[source]

# Small emissive fragments have ballistic motion and visible metal forms.
steel,steel_shader=surface_material('Thrown scraps · cooling steel',(.105,.072,.043),.47)
steel_shader.inputs['Metallic'].default_value=.64
steel_shader.inputs['Emission Color'].default_value=(1,.22,.009,1)
ember_materials=[]
for i in range(4):
    shard_mat=steel.copy()
    shard_mat.name=f'Flying embers · cooling group {i+1}'
    emission=shard_mat.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength']
    for frame,val in [(1,0),(13,0),(16,6.5),(29+i*4,3.1),(58+i*6,0),(94,0)]:
        emission.default_value=val
        emission.keyframe_insert(data_path='default_value',frame=frame)
    ember_materials.append(shard_mat)

for i in range(72):
    start=rng.randrange(13,19)
    location=Vector((1.26+rng.uniform(-.37,.38),rng.uniform(-.41,.41),.91+rng.uniform(-.08,.43)))
    angle=rng.uniform(0,tau)
    velocity=Vector((cos(angle)*rng.uniform(1.1,8.4),sin(angle)*rng.uniform(1.1,7.8),rng.uniform(2.5,10.5)))
    size=rng.uniform(.014,.048) if i<64 else rng.uniform(.056,.10)
    bary=rng.uniform(0,1)
    mesh=bpy.data.meshes.new(f'Scrap shape {i:02}')
    mesh.from_pydata([(-1,-.7,-.12),(1,-.28,.1),(.32,.72,bary*.33),(-.29,.11,.42)],[],
                     [(0,2,1),(0,1,3),(1,2,3),(2,0,3)])
    mesh.materials.append(ember_materials[i%4])
    bit=bpy.data.objects.new(f'Ejected steel {i+1:02}',mesh)
    debris.objects.link(bit)
    key_transform(bit,start-1,location,tiny,rotation=(0,0,0))
    key_transform(bit,start,location,(size,size,size),rotation=(0,0,0))
    spin=Vector((rng.uniform(-14,14),rng.uniform(-13,13),rng.uniform(-17,17)))
    for frame in range(start+2,80,2):
        seconds=(frame-start)/24
        pos=location+velocity*seconds
        pos.z-=4.905*seconds**2
        if pos.z<.035:
            pos.z=.033
            key_transform(bit,frame,pos,(size,size,size),rotation=spin*seconds,linear=True)
            break
        key_transform(bit,frame,pos,(size,size,size),rotation=spin*seconds,linear=True)

world=bpy.data.worlds.new('Clear blue desert sky')
world.use_nodes=True
scene.world=world
sky=world.node_tree.nodes.new('ShaderNodeTexSky')
sky.sky_type='MULTIPLE_SCATTERING'
sky.sun_elevation=.49
sky.sun_rotation=2.06
sky.sun_disc=False
world.node_tree.links.new(sky.outputs['Color'],world.node_tree.nodes['Background'].inputs[0])
world.node_tree.nodes['Background'].inputs['Strength'].default_value=.24
sun=bpy.data.lights.new('Low amber sun','SUN')
sun.energy=2.35
sun.angle=.05
sun.color=(1,.68,.46)
sun_obj=bpy.data.objects.new(sun.name,sun)
lighting.objects.link(sun_obj)
sun_obj.rotation_euler=Vector((-.41,.64,-.56)).to_track_quat('-Z','Y').to_euler()

light=bpy.data.lights.new('Firelight on the bodywork','POINT')
light.color=(1,.19,.027)
light.shadow_soft_size=.55
light_obj=bpy.data.objects.new(light.name,light)
lighting.objects.link(light_obj)
light_obj.location=(1.35,-.11,1.28)
for frame,energy in [(1,0),(12,0),(14,1440),(18,880),(25,470),(36,230),(53,98),(68,152),(94,80)]:
    light.energy=energy
    light.keyframe_insert(data_path='energy',frame=frame)

camera_data=bpy.data.cameras.new('Furnace Column camera')
camera_data.lens=55
camera=bpy.data.objects.new(camera_data.name,camera_data)
lighting.objects.link(camera)
scene.camera=camera
for frame in (1,15,31,94):
    t=(frame-1)/93
    camera.location=(7.70+t*.52,-11.92+t*.44,2.89+t*.57)
    aim=Vector((.32,.02,2.03+.56*t))
    camera.rotation_euler=(aim-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.keyframe_insert(data_path='location',frame=frame)
    camera.keyframe_insert(data_path='rotation_euler',frame=frame)

for frame,name in [(1,'Before ignition'),(13,'Ignition'),(24,'Furnace plume'),(45,'Cooling smoke'),(68,'Lingering engine fire')]:
    scene.timeline_markers.new(name,frame=frame)

scene.frame_set(24)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.region_3d.view_perspective='CAMERA'
bpy.ops.file.pack_all()
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(OUTPUT))

if os.environ.get('WRECKLINE_FURNACE_PROOF'):
    scene.frame_set(24)
    scene.render.resolution_percentage=44
    scene.cycles.samples=21
    scene.render.filepath=os.environ['WRECKLINE_FURNACE_PROOF']
    bpy.ops.render.render(write_still=True)
