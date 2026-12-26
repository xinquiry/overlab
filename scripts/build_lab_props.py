"""Original Overlab fittings. Run blender -b -t 4 -P scripts/build_lab_props.py
from the project root. Dimensions below are millimetres in game axes (+Y up).
"""

from math import sin, cos, pi, tau
from pathlib import Path
import sys
import json
import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_labreplica_glb import bake_contact_shading, convert_all_to_mesh

OUT = Path("public/models").resolve()


def finish(name, rgb, rough=0.34, metal=0, coat=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    inputs = mat.node_tree.nodes["Principled BSDF"].inputs
    inputs["Base Color"].default_value = tuple(
        (c / 255) ** 2.2 for c in bytes.fromhex(rgb)
    ) + (1,)
    inputs["Roughness"].default_value = rough
    inputs["Metallic"].default_value = metal
    inputs["Coat Weight"].default_value = coat
    return mat


def point(x, y, z):
    return Vector((x, -z, y)) * 0.001


def mount(data, mat):
    obj = bpy.data.objects.new(mat.name, data)
    bpy.context.scene.collection.objects.link(obj)
    data.materials.append(mat)
    return obj


def solid(mat, vertices, faces, smooth=False, bevel=0):
    data = bpy.data.meshes.new(mat.name)
    data.from_pydata([point(*p) for p in vertices], [], faces)
    data.update()
    obj = mount(data, mat)
    if smooth:
        for poly in data.polygons:
            poly.use_smooth = True
    if bevel:
        mod = obj.modifiers.new("Edge break", "BEVEL")
        mod.width, mod.segments, mod.harden_normals = bevel * 0.001, 3, True
        obj.modifiers.new("Planar normals", "WEIGHTED_NORMAL")
    return obj


def grid(mat, rings, closed=True, smooth=True):
    n = len(rings[0])
    faces = []
    for row in range(len(rings) - 1):
        for i in range(n if closed else n - 1):
            a, b = row * n + i, row * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    return solid(mat, [v for ring in rings for v in ring], faces, smooth)


def turn(mat, profile, x=0, y=0, z=0, axis="y", n=32, smooth=True):
    def local(a, b, c):
        if axis == "z":
            return x + a, y - c, z + b
        if axis == "x":
            return x + b, y - a, z + c
        return x + a, y + b, z + c

    return grid(
        mat,
        [
            [local(r * sin(tau * i / n), h, r * cos(tau * i / n)) for i in range(n)]
            for h, r in profile
        ],
        smooth=smooth,
    )


def drum(mat, r, h, x=0, y=0, z=0, axis="y", n=24, b=1):
    b = min(b, r * 0.3, h * 0.45)
    return turn(
        mat,
        [(0, 0), (0, r - b), (b, r), (h - b, r), (h, r - b), (h, 0)],
        x,
        y,
        z,
        axis,
        n,
    )


def block(mat, x, y, z, w, h, d, b=2):
    ring = [
        (x + u * w / 2, z + v * d / 2) for u, v in [(-1, 1), (1, 1), (1, -1), (-1, -1)]
    ]
    verts = [(a, y + t * h / 2, c) for t in [-1, 1] for a, c in ring]
    return solid(
        mat,
        verts,
        [(3, 2, 1, 0), (4, 5, 6, 7)]
        + [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)],
        bevel=b,
    )


def line(mat, radius, pts, loop=False):
    data = bpy.data.curves.new(mat.name, "CURVE")
    data.dimensions = "3D"
    data.resolution_u = 5
    data.bevel_depth, data.bevel_resolution = radius * 0.001, 2
    spline = data.splines.new("BEZIER")
    spline.bezier_points.add(len(pts) - 1)
    for p, v in zip(spline.bezier_points, pts):
        p.co = point(*v)
        p.handle_left_type = p.handle_right_type = "AUTO"
    spline.use_cyclic_u = loop
    return mount(data, mat)


