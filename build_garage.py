"""Model the Wreckline garage and render the menu artwork in Blender."""
from math import atan2, cos, pi, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parent
rng = Random(274)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

with bpy.data.libraries.load(str(root/'Wreckline Arroyo 27.blend'), link=False) as (source,destination):
    destination.objects = source.objects
cars = bpy.data.collections.new('Arroyo 27')
scene.collection.children.link(cars)
for obj in destination.objects:
    if obj:
        cars.objects.link(obj)
car = bpy.data.objects['Wreckline Arroyo 27']
car.location.z = -.236
car.rotation_euler.z = -.10
for mat in bpy.data.materials:
    if mat.name.startswith('Frosted headlamp') and mat.use_nodes:
        mat.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = .035

def material(name,color,roughness=.54,metallic=0):
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(*color,1)
    mat.use_nodes=True
    shader=mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=(*color,1)
    shader.inputs['Roughness'].default_value=roughness
    shader.inputs['Metallic'].default_value=metallic
    return mat


def surface_noise(mat,palette,scale,bump_amount=.08):
    nodes=mat.node_tree.nodes
    links=mat.node_tree.links
    shader=nodes.get('Principled BSDF')
    coords=nodes.new('ShaderNodeTexCoord')
    mottling=nodes.new('ShaderNodeTexNoise')
    mottling.inputs['Scale'].default_value=scale
    mottling.inputs['Detail'].default_value=4.6
    mottling.inputs['Roughness'].default_value=.67
    links.new(coords.outputs['Object'],mottling.inputs['Vector'])
    colors=nodes.new('ShaderNodeValToRGB')
    colors.color_ramp.elements[0].position=.18
    colors.color_ramp.elements[0].color=(*palette[0],1)
    colors.color_ramp.elements[1].position=.83
    colors.color_ramp.elements[1].color=(*palette[1],1)
    links.new(mottling.outputs['Fac'],colors.inputs[0])
    links.new(colors.outputs['Color'],shader.inputs['Base Color'])
    stipple=nodes.new('ShaderNodeTexNoise')
    stipple.inputs['Scale'].default_value=32
    stipple.inputs['Detail'].default_value=2.6
    links.new(coords.outputs['Object'],stipple.inputs['Vector'])
    bump=nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value=bump_amount
    bump.inputs['Distance'].default_value=.074
    links.new(stipple.outputs['Fac'],bump.inputs['Height'])
    links.new(bump.outputs['Normal'],shader.inputs['Normal'])

floor=material('Sealed workshop concrete',(.118,.116,.103),.34)
surface_noise(floor,[(.072,.074,.073),(.165,.148,.122)],1.15,.24)
wall=material('Mottled cement blocks',(.14,.149,.135),.91)
surface_noise(wall,[(.086,.099,.096),(.24,.224,.17)],2.65,.25)
beam=material('Blackened structural steel',(.034,.039,.036),.53,.63)
aluminum=material('Brushed metal and galvanized conduit',(.27,.31,.32),.42,.7)
door=material('Patinated sliding shutters',(.083,.12,.116),.63,.46)
surface_noise(door,[(.044,.062,.057),(.17,.208,.182)],2.6,.11)
orange=material('Ochre enamel paint',(.48,.208,.017),.5,.31)
surface_noise(orange,[(.22,.10,.012),(.64,.32,.027)],5,.10)
red=material('Oxide red tool cabinet',(.26,.041,.023),.41,.22)
tire=material('Shop tire rubber',(.019,.021,.020),.85)
wood=material('Oiled bench timber',(.23,.111,.059),.72)
surface_noise(wood,[(.092,.048,.023),(.34,.167,.074)],3.2,.28)
hazard=material('Scuffed bay markings',(.46,.238,.021),.58)
surface_noise(hazard,[(.18,.093,.015),(.61,.34,.036)],15,.15)
stencil=material('Faded warm lettering',(.69,.63,.474),.87)
worklight=material('Fluorescent glass',(.82,.71,.48),.25)
worklight_shader=worklight.node_tree.nodes.get('Principled BSDF')
worklight_shader.inputs['Emission Color'].default_value=(1,.78,.40,1)
worklight_shader.inputs['Emission Strength'].default_value=2.7


def box(name,loc,size,mat,edge=.018):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    obj=bpy.context.object
    obj.name=name
    obj.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    obj.data.materials.append(mat)
    if edge:
        bevel=obj.modifiers.new('Machined edge','BEVEL')
        bevel.width= min(edge,min(size)*.30)
        bevel.segments=2
        obj.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return obj


