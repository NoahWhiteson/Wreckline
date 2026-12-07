"""Model, keyframe and export Wreckline's Arroyo bolt-on catalog."""
from math import cos, pi, sin, tau
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

PROJECT = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
scene.frame_end = 40
kits = []
serial = 0


def surface(name, color, roughness, metallic=0, emission=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*color, 1)
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metallic
    if emission:
        shader.inputs['Emission Color'].default_value = (*color, 1)
        shader.inputs['Emission Strength'].default_value = emission
    return mat


steel = surface('Bead-blasted steel', (.32, .36, .36), .41, .81)
zinc = surface('Worn edge silver', (.48, .46, .40), .37, .78)
iron = surface('Blue-black cast iron', (.065, .077, .08), .54, .66)
black = surface('Carbon and soot', (.022, .025, .026), .63, .28)
rubber = surface('Worn tire rubber', (.044, .040, .038), .87)
lug = surface('Dusted tread faces', (.079, .070, .057), .89)
rust = surface('Heat oxide bronze', (.32, .119, .045), .48, .59)
red = surface('Chipped vermilion enamel', (.39, .058, .035), .52, .32)
sand = surface('Ochre field paint', (.51, .27, .061), .55, .33)
teal = surface('Petrol blue enamel', (.045, .25, .28), .46, .61)
ivory = surface('Aged ivory lettering', (.65, .52, .30), .66)
etch = surface('Raised graphite lettering', (.14,.129,.108), .83)
bronze = surface('Heat-stained bronze edge', (.36,.207,.11), .41, .77)
blue = surface('Cool ion glass', (.037, .52, .95), .28, .24, 3)
gold = surface('Amber plasma', (1, .25, .018), .34, 0, 4)
violet = surface('Violet ion glass', (.48, .13, .97), .26, .31, 3.6)
hot = surface('Pale exhaust core', (1, .78, .32), .35, 0, 5)


def bake_finish(material, seed, edge):
    rng = np.random.default_rng(seed)
    size = 256
    x, y = np.meshgrid(np.arange(size, dtype=np.float32)/size,
                       np.arange(size, dtype=np.float32)/size)
    fine = rng.random((size,size),dtype=np.float32)
    stain = .66 + np.sin(x*23+y*4)*np.cos(y*29-x*5)*.15 + fine*.33
    hairlines = np.clip((fine+.10*np.sin(y*218+x*7)-.957)*3,0,.31)
    primer = np.clip((stain+.18*fine-1.05)*1.4,0,edge)
    color = np.array(material.diffuse_color[:3])
    rgb = color[None,None,:]*stain[:,:,None]
    rgb = rgb*(1-primer[:,:,None])+np.array([.33,.26,.20])*primer[:,:,None]
    rgb += hairlines[:,:,None]*.16
    pixels = np.ones((size,size,4),dtype=np.float32)
    pixels[:,:,:3] = np.clip(rgb,0,1)**(1/2.2)
    image = bpy.data.images.new(material.name+' workshop wear',size,size)
    image.pixels.foreach_set(pixels.ravel())
    image.pack()
    nodes = material.node_tree.nodes
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = image
    material.node_tree.links.new(tex.outputs['Color'],nodes.get('Principled BSDF').inputs['Base Color'])


for i,mat in enumerate((steel,zinc,red,sand,teal,iron,rust)):
    bake_finish(mat,29+i, .28 if mat in (red,sand,teal) else .13)


def name_part(label, parent, material, point):
    global serial
    serial += 1
    obj = bpy.context.object
    obj.name = f'{label} {serial:03}'
    obj.parent = parent
    obj.location = point
    obj.data.materials.append(material)
    return obj


def blank(name, parent=None, loc=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = loc
    obj.empty_display_size = .14
    return obj


def kit(ident, column, row):
    root = blank(ident, loc=(column*3.5, row*2.35, 0))
    kits.append(root)
    return root


def bevel(obj, width, segments=2):
    mod = obj.modifiers.new('Machined edge radius', 'BEVEL')
    mod.width, mod.segments = width, segments
    obj.modifiers.new('Face normals', 'WEIGHTED_NORMAL')
    return obj


def block(parent, label, pos, size, material, edge=.017, rotation=0):
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = name_part(label, parent, material, pos)
    for vertex in obj.data.vertices:
        vertex.co.x *= size[0]
        vertex.co.y *= size[1]
        vertex.co.z *= size[2]
    obj.rotation_euler.z = rotation
    return bevel(obj, edge)


def barrel(parent, label, a, b, radius, material, sides=24, tip=None):
    a, b = Vector(a), Vector(b)
    axis = b-a
    if tip is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=radius, depth=axis.length)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=radius, radius2=tip, depth=axis.length)
    obj = name_part(label, parent, material, (a+b)*.5)
    obj.rotation_euler = axis.to_track_quat('Z','Y').to_euler()
    for poly in obj.data.polygons:
        poly.use_smooth = len(poly.vertices) == 4
    return bevel(obj, min(.008, radius*.10))


