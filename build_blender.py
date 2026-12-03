"""Build the original Red Basin vehicle and scenery with Blender's Python API."""
import bpy
from math import sin, cos, pi, sqrt
from mathutils import Vector
from pathlib import Path
from random import Random

root = Path(__file__).resolve().parent
assets = root / "dist" / "assets"
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(43)

def material(name, rgb, metal=0, rough=.73):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    return m

paint = material("Petrol blue lacquer", (.018,.36,.48), .34, .29)
cream = material("Ivory vinyl", (.89,.75,.49), .04, .44)
ochre = material("Persimmon vinyl", (.89,.183,.056), .08, .4)
metal = material("Satin aluminum", (.46,.51,.54), .73, .31)
dark = material("Graphite powder coat", (.038,.044,.045), .6, .44)
black = material("Seat and cabin", (.021,.025,.024), .08, .85)
rubber = material("Tire sidewall", (.033,.026,.024), .02, .94)
tread = material("Tire tread", (.051,.039,.031), .01, .96)
glass = material("Blue smoke polycarbonate", (.038,.106,.127), .5, .22)
lamp = material("Headlamps", (1,.71,.36), .18, .31)
tail = material("Tail lamps", (.61,.026,.017), .18, .37)
sand = material("Iron oxide sand", (.65,.24,.089))
stone = material("Banded sandstone", (.62,.245,.13))

def empty(name, position=(0,0,0), parent=None):
    o = bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(o)
    o.parent = parent
    o.location = position
    return o

def finish(o,name,mat,parent):
    o.name = name
    if mat:
        o.data.materials.append(mat)
    o.parent = parent
    return o

def bevel(o,width,segments=2):
    if width:
        mod=o.modifiers.new("Rounded edges","BEVEL")
        mod.width=width
        mod.segments=segments
        o.modifiers.new("Weighted surface normals","WEIGHTED_NORMAL")

def mesh(name,verts,faces,mat,parent=None):
    data=bpy.data.meshes.new(name)
    data.from_pydata(verts,[],faces)
    data.update()
    o=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(o)
    return finish(o,name,mat,parent)

def box(name,loc,size,mat,parent,rounding=.025,rotation=(0,0,0)):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o=finish(bpy.context.object,name,mat,parent)
    o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.location=loc
    o.rotation_euler=rotation
    bevel(o,rounding)
    return o

def tube(name,a,b,r,mat,parent,vertices=10,r2=None):
    a,b=Vector(a),Vector(b)
    delta=b-a
    bpy.ops.mesh.primitive_cone_add(vertices=vertices,radius1=r,radius2=r if r2 is None else r2,depth=delta.length)
    o=finish(bpy.context.object,name,mat,parent)
    o.location=(a+b)/2
    o.rotation_euler=delta.to_track_quat("Z","Y").to_euler()
    for p in o.data.polygons:
        p.use_smooth=len(p.vertices)==4
    return o

def profile(name,rings,mat,parent):
    verts=[v for ring in rings for v in ring]
    sides=len(rings[0])
    faces=[tuple(reversed(range(sides)))]
    for j in range(len(rings)-1):
        for i in range(sides):
            n=(i+1)%sides
            faces.append((j*sides+i,j*sides+n,(j+1)*sides+n,(j+1)*sides+i))
    faces.append(tuple((len(rings)-1)*sides+i for i in range(sides)))
    return mesh(name,verts,faces,mat,parent)

def lettering(text,loc,size,side,mat,parent):
    f=bpy.data.curves.new(text,"FONT")
    f.body=text
    f.size=size
    f.align_x="CENTER"
    f.align_y="CENTER"
    f.extrude=.0007
    o=bpy.data.objects.new(text,f)
    bpy.context.collection.objects.link(o)
    finish(o,text,mat,parent)
    o.location=loc
    o.rotation_euler=(side*pi/2,0,0 if side>0 else pi)