def pipe(name,a,b,radius,mat,segments=12):
    start,end=Vector(a),Vector(b)
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments,radius=radius,depth=(end-start).length,location=(start+end)*.5)
    obj=bpy.context.object
    obj.name=name
    obj.rotation_euler=(end-start).to_track_quat('Z','Y').to_euler()
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth=len(face.vertices)==4
    return obj


def stencil_text(label,loc,scale,mat):
    data=bpy.data.curves.new(label,'FONT')
    data.body=label
    data.align_x='CENTER'
    data.align_y='CENTER'
    data.size=scale
    data.extrude=.001
    data.materials.append(mat)
    obj=bpy.data.objects.new(label,data)
    scene.collection.objects.link(obj)
    obj.location=loc
    obj.rotation_euler.x=pi/2


box('Garage slab',(0,0,-.112),(27,20,.22),floor,.02)
box('Rear wall mortar bed',(0,5.24,2.81),(26,.18,5.65),beam)
for row in range(12):
    for i in range(23):
        x=(i-11)*1.05+(row%2)*.525
        if abs(x)<3.85 and row<9:
            continue
        block=box('Poured masonry block',(x,5.12,(row+.5)*.465),(1.035,.11,.45),wall,.016)
box('Left wall',(-12.1,1,2.81),(.26,8.4,5.65),wall)
box('Right wall',(12.1,1,2.81),(.26,8.4,5.65),wall)
box('Roller door backing',(0,5.03,1.96),(7.75,.20,3.94),door,.025)
for i in range(26):
    z=.094+i*.149
    box('Rolled shutter slat',(0,4.904,z),(7.78,.112,.144),door,.025)
    if i%3==0:
        box('Shutter folded lower edge',(0,4.843,z-.043),(7.75,.025,.022),aluminum,.005)
for x in [-3.965,3.965]:
    box('Doorway upright',(x,4.72,2.17),(.27,.41,4.36),beam,.033)
    for z in [.35,1.14,1.93,2.72,3.51]:
        box('Shutter guide fastener',(x,4.487,z),(.062,.038,.066),aluminum,.009)
box('Doorway header',(0,4.80,4.095),(8.31,.42,.30),beam,.035)
box('Bay designation plate',(0,4.564,4.09),(1.43,.055,.234),orange,.011)
stencil_text('SERVICE   01',(0,4.530,4.09),.143,beam)
pipe('Exposed fire line',(-11.8,4.68,4.71),(11.8,4.68,4.71),.055,red)
pipe('Electrical conduit',(-11.8,4.60,4.90),(11.8,4.60,4.90),.028,aluminum)
for x in [-9.7,-6.8,-3.5,0,3.5,6.8,9.7]:
    pipe('Conduit mounting strap',(x,4.66,4.63),(x,4.66,4.79),.077,beam)
for x in [-10,-7,-4,0,4,7,10]:
    box('Overhead crossmember',(x,0,5.30),(.21,12,.40),beam)
    box('Beam flange',(x,0,5.065),(.36,12,.075),beam)
for x in [-10.8,-5.8,5.8,10.8]:
    box('Wall support column',(x,4.62,2.64),(.22,.51,5.3),beam,.022)
    box('Column foot',(x,4.62,.058),(.40,.63,.12),beam,.025)

# The bay stripes and drain sit flush with the floor.
for y in [-1.96,1.96]:
    box('Bay boundary stripe',(0,y,.001),(7.4,.071,.007),hazard,.001)
for x in [-3.69,3.69]:
    for y in [-1.67,1.67]:
        box('Bay end cap',(x,y,.002),(.074,.51,.007),hazard,.001)
box('Slotted trench channel',(0,3.75,.008),(10.4,.25,.013),beam,.003)
for i in range(115):
    box('Drain grating',(i*.087-4.96,3.75,.019),(.031,.233,.008),aluminum,.002)

# Workbenches and pegboard are modeled as separate editable parts.
box('Bench top',(-7.25,4.06,1.05),(4.4,1.08,.15),wood,.03)
box('Workbench lower shelf',(-7.25,4.06,.26),(4.06,.88,.075),beam,.021)
for x in [-9.29,-5.23]:
    for y in [3.67,4.45]:
        box('Workbench square leg',(x,y,.55),(.105,.105,1.10),beam)
box('Perforated tool backboard',(-7.18,4.96,1.94),(4.46,.08,1.5),door,.018)
for i in range(11):
    x=-9.19+i*.375
    length=.25+rng.random()*.29
    pipe('Hanging wrench',(x,4.895,2.28),(x-.074,4.858,2.28-length),.018,aluminum,8)
    pipe('Ring wrench end',(x-.074,4.891,2.28-length),(x-.074,4.834,2.28-length),.039,aluminum,10)