def pipe(parent, label, points, radius, material):
    curve = bpy.data.curves.new(label, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth, curve.bevel_resolution = radius, 3
    curve.use_fill_caps = True
    path = curve.splines.new('BEZIER')
    path.bezier_points.add(len(points)-1)
    for vertex, point in zip(path.bezier_points, points):
        vertex.co = point
        vertex.handle_left_type = vertex.handle_right_type = 'AUTO'
    obj = bpy.data.objects.new(label, curve)
    scene.collection.objects.link(obj)
    obj.parent = parent
    obj.data.materials.append(material)
    return obj


def torus(parent, label, pos, radius, section, material, axis='Z'):
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=10,
                                    major_radius=radius, minor_radius=section)
    obj = name_part(label, parent, material, pos)
    if axis == 'X':
        obj.rotation_euler.y = pi/2
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def bolt(parent, pos, axis=(0, 0, 1), material=zinc, size=.025):
    start = Vector(pos)
    barrel(parent, 'Hex fastener', start, start+Vector(axis)*size*.55, size, material, 6)


def formed(parent, label, vertices, faces, material, thickness, edge):
    data = bpy.data.meshes.new(label)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(label, data)
    scene.collection.objects.link(obj)
    obj.parent = parent
    data.materials.append(material)
    if material in (steel,zinc,sand,red,teal,iron,rust):
        lo=[min(p[axis] for p in vertices) for axis in range(3)]
        span=[max(p[axis] for p in vertices)-lo[axis] for axis in range(3)]
        u,v=sorted(range(3),key=lambda axis:span[axis],reverse=True)[:2]
        uv=data.uv_layers.new()
        for loop in data.loops:
            p=vertices[loop.vertex_index]
            uv.data[loop.index].uv=((p[u]-lo[u])/max(.001,span[u]),(p[v]-lo[v])/max(.001,span[v]))
    if thickness:
        shell = obj.modifiers.new('Pressed metal thickness','SOLIDIFY')
        shell.thickness = thickness
    return bevel(obj, edge, 3)


def stamped_text(parent, text, pos, size, material, back=False):
    data = bpy.data.curves.new(text, 'FONT')
    data.body, data.align_x, data.size = text, 'CENTER', size
    data.extrude, data.bevel_depth, data.resolution_u = .0014, .00065, 4
    data.materials.append(material)
    obj = bpy.data.objects.new(text, data)
    scene.collection.objects.link(obj)
    obj.parent, obj.location = parent, pos
    if back:
        obj.rotation_euler.x = pi
    return obj


def forged_spoke(parent, angle, side, depth, width, mat):
    points = [(r*cos(angle)-w*sin(angle),r*sin(angle)+w*cos(angle),side*z)
              for r,w,z in [(.070,-width*.39,depth-.007),(.070,width*.39,depth-.007),
                            (.163,width*.55,depth-.019),(.239,width*.40,depth+.015),
                            (.239,-width*.53,depth+.015),(.156,-width*.42,depth-.019)]]
    face = tuple(range(len(points)))
    if side>0:
        face = tuple(reversed(face))
    formed(parent,'Dish-forged tapered spoke',points,[face],mat,.022,.006)



def marked_plate(parent, pos, width, color):
    x, y, z = pos
    block(parent, 'Serialized metal plate', pos, (.14, width, .009), color, .004)
    for i in range(4):
        block(parent, 'Silkscreen wear stripe', (x-.04+i*.025, y, z+.005), (.009, width*.60, .005), ivory, .001)
    for side in (-1, 1):
        bolt(parent, (x+.05, y+side*width*.40, z+.005), size=.013)


def animation(node, ident, attribute, frames):
    for frame, value in frames:
        setattr(node, attribute, value)
        node.keyframe_insert(data_path=attribute, frame=frame)
    node.animation_data.action.name = f'{ident} motion'


