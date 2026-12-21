"""Blender --background --factory-startup --python tools/garden.py"""
from pathlib import Path
from math import cos, sin, tau, pi
import bpy

OUT = Path(__file__).resolve().parents[1] / 'assets' / 'models'
OUT.mkdir(exist_ok=True, parents=True)
# rays, width, lift, tip taper, notch, layers, surface frequency
flowers = {
    'daisy': (17, .154, .32, .46, 0, 1, 3),
    'lotus': (8, .323, .46, .86, 0, 2, 4),
    'poppy': (5, .645, .54, .38, .055, 1, 5),
    'cosmos': (8, .38, .38, .36, .1, 1, 3.5),
    'lily': (6, .34, .44, .95, 0, 1, 4.5),
    'marigold': (11, .265, .31, .39, .07, 3, 5.5),
    'sakura': (5, .525, .32, .45, .17, 1, 3.3),
    'aster': (15, .145, .24, .69, 0, 2, 4.3),
    'buttercup': (5, .54, .5, .52, 0, 1, 5.3),
    'camellia': (7, .42, .4, .43, 0, 3, 3.8)
}

def mesh(name, verts, faces):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    for face in data.polygons:
        face.use_smooth = True
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    return obj


def blossom(name, count, width, lift, taper, notch, layers):
    # Thin two-sided laminae, with UVs following each petal's veins.
    verts, faces, coords = [], [], []
    leaf = name == 'leaf'
    bud = name == 'Bud'
    sides = 6 if leaf else (10 if count > 9 or bud else 18)
    rings = 9 if leaf else 15
    for layer in range(layers):
        size = .74 ** layer
        for i in range(count):
            seed = i * 15.1 + layer * 3.8
            angle = tau * (i + .49 * layer + .042*sin(seed)) / count
            length = size * (1 + .075 * sin(seed))
            for row in range(rings + 1):
                t = (.5 - .5 * cos(pi * row / rings)) * .998 + .001
                r = sin(t * pi)
                breadth = width * r ** taper * (.60 + .72*t)
                for j in range(sides+1):
                    u = 2*j/sides - 1
                    waves = sin(u*11 + t*2 + seed) + .51*cos(19*u - t + seed)
                    x = .025 + length*(t - notch*(1-abs(u))**2*t**5*r**.32)
                    y = u*breadth*size + .042*sin(seed*2)*r
                    z = .018 + .055 * layer + (lift + .118*layer + .087*sin(seed*3)) * t**1.55
                    z += size * (u*u*breadth*.40 + u*.064*r + .025*waves*t*r**.32)
                    z += .055 * t**5 * cos(seed)
                    x += .015*waves*t**5*r**.48
                    if name == 'lily':
                        z -= .36*t**6
                    elif name in ('poppy','marigold','camellia','cosmos'):
                        z += .044*waves*t**3*r**.26
                        x += .022*waves*t**6*r**.48
                    elif leaf:
                        z = .14*t + .26*r + .065*abs(u)*r
                        y += .10*t*t
                    elif bud:
                        x = .06 + .24*r**.67 - .105*u*u*r + .10*t
                        y = u*.23*r**.62
                        z = t*(.93+.07*cos(seed))
                    verts.append((x*cos(angle)-y*sin(angle),x*sin(angle)+y*cos(angle),z))
                    coords.append((j/sides,t))
                    if row and j:
                        k = len(verts)-1
                        faces.append((k-sides-2,k-1,k,k-sides-1))
    obj = mesh(name, verts, faces)
    uv = obj.data.uv_layers.new()
    for loop in obj.data.loops:
        uv.data[loop.index].uv = coords[loop.vertex_index]
    return obj


def stamens(name):
    # A flared filament and its pollen-bearing tip share a radial direction.
    rays = 6 if name == 'lily' else (78 if name in ('daisy','aster') else 54)
    for tips in (False, True):
        verts, faces = [], []
        for i in range(rays):
            a = i * 2.399963
            frac = (i/rays)**.5
            radius = .105 + .207*frac + .02*sin(i)
            height = .28 + .046*sin(i*72) + .065*frac
            if name in ('daisy', 'aster'):
                radius = .31*frac
                height = .24 - .11*frac**2 + .015*cos(i)
            if name == 'lily':
                a, radius, height = tau*i/6, .32, .60+.065*cos(i)
            tip = .038 if name in ('daisy','aster','lily') else .025
            profile = [(-1, .18),(-.56,.93),(.44,1),(1,.22)] if tips else [(0,.01),(.57,.008),(1,.006)]
            for row,(t,w) in enumerate(profile):
                x = radius + tip*.23*t if tips else radius*(.41+.59*t*t)
                z = height + tip*1.45*t if tips else .035 + (height-.035)*t
                start = len(verts)
                for j in range(5):
                    dx = x + w*cos(tau*j/5)*(tip if tips else 1)
                    dy = w*sin(tau*j/5)*(tip if tips else 1)
                    verts.append((dx*cos(a)-dy*sin(a),dx*sin(a)+dy*cos(a),z))
                    if row:
                        k = start+j
                        nxt = start+(j+1)%5
                        faces.append((k-5,nxt-5,nxt,k))
        mesh('Pollen' if tips else 'Filaments',verts,faces)


def grasses():
    verts, faces = [], []
    for i in range(17):
        angle = i*2.4
        extent = .16+.82*((i*13)%17)/17
        for row in range(4):
            t = row/3
            x = extent*(.43+.57*t**1.7)
            z = (.45+.21*sin(i*3.6))*t - .35*extent*t**3 - .03
            for side in (-1,1):
                y = .036*(1.01-t)*side
                verts.append((x*cos(angle)-y*sin(angle),x*sin(angle)+y*cos(angle),z))
            if row:
                k = len(verts)-1
                faces.append((k-3,k-1,k,k-2))
    mesh('Grass',verts,faces)


for index, (name, params) in enumerate(flowers.items()):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=1)
    world = bpy.context.object
    world.name = 'Planet'
    freq = params[-1]
    for vertex in world.data.vertices:
        x,y,z = vertex.co
        hills = sin(freq*x+index) * cos(freq*y+1) * sin(freq*z)
        ridge = sin(10*x+index)*cos(9*y)*sin(8*z+index)
        vertex.co *= 1 + .033 * hills + .012 * ridge
    for face in world.data.polygons:
        face.use_smooth = True
    blossom(name, *params[:-1]).name = 'Bloom'
    blossom('leaf', 1, .19, .42, .82, 0, 1).name = 'Leaf'
    blossom('Bud', 6, .25, .5, .7, 0, 1)
    stamens(name)
    grasses()
    bpy.ops.export_scene.gltf(filepath=str(OUT / (name+'.glb')), export_format='GLB',
                              export_yup=True, export_texcoords=True, export_materials='NONE')
