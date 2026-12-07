"""Build the original Wreckline grasslands terrain and course dressing."""
from math import sin, cos, pi
from mathutils import Vector
from pathlib import Path
from random import Random
import bpy

root=Path(__file__).resolve().parent
assets=root/'dist'/'assets'
bpy.ops.wm.read_factory_settings(use_empty=True)
rng=Random(150)

def paint(name,color,roughness=.78):
    value=bpy.data.materials.new(name)
    value.diffuse_color=(*color,1)
    value.use_nodes=True
    bsdf=value.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value=(*color,1)
    bsdf.inputs['Roughness'].default_value=roughness
    return value

earth=paint('Cut green turf',(.075,.42,.016))
blade=paint('Grass blade',(.252,.61,.017),.94)
flower=paint('Buttercup petals',(1,.82,.012))
bark=paint('Mauve-brown oak bark',(.22,.086,.135))
leaves=[paint('Crown '+str(i),c,.84) for i,c in enumerate([(.25,.55,.037),(.13,.40,.071),(.48,.72,.024),(.58,.78,.011)])]
concrete=paint('Glazed white aluminum',(.78,.87,.91),.38)
berry=paint('Mauve timing-lane panels',(.45,.13,.77),.47)
yellow=paint('Primrose banner canvas',(.99,.77,.115))
chalk=[paint('Lavender outcrop '+str(i),c) for i,c in enumerate([(.42,.275,.62),(.56,.36,.70),(.32,.31,.65)])]
aqua=paint('Blue timing stripe',(.018,.54,.7),.36)
orange=paint('Safety bunting',(1,.24,.078))
dark=paint('Bumper facing',(.041,.069,.12))

def mesh(name,points,faces,material,parent=None):
    geometry=bpy.data.meshes.new(name)
    geometry.from_pydata(points,[],faces)
    geometry.update()
    object=bpy.data.objects.new(name,geometry)
    bpy.context.collection.objects.link(object)
    object.parent=parent
    geometry.materials.append(material)
    return object

def empty(name,parent=None):
    object=bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(object)
    object.parent=parent
    return object

def select(root):
    bpy.ops.object.select_all(action='DESELECT')
    for item in [root,*root.children_recursive]: item.select_set(True)

def export(root,name):
    select(root)
    bpy.ops.export_scene.gltf(filepath=str(assets/(name+'.glb')),use_selection=True,export_animations=False)

def terrain(x,z):
    open_hills=3.4*sin(x*pi/120+z*pi/120)+2.2*cos(z*pi/48-x*pi/120)
    crown=(.5+.5*sin(z*pi/120+1.4+x*pi/240))**7
    short_bumps=.43*sin(x*pi/24-z*pi/40)+.29*cos(z*pi/30+x*pi/48)
    return open_hills+short_bumps+crown*9.5

count=241
points=[(-240+i*2,240-j*2,terrain(-240+i*2,-240+j*2)) for j in range(count) for i in range(count)]
faces=[]
for j in range(count-1):
    for i in range(count-1):
        k=j*count+i
        faces.extend([(k,k+count,k+count+1),(k,k+count+1,k+1)])
ground=mesh('480 m rolling grassland',points,faces,earth)
for face in ground.data.polygons: face.use_smooth=True
export(ground,'grasslands')

props=empty('Grasslands Course Kit')

def tube(name,a,b,bottom,top,mat,parent,vertices=9):
    a,b=Vector(a),Vector(b)
    delta=b-a
    bpy.ops.mesh.primitive_cone_add(vertices=vertices,radius1=bottom,radius2=top,depth=delta.length)
    o=bpy.context.object
    o.name=name
    o.parent=parent
    o.location=(a+b)*.5
    o.rotation_euler=delta.to_track_quat('Z','Y').to_euler()
    o.data.materials.append(mat)
    for face in o.data.polygons: face.use_smooth=len(face.vertices)==4
    return o

def box(name,loc,size,material,parent,tilt=0):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o=bpy.context.object
    o.name=name
    o.parent=parent
    o.location=loc
    o.rotation_euler[1]=tilt
    o.dimensions=size
    o.data.materials.append(material)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    modifier=o.modifiers.new('Round powder coat edges','BEVEL')
    modifier.width=.05
    modifier.segments=2
    return o

def crown(parent,x,y,z,radius,material):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=radius)
    o=bpy.context.object
    o.name='Oak canopy'
    o.parent=parent
    o.location=(x,y,z)
    o.data.materials.append(material)
    for vert in o.data.vertices:
        vert.co*=rng.uniform(.86,1.13)
        vert.co.z*=rng.uniform(.83,.96)
    for face in o.data.polygons: face.use_smooth=False

for version in range(2):
    tree=empty('Oak '+str(version+1),props)
    elbow=(.18,.02,2.7)
    tube('Oak trunk',(0,0,-.16),elbow,.38,.22,bark,tree)
    tube('Tree leader',elbow,(-.17,.25,5.3),.22,.094,bark,tree)
    crown(tree,-.17,.25,5.35,1.94,leaves[2+version])
    for i in range(7):
        a=i*pi*2/7+version
        r=rng.uniform(1.03,1.88)
        x,y=r*cos(a),r*sin(a)
        z=rng.uniform(3.65,5.5)
        tube('Branch',(.12,.06,2.9+i*.16),(x,y,z),.12,.035,bark,tree,7)
        crown(tree,x,y,z+.33,rng.uniform(1.04,1.59),leaves[i%len(leaves)])

