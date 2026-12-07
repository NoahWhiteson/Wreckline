"""Model the Track Tape buggy and its detachable assemblies in Blender."""
import bpy
from math import cos, sin, pi
from mathutils import Vector
from pathlib import Path

root=Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name,value,rough=.74):
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(*value,1)
    mat.use_nodes=True
    bsdf=mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value=(*value,1)
    bsdf.inputs['Roughness'].default_value=rough
    return mat

paint=material('Petrol turquoise enamel',(.008,.58,.43),.44)
shade=material('Deep purple cage',(.035,.027,.094))
rubber=material('Violet tire rubber',(.077,.058,.12))
lugs=material('Violet tread blocks',(.106,.080,.15))
cream=material('Warm ivory',(.99,.76,.34),.56)
mark=material('Painted cream',(.93,.91,.53))
purple=material('Ultraviolet driver suit',(.22,.046,.58),.55)
visor=material('Cherry-black visor',(.035,.012,.07),.24)
orange=material('Safety orange enamel',(1,.18,.023))
red=material('Solid red lights',(.91,.03,.035))

def empty(name,parent=None,at=(0,0,0)):
    obj=bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(obj)
    obj.parent=parent
    obj.location=at
    return obj

def mount(obj,name,material,parent):
    obj.name=name
    obj.parent=parent
    obj.data.materials.append(material)
    return obj

def mesh(name,points,faces,material,parent):
    data=bpy.data.meshes.new(name)
    data.from_pydata(points,[],faces)
    data.update()
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    return mount(obj,name,material,parent)

def block(name,loc,size,mat,parent,angle=(0,0,0),edge=.045):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o=mount(bpy.context.object,name,mat,parent)
    o.dimensions=size
    o.location=loc
    o.rotation_euler=angle
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    bevel=o.modifiers.new('Rounded arcade silhouette','BEVEL')
    bevel.width=edge
    bevel.segments=2
    o.modifiers.new('Weighted faces','WEIGHTED_NORMAL')
    return o

def tube(name,a,b,r,material,parent,n=10,r2=None):
    a,b=Vector(a),Vector(b)
    length=b-a
    bpy.ops.mesh.primitive_cone_add(vertices=n,radius1=r,radius2=r if r2 is None else r2,depth=length.length)
    o=mount(bpy.context.object,name,material,parent)
    o.location=(a+b)*.5
    o.rotation_euler=length.to_track_quat('Z','Y').to_euler()
    for face in o.data.polygons: face.use_smooth=len(face.vertices)==4
    return o

def oval(name,loc,scale,material,parent):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=22,ring_count=11,radius=1)
    o=mount(bpy.context.object,name,material,parent)
    o.location=loc
    o.scale=scale
    for face in o.data.polygons: face.use_smooth=True
    return o

buggy=empty('Track Tape Buggy')
body=empty('Sprung chassis',buggy)
hood=empty('Hood assembly',body)
front=empty('Front bumper assembly',body)
rear=empty('Rear fascia assembly',body)
doors={s:empty('Left door assembly' if s<0 else 'Right door assembly',body) for s in [-1,1]}
block('Guarded belly',(-.05,0,.65),(3.67,1.57,.30),shade,body)
block('High short bonnet',(1.41,0,1.26),(1.31,1.67,.31),paint,hood,(0,.105,0),.095)
block('Cream bonnet stripe',(1.45,0,1.414),(.97,.13,.02),mark,hood,(0,.105,0),.01)
block('Front skid beam',(2.13,0,.84),(.30,1.95,.28),shade,front,(0,-.1,0),.075)
block('Nose panel',(2.05,0,1.06),(.16,1.71,.38),paint,front,edge=.075)
block('Rear deck',(-1.66,0,1.16),(1.13,1.62,.27),paint,rear,edge=.08)
block('Rear crash rail',(-2.20,0,.80),(.23,1.95,.30),shade,rear,edge=.07)
block('Rear wing',(-1.98,0,1.82),(.25,1.72,.13),paint,rear,(0,-.22,0),.05)
for side in [-1,1]:
    door=doors[side]
    block('Wide door skin',(-.13,side*.865,1.06),(1.51,.18,.60),paint,door,(0,-.10,0),.092)
    block('Lower rocker',(-.13,side*.944,.76),(1.41,.115,.155),shade,door,(0,-.10,0),.025)
    lightning=[(-.71,1.175),(-.04,1.22),(-.18,1.05),(.52,1.10),(-.32,.84),(-.16,1.02),(-.70,.96)]
    verts=[(x,side*.960,z) for x,z in lightning]
    mesh('Lightning livery',verts,[(5,6,0),(0,1,2),(0,2,5),(2,3,5),(3,4,5)],mark,door)
    for x in [-1.53,1.48]:
        zshift=.03 if x>0 else 0
        block('Top fender',(x,side*.97,1.34+zshift),(.90,.42,.17),paint,hood if x>0 else rear,(0,-.105 if x<0 else .105,0),.097)
        for slope in [-1,1]:
            block('Angled fender',(x+slope*.42,side*.968,1.215+zshift),(.38,.40,.15),paint,hood if x>0 else rear,(0,slope*.61,0),.058)
        tube('Shock housing',(x-.17,side*.73,1.225),(x+.10,side*.94,.65),.096,shade,body,12)
        tube('Golden damper',(x-.15,side*.73,1.17),(x+.08,side*.96,.66),.050,cream,body,9)
    a=(-1.64,side*.78,1.24)
    b=(-.57,side*.66,2.04)
    c=(.28,side*.65,2.04)
    d=(.91,side*.79,1.26)
    for i,j in [(a,b),(b,c),(c,d),(b,(-.67,side*.86,1.17)),(a,(-.28,side*.82,1.18))]:
        tube('Upper cage',i,j,.066,shade,body)
    tube('Wing bracket',(-1.82,side*.64,1.22),(-1.95,side*.68,1.78),.044,shade,rear)
    block('Amber headlight',(2.146,side*.72,1.12),(.13,.27,.25),cream,front,edge=.068)
    block('Red tail lamp',(-2.205,side*.71,1.12),(.091,.28,.23),red,rear,edge=.062)
