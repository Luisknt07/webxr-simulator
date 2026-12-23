"""Pi3X adapter for local, non-commercial research. No model downloads at inference."""
import os
from pathlib import Path
import sys

import numpy as np

ENGINE = Path(__file__).resolve().parents[3] / "data/photo-engine"


def network():
    os.environ["HF_HUB_OFFLINE"] = "1"
    sys.path.extend(str(ENGINE / name) for name in ("pi3-lib", "pi3-source"))
    import torch
    from safetensors.torch import load_file
    from pi3.models.pi3x import Pi3X
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA unavailable")
    # The DINO backbone reads scalar drop-path rates while constructing the
    # layers. Leave those few values on CPU, allocate the 1.36B weights only once.
    class Schedule(torch.overrides.TorchFunctionMode):
        def __torch_function__(self, func, types, args=(), kwargs=None):
            kwargs = kwargs or {}
            if func is torch.linspace:
                kwargs["device"] = "cpu"
            return func(*args, **kwargs)

    with torch.device("meta"), Schedule():
        model = Pi3X()
    weights = load_file(str(ENGINE / "Pi3X.safetensors"))
    model.load_state_dict(weights, strict=True, assign=True)
    return model.to("cuda").eval()


def camera_poses(extrinsics):
    # COLMAP stores world-to-camera matrices. Pi3X takes OpenCV camera-to-world.
    poses = np.linalg.inv(extrinsics)
    if not np.isfinite(poses).all():
        raise ValueError("Invalid camera poses")
    return poses


def sparse_depth(refs, shape):
    """Sparse camera-z hints from training tracks only. Zero always means unknown."""
    h, w = shape
    result = np.full(shape, np.inf, np.float32)
    if refs is not None:
        ids, xy, z = refs
        ok = ((ids % 5 != 0) & np.isfinite(z) & (z > 0) & np.isfinite(xy).all(axis=1) &
              (xy >= 0).all(axis=1) & (xy[:, 0] <= w-1) & (xy[:, 1] <= h-1))
        if ok.any():
            x, y = np.rint(xy[ok]).astype(int).T
            np.minimum.at(result, (y, x), z[ok])
    result[~np.isfinite(result)] = 0
    return result


def infer(model, colors, extrinsics, intrinsics, refs=None):
    import torch
    x = torch.as_tensor(colors, device="cuda", dtype=torch.float32) / 255
    poses = x.new_tensor(camera_poses(extrinsics))[None]
    k = x.new_tensor(intrinsics)[None]
    hints = {}
    if refs is not None:
        maps = np.stack([sparse_depth(view, colors.shape[1:3]) for view in refs])
        valid = np.count_nonzero(maps, axis=(1, 2)) >= 20
        if valid.any():
            maps[~valid] = 0
            hints = dict(depths=x.new_tensor(maps)[None],
                         mask_add_depth=torch.as_tensor(valid, device=x.device)[None])
    # Upstream BF16 explicitly requests FlashAttention, unavailable in some
    # Windows PyTorch builds. FP16 selects the efficient SDPA backend there.
    flash = torch.cuda.is_bf16_supported() and torch.backends.cuda.is_flash_attention_available()
    with torch.inference_mode(), torch.autocast("cuda", dtype=torch.bfloat16 if flash else torch.float16):
        prediction = model(x.permute(0, 3, 1, 2)[None], intrinsics=k, poses=poses, **hints)
    depth = prediction["local_points"][0, ..., 2].float().cpu().numpy()
    confidence = prediction["conf"][0, ..., 0].float().sigmoid().cpu().numpy()
    if depth.shape != colors.shape[:3] or confidence.shape != depth.shape:
        raise ValueError("Unexpected Pi3X map size")
    return depth, confidence


def paired(baseline, candidate):
    """Compare observations with identical camera and track IDs after anchoring."""
    a, b = baseline["checks"], candidate["checks"]
    # Observation rows contain camera index, track id, adjusted relative error.
    def index(rows):
        return {(int(i), int(track)): value for i, track, value in rows if np.isfinite(value)}

    left, right = index(a), index(b)
    common = sorted(left.keys() & right.keys())
    cameras = len({i for i, _ in common})
    tracks = len({j for _, j in common})
    before, after = baseline["cells"], candidate["cells"]
    retained = np.count_nonzero(before & after) / max(np.count_nonzero(before), 1)
    lost = np.count_nonzero(before.any(axis=1) & ~after.any(axis=1))
    result = dict(observations=len(common), cameras=cameras, tracks=tracks,
                  retained=round(retained * 100, 2), lostViews=int(lost))
    if len(common) < 40 or cameras < 3 or tracks < 12:
        return dict(result, reason="few")
    errors = np.array([(left[key], right[key]) for key in common])
    median, p90 = np.percentile(errors * 100, [50, 90], axis=0)
    result.update(median=median.round(3).tolist(), p90=p90.round(3).tolist())
    # Prefer the established model on a tie, loss of coverage or a worse tail.
    if lost or retained < .95:
        reason = "coverage"
    elif median[1] < .98 * median[0] and p90[1] <= p90[0]:
        reason = "improved"
    else:
        reason = "baseline"
    return dict(result, reason=reason)