def spring(name,a,b,r,mat,parent):
    start,end=Vector(a),Vector(b)
    axis=(end-start).normalized()
    side=axis.cross(Vector((0,1,0))).normalized()
    up=axis.cross(side)
    rings=[]
    for i in range(81):
        t=i/80
        a=t*pi*13
        radial=side*cos(a)+up*sin(a)
        center=start.lerp(end,t)+radial*r
        rings.append([tuple(center+.016*(radial*cos(j*pi/3)+axis*sin(j*pi/3))) for j in range(6)])
    o=profile(name,rings,mat,parent)
    for polygon in o.data.polygons: polygon.use_smooth=True

def arch(xc, side, front, parent):
    rings=[]
    for i in range(17):
        a=pi*i/16
        x=xc+.733*cos(a)
        z=.594+.738*sin(a)
        y=side*(.95+.08*sin(a))
        rings.append([(x,y-.15,z-.018),(x,y+.15,z-.018),(x,y+.15,z+.055),(x,y-.15,z+.075)])
    o=profile("Curved fiberglass fender",rings,paint,parent)
    for p in o.data.polygons: p.use_smooth=True
    bevel(o,.016)
    for i in range(1,16,3):
        a=pi*i/16
        x=xc+.733*cos(a)
        z=.64+.735*sin(a)
        y=side*(1.094+.08*sin(a))
        tube("Fender rivet",(x,y,z),(x,y+side*.017,z),.018,metal,parent,8)
    end=xc+(.66 if front else -.66)
    box("Fender tip",(end,side*.99,.84),(.31,.29,.17),paint,parent,.055)

truck=empty("Red Basin truck")
body=empty("Sprung chassis",parent=truck)
hood=empty("Hood assembly",parent=body)
nose=empty("Front bumper assembly",parent=body)
tailgate=empty("Rear fascia assembly",parent=body)
doors={s:empty("Left door assembly" if s<0 else "Right door assembly",parent=body) for s in [-1,1]}
box("Undertray",(0,0,.53),(3.88,1.47,.26),dark,body,.07)
box("Cab tub",(-.02,0,.83),(1.91,1.62,.49),dark,body,.09)
box("Tail fascia",(-2.25,0,.86),(.27,1.83,.32),paint,tailgate,.06)
box("Cooler",(-1.74,0,.90),(.55,1.16,.37),dark,body,.035)
box("Hood crest",(1.62,0,1.29),(1.47,1.55,.29),paint,hood,.13,(0,.095,0))
for y,w,m in [(-.23,.123,cream),(.23,.123,cream),(0,.26,ochre)]:
    box("Hood livery",(1.67,y,1.445),(1.12,w,.012),m,hood,.004,(0,.095,0))
box("Roof",(-.31,0,1.865),(1.13,1.68,.135),paint,body,.047)
box("Roof stripe",(-.3,0,1.937),(1.02,.37,.012),cream,body,.009)
lettering("47",(-.28,0,1.95),.28,0,dark,body)
box("Grille",(2.38,0,1.035),(.105,1.63,.317),dark,nose,.047)
for i in range(10):
    box("Grille fin",(2.441,(i-4.5)*.125,1.036),(.016,.054,.164),metal,nose,.006)