def tire(ident, row, accent, pattern):
    root = kit(ident, -2, row)
    # Both beadlocks are modeled so the same raw assembly fits both sides.
    profile = [(-.161,.290),(-.147,.338),(-.124,.382),(-.097,.403),(-.072,.410),
               (.072,.410),(.097,.403),(.124,.382),(.147,.338),(.161,.290)]
    if pattern == 'slick':
        profile = [(z,r+.008*(1-abs(z)/.161)) for z,r in profile]
    rings = 72
    profile += [(.151,.249),(-.151,.249)]
    verts = [(r*cos(i*tau/rings), r*sin(i*tau/rings), z) for z,r in profile for i in range(rings)]
    faces = [(p*rings+i,p*rings+(i+1)%rings,((p+1)%len(profile))*rings+(i+1)%rings,
              ((p+1)%len(profile))*rings+i) for p in range(len(profile)) for i in range(rings)]
    data = bpy.data.meshes.new('Rounded tire carcass')
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(f'{ident} tire carcass', data)
    scene.collection.objects.link(obj)
    obj.parent = root
    data.materials.append(rubber)
    for face in data.polygons:
        face.use_smooth = True
    if pattern == 'slick':
        for z in (-.083,-.029,.029,.083):
            torus(root, 'Shallow circumferential drainage line', (0,0,z), .412, .0027, black)
        for edge in (-.121,.121):
            for i in range(38):
                a=i*tau/38
                obj=block(root,'Shallow cut shoulder strip',(.398*cos(a),.398*sin(a),edge),
                          (.014,.044,.028),black,.004,a)
                obj.rotation_euler.rotate_axis('X',.40)
    else:
        layers = 3 if pattern == 'gravel' else 2
        count = 30 if pattern == 'gravel' else 23
        for j in range(layers):
            z = (j-(layers-1)/2)*(.108 if layers==2 else .076)
            for i in range(count):
                angle = (i+.42*(j%2))*tau/count
                width=.073 if pattern=='gravel' else .109
                step=.057 if pattern=='gravel' else .091
                profile=[(-step*.70,-width*.22),(-step*.25,-width*.50),
                         (step*.66,-width*.37),(step*.55,width*.36),
                         (-step*.08,width*.50),(-step*.76,width*.23)]
                tilt=(-1 if j%2 else 1)*(.18 if pattern=='gravel' else .43)
                points=[]
                for radius,spread in ((.399,1),(.423,.85)):
                    for along,cross in profile:
                        t=angle+along*spread/.42
                        points.append((radius*cos(t),radius*sin(t),z+(cross+along*tilt)*spread))
                tread_faces=[(6,7,8,9,10,11)]+[(k,(k+1)%6,(k+1)%6+6,k+6) for k in range(6)]
                formed(root,'Chamfered traction paddle',points,tread_faces,lug,0,.004)
    barrel(root, 'Pressed wheel barrel', (0,0,-.152), (0,0,.152), .266, iron, 48)
    for side in (-1, 1):
        z = side*.157
        torus(root, 'Beadlock lip', (0,0,z), .251, .015, accent)
        torus(root, 'Machined lip highlight', (0,0,z+side*.010), .265, .0048, zinc)
        torus(root, 'Molded rub line', (0,0,side*.147), .327, .0039, rubber)
        barrel(root, 'Dished hub face', (0,0,side*.144), (0,0,side*.174), .087, zinc,32,.071)
        barrel(root, 'Recessed hub dust cap', (0,0,side*.174), (0,0,side*.179), .047, iron,24,.038)
        stamped_text(root,{'gravel':'GRAVEL','dune':'DUNE / 27','slick':'SALT / 27'}[pattern],
                     (0,.304,side*.156),.040,etch,back=side<0)
        spoke_count = {'gravel':7,'dune':5,'slick':10}[pattern]
        for i in range(spoke_count):
            a=i*tau/spoke_count
            forged_spoke(root,a,side,.154,.040 if pattern=='slick' else .058,accent)
            if pattern!='slick':
                block(root,'Inner spoke relief',(.177*cos(a),.177*sin(a),side*.144),
                      (.060,.015,.005),zinc,.003,a+.07)
        for i in range(12):
            a=i*tau/12
            bolt(root,(.250*cos(a),.250*sin(a),z+side*.016),(0,0,side),size=.012)
        for i in range(5):
            a=i*tau/5
            bolt(root,(.057*cos(a),.057*sin(a),z+side*.014),(0,0,side),iron,.015)


tire('dune', 0, sand, 'dune')
tire('gravel', 1, zinc, 'gravel')
tire('slick', 2, teal, 'slick')


