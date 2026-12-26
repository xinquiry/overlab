"""Export selected LabReplica articulated Blender assets into lightweight web-ready GLB files.

Usage:
    blender -b --factory-startup --python-exit-code 1 -P scripts/export_labreplica_glb.py -- \
        --labreplica /path/to/labreplica \
        --out public/models
    blender -b --factory-startup --python-exit-code 1 -P scripts/build_lab_props.py
    vp fmt public/models/manifest.json
"""

from __future__ import annotations

import argparse
import json
import runpy
import sys
import tempfile
from math import cos, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

ASSETS = {
    "waste_bin": "biohazard_waste_bin",
    "petri": "petri_dish_90mm",
    "cork": "cork_ring_deep_seat",
    "rotavap": "rotary_evaporator_vertical_coil",
    "photoreactor": "photoreactor_three_switch",
    "stirrer": "hotplate_stirrer_bronze_well",
    "extractor": "separatory_funnel_supported",
    "robot_arm": "robot_arm_six_axis_gripper",
    "extinguisher_cabinet": "fire_extinguisher_cabinet_compact",
    "fume_hood": "workstation_tinted_lift_sash",
    "flask": "round_bottom_flask_500ml",
    "tap": "laboratory_tap_three_outlet",
    "rack": "tube_rack_eight_position",
    "refrigerator": "refrigerator_side_by_side_dark",
    "balance": "analytical_balance_wide_touch",
    "reagent_bottle": "reagent_bottle_square_red_cap",
}

TARGET_MAX_TRIS_PER_LINK = 7500


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--labreplica", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--only", nargs="+", choices=ASSETS)
    return p.parse_args(argv)


def zup_to_yup(v: list[float] | tuple[float, float, float]) -> list[float]:
    # Blender Z-up -> glTF/Three.js Y-up: (x, y, z) -> (x, z, -y)
    return [round(float(v[0]), 6), round(float(v[2]), 6), round(-float(v[1]), 6)]


def convert_all_to_mesh() -> None:
    scene = bpy.context.scene
    bpy.ops.object.select_all(action="DESELECT")
    convertible = [
        o for o in list(scene.objects) if o.type in {"FONT", "CURVE", "SURFACE", "META"}
    ]
    if convertible:
        for o in convertible:
            o.select_set(True)
        bpy.context.view_layer.objects.active = convertible[0]
        bpy.ops.object.convert(target="MESH")
    bpy.ops.object.select_all(action="DESELECT")


def remove_non_mesh_and_studio(studio_collections: set[str]) -> None:
    for col_name in list(studio_collections):
        col = bpy.data.collections.get(col_name)
        if not col:
            continue
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(col)

    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            bpy.data.objects.remove(obj, do_unlink=True)