def lettering(mat, text, size, x, y, z, wrap=False):
    font = bpy.data.curves.new("Print", "FONT")
    font.body, font.size, font.resolution_u = text, size, 3
    font.align_x = font.align_y = "CENTER"
    obj = mount(font, mat)
    bpy.context.view_layer.update()
    data = bpy.data.meshes.new_from_object(
        obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    )
    bpy.data.objects.remove(obj, do_unlink=True)
    data.materials.clear()
    for v in data.vertices:
        a, b = x + v.co.x, y + v.co.y
        v.co = point(z * sin(a / z), b, z * cos(a / z)) if wrap else point(a, b, z)
    mount(data, mat)


def extinguisher():
    red = finish("Vermilion powder coat", "cd2118", 0.28, 0.14, 0.47)
    brass = finish("Forged brass", "e9b365", 0.26, 0.83)
    green = finish("Working range", "009d62")
    turn(
        red,
        [
            (12, 0),
            (12, 91),
            (17, 106),
            (25, 115),
            (37, 119),
            (53, 120),
            (388, 120),
            (409, 119),
            (424, 116),
            (438, 110),
            (453, 98),
            (464, 82),
            (474, 57),
            (479, 39),
            (482, 35),
            (493, 35),
            (494, 26),
        ],
        n=64,
    )
    turn(
        red,
        [
            (0, 113),
            (0, 120),
            (3, 123),
            (9, 123),
            (12, 121),
            (36, 121),
            (39, 124),
            (42, 124),
            (45, 121),
            (45, 118),
        ],
        n=56,
    )
    for h in (54, 391):
        turn(red, [(h - 3, 119), (h, 121.6), (h + 2, 120), (h + 3, 119)], n=48)
    drum(black, 36, 6, y=492)
    drum(brass, 33, 24, y=496, n=6, b=3)
    turn(
        brass,
        [(515, 27), (521, 27), (523, 24), (557, 24), (560, 20), (567, 20), (567, 0)],
    )
    for y in (523, 552):
        drum(brass, 26, 3, y=y)
    # Stamped double levers, pivot axle and sprung pull pin
    for y, rise, mat in [(564, 0, black), (593, 15, red)]:
        path = [
            (-23, 0),
            (-16, 14),
            (12, 14),
            (54, 6 + rise),
            (142, 4 + rise),
            (166, 8 + rise),
            (171, 0 + rise),
            (150, -8 + rise),
            (52, -9 + rise),
            (7, -3),
            (-17, -10),
        ]
        verts = [(a, y + b, c) for c in (-17, 17) for a, b in path]
        n = len(path)
        solid(
            mat,
            verts,
            [list(range(n)), list(reversed(range(n, 2 * n)))]
            + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)],
            bevel=3,
        )
    block(black, 0, 576, 0, 34, 53, 27)
    drum(steel, 8, 41, 0, 590, -20, "z")
    drum(steel, 3, 78, 8, 572, -24, "z")
    line(
        steel,
        2.4,
        [(8 + 20 * cos(a * pi / 4), 552 + 20 * sin(a * pi / 4), 54) for a in range(8)],
        True,
    )
    # Bourdon dial with a crimped bezel, screen printed scale and needle
    drum(brass, 13, 36, 0, 532, 10, "z", n=6)
    turn(
        steel,
        [(36, 0), (36, 28), (39, 32), (54, 32), (57, 30), (57, 28), (54, 27)],
        0,
        532,
        0,
        "z",
    )
    drum(white, 28, 2, 0, 532, 52, "z", n=48)
    for i in range(31):
        a = (i - 15) * 0.148
        coords = [
            (r * sin(t), 532 + r * cos(t), 54.4)
            for r, t in [
                (18, a - 0.075),
                (18, a + 0.075),
                (25, a + 0.075),
                (25, a - 0.075),
            ]
        ]
        solid(green if abs(i - 15) < 6 else red, coords, [(0, 1, 2, 3)])
        if i % 2:
            line(black, 0.45, [(r * sin(a), 532 + r * cos(a), 54.8) for r in (21, 26)])
    solid(black, [(-2, 526, 55), (2, 526, 55), (4, 554, 55)], [(0, 1, 2)])
    drum(black, 3, 2, 0, 532, 55, "z")
    lettering(black, "bar", 7, 0, 521, 55)
    # Flexible hose loop clears the cylinder and terminates in a ribbed lance.
    drum(brass, 17, 40, -53, 540, 0, "x", n=6)
    drum(steel, 13, 32, -83, 540, 0, "x")
    line(
        black,
        10,
        [
            (-79, 540, 0),
            (-148, 517, 0),
            (-171, 432, 28),
            (-159, 431, 83),
            (-131, 497, 95),
            (-112, 540, 123),
            (-110, 545, 163),
        ],
    )
    drum(steel, 15, 29, -110, 545, 142, "z")
    drum(black, 22, 101, -110, 545, 169, "z", b=4)
    for i in range(8):
        drum(black, 23.5, 4, -110, 545, 178 + i * 11, "z", n=20)
    drum(steel, 23, 8, -110, 545, 267, "z")
    turn(
        black,
        [
            (272, 19),
            (281, 24),
            (302, 34),
            (368, 59),
            (371, 61),
            (377, 61),
            (379, 59),
            (379, 55),
            (370, 54),
            (293, 19),
            (281, 13),
            (280, 0),
        ],
        -110,
        545,
        0,
        "z",
        40,
    )

    # Wrap type around the enamel, preserving sharp strokes even in close-up.
    def stripe(mat, lo, hi, r, w):
        grid(
            mat,
            [
                [(r * sin(a * w / 32), h, r * cos(a * w / 32)) for a in range(-32, 33)]
                for h in (lo, hi)
            ],
            False,
        )

    stripe(white, 104, 354, 121, 1.02)
    stripe(black, 282, 344, 121.8, 0.95)
    stripe(red, 170, 176, 121.8, 0.93)
    for text, size, h, mat in [
        ("CO2", 54, 314, white),
        ("CARBON DIOXIDE", 20, 261, black),
        ("FIRE EXTINGUISHER", 14, 238, black),
        ("2 kg    /    34 B", 22, 202, black),
        ("LAB   01     •     EN 3", 13, 150, black),
    ]:
        lettering(mat, text, size, 0, h, 123, True)
    for i in range(42):
        x = (i - 21) * 3.6
        w = 1 + i % 3
        grid(
            black,
            [
                [(122 * sin(a / 122), h, 122 * cos(a / 122)) for a in [x, x + w]]
                for h in (114, 136)
            ],
            False,
        )