def induction(ident, row, accent, style):
    root = kit(ident, -1, row)
    block(root, 'Gasket and mounting flange', (0,0,.018), (.67,.69,.039), black)
    block(root, 'Sand-cast intake body', (-.04,0,.093), (.54,.55,.137), accent, .041)
    for y in (-.27,.27):
        for x in (-.25,.25):
            bolt(root,(x,y,.044),size=.023)
        for i in range(8):
            block(root, 'Cast heat fin', (-.29+i*.078,y,.102), (.024,.106,.109), steel, .007)
        pipe(root,'Braided return line',[(-.29,y,.065),(-.41,y*1.4,.145),(-.17,y*1.6,.157),(.03,y*1.25,.102)],.021,rust)
    rotor = blank(f'{ident} rotor',root,(.29,0,.18))
    if style == 'blower':
        block(root,'Lower blower runner',(-.015,0,.189),(.59,.62,.11),iron,.042)
        block(root,'Rounded ram scoop',(-.01,0,.257),(.58,.63,.148),red,.052)
        for y in (-.207,-.104,0,.104,.207):
            block(root,'Raised casting line',(-.04,y,.329),(.37,.018,.014),red,.006)
        block(root,'Inset intake',(.278,0,.237),(.024,.52,.104),black,.009)
        for y in (-.17,0,.17):
            barrel(root,'Trumpet lip',(.279,y,.237),(.321,y,.237),.073,zinc,24,.062)
            barrel(root,'Intake throat',(.312,y,.237),(.324,y,.237),.048,black)
        rotor.location=(.329,0,.237)
        for y in (-.17,0,.17):
            block(rotor,'Swinging intake butterfly',(0,y,0),(.009,.087,.081),bronze,.009)
            barrel(rotor,'Butterfly linkage axle',(0,y-.063,0),(0,y+.063,0),.008,zinc,12)
        keyframes=[(1,(0,-.10,0)),(8,(0,-.46,0)),(16,(0,-1.16,0))]
    elif style == 'twin':
        for side in (-1,1):
            y=side*.226
            barrel(root,'Compressor bell',(-.12,y,.23),(.245,y,.23),.142,steel,44,.122)
            torus(root,'Cast sealing seam',(.05,y,.23),.132,.012,bronze,'X')
            for a in (0,tau/3,2*tau/3):
                bolt(root,(.248,y+.115*cos(a),.23+.115*sin(a)),(1,0,0),size=.012)
            torus(root,'Compressor lip',(.263,y,.23),.106,.020,zinc,'X')
            barrel(root,'Recessed compressor',( .249,y,.23),(.252,y,.23),.097,black)
            pipe(root,'Polished crossover',[(-.18,y,.22),(-.34,y,.26),(-.36,y*.37,.27),(-.24,y*.23,.31)],.045,rust)
        rotor.location=(.271,0,.23)
        for side in (-1,1):
            vane = blank(f'{ident} impeller {side}',root,(.275,side*.226,.23))
            for i in range(9):
                a=i*tau/9
                obj=block(vane,'Swaged impeller blade',(0,.056*cos(a),.056*sin(a)),(.016,.074,.015),zinc,.004)
                obj.rotation_euler.x=a+.3
            animation(vane,f'{ident} compressor {side}','rotation_euler',
                      [(1,(0,0,0)),(6,(side*tau/3,0,0)),(11,(side*2*tau/3,0,0)),(16,(side*tau,0,0))])
        block(rotor,'Bypass linkage',(0,0,0),(.052,.14,.022),rust,.012)
        keyframes=[(1,(0,0,-.29)),(8,(0,0,.16)),(16,(0,0,.95))]
    else:
        block(root,'Tall heat exchanger',(-.09,0,.214),(.44,.58,.15),iron,.045)
        for i in range(11):
            block(root,'Stacked cooler fin',(.147,-.224+i*.045,.217),(.032,.014,.094),zinc,.003)
        for z in (.167,.269):
            block(root,'Pressed cooler edge',(.151,0,z),(.034,.50,.022),bronze,.004)
        for side in (-1,1):
            pipe(root,'Sweep intake',( (.19,side*.19,.19),(.24,side*.31,.23),(.06,side*.39,.26),
                  (-.27,side*.26,.34),(-.30,side*.15,.36)),.058,steel)
            bolt(root,(-.30,side*.15,.40),size=.023)
        rotor.location=(.174,0,.22)
        for i in range(3):
            block(rotor,'Spring shutter',(0,0,(i-1)*.041),(.012,.29,.017),sand,.004)
        keyframes=[(1,(0,.11,0)),(8,(0,.40,0)),(16,(0,.84,0))]
    marked_plate(root,(-.16,0,.319 if style=='blower' else .296),.16,black)
    animation(rotor,ident+' throttle','rotation_euler',keyframes)


induction('blower',0,red,'blower')
induction('twin',1,teal,'twin')
induction('ram',2,sand,'ram')