for s in [-1,1]:
    arch(1.48,s,True,body)
    arch(-1.54,s,False,body)
    box("Door skin",(-.12,s*.878,1.06),(1.38,.13,.51),paint,doors[s],.065)
    box("Door number plate",(-.13,s*.951,1.071),(.76,.013,.32),cream,doors[s],.015)
    box("Door stripe",(-.11,s*.954,.88),(1.37,.019,.043),ochre,doors[s],.004)
    lettering("47",(-.13,s*.969,1.071),.28,-s,dark,doors[s])
    lettering("RED BASIN",(-.13,s*.969,1.255),.071,-s,cream,doors[s])
    box("Flared sill",(-.08,s*.997,.769),(1.58,.132,.095),metal,body,.024)
    box("Mirror",(.527,s*1.029,1.51),(.23,.22,.11),dark,body,.034)
    box("Tail light",(-2.398,s*.7,.899),(.036,.29,.101),tail,tailgate,.019)
    for y in [.68,.88]:
        tube("Amber sealed beam",(2.40,s*y,1.143),(2.472,s*y,1.143),.085,lamp,nose,20)
    side=[(-2.24,s*.85,.81),(-2.14,s*.79,1.6),(-.85,s*.8,1.86),(.25,s*.78,1.88),(.81,s*.87,1.26),(1.82,s*.81,.79)]
    for a,b in zip(side,side[1:]):
        tube("Main roll cage",a,b,.039,metal,body)
    for a,b in [(side[0],side[2]),(side[1],side[4]),(side[2],(-.87,s*.88,1.24)),((.82,s*.87,1.26),(-.86,s*.88,1.246))]:
        tube("Crisscross brace",a,b,.027,metal,body)
    for n in range(10):
        x=-.82+n*.137
        top=1.84-max(0,x-.24)*1.04
        tube("Window net warp",(x,s*.822,1.276),(x,s*.791,top),.013,dark,body,6)
    for n in range(5):
        z=1.31+n*.105
        end=.76-(z-1.32)*.88
        tube("Window net weft",(-.83,s*.819,z),(end,s*.821,z),.013,dark,body,6)
    box("Bucket seat",(-.51,s*.374,1.28),(.15,.42,.65),black,body,.095,(0,-.14,0))
    for axle in [-1,1]:
        a,b=(axle*1.31,s*.78,1.23),(axle*1.55,s*.88,.62)
        tube("Damper piston",a,b,.041,metal,body)
        spring("Coilover spring",a,b,.089,ochre,body)
        tube("Trailing link",(axle*.69,s*.68,.54),(axle*1.54,s*.89,.57),.035,dark,body)
    lettering("BASIN MOTORSPORT",(.01,s*.953,.955),.042,-s,cream,doors[s])
    for i in range(4):
        box("Vinyl contingency stripe",(.41+i*.036,s*.955,1.055+i*.018),(.024,.012,.115),cream if i%2 else ochre,doors[s],.002,(0,-.2,0))
    box("Mud flap",(-2.08,s*1.044,.49),(.055,.36,.43),black,body,.015,(0,.2,0))

o=mesh("Windshield",[(.787,-.79,1.284),(.787,.79,1.284),(.24,.766,1.818),(.24,-.766,1.818)],[(0,1,2,3)],glass,body)
for height,x,wide in [(.67,2.37,1.06),(.82,2.51,.94),(.56,-2.4,1.0),(1.59,-2.14,.79)]:
    tube("Crossmember",(x,-wide,height),(x,wide,height),.046,metal,nose if x>0 else body)
for s in [-1,1]:
    tube("Bumper hoop",(2.35,s*1.06,.67),(2.51,s*.94,.82),.047,metal,nose)
    tube("Bumper support",(2.51,s*.94,.82),(2.40,s*.87,1.12),.043,metal,nose)
tube("Lightbar",(.31,-.69,1.96),(.31,.69,1.96),.055,dark,body)
for i in range(12):
    box("LED pod",(.359,(i-5.5)*.107,1.96),(.025,.067,.045),lamp,body,.01)

