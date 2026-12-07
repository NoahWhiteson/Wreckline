"""Build an original five-piece sandstone erosion kit for Red Basin."""
from math import cos, pi, sin, tau
from pathlib import Path
from random import Random
import bpy
from mathutils import noise, Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(4481)
root = Path(__file__).resolve().parent
stone = bpy.data.materials.new("Red Basin sandstone")
stone.diffuse_color = (.48, .20, .087, 1)
stone.roughness = .91
# Height and width of distinct wind-cut terraces, caprock, and talus.
profiles = [
    (31, 26, [(0,1),(5,.88),(14,.66),(19,.62),(21,.53),(33,.45),(34,.48),(43,.41),(52,.35),(58,.22),(64,.14),(67,.035)]),
    (52, 30, [(0,1),(5,.91),(12,.74),(14,.67),(20,.64),(21,.58),(27,.56),(28,.61),(33,.59),(34,.55)]),
    (42, 31, [(0,1),(4,.91),(13,.65),(15,.62),(22,.55),(23,.49),(33,.46),(35,.49),(41,.42),(48,.34),(50,.16)]),
    (30, 22, [(0,1),(8,.74),(14,.60),(16,.55),(27,.41),(28,.46),(36,.42),(46,.31),(52,.21),(55,.13)]),
    (38, 33, [(0,1),(6,.87),(11,.75),(13,.71),(19,.65),(20,.60),(25,.58),(28,.53),(31,.59),(36,.49),(38,.38)]),
]

for kind, (width, depth, profile) in enumerate(profiles):
    origin = rng.uniform(0, 7)
    steps = 96
    vertices = []
    levels = [(a+(b-a)*t/7, ra+(rb-ra)*t/7)
              for (a,ra),(b,rb) in zip(profile,profile[1:]) for t in range(7)]
    levels.append(profile[-1])
    for elevation, radius in levels:
        fraction = elevation/profile[-1][0]
        for j in range(steps):
            azimuth = tau*j/steps
            x,y=cos(azimuth),sin(azimuth)
            cut = .055*sin(azimuth*16+.103*elevation+origin)
            cut += .076*sin(azimuth*7-.041*elevation+origin)
            flutes = -.12*abs(sin(azimuth*5+origin+.031*elevation))**9
            breakup = noise.fractal(Vector((x*3.7+origin,y*3.7,elevation*.095)),1.08,2.16,3)
            outline = 1 + .19*cos(azimuth*3+origin) + .10*sin(azimuth*4)
            radial = radius*(outline+cut+flutes+.15*breakup)
            weathering = (1.6*sin(azimuth*3+origin)+1.3*breakup)*min(1,fraction*5)
            vertices.append((x*width*radial+elevation*.12*sin(origin),
                             y*depth*radial+elevation*.23*cos(origin),elevation+weathering-3.1))
    last=(len(levels)-1)*steps
    faces=[(i+j,i+(j+1)%steps,i+steps+(j+1)%steps,i+steps+j)
           for i in range(0,last,steps) for j in range(steps)]
    # Slope the crown so the top reads as a fractured bed, with a closed surface.
    top=len(vertices)
    vertices.append((vertices[last][0]*.22,vertices[last][1]*.20,profile[-1][0]-2.85))
    faces.extend((last+j,last+(j+1)%steps,top) for j in range(steps))
    mesh=bpy.data.meshes.new(f'Sandstone erosion {kind+1}')
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    obj=bpy.data.objects.new(mesh.name,mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(stone)
    for face in mesh.polygons:
        face.use_smooth=True
    obj.select_set(True)
    for level, ratio in [('middle',.38),('far',.13)]:
        proxy=obj.copy()
        proxy.data=mesh.copy()
        proxy.name=f'{obj.name} LOD {level}'
        bpy.context.collection.objects.link(proxy)
        reduction=proxy.modifiers.new('Distance mesh reduction','DECIMATE')
        reduction.ratio=ratio
        proxy.select_set(True)


bpy.ops.export_scene.gltf(filepath=str(root/'dist/assets/basin-sandstone.glb'),
                          use_selection=True,export_animations=False,export_apply=True)
for obj in bpy.data.objects:
    if ' LOD ' in obj.name: obj.hide_set(True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'Red Basin Landforms.blend'))