def plasma_shell(parent,label,length,radius,tint,direction):
    rings, sides = 12, 28
    vertices, faces = [], []
    for ring in range(rings):
        t=ring/(rings-1)
        rim=radius*(1-t)**.68*(1+.15*sin(t*pi*2))+.001
        for i in range(sides):
            a=i*tau/sides
            r=rim*(1+.11*sin(a*3+t*8))
            vertices.append((r*cos(a),r*sin(a),length*(t-.5)))
    for ring in range(rings-1):
        a=ring*sides
        for i in range(sides):
            j=(i+1)%sides
            faces.append((a+i,a+j,a+sides+j,a+sides+i))
    obj=formed(parent,label,vertices,faces,tint,0,.001)
    obj.location.x=direction*length/2
    obj.rotation_euler=Vector((direction,0,0)).to_track_quat('Z','Y').to_euler()
    for face in obj.data.polygons:
        face.use_smooth=True



def booster(ident,row,accent,glow,nozzles):
    root=kit(ident,0,row)
    block(root,'Receiver bracket',(0,0,0),(.29,1.26,.16),iron,.032)
    block(root,'Part-number tag',(.088,0,.091),(.126,.28,.018),iron,.007)
    stamped_text(root,{'overdrive':'A / 67','reserve':'L / 60','snap':'S / 64'}[ident],
                 (.09,-.085,.102),.052,ivory)
    for y in (-.57,.57):
        bolt(root,(.06,y,.088),size=.032)
    jets=blank(f'{ident} jets',root,(-.467,0,0))
    collars=blank(f'{ident} spool',root,(-.44,0,0))
    for index,y in enumerate(nozzles):
        z=.06+(index%2)*.06 if len(nozzles)==3 else .06
        radius={'overdrive':.132,'reserve':.153,'snap':.113}[ident]
        lip=radius+.014
        barrel(root,'Ceramic-cooled pressure chamber',(.15,y,z),(-.29,y,z),radius,accent,40,radius*.88)
        for x in (-.22,-.11,.035,.102):
            torus(root,'Cooling collar',(x,y,z),radius*.93,.016, steel,'X')
        if ident=='reserve':
            for a in (0,tau/3,2*tau/3):
                c,h = cos(a)*(radius+.012),sin(a)*(radius+.012)
                barrel(root,'Long-burn accumulator rail',(.11,y+c,z+h),(-.31,y+c,z+h),.022,teal,18)
            barrel(root,'Copper charge canister',(.15,y,z+.17),(-.19,y,z+.17),.043,bronze,28)
        elif ident=='snap':
            for x in (-.22,-.15,-.08):
                block(root,'Quick-recharge heat sink',(x,y,z+.108),(.035,.195,.073),bronze,.01)
        else:
            for side in (-1,1):
                block(root,'Afterburner armor shoe',(-.11,y+side*.121,z+.037),(.27,.05,.125),red,.013)
        barrel(root,'Bell nozzle',(-.235,y,z),(-.44,y,z),radius*.58,iron,44,lip)
        torus(collars,'Traveling nozzle rim',(-.007,y,z),lip-.014,.016,bronze,'X')
        barrel(root,'Throat cap',(-.440,y,z),(-.448,y,z),radius*.78,black)
        torus(root,'Hot nozzle gasket',(-.449,y,z),radius*.66,.009,glow,'X')
        pipe(root,'Protected coolant loop',[(.03,y,z+.10),(-.045,y+.10,z+.188),(-.22,y+.084,z+.167),(-.29,y,z+.10)],.014,zinc)
        for a in [i*tau/7 for i in range(7)]:
            bolt(collars,(-.005,y+cos(a)*lip*.80,z+sin(a)*lip*.80),(-1,0,0),zinc,.010)
        pulse=blank(f'{ident} flame {index}',jets,(0,y,z))
        length={'overdrive':1.02,'reserve':.83,'snap':.73}[ident]
        plasma_shell(pulse,'Shaped ion plume',length,radius*.78,glow,-1)
        plasma_shell(pulse,'Shaped white-hot core',length*.66,radius*.40,hot,-1)
    wave={'overdrive':(1.20,.91,1.28),'reserve':(1.09,.97,1.11),'snap':(1.36,.84,1.18)}[ident]
    animation(jets,ident,'scale',[(1,(1,1,1)),(4,(wave[0],1,1)),(8,(wave[1],1,1)),
                               (12,(wave[2],1,1)),(17,(1,1,1))])
    animation(collars,ident+' spool','location',[(1,(-.44,0,0)),(8,(-.465,0,0)),(16,(-.514,0,0))])