for i in range(5):
    box('Small parts bin',(-8.9+i*.49,4.35,1.22),(.39,.47,.21),red,.024)
box('Rolling cabinet shell',(-5.74,3.81,.58),(.87,.73,1.08),red,.043)
for i in range(6):
    z=.25+i*.143
    box('Drawer face',(-5.74,3.427,z),(.80,.043,.128),red,.013)
    box('Drawer pull',(-5.74,3.398,z+.035),(.61,.052,.038),aluminum,.007)

for i in range(3):
    x=6.7+i*1.34
    box('Tall steel locker',(x,4.39,1.52),(1.28,.78,3.02),door,.024)
    box('Locker inset face',(x,3.993,1.54),(1.197,.032,2.83),door,.018)
    box('Locker handle',(x+.404,3.966,1.53),(.07,.08,.245),aluminum,.016)
    for slot in range(6):
        box('Locker vent',(x,3.968,2.32+slot*.079),(.69,.024,.025),beam,.005)

# Spare tires and shop jack.
for i in range(4):
    bpy.ops.mesh.primitive_torus_add(major_radius=.276,minor_radius=.124,major_segments=32,minor_segments=12,
                                     location=(5.48,2.99,.129+i*.235))
    spare=bpy.context.object
    spare.name='Stack of spare rally tires'
    spare.data.materials.append(tire)
    for face in spare.data.polygons:
        face.use_smooth=True
for i in range(2):
    box('Floor jack side plate',(4.77,1.57+i*.26,.102),(.66,.077,.172),orange,.026)
pipe('Jack handle',(4.61,1.70,.24),(4.19,1.70,.92),.034,aluminum)

for x in [-5.0,0,5.0]:
    box('Suspended lamp housing',(x,1.68,4.64),(2.14,.38,.118),beam,.024)
    for y in [1.60,1.76]:
        box('Warm fluorescent diffuser',(x,y,4.568),(1.98,.055,.042),worklight,.012)
    for xx in [x-.78,x+.78]:
        pipe('Light suspension',(xx,1.68,4.7),(xx,1.68,5.2),.013,aluminum)

def area(name,pos,aim,power,color,size,short=None):
    light=bpy.data.lights.new(name,'AREA')
    light.energy=power
    light.color=color
    light.shape='RECTANGLE' if short else 'DISK'
    light.size=size
    if short:
        light.size_y=short
    obj=bpy.data.objects.new(name,light)
    scene.collection.objects.link(obj)
    obj.location=pos
    obj.rotation_euler=(Vector(aim)-obj.location).to_track_quat('-Z','Y').to_euler()

world=bpy.data.worlds.new('Garage ambient')
world.use_nodes=True
world.node_tree.nodes.get('Background').inputs[0].default_value=(.125,.17,.19,1)
world.node_tree.nodes.get('Background').inputs[1].default_value=.19
scene.world=world
area('Warm hero softbox',(1.05,-2.19,4.63),(0,0,.7),980,(1,.73,.43),4.2,2.4)
area('Cool bay edge',(-2.68,2.10,3.72),(0,0,.92),1120,(.21,.57,.86),3.2,1.65)
area('Soft neutral front fill',(4.36,-5.36,2.81),(0,0,.89),410,(.77,.85,1),4.1)
area('Bench work light',(-7.1,3.42,3.03),(-7.3,4.2,.9),175,(1,.467,.183),2.2,.48)
area('Locker kicker',(7.3,3.0,2.92),(7.6,4.6,1.6),240,(.47,.66,.65),2.35)
area('Shutter wash',(.7,3.4,4.41),(.2,5.12,2.6),430,(.40,.68,.88),4.7,1.1)

def camera(location,target,lens):
    data=bpy.data.cameras.new('Garage camera')
    data.lens=lens
    obj=bpy.data.objects.new('Garage camera',data)
    scene.collection.objects.link(obj)
    obj.location=location
    obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()
    scene.camera=obj
    return obj

view=camera((6.9,-10.1,3.03),(.04,.13,1.30),54)
scene.render.engine='CYCLES'
scene.cycles.device='CPU'
scene.cycles.samples=36
scene.cycles.use_denoising=True
scene.cycles.max_bounces=5
scene.render.resolution_x=1680
scene.render.resolution_y=1016
scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.view_settings.exposure=.25
scene.render.image_settings.file_format='JPEG'
scene.render.image_settings.quality=92
scene.render.filepath=str(root/'garage-render.jpg')
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.region_3d.view_perspective='CAMERA'
bpy.ops.file.pack_all()
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'Wreckline Garage.blend'))
