"""Render reusable, alpha-transparent cloud and dust volumes in Blender Cycles."""
from math import pi
from mathutils import Vector
from pathlib import Path
from random import Random
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
root=Path(__file__).resolve().parent
output=root/'dist'/'assets'
scene=bpy.context.scene
scene.name='Atmosphere'
scene.render.engine='CYCLES'
scene.cycles.samples=28
scene.cycles.use_denoising=True
scene.cycles.max_bounces=7
scene.cycles.volume_bounces=4
scene.cycles.volume_step_rate=.46
scene.render.threads_mode='FIXED'
scene.render.threads=8
scene.render.film_transparent=True
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGBA'
scene.render.image_settings.compression=75
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.world=bpy.data.worlds.new('Open blue sky')
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.50,.62,.86,1)
scene.world.node_tree.nodes.get('Background').inputs[1].default_value=.35

def aim(o,target):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()

bpy.ops.object.camera_add(location=(.12,-10,1.15))
camera=bpy.context.object
camera.data.type='ORTHO'
camera.data.ortho_scale=4.5
scene.camera=camera
aim(camera,(0,0,0))
bpy.ops.object.light_add(type='SUN',location=(-4,-4,5.9))
sun=bpy.context.object
sun.name='Afternoon sunlight'
sun.data.energy=5
sun.data.angle=pi/45
sun.data.color=(1,.82,.62)
aim(sun,(0,0,0))

def volume(name,lobes,cloud,seed):
    bpy.ops.mesh.primitive_cube_add(size=4)
    box=bpy.context.object
    box.name=name
    material=bpy.data.materials.new(name)
    material.use_nodes=True
    box.data.materials.append(material)
    nodes=material.node_tree.nodes
    link=material.node_tree.links.new
    nodes.clear()
    def plugs(node,values):
        for slot,value in zip(node.inputs,values):
            if isinstance(value,bpy.types.NodeSocket): link(value,slot)
            else: slot.default_value=value
    def math(op,*values):
        node=nodes.new('ShaderNodeMath'); node.operation=op
        plugs(node,values)
        return node.outputs[0]
    def vec(op,*values):
        node=nodes.new('ShaderNodeVectorMath'); node.operation=op
        plugs(node,values)
        return node.outputs['Value' if op=='LENGTH' else 'Vector']
    xyz=nodes.new('ShaderNodeTexCoord').outputs['Object']
    profile=None
    for center,radii in lobes:
        radius=vec('LENGTH',vec('DIVIDE',vec('SUBTRACT',xyz,center),radii))
        bump=math('SUBTRACT',1,radius)
        profile=bump if profile is None else math('SMOOTH_MAX',profile,bump,.23)
    spatial=vec('ADD',xyz,(seed*2.1,seed*1.95,seed*.73))
    noise=nodes.new('ShaderNodeTexNoise')
    link(spatial,noise.inputs['Vector'])
    noise.inputs['Scale'].default_value=3.15 if cloud else 2.76
    noise.inputs['Detail'].default_value=4.3
    noise.inputs['Roughness'].default_value=.64
    noise.inputs['Distortion'].default_value=.27
    eroded=math('ADD',profile,math('MULTIPLY',math('SUBTRACT',noise.outputs['Fac'],.52),.85 if cloud else 1.06))
    density=math('MULTIPLY',math('POWER',math('MAXIMUM',eroded,0),.80 if cloud else 1.33),13.7 if cloud else 9.1)
    scatter=nodes.new('ShaderNodeVolumePrincipled')
    link(density,scatter.inputs['Density'])
    scatter.inputs['Color'].default_value=(.97,.98,1,1) if cloud else (.84,.521,.282,1)
    scatter.inputs['Anisotropy'].default_value=.16 if cloud else .31
    out=nodes.new('ShaderNodeOutputMaterial')
    link(scatter.outputs['Volume'],out.inputs['Volume'])
    return box

cloud=[
    ((-.95,0,-.65),(.65,.66,.42)),((-.23,0,-.59),(.82,.72,.47)),((.59,0,-.57),(.84,.64,.55)),
    ((1.03,.08,-.27),(.46,.54,.57)),((.48,.06,.02),(.68,.64,.73)),((-.1,.08,.17),(.69,.71,.94)),
    ((-.61,.12,.18),(.53,.64,.66)),((-.37,.19,.74),(.53,.56,.59)),((.14,.26,.85),(.57,.64,.64)),
    ((.37,.31,1.19),(.39,.48,.46)),((.73,.37,.69),(.48,.47,.51)),((-.8,-.49,-.19),(.48,.45,.55)),
]
variants=[]
for index in range(2):
    rng=Random(610+index*89)
    lobes=[((x+rng.uniform(-.18,.18),y,z+rng.uniform(-.15,.15)),(rx*rng.uniform(.8,1.12),ry,rz*rng.uniform(.77,1.15)))
           for (x,y,z),(rx,ry,rz) in cloud]
    variants.append((f'cloud-{index+1}',volume(f'Cumulus {index+1}',lobes,True,index+.6),(544,544),True))

for index in range(3):
    rng=Random(8120+index*79)
    lobes=[]
    for n in range(8):
        angle=rng.uniform(0,2*pi)
        x=rng.uniform(-1.07,1.09)
        y=rng.uniform(-.42,.44)
        z=rng.uniform(-.58,.44)
        lobes.append(((x,y,z),(rng.uniform(.40,.73),rng.uniform(.49,.75),rng.uniform(.47,.72))))
    variants.append((f'dust-{index+1}',volume(f'Wheel dust {index+1}',lobes,False,index+.5),(300,256),False))

for _,o,_,_ in variants: o.hide_render=True
for name,o,(w,h),cloudy in variants:
    o.hide_render=False
    camera.data.ortho_scale=4.13 if cloudy else 3.69
    scene.view_settings.exposure=.19 if cloudy else .43
    scene.render.resolution_x=w
    scene.render.resolution_y=h
    scene.render.filepath=str(output/(name+'.png'))
    bpy.ops.render.render(write_still=True)
    o.hide_render=True

variants[0][1].hide_render=False
scene.render.filepath='//cloud-preview.png'
scene.render.resolution_x=544
scene.render.resolution_y=544
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'Red Basin Atmosphere.blend'))