booster('overdrive',0,red,gold,(-.43,.43))
booster('reserve',1,teal,blue,(-.37,.37))
booster('snap',2,sand,violet,(-.44,0,.44))


def nose(ident,row,accent,style):
    root=kit(ident,1,row)
    block(root,'Frame mounting bar',(.025,0,0),(.18,1.83,.16),iron,.026)
    slider=blank(f'{ident} isolators',root)
    for side in (-1,1):
        y=side*.63
        block(root,'Tow socket plate',(.11,y,.035),(.18,.24,.22),accent,.029)
        for dy in (-.084,.084):
            bolt(root,(.209,y+dy,.057),(1,0,0),size=.024)
        barrel(root,'Rubber impact mount',(.087,y,0),(.228,y,0),.078,black,24)
    if style=='bull':
        formed(slider,'Pressed bridge skid',[(.27,-.53,-.19),(.27,.53,-.19),(.33,.48,-.055),
               (.33,-.48,-.055)],[(0,1,2,3)],iron,.021,.017)
        for z in (-.10,.13):
            pipe(slider,'Mandrel bent steel bar',[(.05,-.93,z),(.25,-.80,z),(.33,-.55,z),
                 (.33,.55,z),(.25,.80,z),(.05,.93,z)],.057,zinc)
        for y in (-.59,.59):
            barrel(slider,'Guard upright',(.30,y,-.13),(.30,y,.17),.036,iron)
        block(slider,'Number plate backing',(.334,0,.021),(.039,.51,.18),red,.017)
        for side in (-1,1):
            torus(root,'Tow eye',(.21,side*.78,-.12),.059,.016,bronze,'X')
            block(slider,'Guard pad',(.33,side*.57,.005),(.053,.125,.228),black,.026)
        motion=[(1,(0,0,0)),(3,(-.090,0,-.014)),(6,(.021,0,.004)),(9,(-.014,0,0)),(16,(0,0,0))]

    elif style=='spike':
        block(slider,'Spiked carrier plate',(.203,0,.014),(.11,1.74,.183),accent,.024)
        for i in range(7):
            y=(i-3)*.239
            tip_x=.56-abs(y)*.15
            tip_z=.084+(i%2)*.058
            corners=[(.252,y-.066,.004),(.252,y+.066,.004),(.252,y+.056,.119),(.252,y-.056,.119)]
            point=(tip_x,y*1.105,tip_z)
            formed(slider,'Faceted scavenged chisel',corners+[point],
                   [(0,3,2,1),(0,1,4),(1,2,4),(2,3,4),(3,0,4)],zinc,0,.010)
            torus(slider,'Horn weld collar',(.259,y,.062),.067,.010,rust,'X')
        for y in (-.73,-.51,.51,.73):
            bolt(slider,(.261,y,-.027),(1,0,0),size=.014)
        motion=[(1,(0,0,0)),(2,(-.046,0,-.010)),(5,(.015,0,.004)),(10,(0,0,0))]
    else:
        for side in (-1,1):
            rib=[(.40,.02,-.14),(.40,.31,-.14),(.34,.60,-.13),(.18,.90,-.09)]
            brow=[(.33,.02,.16),(.32,.31,.15),(.25,.60,.14),(.13,.90,.11)]
            points=[(x,y*side,z) for x,y,z in rib+brow]
            faces=[(i,i+1,i+5,i+4) if side>0 else (i+4,i+5,i+1,i) for i in range(3)]
            formed(slider,'Curved plow skin',points,faces,sand,.027,.010)
            pipe(slider,'Replaceable plow blade',[(x,y*side,z) for x,y,z in rib],.028,zinc)
            pipe(slider,'Folded plow leading seam',[(x,y*side,z) for x,y,z in brow],.017,bronze)
            for x,y,z in rib[:-1]:
                bolt(slider,(x-.007,y*side,z+.051),(1,0,0),size=.023)
        block(slider,'Center blade splice',(.371,0,-.058),(.043,.102,.238),iron,.012)
        motion=[(1,(0,0,0)),(4,(-.116,0,-.025)),(8,(-.035,0,-.010)),
                (13,(.016,0,.006)),(20,(0,0,0))]
    animation(slider,ident,'location',motion)


nose('bull',0,red,'bull')
nose('spike',1,red,'spike')
nose('wedge',2,sand,'wedge')


