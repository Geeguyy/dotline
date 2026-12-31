# One shot of a clip of a vase, frame by frame. The vase, the table and the light are made here: no file is read.
# It says "done N" when frame N is whole, so that a stop loses at most one frame. TOUCHSTONE_AGAIN: how often this shot was asked for (1 the first time); each time the light stands a little differently.
import bpy, math, os, sys

arg = dict(zip(sys.argv[sys.argv.index("--") + 1 :][::2], sys.argv[sys.argv.index("--") + 2 :][::2]))
out, shot, first, last = arg["--out"], arg["--shot"], int(arg["--from"]), int(arg["--to"])
glaze = {"celadon": (0.30, 0.46, 0.36), "white": (0.80, 0.76, 0.68), "clay": (0.55, 0.22, 0.11), "indigo": (0.05, 0.10, 0.26)}[arg["--glaze"]]
again, FRAMES = int(os.environ.get("TOUCHSTONE_AGAIN", "1")), 12

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
scene = bpy.context.scene


def material(name, color, rough, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    if "Coat Weight" in b.inputs:
        b.inputs["Coat Weight"].default_value = coat
    return m


# the outline of the vase, foot to lip, outside and back down the inside, turned once around
line = [(0.0, 0.0), (0.42, 0.0), (0.46, 0.05), (0.62, 0.35), (0.78, 0.75), (0.80, 1.05), (0.66, 1.40), (0.38, 1.68), (0.27, 1.90), (0.28, 2.10), (0.40, 2.26), (0.37, 2.27), (0.24, 2.10), (0.23, 1.90), (0.30, 1.70)]
turns = 96
verts = [(r * math.cos(2 * math.pi * k / turns), r * math.sin(2 * math.pi * k / turns), z) for r, z in line for k in range(turns)]
faces = [(i * turns + k, i * turns + (k + 1) % turns, (i + 1) * turns + (k + 1) % turns, (i + 1) * turns + k) for i in range(len(line) - 1) for k in range(turns)]
mesh = bpy.data.meshes.new("vase")
mesh.from_pydata(verts, [], faces)
mesh.shade_smooth()
vase = bpy.data.objects.new("vase", mesh)
scene.collection.objects.link(vase)
smooth = vase.modifiers.new("smooth", "SUBSURF")
smooth.levels = smooth.render_levels = 2
mesh.materials.append(material("glaze", glaze, 0.28, 0.6))

# a table that goes over into the wall behind it
back = [(-3.2, 0.0), (1.8, 0.0), (2.6, 0.12), (3.1, 0.55), (3.3, 1.4), (3.3, 7.0)]
sheet = bpy.data.meshes.new("back")
sheet.from_pydata([(x, y, z) for y, z in back for x in (-9, 9)], [], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(back) - 1)])
sheet.shade_smooth()
wall = bpy.data.objects.new("back", sheet)
scene.collection.objects.link(wall)
sheet.materials.append(material("plaster", (0.62, 0.53, 0.43), 0.9))


def light(place, size, power, color):
    data = bpy.data.lights.new("light", "AREA")
    data.size, data.energy, data.color = size, power, color
    o = bpy.data.objects.new("light", data)
    o.location = place
    o.rotation_euler = (-o.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)


side = math.radians(-52 + 14 * (again - 1))
light((4.2 * math.sin(side), -4.2 * math.cos(side), 4.6), 1.8, 420, (1.0, 0.86, 0.68))
light((4.5, -2.5, 2.2), 3.5, 60, (0.70, 0.82, 1.0))
scene.world = bpy.data.worlds.new("world")
scene.world.color = (0.10, 0.095, 0.09)

target = bpy.data.objects.new("target", None)
scene.collection.objects.link(target)
camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
scene.collection.objects.link(camera)
follow = camera.constraints.new("TRACK_TO")
follow.target, follow.track_axis, follow.up_axis = target, "TRACK_NEGATIVE_Z", "UP_Y"
scene.camera = camera


def stand(t):
    """where the camera is at t (0 to 1) of each shot, what it looks at, and its lens"""
    turn = lambda a, far, high: (far * math.sin(math.radians(a)), -far * math.cos(math.radians(a)), high)
    if shot == "around":
        return turn(-28 + 56 * t, 7.2, 1.9), (0, 0, 1.12), 50
    if shot == "neck":
        return turn(24 - 14 * t, 4.0, 2.5 + 0.35 * t), (0, 0, 1.75 + 0.15 * t), 70
    return turn(-8 + 6 * t, 6.2 + 2.6 * t, 3.4 - 1.4 * t), (0, 0, 1.0), 45


scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 640, 360, 100
scene.render.image_settings.file_format = "PNG"
for n in range(first, last + 1):
    t = (n - 1) / (FRAMES - 1)
    camera.location, target.location, camera.data.lens = stand(t * t * (3 - 2 * t))
    scene.render.filepath = os.path.join(out, f"{n}.png")
    bpy.ops.render.render(write_still=True)
    print(f"done {n}", flush=True)