def tire(roll,side,radius=1):
    section=[(-.239,.34),(-.252,.48),(-.209,.557),(-.143,.591),(.143,.591),(.209,.557),(.252,.48),(.239,.34),(.174,.328),(-.174,.328)]
    count=48
    v=[(r*cos(2*pi*i/count)*radius,y*radius,r*sin(2*pi*i/count)*radius) for y,r in section for i in range(count)]
    f=[(j*count+i, ((j+1)%len(section))*count+i,((j+1)%len(section))*count+(i+1)%count,j*count+(i+1)%count) for j in range(len(section)) for i in range(count)]
    o=mesh("Rounded radial tire",v,f,rubber,roll)
    for p in o.data.polygons: p.use_smooth=True
    for i in range(30):
        for row in [-1,1]:
            a=(i+(.29 if row>0 else 0))*pi/15
            r=.582*radius
            box("All-terrain lug",(r*cos(a),row*.114*radius,r*sin(a)),(.046*radius,.215*radius,.08*radius),tread,roll,.01,(.16*row,-a,0))
    outer=side*.241*radius
    for y,r,depth,m in [(outer,.346,.017,metal),(outer+side*.012,.296,.019,dark),(outer+side*.023,.113,.027,metal)]:
        tube("Wheel face",(0,y,0),(0,y+side*depth,0),r*radius,m,roll,40)
    for i in range(6):
        a=i*pi/3
        x,z=.228*cos(a)*radius,.228*sin(a)*radius
        tube("Machined wheel spoke",(0,outer+side*.036,0),(x,outer+side*.019,z),.043*radius,metal,roll,8)
        tube("Beadlock bolt",(x*1.42,outer+side*.013,z*1.42),(x*1.42,outer+side*.025,z*1.42),.016*radius,metal,roll,8)

for label,x in [("Front",1.48),("Rear",-1.54)]:
    for side in [-1,1]:
        mount=empty(f"{label} {'Left' if side<0 else 'Right'}",(x,side*1.03,.615),truck)
        roll=empty(f"{mount.name} Roll",parent=mount)
        tire(roll,side)

spare=empty("Spare tire",(-1.55,.22,1.16),body)
spare.rotation_euler=(pi/2,0,0)
tire(spare,1,.82)

flag=empty("Safety whip",(-2.03,-.72,1.38),body)
tube("Fiberglass whip",(0,0,0),(0,0,1.49),.012,cream,flag,8,.007)
mesh("Safety pennant",[(0,0,1.47),(-.54,.012,1.36),(-.03,0,1.20),(-.22,-.032,1.35)],[(0,1,3),(1,2,3),(2,0,3)],ochre,flag)
for frame,angle in [(1,-.134),(12,-.188),(23,-.12),(34,-.155),(45,-.134)]:
    flag.rotation_euler[1]=angle
    flag.rotation_euler[0]=.03*sin(frame*.19)
    flag.keyframe_insert("rotation_euler",frame=frame)
flag.animation_data.action.name="Safety whip flutter"

def select_tree(o):
    bpy.ops.object.select_all(action="DESELECT")
    for item in [o,*o.children_recursive]: item.select_set(True)

def batch(o):
    """Bake fasteners, tubing and lugs into material batches under each joint."""
    for p in [item for item in [o,*o.children_recursive] if item.type=="EMPTY"]:
        if p.type!="EMPTY": continue
        groups={}
        for child in list(p.children):
            if child.type in {"MESH","FONT"}:
                groups.setdefault(child.data.materials[0].name,[]).append(child)
        for name,objects in groups.items():
            if len(objects)==1 and not objects[0].modifiers and objects[0].type=="MESH": continue
            bpy.ops.object.select_all(action="DESELECT")
            for item in objects: item.select_set(True)
            bpy.context.view_layer.objects.active=objects[0]
            bpy.ops.object.convert(target="MESH")
            bpy.ops.object.join()
            bpy.context.object.name=name

batch(truck)
select_tree(truck)
bpy.ops.export_scene.gltf(filepath=str(assets/"truck.glb"),use_selection=True,export_animations=True,export_frame_range=False)

def height(x,z):
    return (4.8*sin(x*pi/120+z*pi/120) + 3.1*sin(z*pi/48-x*pi/120)
            + 1.2*sin(x*pi/48+z*pi/80) + .38*sin(x*pi/20-z*pi/24)
            + 1.48*((.5+.5*sin(x*pi/80-z*pi/30+.4))**4-.2734375))