def mount(ident,row,accent,glow,style):
    root=kit(ident,2,row)
    block(root,'Roof rail foot',(-.03,0,.033),(.62,.83,.055),black,.024)
    for side in (-1,1):
        block(root,'Roof load spreader',(-.03,side*.30,.051),(.64,.087,.052),iron,.015)
        pipe(root,'Flexible power umbilical',[(-.30,side*.24,.075),(-.33,side*.31,.119),
             (-.24,side*.264,.159),(-.10,side*.204,.167)],.019,black)
    barrel(root,'Articulated turntable',(0,0,.055),(0,0,.145),.26,steel,48)
    torus(root,'Indexer groove',(0,0,.122),.223,.014,rust)
    for x in (-.23,.23):
        for y in (-.34,.34):
            bolt(root,(x,y,.062),size=.026)
    slider=blank(f'{ident} carriage',root,(0,0,.204))
    if style=='rivet':
        block(slider,'Folded steel receiver',(0,0,0),(.57,.46,.249),red,.039)
        block(slider,'Side feed housing',(-.085,.272,-.012),(.30,.15,.193),iron,.026)
        for side in (-1,1):
            y=side*.233
            block(slider,'Riveted maintenance plate',(-.04,y,.018),(.41,.031,.138),iron,.018)
            for x in (-.178,.112):
                for z in (-.025,.06):
                    bolt(slider,(x,y+side*.023,z),(0,side,0),size=.018)
            pipe(slider,'External return loop',[(.14,y,.064),(.19,y*1.31,.092),
                 (.074,y*1.34,.132),(-.14,y,.106)],.019,rust)
        for x in (-.204,-.157,-.11):
            block(slider,'Receiver vent cap',(x,0,.136),(.020,.246,.022),steel,.004)
        barrel(slider,'Oversize game cannon',(.23,0,.04),(.73,0,.04),.096,iron,36,.071)
        torus(slider,'Rivet bell collar',(.72,0,.04),.061,.018,zinc,'X')
        barrel(slider,'Scalloped pulse jacket',(.28,0,.04),(.61,0,.04),.111,iron,36,.090)
        for x in (.35,.53,.65):
            torus(slider,'Dark nickel sleeve edge',(x,0,.04),.095-(x-.35)*.05,.010,bronze,'X')
        for side in (-1,1):
            formed(slider,'Faceted heat shield',[(.14,side*.13,.097),(.59,side*.090,.106),
                   (.53,side*.12,-.010),(.19,side*.155,-.060)],[(0,1,2,3)],red,.014,.012)
        tips=[(.75,0,.04)]
        recoil=[(1,(0,0,.204)),(3,(-.173,0,.228)),(5,(-.120,0,.218)),
                (9,(.022,0,.201)),(13,(-.012,0,.206)),(17,(0,0,.204))]
        tilt=[(1,(0,0,0)),(3,(0,-.092,0)),(8,(0,.038,0)),(17,(0,0,0))]
    elif style=='twinshot':
        block(slider,'Twin cassette enclosure',(-.08,0,.012),(.50,.68,.19),teal,.038)
        tips=[]
        for side in (-1,1):
            y=side*.195
            barrel(slider,'Short pulse tube',(.15,y,.02),(.57,y,.02),.088,iron,28,.078)
            for x in (.29,.45,.54):
                torus(slider,'Reinforcing band',(x,y,.02),.080,.012,zinc,'X')
            block(slider,'Twin emitter side baffle',(.29,y*1.28,.047),(.38,.031,.126),teal,.014)
            for x in (.18,.29,.40):
                bolt(slider,(x,y*1.36,.061),(0,side,0),size=.013)
            tips.append((.585,y,.02))
        recoil=[(1,(0,0,.204)),(3,(-.091,-.013,.219)),(5,(-.043,.012,.210)),
                (7,(-.067,.008,.215)),(10,(.009,0,.202)),(15,(0,0,.204))]
        tilt=[(1,(0,0,0)),(3,(0,-.057,-.041)),(7,(0,-.033,.038)),(15,(0,0,0))]
    else:
        block(slider,'Armored pulse cell',(-.10,0,.02),(.49,.62,.21),iron,.046)
        for side in (-1,1):
            y=side*.204
            block(slider,'Arc rail extrusion',(.29,y,.03),(.65,.128,.132),accent,.018)
            block(slider,'Insulated emitter rail',(.29,y,.103),(.54,.045,.020),glow,.006)
            for x in (.08,.30,.52):
                block(slider,'Heat sink band',(x,y,.035),(.033,.142,.126),zinc,.011)
        for y in (-.146,.146):
            barrel(slider,'Armored arc cell',(-.28,y,.106),(.02,y,.106),.056,bronze,26)
            torus(slider,'Induction ring',(.011,y,.106),.051,.012,glow,'X')
        for x in (-.195,-.12,-.047):
            block(slider,'Ceramic bridge shielding',(x,0,.12),(.038,.334,.052),iron,.012)
        tips=[(.634,0,.045)]
        recoil=[(1,(0,0,.204)),(3,(-.057,0,.238)),(5,(-.052,0,.227)),
                (8,(-.031,0,.213)),(13,(.008,0,.202)),(19,(0,0,.204))]
        tilt=[(1,(0,0,0)),(3,(0,-.068,0)),(9,(0,.021,0)),(19,(0,0,0))]
    for y in (-.14,.14):
        marked_plate(slider,(-.095,y,.122),.13,iron)
    for x,y,z in tips:
        barrel(slider,'Resonator glow insert',(x-.010,y,z),(x+.004,y,z),.042,glow,24)
    marker=blank(f'{ident} muzzle',slider,(tips[0][0],0,tips[0][2]))
    flash=blank(f'{ident} flash', marker)
    for i,(x,y,z) in enumerate(tips):
        bloom=blank(f'{ident} flash emitter {i}',flash,(x-tips[0][0],y,z-tips[0][2]))
        for length,radius,material in [(.32,.087,glow),(.41,.040,hot)]:
            plasma_shell(bloom,'Fictional energy bloom',length,radius,material,1)
    animation(slider,ident,'location',recoil)
    animation(slider,ident,'rotation_euler',tilt)


