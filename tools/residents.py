"""Build the four double-sided figurines with Blender 3.2 in background mode."""
from math import cos, sin, sqrt, pi, tau, exp
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
verts, faces, colors = [], [], []
pile = []
cream, white, peach, pink = 'fff1d9', 'fffaf1', 'f5b193', 'eb8881'
cocoa, ink = '713921', '341f20'
sides = (-1, 1)


weights = {}
joint = 'body'


def bind(name, side=None):
    global joint
    joint = name if side is None else name + ('L' if side<0 else 'R')


def rig(obj, name, offset):
    # All rest axes point along local Y. Feelers and ears follow the neck.
    pivots = {'body': (0,0,0), 'neck': (0,.12,0)}
    if name in ('sheep', 'rabbit'):
        pivots['tail'] = (0,-.56,-.38)
    for s, side in [(-1,'L'),(1,'R')]:
        if name == 'ladybug':
            pivots['ear'+side] = (s*.32,.82,0)
            for i in range(3):
                pivots['leg'+str(i)+side] = (s*.69,.305-.422*i,0)
        elif name == 'hedgehog':
            pivots['fore'+side] = (s*.568,-.135,.52)
            pivots['hind'+side] = (s*.21,-.324,.538)
        else:
            if name == 'rabbit':
                pivots['ear'+side] = (s*.265,.637,0)
                pivots['eye'+side] = (s*.31,.207,.634)
            elif name == 'sheep':
                pivots['ear'+side] = (s*.68,.42,0)
            pivots['fore'+side] = (s*.42,.06,.33)
            pivots['hind'+side] = (s*.37,-.53,-.035) if name == 'rabbit' else (s*.32,-.43,.28)

    arm = bpy.data.armatures.new(name+'Rig')
    rig_obj = bpy.data.objects.new(arm.name, arm)
    bpy.context.collection.objects.link(rig_obj)
    bpy.context.view_layer.objects.active = rig_obj
    bpy.ops.object.mode_set(mode='EDIT')
    for label, pos in pivots.items():
        bone = arm.edit_bones.new(name+'_'+label)
        bone.head = pos
        bone.tail = Vector(pos)+Vector((0,.26,0))
        if label != 'body':
            parent = 'neck' if label.startswith(('ear','eye')) else 'body'
            bone.parent = arm.edit_bones[name+'_'+parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    groups = {k:obj.vertex_groups.new(name=name+'_'+k) for k in pivots}
    for k, indices in weights.items():
        groups[k].add(indices,1,'REPLACE')
    # Blend the neck into the continuous coat instead of splitting the mesh.
    if name in ('sheep','hedgehog'):
        for i in weights['body']:
            t = max(0,min(1,(verts[i][1]+.28)/.92))
            blend = t*t*(3-2*t)
            groups['body'].add([i],1-blend,'REPLACE')
            groups['neck'].add([i],blend,'REPLACE')
    obj.parent = rig_obj
    obj.modifiers.new('Pose','ARMATURE').object = rig_obj
    rig_obj.location.x = offset
    weights.clear()
    bind('body')


def rgb(code):
    if not isinstance(code, str):
        return code
    return tuple(int(code[i:i+2], 16) / 255 for i in (0, 2, 4))


def dye(base, paint, amount):
    t = min(1, max(0, amount))
    return tuple(a+(b-a)*t for a,b in zip(rgb(base),rgb(paint)))


def blush(base):
    def paint(x,y,z):
        rose = exp(-((abs(x)-.54)/.25)**2 - ((y+.16)/.155)**2)
        return dye(base(x,y,z) if callable(base) else base, 'f28470', rose*max(0,z)*.96)
    return paint


# Local +Z is the belly, -Z is the back. Rounded, tapered forms share
# one vertex-painted mesh per animal so a turn needs no material swaps.
def form(center, radii, color, tilt=0, taper=0, axis=None, detail=16, shade=.08, sculpt=None, fur=0):
    start = len(verts)
    rows = detail // 2
    rot = Vector((0, 1, 0)).rotation_difference(Vector(axis).normalized()) if axis else None
    for row in range(rows + 1):
        lat = pi * row / rows
        y = -cos(lat)
        for col in range(detail):
            a = tau * col / detail
            x, z = sin(lat) * cos(a), sin(lat) * sin(a)
            u, v, w = radii[0]*x*(1-taper*y), radii[1]*y, radii[2]*z*(1-taper*y)
            if sculpt:
                u, v, w = sculpt(u, v, w)
            point = Vector((u*cos(tilt)-v*sin(tilt), u*sin(tilt)+v*cos(tilt), w))
            if rot:
                point = rot @ point
            verts.append(tuple(point + Vector(center)))
            if fur:
                pile.append((len(verts)-1, fur(x,y,z) if callable(fur) else fur))
            tint = color(x,y,z) if callable(color) else color
            colors.append(tuple(c*(1-shade*(1-y)*.5) for c in rgb(tint)))
            if row:
                i = start + row*detail + col
                j = start + row*detail + (col+1)%detail
                faces.append((i-detail, i, j, j-detail))
    weights.setdefault(joint, []).extend(range(start, len(verts)))


def finish(name, offset):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = True
    # Bake soft creases where paws, ears and tufts meet.
    tree = BVHTree.FromPolygons(verts, faces)
    rays = [Vector((cos(i*2.4)*sqrt(1-h*h), sin(i*2.4)*sqrt(1-h*h), h))
            for i in range(24) for h in [(i+.5)/12-1]]
    painted = []
    for v, tint in zip(mesh.vertices, colors):
        origin = v.co + v.normal*.006
        occlusion = 0
        for ray in rays:
            dot = ray.dot(v.normal)
            if dot <= 0:
                continue
            dist = tree.ray_cast(origin, ray, .36)[3]
            if dist is not None:
                occlusion += dot * (1-dist/.36)
        # Moving eyelids must not leave an open-eye shadow baked into the fur.
        x,y,z = v.co
        if name == 'rabbit' and z > .46 and abs(y-.232)<.23 and .12<abs(x)<.48:
            occlusion *= .18
        painted.append(tuple(c*max(.60, 1-.062*occlusion) for c in tint)+(1,))
    layer = mesh.vertex_colors.new(name='Dye')
    for loop in mesh.loops:
        layer.data[loop.index].color = painted[loop.vertex_index]
    if pile:
        # The groom map's U channel stores the local strand length in mesh units.
        length = {}
        for i, strand in pile:
            vertex = mesh.vertices[i]
            # Stop underlying coat fibers at the bib, paws and facial details.
            hit = tree.ray_cast(vertex.co + .001*vertex.normal, vertex.normal, strand+.02)[3]
            length[i] = strand if hit is None else max(0,hit-.015)
        groom = mesh.uv_layers.new(name='FurLength')
        for loop in mesh.loops:
            groom.data[loop.index].uv = (length.get(loop.vertex_index,0),0)
        pile.clear()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    rig(obj,name,offset)
    verts.clear()
    faces.clear()
    colors.clear()


def face(y, z, gap=.285, nose=cocoa):
    for s in sides:
        x = s*gap
        bind('neck')
        form((x,y,z), (.054,.061,.044), '271d20', detail=22)
        form((x-.016,y+.021,z+.04), (.013,.014,.007), white, detail=12)
    form((0,y-.105,z+.049), (.091,.067,.063), nose, taper=-.26, detail=20)
    form((-.025,y-.088,z+.1), (.021,.012,.008), 'ffdcbe', detail=10)


def rabbit_ear(side):
    bind('ear',side)
    # Sweep the two ears along different arcs, turning one tip forward.
    def sweep(x,y,z):
        t = (y+.56)/1.12
        if side > 0:
            return x+.24*t+.038*sin(pi*t), y*.93, z-.08*sin(pi*t)+.11*t**4
        # Rotate each cross section with the bend, keeping the tip padded.
        a = .14+2.03*t
        return ((.65+x)*cos(a)-.65*cos(.14),
                (.65+x)*sin(a)-.65*sin(.14)-.51, z+.14*t*t)
    def lining(x,y,z):
        inner = (1-(x/.70)**2-(y/.86)**2)*6 if z>0 else 0
        rim = dye('fff0d5','ca8959',.33+.50*y+.12*x)
        return dye(rim, dye('f4988b','ffd3bc',y*.8),inner)
    form((side*.227,1.03,0),(.218,.56,.148),lining,taper=-.13,detail=64,sculpt=sweep,
         fur=lambda x,y,z: .043-.031*max(0,z))


def rabbit_eye(s):
    bind('eye',s)
    x,y = s*.31,.207
    form((x,y,.642),(.079,.087,.061),'321f23',detail=28)
    form((x-.021,y+.03,.697),(.018,.019,.009),white,detail=14)


def rabbit_hind(s, coat):
    bind('hind',s)
    form((s*.39,-.689,-.063),(.25,.332,.31),coat,tilt=-s*.14,detail=36,fur=.069)
    # A single soft foot. The pads follow its sole, not the leg's silhouette.
    angle = -.20*s
    def sole(x,y,z):
        return (.341*s+x*cos(angle)-y*sin(angle),-.909+x*sin(angle)+y*cos(angle),.18+z)
    form(sole(0,0,0),(.177,.25,.206),cream,angle,-.09,detail=40,
         fur=lambda x,y,z: .046*(1-max(0,z)**3))
    form(sole(0,-.026,.201),(.073,.064,.017),'f1a296',angle,detail=20)
    for dx in (-1,0,1):
        form(sole(.068*dx,.105-.018*abs(dx),.18),(.026,.032,.015),'f6b2a4',angle,detail=14)


def rabbit():
    def coat(x,y,z):
        return dye('e5b485','b77751',.28+.24*sin(x*4+y*2)+.12*y)
    def mask(x,y,z):
        # Warm cinnamon cap, feathered ivory cheeks and a narrow blaze.
        cheek = -.14+.13*cos(6*x)+.15*abs(x)
        blaze = (.102-.055*y-abs(x+.027*sin(6*y)))*14
        ivory = max(blaze,(cheek-y)*6)*max(0,z*2)
        return dye(coat(x,y,z),'fff2da',ivory)
    def cheeks(x,y,z):
        return (x*(1+.062*exp(-((y+.17)/.17)**2)), y, z)
    def face_fur(x,y,z):
        return .08-.066*max(0,z)**3
    form((0,-.431,-.067),(.631,.622,.543),coat,taper=.115,detail=54,
         fur=lambda x,y,z: .074*max(0,min(1,1.35-2*z)))
    form((0,-.515,.233),(.447,.454,.294),cream,detail=40,fur=.047)
    bind('neck')
    form((0,.255,.081),(.774,.649,.605),blush(mask),taper=.105,detail=80,sculpt=cheeks,fur=face_fur)
    for s in sides:
        bind('neck')
        form((s*.077,.086,.661),(.112,.08,.066),'fff6df',s*.16,detail=28,fur=.015)
        rabbit_eye(s)
        rabbit_ear(s)
        bind('fore',s)
        form((s*.341,-.466,.393),(.125,.183,.142),white,-s*.59,detail=30,fur=.035)
        rabbit_hind(s,coat)
    bind('neck')
    form((0,.023,.644),(.087,.078,.048),'763a3e',taper=-.25)
    form((0,-.012,.687),(.05,.027,.012),'f28884')
    form((0,.148,.72),(.073,.056,.042),'c35e60',taper=-.38,detail=24)
    form((-.018,.166,.759),(.017,.008,.006),'ffdcc1',detail=10)
    for i in (-1,0,1):
        form((i*.087,.836,.186),(.073,.142-.024*abs(i),.092),
             'efc699',-.47*i-.33,taper=.38,detail=20)
    bind('tail')
    form((0,-.757,-.525),(.214,.202,.193),white,detail=44,fur=.072)


def sheep():
    def curl(x,y,z):
        s = 1+.061*sin(12*x+3*y)*cos(10*y+2*z)*cos(12*z+2*x)+.025*sin(21*x-19*z)*sin(15*y)
        return x*s,y*s,z*s
    form((0,-.065,0),(.92,.99,.735),'fff4dd',detail=96,sculpt=curl)
    for s in sides:
        bind('ear',s)
        form((s*.825,.429,.02),(.19,.358,.17),'ad7654',-s*1.34,detail=26)
        form((s*.859,.442,.113),(.11,.265,.101),'f29c85',-s*1.34)
    bind('neck')
    form((0,.214,.491),(.644,.523,.318),blush('ebbf92'),taper=.06,detail=60)
    form((0,.098,.756),(.239,.14,.08),'ffdbad',detail=22)
    face(.224,.783,.267)
    for i in range(-2,3):
        form((i*.195,.703-.039*i*i,.426),(.217,.21,.18),white,detail=24)
    for i in range(-1,2):
        form((i*.199,.793,.194),(.241,.204,.246),cream)
    for s in sides:
        for y,x in [(-.185,.46),(-.619,.292)]:
            bind('fore' if y>-.4 else 'hind',s)
            form((s*x,y,.552),(.157,.21,.156),'edc89c',-.49*s)
            form((s*x,y+.024,.652),(.119,.133,.087),'915642',-.49*s)
    bind('tail')
    form((0,-.71,-.49),(.177,.225,.193),cream)


def mantle():
    # One continuous curled coat: a scalloped opening around the face and
    # short staggered, lighter V strokes following the direction of the nap.
    cols, rows = 160, 94
    base = len(verts)
    for i in range(rows+1):
        u = i/rows
        for j in range(cols):
            a = tau*j/cols
            b = .47+.35*cos(a)
            opening = .83+.18*cos(a)-.33*max(0,-cos(a))**3
            t = opening + (pi-opening)*u
            edge = exp(-u*13)
            wave = .5+.5*cos(18*a+.36*sin(5*a))
            r = sin(t)
            x,y = r*sin(a), r*cos(a)
            # Etch each short stroke into the surface, not a separate spike.
            row = u*7+.085*cos(8*a)
            band = int(row//1)
            phase = a/tau*max(5,18-band*2)+band*.5+.063*sin(6*a+u*9)
            line = abs((phase+.5)%1-.5)
            h = row-band
            stroke = exp(-((line-.32*h)/.072)**2)*sin(pi*h)**.72
            ridge = (.5+.5*cos(phase*tau))*sin(pi*h)
            shape = 1+.047*wave*edge+.04*ridge*r-.017*stroke*r+.013*sin(13*a+4*u)*r
            # Curl the lower lip over the belly.
            lip = max(0,-cos(a))**3*edge
            z = .786*cos(t)*shape - .14*lip
            verts.append((x*.974*shape, y*shape+.043*lip, z))
            brown = dye('865032','bd855e',.27+b*.29+.25*ridge+.16*wave*edge)
            colors.append(dye(brown,'f5cf9c',.68*stroke*r))
            if i:
                k = base+i*cols+j
                nxt = base+i*cols+(j+1)%cols
                faces.append((k-cols,nxt-cols,nxt,k))
    # Turn the edge inward so that the opening has a rounded, solid rim.
    for row in range(1,6):
        for j in range(cols):
            x,y,z = verts[base+j]
            f = row*pi/10
            verts.append((x*(1-.14*sin(f)),y*(1-.14*sin(f)),z-.17*(1-cos(f))))
            colors.append(dye(colors[base+j],'774834',row*.095))
            k=len(verts)-1
            nxt=k-j+(j+1)%cols
            prev=base+j if row==1 else k-cols
            other=prev-j+(j+1)%cols
            faces.append((prev,k,nxt,other))


def hedgehog_paws(s):
    # Two shallow grooves scallop the toes without separate floating digits.
    def toes(x, y, z):
        groove = exp(-((abs(x)-.034)/.011)**2)*max(0,y/.14)**2
        return x, y-.02*groove, z*(1-.19*groove)

    def mitten(x,y,z):
        return dye('c68c61','ffdfbb',.56+.49*y+.15*z)

    bind('fore',s)
    def curl(x,y,z):
        x,y,z = toes(x,y,z)
        return x, y, z+.54*y-.023*(y/.162)**2
    form((s*.485,-.074,.646),(.096,.162,.093),mitten,s*.91,
         taper=.09,detail=48,sculpt=curl)

    bind('hind',s)
    def sole(x,y,z):
        fur = dye('d3966b','ffebca',.49+.42*z+.21*y)
        if z<=0:
            return fur
        # Paint the pads directly onto the curved sole.
        pad = 1-(x/.43)**2-((y+.16)/.26)**2
        for i in (-1,0,1):
            pad = max(pad,1-((x-.42*i)/.15)**2-((y-.43+.09*abs(i))/.13)**2)
        return dye(fur,'efa793',pad*3)
    form((s*.248,-.236,.664),(.111,.146,.092),sole,-s*.32,
         taper=-.09,detail=64,sculpt=toes)


def hedgehog():
    mantle()
    weights['body'] = list(range(len(verts)))
    form((0,.014,.113),(.874,.855,.535),'945739',detail=40)
    form((0,-.042,.446),(.676,.518,.274),cream,detail=44)
    def forehead(x,y,z):
        return dye('fff1d6','c28b65',(y-.25+.48*abs(x)+.055*cos(14*x))*2.5)
    bind('neck')
    form((0,.244,.488),(.651,.414,.338),blush(forehead),taper=.1,detail=72)
    for s in sides:
        bind('neck')
        form((s*.444,.505,.589),(.129,.13,.098),'f9d7ac',detail=22)
        form((s*.446,.521,.661),(.076,.081,.04),'ad6348',detail=18)
        hedgehog_paws(s)
    face(.212,.798,.244)


def ladybug():
    dark='432f35'
    # A single surface shared by the wings and belly, with a recessed seam.
    def shell(x,y,z):
        if z>=0:
            bib = (.77**2-x*x-(y+.062)**2)*24
            return dye(dark,dye('ffdeaa','eda064',.44-.5*y),bib)
        edge = .12*abs(x)+.17*(1-y)+.31*exp(-(x/.085)**2)
        red = dye('ff6851','a62820',edge)
        line = 1-abs(x)/.036
        return dye(dark,dye(red,'34252c',line),(-z-.024)*17)

    def profile(x,y,z):
        if z<0:
            z *= 1.27-.061*exp(-(x/.049)**2)
        return x,y,z
    form((0,-.165,0),(.9,.873,.51),shell,detail=112,sculpt=profile)
    for s in sides:
        bind('body')
        for x,y,r in [(.32,.45,.138),(.68,-.026,.145),(.317,-.504,.146)]:
            z = -sqrt(1-x*x-y*y)
            form((s*.9*x,.873*y-.165,z*.648),(r,.029,r),'37262c',
                 axis=(s*x/.9,y/.873,z/.648),detail=28)
        for i in range(3):
            bind('leg'+str(i),s)
            y = .305-.422*i
            form((s*(.925-.14*abs(i-1)),y,0),(.092,.179,.088),dark,s*(-1.57+i*.37-.37))
        bind('ear',s)
        form((s*.424,1.025,0),(.037,.285,.035),dark,-s*.532,detail=10)
        form((s*.562,1.261,0),(.102,.102,.097),dark)
    bind('neck')
    form((0,.548,0),(.645,.522,.473),dark,detail=28)
    form((0,.493,.235),(.552,.419,.368),blush('ffe4bf'),detail=48)
    face(.49,.571,.22)
    for s in sides:
        bind('body')
        form((s*.288,-.218,.475),(.119,.152,.083),dark,-s*.48,detail=22)
        form((s*.243,-.575,.4),(.116,.139,.096),dark,s*.22,detail=22)
        bind('neck')
        form((s*.382,.641,-.324),(.118,.098,.049),cream)


for i, build in enumerate([ladybug,sheep,rabbit,hedgehog]):
    build()
    finish(build.__name__, (i-1.5)*2.7)

# Keep an editable studio file locally; the site only needs the compact GLB.
(root/'work').mkdir(exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=str(root/'work'/'residents.blend'))
for arm in bpy.data.armatures:
    bpy.data.objects[arm.name].location.x = 0
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(root/'assets'/'residents.glb'), export_format='GLB',
                          export_yup=False, export_colors=True, export_materials='NONE')