def preview(root, dest, views):
    """Equal-scale projections of the two sets of centres, using the same three cameras."""
    import json
    from PIL import Image

    poses = {p["index"] + 1: p for p in json.loads((root / "cameras.json").read_text())["poses"]}
    margin = len(views) // 5
    shots = [views[i] for i in np.linspace(margin, len(views)-1-margin, 3).round().astype(int)]
    cameras = [poses[i] for i in shots]
    # Both files were written by write_splats in this job (14 little-endian floats).
    def read(filename):
        with (dest / filename).open("rb") as file:
            header = file.read(4096).split(b"end_header\n")
            if len(header) != 2:
                raise ValueError("Unknown PLY")
            file.seek(len(header[0])+len(b"end_header\n"))
            rows = np.fromfile(file, "<f4", count=420000*14).reshape(-1, 14)
        return rows[:, :3].copy(), np.clip((rows[:, 3:6]*.28209479+.5)*255, 0, 255).round().astype(np.uint8)

    def project(cloud, pose):
        xyz, colors = cloud
        delta = xyz - np.array(pose["eye"], np.float32)
        axes = np.array([pose["right"], pose["up"], pose["forward"]], np.float32)
        u, v, z = (delta @ axes.T).T
        fx, fy, cx, cy = pose["intrinsics"]
        scale = 448 / max(pose["width"], pose["height"])
        w, h = max(1, round(pose["width"]*scale)), max(1, round(pose["height"]*scale))
        x = scale*(cx+fx*u/np.maximum(z, 1e-6))
        y = scale*(cy-fy*v/np.maximum(z, 1e-6))
        valid = np.flatnonzero((z > 0) & (x >= 0) & (x < w) & (y >= 0) & (y < h))
        order = valid[np.argsort(z[valid])]
        # Same fixed point footprint, with the nearest sample in front. No background photos.
        image = np.full((h+1, w+1, 3), [9, 21, 30], np.uint8)
        x, y = x[order].astype(int), y[order].astype(int)
        if len(order):
            # Min of the depth rank resolves occlusion independently of assignment order.
            nearest = np.full((h+1, w+1), len(order), np.int32)
            ranks = np.arange(len(order))
            for dx in (0, 1):
                for dy in (0, 1):
                    np.minimum.at(nearest, (y+dy, x+dx), ranks)
            seen = nearest < len(order)
            image[seen] = colors[order[nearest[seen]]]
        return Image.fromarray(image[:h, :w])

    left, right = read("tour.ply"), read("pi3x.ply")
    # Keep both columns tight on portrait phone captures, without upscaling the render.
    width = max(1, max(round(448 * min(1., p["width"]/p["height"])) for p in cameras))
    height = max(1, max(round(448 * min(1., p["height"]/p["width"])) for p in cameras))
    sheet = Image.new("RGB", (width*2, height*3), (9, 21, 30))
    for i, pose in enumerate(cameras):
        for j, cloud in enumerate((left, right)):
            image = project(cloud, pose)
            image.thumbnail((width, height))
            sheet.paste(image, (j*width+(width-image.width)//2, i*height+(height-image.height)//2))
    sheet.save(dest / "depth-pair.jpg", quality=92)
    return shots


if __name__ == "__main__":
    if sys.argv[1:] != ["--check"]:
        raise SystemExit("Use --check")
    photos = np.random.default_rng(42).integers(0, 255, (3, 224, 224, 3), dtype=np.uint8)
    poses = np.tile(np.eye(4), (3, 1, 1))
    poses[:, 0, 3] = [-.15, 0., .15]
    k = np.tile([[180, 0, 112], [0, 180, 112], [0, 0, 1]], (3, 1, 1))
    refs = (np.arange(64), np.indices((8, 8)).reshape(2, -1).T * 24, np.full(64, 3.))
    depth, conf = infer(network(), photos, poses, k, [refs] * 3)
    if not np.isfinite(depth).all() or (depth <= 0).any() or not np.isfinite(conf).all():
        raise RuntimeError("Invalid Pi3X depth or confidence")
    print("Pi3X · CUDA · 3 x 224 x 224 OK")