# Triangulated periodic tile sized for landscape streaming.
count=241
verts=[(-240+i*2,240-j*2,height(-240+i*2,-240+j*2)) for j in range(count) for i in range(count)]
faces=[]
for j in range(count-1):
    for i in range(count-1):
        k=j*count+i
        faces += [(k,k+count,k+count+1),(k,k+count+1,k+1)]
ground=mesh("480m dune tile",verts,faces,sand)
for p in ground.data.polygons: p.use_smooth=True
select_tree(ground)
bpy.ops.export_scene.gltf(filepath=str(assets/"dunes.glb"),use_selection=True,export_animations=False)

scenery=empty("Sandstone kit")
for kind in range(5):
    rings=[]
    strata=[(-3,1.06),(0,1),(5,.78),(13,.57),(19,.53),(23,.52),(26,.44),(38,.42),(40,.36),(45,.31),(47,.20),(48,.12)]
    if kind%2==0:
        strata=[(-3,1.13),(0,1),(3,.85),(7,.68),(11,.58),(15,.52),(20,.51),(24,.48),(29,.45),(32,.42),(34,.38)]
    for level,scale in strata:
        ring=[]
        for j in range(52):
            a=j*2*pi/52
            facet=1+.18*sin(a*7+kind)+.105*sin(a*13+kind*.8)+.085*cos(a*21)+.045*sin(level*.17+a*6)
            r=scale*facet
            ring.append((r*cos(a)*(36+kind*2)+level*sin(kind+1)*.22,
                         r*sin(a)*(23+kind*2)+level*cos(kind)*.07,
                         level+sin(a*4+kind)*1.7+rng.uniform(-.8,.8)))
        rings.append(ring)
    profile(f"Butte {kind+1}",rings,stone,scenery)
select_tree(scenery)
bpy.ops.export_scene.gltf(filepath=str(assets/"sandstone.glb"),use_selection=True,export_animations=False)

set_dressing=empty("Basin course kit")
for v in range(3):
    rock=empty(f"Ironstone scatter {v+1}",parent=set_dressing)
    for n in range(4+v*3):
        radial=sqrt(rng.random())*1.62
        angle=rng.uniform(0,2*pi)
        rr=rng.uniform(.059,.26)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=rr)
        o=finish(bpy.context.object,"Weathered ironstone",stone,rock)
        o.location=(radial*cos(angle),radial*sin(angle),rr*.145)
        o.scale=(1.25,.84,rng.uniform(.41,.78))
        o.rotation_euler=(rng.random(),rng.random(),rng.random()*2*pi)
        for vert in o.data.vertices:
            vert.co*=rng.uniform(.70,1.18)

banner=empty("Finish marker",parent=set_dressing)
for y in [-.47,.47]:
    tube("Finish marker post",(0,y,-.16),(0,y,3.8),.049,dark,banner)
for i in range(4):
    for j in range(2):
        z=2.70+i*.24
        y=-.233+j*.466
        box("Finish checker",(0,y,z),(.034,.47,.241),cream if (i+j)%2 else black,banner,.002)
batch(set_dressing)
select_tree(set_dressing)
bpy.ops.export_scene.gltf(filepath=str(assets/"course.glb"),use_selection=True,export_animations=False)

scene=bpy.context.scene
scene.frame_start=1
scene.frame_end=45
scene.frame_set(1)
ground.hide_set(True)
scenery.hide_set(True)
for child in scenery.children: child.hide_set(True)
for child in [set_dressing,*set_dressing.children_recursive]: child.hide_set(True)
bpy.ops.object.select_all(action="DESELECT")
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=="VIEW_3D":
            space=area.spaces.active
            space.shading.type="MATERIAL"
            space.region_3d.view_location=(0,0,1)
            space.region_3d.view_distance=7
            space.region_3d.view_rotation=Vector((3,8,-3)).to_track_quat("-Z","Y")
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/"Red Basin.blend"))