def blades():
    verts=[]
    faces=[]
    for i in range(11):
        a=rng.random()*2*pi
        x,y=rng.uniform(-.57,.57),rng.uniform(-.53,.53)
        h=rng.uniform(.22,.47)
        width=rng.uniform(.038,.083)
        side=Vector((cos(a)*width,sin(a)*width,0))
        center=Vector((x,y,0))
        lean=Vector((sin(a)*h*.49,-cos(a)*h*.49,0))
        vertices=[center-side,center+side,center+side*.58+lean*.3+Vector((0,0,h*.66)),
                  center-side*.58+lean*.3+Vector((0,0,h*.66)),center+lean+Vector((0,0,h))]
        j=len(verts)
        verts.extend(vertices)
        faces.extend([(j,j+1,j+2,j+3),(j+3,j+2,j+4)])
    return mesh('Grass patch',verts,faces,blade,props)

blades()
flower_patch=empty('Buttercups',props)
for i in range(7):
    x,y=rng.uniform(-.58,.58),rng.uniform(-.57,.57)
    h=rng.uniform(.17,.32)
    tube('Wildflower stem',(x,y,0),(x,y,h),.011,.007,blade,flower_patch,5)
    for j in range(5):
        a=j*2*pi/5
        r=.115
        p=(x+cos(a)*r,y+sin(a)*r,h+.02)
        points=[(x,y,h), (p[0]+.041*sin(a),p[1]-.041*cos(a),p[2]), (p[0]-.041*sin(a),p[1]+.041*cos(a),p[2])]
        mesh('Petal',points,[(0,1,2)],flower,flower_patch)

marker=empty('Meadow pennant',props)
tube('Flexible flagpole',(0,0,-.25),(0,0,2.45),.051,.027,concrete,marker,9)
mesh('Amber pennant',[(0,0,2.40),(.58,-.01,2.21),(0,0,2.00),(.19,-.08,2.21)],[(0,1,3),(1,2,3),(2,0,3)],orange,marker)
box('Purple course stripe',(0,0,.55),(.17,.17,.50),berry,marker)

gate=empty('Skyline gate',props)
for side in [-1,1]:
    for x,z,dx,dz in [(0,-.80,.76,2.72),(.12,2.42,.48,4.4),(.30,4.69,.65,.82)]:
        box('Glazed gate upright',(x,side*4.3,z),(dx,.69,dz),concrete,gate,.04)
    box('Corner bumper',(0,side*4.3,.7),(.86,.81,.86),dark,gate)
    box('Course color flash',(-.149,side*4.3,3.56),(.06,.70,.58),berry,gate,.04)
box('Overhead gate beam',(.36,0,5.13),(.69,9.24,.49),concrete,gate)
box('Cobalt inner timing light',(.10,0,4.93),(.20,8.42,.15),aqua,gate)
for y in [-1.01,0,1.01]:
    box('Lavender chevron',(-.018,y,5.15),(.047,.45,.23),berry,gate)

ribbon=empty('Checkered Ribbon',props)
for y in [-4.7,4.7]:
    tube('Orange rally post',(0,y,-.38),(0,y,3.3),.086,.058,orange,ribbon,9)
for i in range(14):
    y=-4.7+i*(9.4/14)
    yn=-4.7+(i+1)*(9.4/14)
    sag=lambda u:.38*cos(u*pi/9.4)
    for band in range(2):
        z=2.69+.307*band
        verts=[(.08*sin(y),y,z-sag(y)),(.08*sin(yn),yn,z-sag(yn)),
               (.08*sin(yn),yn,z+.307-sag(yn)),(.08*sin(y),y,z+.307-sag(y))]
        mesh('Checkered cloth',verts,[(0,1,2,3)],berry if (band+i)%2 else yellow,ribbon)

bluff=empty('Orchid Bluff',props)
for j in range(6):
    x=(j-2.5)*6.8
    y=rng.uniform(-5.4,5.4)
    radius=rng.uniform(5.5,8.0)
    tall=rng.uniform(8.0,18.0)
    sides=7
    rings=[]
    for h,shrink in [(-1,1.08),(2,.95),(8,.74),(tall,.60)]:
        rings.extend((x+cos(i*2*pi/sides+j*.7)*radius*shrink,
                     y+sin(i*2*pi/sides+j*.7)*radius*shrink,
                     h+rng.uniform(-.8,1.1)) for i in range(sides))
    faces=[(k*sides+i,k*sides+(i+1)%sides,(k+1)*sides+(i+1)%sides,(k+1)*sides+i) for k in range(3) for i in range(sides)]
    faces.append(tuple(3*sides+i for i in range(sides)))
    mesh('Lavender escarpment',rings,faces,chalk[j%3],bluff)

export(props,'grassland-kit')

# Keep the editable kit assembled on the terrain for opening the Blender file.
for child in props.children:
    if child.name.startswith('Oak'): child.location=(2+(0 if child.name.endswith('1') else 9),-5,terrain(2,5))
    elif child.name=='Skyline gate': child.location=(-10,2,terrain(-10,-2))
    elif child.name=='Meadow pennant': child.location=(-5,-5,terrain(-5,5))
    elif child.name=='Buttercups': child.location=(0,0,terrain(0,0))
    elif child.name=='Checkered Ribbon': child.location=(13,4,terrain(13,-4))
    elif child.name=='Orchid Bluff': child.location=(43,64,terrain(43,-64))
    else: child.location=(1,0,terrain(1,0))
bpy.context.preferences.filepaths.save_version=0
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active
            space.shading.type='SOLID'
            space.shading.color_type='MATERIAL'
            space.region_3d.view_location=(0,0,4)
            space.region_3d.view_distance=26
            space.region_3d.view_rotation=Vector((-6,10,-4)).to_track_quat('-Z','Y')
bpy.ops.wm.save_as_mainfile(filepath=str(root/'Wreckline Grasslands.blend'))