mount('rivet',0,red,gold,'rivet')
mount('twinshot',1,teal,blue,'twinshot')
mount('arc',2,sand,violet,'arc')


def merge_meshes(root):
    # Assemble visible hardware into one mesh per rigid or keyed transform.
    for child in list(root.children):
        if child.type == 'EMPTY':
            merge_meshes(child)
    objects = [obj for obj in root.children if obj.type in {'MESH','CURVE','FONT'}]
    if not objects:
        return
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.convert(target='MESH')
    objects = bpy.context.selected_objects
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    obj = bpy.context.object
    obj.name = root.name + ' hardware'


for root in kits:
    merge_meshes(root)

scene.frame_set(1)
bpy.ops.object.select_all(action='DESELECT')
for root in kits:
    root.select_set(True)
    for part in root.children_recursive:
        part.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(PROJECT/'dist/assets/arroyo-workshop.glb'),
                          use_selection=True, export_animations=True,
                          export_animation_mode='ACTIONS', export_cameras=False, export_lights=False)

# Presentation rig and identifying labels live only in the editable Blender file.
floor = surface('Workshop slate', (.085,.099,.107), .71)
block(blank('Presentation',loc=(0,2.35,-.49)),'Display floor',(0,0,0),(18,9,.10),floor,.03)
labels = {'dune':'DUNE PADDLES','gravel':'GRAVEL GRIP','slick':'SALT SLICKS',
          'blower':'ROOTS BLOWER','twin':'TWIN TURBO','ram':'RAM INTAKE',
          'overdrive':'AFTERBURNER','reserve':'LONGSHOT','snap':'SNAP JET',
          'bull':'BULL BAR','spike':'SCRAP TEETH','wedge':'PLOW WEDGE',
          'rivet':'RIVET CANNON','twinshot':'TWIN PULSE','arc':'ARC DRIVER'}
for root in kits:
    text=bpy.data.curves.new(root.name+' label','FONT')
    text.body=labels[root.name]
    text.size=.17
    text.align_x='CENTER'
    text.materials.append(ivory)
    label=bpy.data.objects.new(text.name,text)
    scene.collection.objects.link(label)
    label.location=root.location+Vector((0,-.78,-.43))

bpy.ops.object.camera_add(location=(3,-13,20))
camera=bpy.context.object
camera.rotation_euler=(Vector((0,2.0,0))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO'
camera.data.ortho_scale=17.5
scene.camera=camera
for pos,energy,size,color in [((1,-5,10),2350,9,(1,.78,.55)),((-7,6,7),1650,7,(.52,.73,1)),
                              ((7,7,6),1500,6,(1,.46,.29))]:
    bpy.ops.object.light_add(type='AREA',location=pos)
    light=bpy.context.object
    light.data.energy=energy
    light.data.shape='DISK'
    light.data.size=size
    light.data.color=color
    light.rotation_euler=(Vector((0,2,0))-light.location).to_track_quat('-Z','Y').to_euler()
scene.world=bpy.data.worlds.new('Workshop ambient')
scene.world.color=(.17,.17,.17)
scene.render.resolution_x=1440
scene.render.resolution_y=900
scene.render.resolution_percentage=100
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(PROJECT/'Wreckline Arroyo Workshop.blend'))