def tune_materials_for_webgl() -> None:
    """Preserve authentic LabReplica PBR finishes and tag borosilicate glass cleanly."""
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        bsdf = next(
            (n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None
        )
        if not bsdf:
            continue
        trans = bsdf.inputs.get("Transmission Weight")
        if trans and trans.default_value > 0.5:
            # Tag glass material name so Three.js upgrades it to crisp clearcoat physical glass
            if "glass" not in mat.name.lower() and "boron" not in mat.name.lower():
                mat.name = f"Glass_{mat.name}"
            bsdf.inputs["Roughness"].default_value = max(
                0.04, min(0.10, bsdf.inputs["Roughness"].default_value)
            )
            bsdf.inputs["Alpha"].default_value = 0.34


def decimate_if_needed(obj: bpy.types.Object, max_tris: int) -> None:
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    eval_mesh = eval_obj.to_mesh()
    tri_count = sum(max(1, len(p.vertices) - 2) for p in eval_mesh.polygons)
    eval_obj.to_mesh_clear()

    if tri_count <= max_tris:
        return
    ratio = max(0.18, min(0.85, max_tris / float(tri_count)))
    mod = obj.modifiers.new("WebDecimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True


def collect_link_objects(asset_meta: dict) -> dict[str, list[bpy.types.Object]]:
    links_meta = asset_meta.get("links", [])
    default_link = next(
        (l["name"] for l in links_meta if l.get("default")), "base_link"
    )
    col_to_link: dict[str, str] = {}
    for link in links_meta:
        for col_name in link.get("collections", []):
            col_to_link[col_name] = link["name"]

    link_objs: dict[str, list[bpy.types.Object]] = {l["name"]: [] for l in links_meta}
    link_objs.setdefault(default_link, [])

    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        assigned = default_link
        for col in obj.users_collection:
            if col.name in col_to_link:
                assigned = col_to_link[col.name]
                break
        link_objs.setdefault(assigned, []).append(obj)
    return link_objs


def bake_contact_shading(objects: list[bpy.types.Object], translucent=False) -> None:
    """Exclude glass from opaque bakes. Clear vessels alone receive weaker self-shadow."""
    vertices, faces = [], []
    for obj in objects:
        offset = len(vertices)
        vertices.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
        for poly in obj.data.polygons:
            mat = obj.data.materials[poly.material_index]
            if mat and (translucent or "glass" not in mat.name.lower()):
                faces.append([offset + i for i in poly.vertices])
    if not faces:
        return
    tree = BVHTree.FromPolygons(vertices, faces)
    # Cosine-weighted Fibonacci hemisphere. Short falloff keeps shading
    # local to seams even on articulating links.
    directions = []
    for i in range(18):
        r = sqrt((i + 0.5) / 18)
        directions.append(Vector((r * cos(i * 2.4), r * sin(i * 2.4), sqrt(1 - r * r))))
    for obj in objects:
        mesh = obj.data
        colors = mesh.color_attributes.new("Contact", "BYTE_COLOR", "POINT")
        normals = obj.matrix_world.to_3x3().inverted_safe().transposed()
        for v in mesh.vertices:
            n = (normals @ v.normal).normalized()
            origin = obj.matrix_world @ v.co + 0.00032 * n
            orient = n.to_track_quat("Z", "Y")
            shadow = 0.0
            for d in directions:
                distance = tree.ray_cast(origin, orient @ d, 0.048)[3]
                if distance is not None:
                    shadow += 1.0 - distance / 0.048
            value = 1 - (0.25 if translucent else 0.76) * shadow / len(directions)
            colors.data[v.index].color = (value, value, value, 1)
        mesh.color_attributes.active_color = colors


def export_asset(alias: str, asset_dir: Path, out_dir: Path) -> dict:
    build_py = asset_dir / "build.py"
    asset_json = asset_dir / "asset.json"
    meta = json.loads(asset_json.read_text(encoding="utf-8"))

    # Run build.py in fresh Blender state without rendering
    ns = runpy.run_path(str(build_py), run_name="labreplica_export")
    if alias == "petri":
        # Open dish only. Keep the analytic normals at sector boundaries.
        ns["sweep"].__globals__["STEPS"] = 80
        base = bpy.data.collections.new("base_link")
        bpy.context.scene.collection.children.link(base)
        ns["material"]("Clear polystyrene", (0.975, 0.993, 1), 0.046, 0.23, 0.993)
        ns["material"]("Internal interface", (1, 1, 1), 0, 0)
        ns["setup_exterior_surface"]()
        ns["dish"](base)
        meta["links"] = [{"name": "base_link"}]
        meta["joints"] = []
        meta["dimensions_m"] = [0.0892, 0.0892, 0.0139]
    elif "build" in ns:
        ns["build"]()
    else:
        # Standalone generators initialise materials inside main().
        argv = sys.argv
        with tempfile.TemporaryDirectory() as tmp:
            try:
                sys.argv = [str(build_py), "--", "--out", tmp]
                ns["main"]()
            finally:
                sys.argv = argv

    convert_all_to_mesh()
    remove_non_mesh_and_studio(set(meta.get("studio_collections", ["Studio"])))
    tune_materials_for_webgl()

    if alias == "flask":
        # Source asset lies on its side. The far lip circle is centred
        # on the neck axis. Stand it on the bulb's south pole for IK.
        wall = bpy.data.objects["Hollow glass wall"]
        centre = Vector((0, -0.026, max(v.co.z for v in wall.data.vertices) - 0.052))
        lip = [
            v.co - centre for v in wall.data.vertices if (v.co - centre).length > 0.1077
        ]
        upright = sum(lip, Vector()).normalized().rotation_difference(Vector((0, 0, 1)))
        for obj in bpy.context.scene.objects:
            obj.data.transform(obj.matrix_world.copy())
            obj.matrix_world = Matrix.Identity(4)
            for v in obj.data.vertices:
                v.co = upright @ (v.co - centre) + Vector((0, 0, 0.052))
            obj.data.update()

    if alias == "robot_arm":
        # The 832-hole optical table collapses into spikes under decimation.
        # Use the delivery bench mounting plate instead, retaining the flange.
        plate = bpy.data.objects.get("Tapped optical plate")
        if plate:
            bpy.data.objects.remove(plate, do_unlink=True)
    link_objs = collect_link_objects(meta)
    if alias == "rack":
        # These tubes are background props. Batch them by finish.
        link_objs = {"base_link": [o for part in link_objs.values() for o in part]}
        meta["joints"] = []
        meta["links"] = [{"name": "base_link"}]

    # Apply modifiers cleanly and join each link's meshes into 1 clean mesh per link
    joined_links: dict[str, bpy.types.Object] = {}
    for link_name, objs in link_objs.items():
        if not objs:
            continue
        for o in objs:
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            for mod in list(o.modifiers):
                try:
                    bpy.ops.object.modifier_apply(modifier=mod.name)
                except RuntimeError:
                    o.modifiers.remove(mod)

        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        merged = bpy.context.view_layer.objects.active
        merged.name = f"mesh_{link_name}"
        budget = (
            14500 if alias in {"rotavap", "extractor"} else TARGET_MAX_TRIS_PER_LINK
        )
        decimate_if_needed(merged, budget)
        for mod in list(merged.modifiers):
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except RuntimeError:
                merged.modifiers.remove(mod)
        merged.data.validate(verbose=False)
        joined_links[link_name] = merged

    bpy.context.view_layer.update()
    bake_contact_shading(list(joined_links.values()), translucent=alias == "petri")

    # Build kinematic Empty hierarchy using exact joint origins
    scene_col = bpy.context.scene.collection
    root_empty = bpy.data.objects.new(alias, None)
    scene_col.objects.link(root_empty)
    root_empty.location = Vector((0.0, 0.0, 0.0))

    joints = meta.get("joints", [])
    joint_by_child = {j["child"]: j for j in joints}
    link_empties: dict[str, bpy.types.Object] = {}
    link_world_origin: dict[str, Vector] = {}

    # Topological creation
    all_link_names = [l["name"] for l in meta.get("links", [])]
    created: set[str] = set()
    while len(created) < len(all_link_names):
        progress = False
        for lname in all_link_names:
            if lname in created:
                continue
            j = joint_by_child.get(lname)
            if j is None:
                emp = bpy.data.objects.new(lname, None)
                scene_col.objects.link(emp)
                emp.parent = root_empty
                emp.location = Vector((0.0, 0.0, 0.0))
                link_empties[lname] = emp
                link_world_origin[lname] = Vector((0.0, 0.0, 0.0))
                created.add(lname)
                progress = True
            elif j["parent"] in created:
                parent_emp = link_empties[j["parent"]]
                world_orig = Vector(j["origin_xyz_m"])
                local_orig = world_orig - link_world_origin[j["parent"]]
                emp = bpy.data.objects.new(lname, None)
                scene_col.objects.link(emp)
                emp.parent = parent_emp
                emp.location = local_orig
                link_empties[lname] = emp
                link_world_origin[lname] = world_orig
                created.add(lname)
                progress = True
        if not progress:
            break

    bpy.context.view_layer.update()

    # Reparent merged meshes under their link empties preserving world transforms
    for lname, mesh_obj in joined_links.items():
        emp = link_empties.get(lname, root_empty)
        world_mat = mesh_obj.matrix_world.copy()
        mesh_obj.parent = emp
        mesh_obj.matrix_parent_inverse = emp.matrix_world.inverted()
        mesh_obj.matrix_world = world_mat

    out_glb = out_dir / f"{alias}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_texcoords=False,
        export_cameras=False,
        export_lights=False,
    )

    size_kb = round(out_glb.stat().st_size / 1024, 1)
    print(f"[OK] {alias} ({meta['id']}) -> {out_glb.name} ({size_kb} KB)")

    return {
        "id": meta["id"],
        "name": meta["name"],
        "dimensions_m": meta["dimensions_m"],
        "file": f"models/{alias}.glb",
        "size_kb": size_kb,
        "joints": [
            {
                "name": j["name"],
                "child": j["child"],
                "type": j["type"],
                "axis": zup_to_yup(j["axis"]),
                "limits": j.get("limits"),
            }
            for j in joints
        ],
    }


def main() -> None:
    args = parse_args()
    out_dir = args.out.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, dict] = {}
    existing = out_dir / "manifest.json"
    if existing.exists():
        manifest = json.loads(existing.read_text())
    for alias, asset_id in ASSETS.items():
        if args.only and alias not in args.only:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        asset_dir = args.labreplica / "assets" / asset_id
        manifest[alias] = export_asset(alias, asset_dir, out_dir)
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote manifest to {out_dir / 'manifest.json'}")


if __name__ == "__main__":
    main()