for x,z in [(-.57,2.04),(.28,2.04),(-1.64,1.24),(.87,1.25)]:
    tube('Cross cage',(x,-.662,z),(x,.662,z),.061,shade,body)
for y in [-.25,0,.25]:
    tube('Roof lamp housing',(.171,y,2.16),(.38,y,2.16),.115,shade,body,16)
    tube('Roof lamp lens',(.379,y,2.16),(.401,y,2.16),.086,cream,body,16)

block('Deep bucket seat',(-.54,-.30,1.30),(.27,.42,.58),shade,body,(0,-.16,0),.08)
driver=empty('Driver',body)
oval('Jersey',(-.30,-.30,1.40),(.23,.222,.34),purple,driver)
oval('Helmet',(-.245,-.32,1.79),(.248,.213,.229),cream,driver)
block('Visor brim',(-.096,-.32,1.79),(.19,.397,.096),visor,driver,(0,-.105,0),.043)
oval('Helmet chin',(-.085,-.32,1.67),(.080,.18,.080),cream,driver)
tube('Near sleeve',(-.28,-.46,1.49),(.14,-.44,1.43),.077,purple,driver)
tube('Far sleeve',(-.23,-.18,1.47),(.15,-.18,1.47),.067,purple,driver)
tube('Steering spindle',(.45,-.30,1.43),(.18,-.30,1.48),.036,shade,body)
bpy.ops.mesh.primitive_torus_add(major_segments=16,minor_segments=6,major_radius=.17,minor_radius=.025)
wheel=mount(bpy.context.object,'Steering rim',shade,body)
wheel.location=(.16,-.30,1.48)
wheel.rotation_euler=(0,pi/2,0)

def tire(parent,side):
    profile=[(-.255,.31),(-.260,.47),(-.218,.553),(-.155,.587),(.155,.587),(.218,.553),(.26,.47),(.255,.31)]
    count=24
    points=[(r*cos(2*pi*i/count),y,r*sin(2*pi*i/count)) for y,r in profile for i in range(count)]
    faces=[(j*count+i,(j+1)*count+i,(j+1)*count+(i+1)%count,j*count+(i+1)%count)
           for j in range(len(profile)-1) for i in range(count)]
    wheel=mesh('Rounded truck tire',points,faces,rubber,parent)
    for face in wheel.data.polygons: face.use_smooth=True
    for i in range(19):
        angle=i*2*pi/19
        for j in [-1,1]:
            a=angle+j*.038
            block('Terrain tread',(.575*cos(a),j*.16,.575*sin(a)),(.115,.173,.160),lugs,parent,(j*.18,-a,0),.017)
    tube('Full wheel dish',(0,side*.238,0),(0,side*.294,0),.349,cream,parent,28)
    tube('Inset hub',(0,side*.295,0),(0,side*.313,0),.204,shade,parent,24)
    tube('Wheel bearing',(0,side*.315,0),(0,side*.335,0),.074,cream,parent,14)
    for i in range(5):
        a=i*2*pi/5
        x,z=.132*cos(a),.132*sin(a)
        tube('Lug nut',(x,side*.313,z),(x,side*.328,z),.026,cream,parent,7)

for label,x in [('Front',1.48),('Rear',-1.54)]:
    for side in [-1,1]:
        joint=empty(label+(' Left' if side<0 else ' Right'),buggy,(x,side*1.03,.615))
        tire(empty(joint.name+' Roll',joint),side)

for parent in [obj for obj in [buggy,*buggy.children_recursive] if obj.type=='EMPTY']:
    groups={}
    for obj in parent.children:
        if obj.type=='MESH': groups.setdefault(obj.data.materials[0].name,[]).append(obj)
    for name,objects in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for obj in objects: obj.select_set(True)
        bpy.context.view_layer.objects.active=objects[0]
        bpy.ops.object.convert(target='MESH')
        if len(objects)>1: bpy.ops.object.join()
        bpy.context.object.name=name

bpy.ops.object.select_all(action='DESELECT')
for obj in [buggy,*buggy.children_recursive]: obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(root/'dist'/'assets'/'track-tape-buggy.glb'),use_selection=True,export_animations=False)
bpy.context.preferences.filepaths.save_version=0
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active
            space.shading.type='MATERIAL'
            space.region_3d.view_location=(0,0,1)
            space.region_3d.view_distance=7.2
            space.region_3d.view_rotation=Vector((3,7,-2)).to_track_quat('-Z','Y')
bpy.ops.wm.save_as_mainfile(filepath=str(root/'Wreckline Track Tape Buggy.blend'))