def tray():
    # Continuous, radiused return lip around the replaceable silicone liner.
    rings = []
    for inset, h in [
        (6, 0),
        (1, 4),
        (0, 50),
        (2, 55),
        (6, 57),
        (11, 55),
        (13, 51),
        (15, 36),
        (23, 29),
        (42, 28),
    ]:
        ring = []
        for i in range(4):
            for j in range(9):
                a = (i + j / 8) * pi / 2
                ring.append(
                    (
                        (454 if i < 2 else -454) + (46 - inset) * sin(a),
                        h,
                        (454 if i in (0, 3) else -454) + (46 - inset) * cos(a),
                    )
                )
        rings.append(ring)
    grid(steel, rings)
    block(black, 0, 16, 0, 946, 30, 946, 12)
    block(rubber, 0, 32, 0, 933, 7, 933, 3)
    for i in range(-20, 21):
        block(rubber, i * 22, 35, 0, 5, 3, 894, 0)
    for s in [-1, 1]:
        for t in [-1, 1]:
            drum(steel, 9, 3, s * 450, 36, t * 450, n=12)


def conveyor():
    block(black, 0, 65, 0, 1170, 114, 580, 12)
    for i in range(-3, 4):
        z = i * 82
        drum(steel, 37, 1080, -540, 144, z, "x", 28, 4)
        for s in [-1, 1]:
            drum(rubber, 38, 15, s * 465 - 7, 144, z, "x")
            drum(steel, 19, 8, s * 603 - 4, 144, z, "x", 16)
            drum(black, 10, 10, s * 604 - 5, 144, z, "x", 6)
    for s in [-1, 1]:
        block(black, s * 566, 135, 0, 78, 151, 608, 9)
        block(steel, s * 566, 208, 0, 74, 8, 596, 3)
        for t in [-1, 1]:
            drum(black, 9, 3, s * 566, 212, t * 270, n=6)
            block(rubber, s * 532, 7, t * 246, 86, 14, 76, 5)
            for j in range(6):
                block(rubber, s * 491 - j * s * 21, 68, t * 291, 10, 54, 4, 0)


