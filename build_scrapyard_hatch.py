"""Build Wreckline's original breaker-yard hatchback and collision-compatible wheels."""
import bpy
from math import pi, sin, cos
import numpy as np
from random import Random
from pathlib import Path
from mathutils import Vector

root = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, rough=.58, metal=.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = metal
    return mat


paint = material('Petrol oxidized blue enamel', (.065, .196, .22), .49, .26)
salvage = material('Salvaged red enamel', (.46, .082, .049), .54, .19)
primer = material('Warm gray primer enamel', (.32, .30, .25), .71, .12)
ivory = material('Faded bone enamel', (.59, .46, .29), .65, .12)
steel = material('Oiled bare steel', (.19, .155, .127), .52, .68)
rust = material('Oxidized repair plates', (.26, .075, .034), .85, .20)
black = material('Satin charcoal', (.033, .031, .028), .62, .22)
glass = material('Smoked blue glass', (.022, .036, .047), .21, .48)
rubber = material('Worn rally rubber', (.031, .027, .024), .89)
tread = material('Tread lugs', (.05, .041, .034), .86)
red = material('Tail lamp', (.72, .022, .016), .32)
amber = material('Amber marker', (.89, .255, .018), .37)
lamp = material('Frosted headlamp', (.79, .75, .59), .32)
reverse_lamp = material('Reverse lens', (.60, .60, .57), .35)
alloy = material('Bead-blasted aluminum', (.33, .36, .38), .30, .84)
lens_edge = material('Recessed reflector silver', (.44, .45, .43), .23, .86)
lens_flute = material('Warm lens flutes', (.60, .49, .34), .26, .12)
sidewall_ink = material('Dusted sidewall ink', (.29, .245, .178), .88)
for mat, amount in [(red, .37), (amber, .25), (lamp, 1.80)]:
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Emission Color'].default_value = mat.diffuse_color
    shader.inputs['Emission Strength'].default_value = amount


