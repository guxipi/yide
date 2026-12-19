"""Step 5 · review renders of painted objects (Blender 5.1/5.2 EEVEE).

Shading = two-step toon approximating Unity LabLit: Diffuse BSDF (sun + cast shadows) -> Shader to RGB ->
constant ramp -> mix(base * cool shadow tint, base) -> Emission. Base colour comes from the 'Col' attribute.
Views:
  g46       V5 gameplay camera (pitch 46 deg, vertical FOV 25 deg) framing the whole building
  g46_game  V5 camera at game distance: ~14 m of ground across the frame, centred on the main entrance
  g46_128   g46_game scaled to 128 px wide
  q34       three-quarter perspective
  top       orthographic plan
Each view is rendered twice: roof on (everything) and roof off (Roof + Up hidden = the inside view).
A 1.52 m orange capsule (current in-game Wren height) stands outside the entrance as a ruler.
"""
import os
import sys

import bpy

# shared toon / camera helpers live in ../kit/review.py (one copy for kit and paintover review renders)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "kit"))
from review import (SUN_DIR, SHADOW_TINT, GROUND, VFOV, CPU, _cycles_cpu, _lin, hexlin,  # noqa: E402,F401
                    toon_material, setup, add_ground, add_ruler, cam_rot, place_frame, place_game,
                    bbox_pts, toon_material_image)


# ---------------------------------------------------------------- entry
# blender -b <x_painted.blend> --factory-startup -P po_review.py --python-exit-code 1 -- --out <dir>
#         --groups "LABEL=prefix1,prefix2;LABEL2=prefix3"
# Per group: q34 painted + q34 flat (before/after), g46 framing, g46 at game distance (14 m wide) at the centre.
# Two-step toon here approximates Unity LabLit only; the engine gate (real light, V5 camera) is still required.
def main():
    a = sys.argv[sys.argv.index("--") + 1:]
    out = a[a.index("--out") + 1]
    spec = a[a.index("--groups") + 1]
    scene = bpy.context.scene
    W, H = 1600, 1000
    setup(scene, W, H)
    add_ground(scene)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    atlas = next(i for i in bpy.data.images if i.name.startswith("atlas_"))
    mp = toon_material_image("PaintToon", atlas)
    mv = toon_material("KitToon")
    meshes = [o for o in scene.objects if o.type == "MESH" and o.name != "Ground"]
    rdir = os.path.join(out, "renders")
    os.makedirs(rdir, exist_ok=True)
    files = []
    for item in spec.split(";"):
        label, pre = item.split("=")
        pres = pre.split(",")
        objs = [o for o in meshes if any(o.name.startswith(p) for p in pres)]
        for o in meshes:
            o.hide_render = o not in objs
        pts = bbox_pts(objs)
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        centre = ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, 0.0)

        def shot(name, w=W, h=H):
            scene.render.resolution_x, scene.render.resolution_y = w, h
            p = os.path.join(rdir, "%s_%s.png" % (label, name))
            scene.render.filepath = p
            bpy.ops.render.render(write_still=True)
            files.append(p)

        for painted in (True, False):
            for o in objs:
                while len(o.data.materials) < 2:
                    o.data.materials.append(None)
                o.data.materials[0] = mp if painted else mv
                o.data.materials[1] = mv
            tag = "painted" if painted else "flat"
            place_frame(cam, pts, cam_rot(35, 32), W, H)
            shot(tag + "_q34")
            if painted:
                place_frame(cam, pts, cam_rot(0, 46), W, H)
                shot(tag + "_g46")
                place_game(cam, centre, 14.0, 1280, 720)
                shot(tag + "_g46game", 1280, 720)
    print("ER_JSON " + str({"renders": len(files)}))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.stdout.flush()
        os._exit(1)