def chute():
    block(rubber, 0, 6, 0, 528, 12, 528)
    for i in range(4):
        for mat, y, z, w, h, d, b in [
            (black, 130, 265, 526, 260, 48, 6),
            (steel, 260, 265, 534, 20, 58, 6),
            (rubber, 249, 239, 481, 30, 7, 2),
            (steel, 26, 286, 528, 10, 8, 2),
        ]:
            block(mat, 0, y, z, w, h, d, b).rotation_euler.z = i * pi / 2
        drum(steel, 30, 270, 260, 0, 260, n=20, b=4).rotation_euler.z = i * pi / 2
        drum(black, 9, 3, 260, 270, 260, n=6).rotation_euler.z = i * pi / 2
    lettering(white, "SAMPLE    /    OUT", 27, 0, 163, 290)


def stool():
    turn(
        rubber,
        [
            (510, 0),
            (510, 166),
            (517, 200),
            (531, 218),
            (558, 221),
            (573, 216),
            (585, 194),
            (589, 144),
            (582, 83),
            (579, 0),
        ],
        n=48,
    )
    turn(black, [(492, 0), (492, 110), (508, 199), (515, 206), (519, 203), (519, 0)])
    turn(
        steel,
        [
            (78, 0),
            (78, 44),
            (153, 44),
            (158, 39),
            (239, 39),
            (242, 26),
            (497, 26),
            (497, 0),
        ],
    )
    drum(black, 46, 18, y=229)
    line(
        steel,
        11,
        [(201 * sin(i * pi / 6), 221, 201 * cos(i * pi / 6)) for i in range(12)],
        True,
    )
    line(steel, 6, [(0, 489, 0), (120, 482, 0), (194, 456, 0)])
    block(black, 193, 454, 0, 74, 20, 42, 8)
    for i in range(5):
        a = tau * i / 5
        line(
            steel,
            17,
            [
                (r * sin(a), h, r * cos(a))
                for r, h in [(24, 131), (107, 121), (247, 84)]
            ],
        )
        line(steel, 6, [(r * sin(a), 221, r * cos(a)) for r in [27, 201]])
        x, z = 247 * sin(a), 247 * cos(a)
        drum(black, 25, 48, x, 44, z, n=16, b=4)
        for t in [-24, 5]:
            drum(rubber, 34, 19, x + t, 34, z + 14, "x", 16, 3)
            drum(steel, 14, 21, x + t - 1, 34, z + 14, "x", 12)


def plant():
    ceramic = finish("Glazed stoneware", "d8d2c3", 0.38, 0, 0.24)
    soil = finish("Loam", "493225", 0.96)
    leaf = [finish("Chlorophyll", c, 0.42) for c in ("31643a", "54813e", "224d31")]
    turn(
        ceramic,
        [
            (0, 0),
            (0, 156),
            (7, 167),
            (14, 169),
            (17, 163),
            (24, 165),
            (264, 207),
            (270, 211),
            (282, 211),
            (286, 207),
            (286, 196),
            (281, 194),
            (244, 190),
        ],
        n=44,
    )
    drum(soil, 195, 17, y=246, n=40)
    for i in range(26):
        a = i * 2.4
        r = 37 + 5 * i
        drum(soil, 14 + i % 7, 12, r * sin(a), 256 + i % 5, r * cos(a), n=7, b=4)
        rings, vein = [], []
        for j in range(17):
            t = j / 16
            h = 254 + (616 - i * 12) * t - 6 * i * t**3

            def blade(u):
                w = (sin(pi * t) ** 0.76 + 0.02) * u * 57
                d = (
                    r
                    + (72 + i * 7) * t**1.6
                    + abs(w) * 0.31
                    + sin(12 * t + i) * w * 0.19
                )
                return d * sin(a) + w * cos(a), h, d * cos(a) - w * sin(a)

            rings.append([blade(u / 3) for u in range(-3, 4)])
            vein.append(blade(0))
        grid(leaf[i % 3], rings, False)
        line(leaf[1], 1.4, vein[:15:2])