def pivot(name, parent=None, loc=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = loc
    return obj


def box(name, loc, size, mat, parent, bevel=.027, angle=0):
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.object
    obj.name, obj.parent, obj.location = name, parent, loc
    obj.dimensions = size
    obj.rotation_euler.y = angle
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    modifier = obj.modifiers.new('Pressed edges', 'BEVEL')
    modifier.width, modifier.segments = bevel, 3
    obj.modifiers.new('Face normals', 'WEIGHTED_NORMAL')
    return obj


def mesh(name, points, faces, mat, parent):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    data.materials.append(mat)
    return obj


def beam(name, a, b, width, mat, parent):
    a, b = Vector(a), Vector(b)
    obj = box(name, (a+b)*.5, (width, width, (b-a).length), mat, parent, width*.18)
    obj.rotation_euler = (b-a).to_track_quat('Z','Y').to_euler()


def tube(name, points, radius, mat, parent):
    data=bpy.data.curves.new(name,'CURVE')
    data.dimensions='3D'
    data.resolution_u=4
    data.bevel_depth=radius
    data.bevel_resolution=3
    data.use_fill_caps=True
    path=data.splines.new('POLY')
    path.points.add(len(points)-1)
    for vertex,point in zip(path.points,points):
        vertex.co=(*point,1)
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    obj.parent=parent
    data.materials.append(mat)
    return obj


def surface(name, sample, nx, ny, mat, parent):
    points = [sample(i/nx,j/ny) for j in range(ny+1) for i in range(nx+1)]
    faces = [(k,k+1,k+nx+2,k+nx+1)
             for j in range(ny) for i in range(nx) for k in [j*(nx+1)+i]]
    obj = mesh(name, points, faces, mat, parent)
    layer = obj.data.uv_layers.new()
    for poly in obj.data.polygons:
        poly.use_smooth = True
        for loop in poly.loop_indices:
            vert = obj.data.loops[loop].vertex_index
            layer.data[loop].uv = ((vert%(nx+1))/nx,(vert//(nx+1))/ny)
    return obj


def pane(name, corners, parent):
    a,b,c,d=map(Vector,corners)
    along=a.lerp(b,.5)-a
    rise=a.lerp(d,.5)-a
    bulge=along.cross(rise).normalized()
    if name.startswith('Quarter') or name.startswith('Door'):
        if bulge.y*a.y<0:
            bulge.negate()
    elif bulge.x*a.x<0:
        bulge.negate()
    surface('GlassPane_'+name,lambda u,v:a.lerp(b,u).lerp(d.lerp(c,u),v)
            +bulge*(.025*sin(pi*u)*sin(pi*v)),10,5,glass,parent)
    for start,end in zip(corners,corners[1:]+corners[:1]):
        beam(name+' bonded glass trim',start,end,.029,black,parent)


def weather_paint(mat, tint, seed):
    # Baked paint grain, sand and exposed primer. The textures export with the GLB.
    rng=np.random.default_rng(seed)
    size=512
    y,x=np.mgrid[0:size,0:size].astype(np.float32)/size
    fine=rng.random((size,size),dtype=np.float32)
    def noise(cells):
        gradients=rng.random((cells+1,cells+1),dtype=np.float32)
        line=np.arange(size,dtype=np.float32)*cells/size
        lo=line.astype(np.int32)
        lerp=line-lo
        lerp=lerp*lerp*(3-2*lerp)
        rows=gradients[:,lo]*(1-lerp)+gradients[:,lo+1]*lerp
        return rows[lo,:]*(1-lerp[:,None])+rows[lo+1,:]*lerp[:,None]
    grain=.21+.36*noise(9)+.29*noise(29)+.23*noise(81)
    sand=np.clip((grain+fine*.27-(.72+y*.27))*2.8,0,.63)
    chip=np.clip((grain+fine*.32-1.10)*7,0,.51)
    rgb=np.array(tint)[None,None,:]*(.83+fine[:,:,None]*.24)
    rgb=rgb*(1-sand[:,:,None])+np.array([.39,.23,.112])*sand[:,:,None]
    rgb=rgb*(1-chip[:,:,None])+np.array([.085,.050,.036])*chip[:,:,None]
    pixels=np.ones((size,size,4),dtype=np.float32)
    pixels[:,:,:3]=np.clip(rgb,0,1)**(1/2.2)
    image=bpy.data.images.new(mat.name+' · baked sand wear',size,size)
    image.pixels.foreach_set(pixels.ravel())
    image.pack()
    nodes=mat.node_tree
    tex=nodes.nodes.new('ShaderNodeTexImage')
    tex.image=image
    nodes.links.new(tex.outputs['Color'],nodes.nodes.get('Principled BSDF').inputs['Base Color'])


for mat,tint,seed in [(paint,(.038,.153,.171),41),(salvage,(.39,.065,.032),44),
                     (ivory,(.53,.405,.259),45),(primer,(.305,.286,.224),47),
                     (steel,(.18,.144,.109),49)]:
    weather_paint(mat,tint,seed)


def lettering(label, at, scale, parent, side=-1):
    data = bpy.data.curves.new(label, 'FONT')
    data.body, data.align_x, data.align_y = label, 'CENTER', 'CENTER'
    data.size, data.extrude = scale, .0008
    data.materials.append(ivory)
    obj = bpy.data.objects.new(label, data)
    bpy.context.collection.objects.link(obj)
    obj.parent, obj.location = parent, at
    obj.rotation_euler = (pi/2, 0, 0 if side<0 else pi)


car = pivot('Wreckline Arroyo 27')
body = pivot('Sprung chassis', car)
hood = pivot('Hood assembly', body)
front = pivot('Front bumper assembly', body)
rear = pivot('Rear fascia assembly', body)
box('Reinforced floor', (0,0,.55), (3.94,1.40,.24), black, body)
def bonnet(u,v):
    x=.858+1.327*u
    z=2*v-1
    return (x,z*(.799-.03*u),1.461-.111*u-.034*z**4+.024*sin(pi*u)*(1-z*z))
surface('Crowned pressed bonnet',bonnet,22,20,black,hood)
for i in range(5):
    box('Bonnet vent slat', (1.28+i*.12,.34,1.426-(i*.005)), (.034,.39,.021), steel, hood, .005)
for side in [-1,1]:
    box('Hood pin', (2.00,side*.59,1.407), (.075,.064,.025), steel, hood, .011)
box('Sloping upper nose', (2.171,0,1.273), (.139,1.975,.157), paint, front,.040,.15)
box('Steel mesh grille', (2.17,0,1.088), (.12,1.81,.25), black, front)
box('Front bumper', (2.23,0,.87), (.20,2.02,.19), steel, front)
box('Lower grille apron', (2.161,0,.726), (.117,1.61,.146), black, front)
box('Stamped front lip', (2.229,0,.657), (.14,1.74,.061), steel, front,.012)
box('Rear hatch skin', (-2.128,0,1.11), (.090,1.91,.36), paint, rear)
box('Rear bumper', (-2.215,0,.84), (.202,2.01,.19), steel, rear)
box('Tail lamp recess', (-2.13,0,1.17), (.045,1.80,.21), black, rear)
box('Stamped plate', (-2.169,0,.99), (.028,.39,.11), ivory, rear, .009)
for i in range(19):
    box('Inset radiator fin', (2.235,(i-9)*.052,1.095), (.023,.015,.107), alloy, front, .004)
for z in [1.048,1.142]:
    box('Grille edge', (2.247,0,z), (.022,1.015,.016), steel, front, .005)
tube('Shaped front bumper edge',[(2.305-.125*(t**4),t*.992,.935-.04*t*t)
     for t in [i/12 for i in range(-12,13)]],.014,alloy,front)
tube('Shaped rear bumper edge',[(-2.285+.148*(t**4),t*.992,.890-.03*t*t)
     for t in [i/12 for i in range(-12,13)]],.013,alloy,rear)
for y in [-.37,.37]:
    tube('Recessed front tow eye', [(2.205+.031*cos(i*pi/8),y,.793+.043*sin(i*pi/8))
         for i in range(17)],.012,rust,front)
for side in [-1,1]:
    box('Recessed headlight bezel', (2.224,side*.73,1.146), (.083,.342,.159), black, front, .019)
    box('Stamped reflector rim', (2.267,side*.73,1.146), (.026,.305,.126), lens_edge, front,.018)
    def lens(u,v):
        y=(u*2-1)*.142
        z=(v*2-1)*.054
        flute=.0026*(1+cos(u*2*pi*13))
        curve=.014*sin(pi*u)*sin(pi*v)
        return (2.276+flute+curve,side*.73+y,1.146+z)
    surface('Fluted headlight lens',lens,58,13,lamp,front)
    box('Turn signal gasket', (2.231,side*.76,1.028), (.067,.258,.069), black, front,.017)
    box('Turn signal', (2.270,side*.76,1.027), (.023,.23,.049), amber, front,.014)
    box('Tail lamp housing', (-2.170,side*.72,1.18), (.061,.383,.145), black, rear,.021)
    for i in range(3):
        box('Rear lamp lens cell', (-2.205,side*(.609+i*.108),1.18), (.024,.10,.102),red,rear,.014)
    box('Reverse lamp', (-2.168,side*.49,1.18), (.045,.09,.105), reverse_lamp, rear)
    door = pivot('Left door assembly' if side<0 else 'Right door assembly', body)
    def door_shape(u,v):
        return (-.633+1.309*u,side*(.950+.010*sin(pi*u)*sin(pi*v)-.080*(1-v)**3),.547+v*.68)
    surface('Crowned salvage door',door_shape,19,14,salvage if side<0 else primer,door)
    box('Rocker reinforcement', (.04,side*.91,.571), (1.36,.13,.12), black, door)
    box('Hand-painted number panel', (.10,side*.960,1.00), (.52,.017,.31), black, door, .014)
    lettering('27', (.10,side*.972,1.00), .235, door, side)
    lettering('ARROYO / 27', (.04,side*.968,.805), .106, door, side)
    rng=Random(285 if side<0 else 291)
    for i in range(21):
        x,z=rng.uniform(-.60,.64), rng.uniform(.735,.92)
        width=rng.uniform(.011,.071)
        y=side*.958
        mesh('Chipped paint',[(x,y,z),(x+width,y,z+.006),(x+width*.67,y,z+.023),
             (x+width*.19,y,z+.016)],[(0,1,2,3)],rust if i%3==0 else steel,door)
    box('Junkyard handle', (-.46,side*.979,1.103), (.21,.055,.042), black, door, .008)
    beam('Mirror pedestal',(.62,side*.892,1.252),(.60,side*.990,1.300),.035,black,door)
    box('Door mounted rally mirror',(.615,side*1.012,1.313),(.148,.154,.080),black,door,.029)
    box('Silver mirror inset',(.544,side*1.013,1.312),(.018,.112,.051),lens_edge,door,.012)
    tube('Roll formed door edge',[(-.610,side*.946,1.191),(-.613,side*.956,.980),
          (-.620,side*.944,.729),(-.588,side*.906,.593),(.569,side*.906,.593),
          (.642,side*.945,.719),(.654,side*.955,1.202)],.0065,black,door)
    pane('DoorL' if side<0 else 'DoorR', [( .87,side*.86,1.236),(-.46,side*.86,1.236),
         (-.45,side*.714,1.802),(.23,side*.714,1.802)], door)
    pane('QuarterL' if side<0 else 'QuarterR', [(-.51,side*.86,1.236),(-1.79,side*.86,1.236),
         (-1.03,side*.714,1.802),(-.50,side*.714,1.802)], body)
    for x in [1.48,-1.54]:
        # Press the wheel opening directly into the side skin. The outer face
        # rolls inward toward the bonnet, door seam, and bumper at its edges.
        angles = [pi*i/24 for i in range(25)]
        extents = (2.193,.676) if x>0 else (-.633,-2.084)
        radius=.500
        opening=[(x+radius*cos(a),.725+.510*sin(a)) for a in angles]
        opening=[(extents[0],.725),*opening,(extents[1],.725)]
        profile=([.676,.858,1.22,1.61,2.193],[1.227,1.375,1.415,1.389,1.321]) if x>0 else (
            [-2.084,-1.54,-.92,-.633],[1.333,1.345,1.263,1.227])
        def fender_skin(u,v):
            i=u*(len(opening)-1)
            a=min(int(i),len(opening)-2)
            t=i-a
            x0=opening[a][0]*(1-t)+opening[a+1][0]*t
            bottom=opening[a][1]*(1-t)+opening[a+1][1]*t
            shoulder=float(np.interp(x0,*profile))
            bulge=max(0,1-((x0-x)/.79)**2)
            width=.948+.061*bulge
            return (x0,side*(width+.013*sin(pi*v)*bulge-.022*v**4),
                    bottom+(shoulder-bottom)*v)
        surface('Stamped front fender' if x>0 else 'Stamped rear quarter',
                fender_skin,56,12,paint,body)
        def fender_return(u,v):
            x0,y,z=fender_skin(u,1)
            return (x0,side*(abs(y)*(1-v)+.735*v),z-.026*v)
        surface('Curved fender return',fender_return,56,8,paint,body)
        def arch_inner(u,v):
            x0,y,z=fender_skin(u,0)
            return (x0,y-side*.048*v,z+.024*v)
        surface('Recessed wheel opening edge',arch_inner,56,3,black,body)
    box('Bumper corner wrap', (2.164,side*1.019,.853), (.15,.143,.202), steel, front,.021)
    box('Rear hatch deck', (-1.78,0,1.366), (.64,1.422,.073), paint, rear)
    for X in [-2.318,2.23]:
        for z in [.866,.918]:
            box('Bumper rivet', (X,side*.87,z), (.045,.045,.043), rust, rear if X<0 else front, .012)

def roof_skin(u,v):
    x=-1.10+u*1.38
    side=v*2-1
    width=.728+.023*sin(pi*u)
    return (x,side*width,1.83+.078*(1-side**4)+.038*sin(pi*u))
surface('Crowned pressed roof',roof_skin,24,20,ivory,body)
for edge in [0,1]:
    def header(u,v):
        x,y,z=roof_skin(edge,u)
        base=-1.065 if edge==0 else .254
        return (base*(1-v)+x*v,y,1.824*(1-v)+z*v)
    surface('Curved windshield header' if edge else 'Curved hatch header',header,24,6,ivory,body)
for side in [-1,1]:
    for i in range(10):
        beam('Painted rain gutter',roof_skin(i/10,(side+1)/2),roof_skin((i+1)/10,(side+1)/2),.021,ivory,body)
    for x in [1.48,-1.54]:
        box('Dark inner wheel tub',(x,side*.531,.938),(1.15,.082,.78),black,body,.088)
    box('Sand rally strut guard',(1.478,side*.558,.701),(.21,.086,.361),steel,body,.028)
box('Rear muffler can',(-1.65,.37,.462),(.54,.265,.12),steel,body,.052)
beam('Tail pipe',(-1.7,.37,.46),(-2.19,.49,.521),.072,steel,body)
box('Cabin interior', (-.43,0,1.25), (1.12,1.33,.25), black, body)
# Close the cabin perimeter underneath the outer panels so shallow camera angles
# cannot look through roof, hood, or beltline seams.
for side in [-1,1]:
    Z=lambda width:side*width
    beam('Center door pillar',(-.484,Z(.847),1.212),(-.480,Z(.710),1.850),.071,black,body)
    def belt(u,v):
        x=-1.872+2.78*u
        return (x,Z(.832+.115*v),1.244-.053*v+.053*max(0,1-u*5))
    surface('Opaque cabin beltline',belt,24,4,black,body)
    def roof_seal(u,v):
        x=-1.09+1.37*u
        return (x,Z(.682+.061*v),1.816+.043*v+.035*sin(pi*u)*v)
    surface('Roof rail inner seal',roof_seal,18,4,black,body)
for name,x0,x1,z0,z1 in [('Windshield cowl',.872,1.002,1.277,1.402),
                           ('Hatch lower seal',-1.924,-2.030,1.279,1.349)]:
    surface(name,lambda u,v:(x0+(x1-x0)*u,(v*2-1)*.865,z0+(z1-z0)*u),6,18,black,body)

pane('Windshield',[(.93,.86,1.29),(.93,-.86,1.29),(.254,-.715,1.829),(.254,.715,1.829)], body)
for side in [-1,1]:
    tube('Pressed windshield wiper arm',[(.934,side*.46,1.31),(.833,side*.372,1.403),
        (.739,side*.294,1.475)],.009,black,body)
    tube('Windshield wiper blade',[(.772,side*.550,1.454),(.736,side*.293,1.483),
        (.700,side*.110,1.511)],.009,black,body)
pane('Hatch', [(-1.92,-.86,1.29),(-1.92,.86,1.29),(-1.065,.715,1.829),(-1.065,-.715,1.829)], body)
for side in [-1,1]:
    beam('Rear defroster frame',(-1.89,side*.829,1.315),(-1.075,side*.694,1.829),.036,ivory,body)
    beam('Windscreen pillar',(.914,side*.866,1.303),(.25,side*.731,1.863),.044,ivory,body)

for axle, x in [('Front',1.48),('Rear',-1.54)]:
    for side, label in [(-1,'Left'),(1,'Right')]:
        name=axle+' '+label
        hub=pivot(name,car,(x,side*.954,.675))
        roll=pivot(name+' Roll',hub)
        roll.scale=(.80,)*3
        for radius, width, offset, mat, description in [
            (.515,.34,0,rubber,'Sidewall'),(.337,.345,0,steel,'Deep steel wheel'),
            (.259,.353,0,black,'Inset hub'),(.104,.363,0,rust,'Center cap')]:
            bpy.ops.mesh.primitive_cylinder_add(vertices=64,radius=radius,depth=width)
            obj=bpy.context.object
            obj.name,obj.parent,obj.location=description,roll,(0,offset,0)
            obj.rotation_euler.x=pi/2
            obj.data.materials.append(mat)
            bevel=obj.modifiers.new('Shoulder bevel','BEVEL')
            bevel.width,bevel.segments=(.061,3) if mat==rubber else (.016,2)
            obj.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
        tread_vertices,tread_faces=[],[]
        for i in range(32):
            a=2*pi*i/32
            for strip in [-1,0,1]:
                angle=a+strip*.037
                old=len(tread_vertices)
                for dx,dy,dz in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),
                                  (-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]:
                    r=.516+dz*.0135
                    tread_vertices.append((r*sin(angle)+dx*.037*cos(angle),strip*.098+dy*.0435,
                                           r*cos(angle)-dx*.037*sin(angle)))
                for face in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
                    tread_faces.append(tuple(old+j for j in face))
        blocks=mesh('Interlocking rally tread',tread_vertices,tread_faces,tread,roll)
        bevel=blocks.modifiers.new('Worn tread edges','BEVEL')
        bevel.width,bevel.segments=.006,2
        blocks.modifiers.new('Tread normals','WEIGHTED_NORMAL')
        for i in range(12):
            a=2*pi*i/12
            box('Recessed rally wheel spoke',(.218*sin(a),side*.183,.218*cos(a)),
                (.046,.022,.151),steel,roll,.008,a)
        bpy.ops.mesh.primitive_torus_add(major_segments=64,minor_segments=10,
                                         major_radius=.304,minor_radius=.016)
        ring=bpy.context.object
        ring.name,ring.parent,ring.location='Machined wheel rim',roll,(0,side*.180,0)
        ring.rotation_euler.x=pi/2
        ring.data.materials.append(steel)
        for facet in ring.data.polygons:
            facet.use_smooth=True
        for slot in [0,1]:
            arc=[]
            for i in range(21):
                angle=pi*(.25+slot+i*.009)
                arc.append((.432*cos(angle),side*.167,.432*sin(angle)))
            tube('Sidewall manufacturer stripe',arc,.007,sidewall_ink,roll)
        for i in range(5):
            a=2*pi*i/5
            box('Wheel lug',(.158*sin(a),side*.184,.158*cos(a)),(.045,.025,.045),steel,roll,.009)

# Merge decorative tire components by material while keeping the rig and glazing separate.
for hub in [obj for obj in car.children if obj.name.startswith(('Front','Rear'))]:
    for roll in hub.children:
        for mat in [rubber, tread, steel, black, rust]:
            group=[obj for obj in roll.children if obj.data.materials[0]==mat]
            if not group:
                continue
            bpy.ops.object.select_all(action='DESELECT')
            for obj in group:
                obj.select_set(True)
            bpy.context.view_layer.objects.active=group[0]
            bpy.ops.object.convert(target='MESH')
            if len(group)>1:
                bpy.ops.object.join()
bpy.ops.object.select_all(action='DESELECT')
for obj in [car,*car.children_recursive]:
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(root/'dist/assets/arroyo.glb'),use_selection=True,export_animations=False)
bpy.context.preferences.filepaths.save_version=0
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.region_3d.view_rotation=Vector((4,6,-2)).to_track_quat('-Z','Y')
            area.spaces.active.region_3d.view_location=(0,0,.92)
            area.spaces.active.region_3d.view_distance=6.5
            area.spaces.active.shading.color_type='MATERIAL'
bpy.ops.wm.save_as_mainfile(filepath=str(root/'Wreckline Arroyo 27.blend'))