def reagent_set():
    amber = finish("Amber resin", "874627", 0.21, 0.05, 0.44)
    blue = finish("Cap", "295678", 0.44)
    ivory = finish("HDPE", "edece6", 0.42)
    for i in range(-2, 3):
        x = i * 202
        h = 172 + ((i + 3) % 3) * 33
        turn(
            amber if i % 2 else ivory,
            [
                (0, 0),
                (0, 61),
                (4, 69),
                (12, 71),
                (h - 30, 71),
                (h - 18, 68),
                (h - 6, 57),
                (h + 3, 41),
                (h + 9, 37),
                (h + 28, 37),
                (h + 29, 0),
            ],
            x,
            n=24,
        )
        drum(black, 43, 8, x, h + 12, 0, n=20)
        drum(blue if i % 2 else black, 46, 36, x, h + 21, 0, n=28, b=3)
        for j in range(20):
            a = j * tau / 20
            block(
                blue if i % 2 else black,
                x + 46 * sin(a),
                h + 39,
                46 * cos(a),
                3,
                28,
                3,
                0,
            )
        drum(white, 71.6, 96, x, h * 0.47 - 48, 0, n=28, b=0.4)
        drum(blue, 72, 9, x, h * 0.47 + 33, 0, n=28)
        for j, w in enumerate([31, 28, 35, 20]):
            grid(
                black,
                [
                    [
                        (x + 72 * sin(k * w / 288), y, 72 * cos(k * w / 288))
                        for k in range(-4, 5)
                    ]
                    for y in (h * 0.47 - 7 * j + 17, h * 0.47 - 7 * j + 20)
                ],
                False,
            )
        for j in range(9):
            a = j * 0.062 - 0.23
            grid(
                black,
                [
                    [
                        (x + 72 * sin(t), y, 72 * cos(t))
                        for t in (a, a + 0.02 * (1 + j % 2))
                    ]
                    for y in (h * 0.47 - 35, h * 0.47 - 16)
                ],
                False,
            )


def quartz():
    minerals = [
        finish("Prism", c, 0.11, 0.18, 0.8) for c in ("e7f8ff", "9ccadb", "c5dee6")
    ]
    for i in range(37):
        r, a = 20 * (i**0.5), i * 2.4
        h = 248 - r * 1.52 + 24 * sin(i * 7)
        w = 20 + 9 * cos(a)
        rings = []
        for y, k in [(0, 1), (h * 0.79, 1), (h, 0.03)]:
            rings.append(
                [
                    (
                        (r + y * r * 0.003) * sin(a) + w * k * sin(a + j * pi / 3),
                        y,
                        (r + y * r * 0.003) * cos(a) + w * k * cos(a + j * pi / 3),
                    )
                    for j in range(6)
                ]
            )
        grid(minerals[i % 3], rings, smooth=False)


manifest = json.loads((OUT / "manifest.json").read_text())
for build in [extinguisher, tray, conveyor, chute, stool, plant, quartz, reagent_set]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    steel = finish("Brushed steel", "ced3d6", 0.31, 0.89)
    black = finish("Graphite", "252c32", 0.35, 0.18)
    white = finish("Porcelain", "f9f7ed")
    rubber = finish("Elastomer", "363f46", 0.57)
    build()
    convert_all_to_mesh()
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    obj = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.context.view_layer.update()
    bake_contact_shading([obj])
    name = obj.name = build.__name__
    path = OUT / (name + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_vertex_color="ACTIVE", export_texcoords=False
    )
    manifest[name] = dict(
        id=name,
        name="Overlab " + name,
        dimensions_m=list(obj.dimensions),
        file="models/" + path.name,
        size_kb=round(path.stat().st_size / 1024, 1),
        joints=[],
    )
(OUT / "manifest.json").write_text(
    json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"
)
