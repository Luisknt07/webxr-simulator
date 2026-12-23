"""Local, camera-conditioned depth and visual 3D Gaussians. Never edits points.ply."""
from pathlib import Path
import json
import sys
import time

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates, gaussian_filter
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scan_depth import stable_tracks
import scan_vision

ENGINE = Path(__file__).resolve().parents[3] / "data/photo-engine"
SIDE = 504
BATCH = 10
MAX_VIEWS = 64
MAX_SPLATS = 420000


def network():
    import torch
    from safetensors.torch import load_file
    src = ENGINE / "da3-source/src"
    sys.path.insert(0, str(src))
    from depth_anything_3.cfg import create_object, load_config
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA unavailable")
    config = src / "depth_anything_3/configs/da3-small.yaml"
    model = create_object(load_config(str(config)))
    weights = load_file(str(ENGINE / "DA3-SMALL/model.safetensors"))
    params = {k.removeprefix("model."): v for k, v in weights.items()}
    # Safetensors stores one copy of the shared LayerNorm of the four auxiliary heads.
    for i in range(1, 4):
        for field in ("weight", "bias"):
            params[f"head.scratch.output_conv2_aux.{i}.2.{field}"] = params[f"head.scratch.output_conv2_aux.0.2.{field}"]
    model.load_state_dict(params, strict=True)
    return model.to("cuda").eval()


def infer(model, colors, extrinsics, intrinsics, refs=None):
    import torch
    ex = extrinsics @ np.linalg.inv(extrinsics[0])
    ex[:, :3, 3] /= max(.1, np.sort(np.linalg.norm(ex[:, :3, 3], axis=1))[(len(ex)-1)//2])
    x = torch.as_tensor(colors, device="cuda", dtype=torch.float32) / 255
    x = (x - x.new_tensor([.485, .456, .406])) / x.new_tensor([.229, .224, .225])
    dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    with torch.inference_mode(), torch.autocast("cuda", dtype=dtype):
        out = model(x.permute(0, 3, 1, 2)[None], x.new_tensor(ex)[None], x.new_tensor(intrinsics)[None])
    return [out[k][0].float().cpu().numpy() for k in ("depth", "depth_conf")]


def keyframes(images, limit=MAX_VIEWS):
    # Allocate frames by distance and rotation instead of oversampling pauses.
    if len(images) <= limit:
        return images
    xyz = np.array([im.projection_center() for im in images])
    axes = np.array([im.cam_from_world().matrix()[2, :3] for im in images])
    delta = np.linalg.norm(np.diff(xyz, axis=0), axis=1)
    turn = np.linalg.norm(np.diff(axes, axis=0), axis=1)
    steps = delta + max(np.median(delta), 1e-6) * (turn * 5 + .1)
    path = np.r_[0, steps.cumsum()]
    indices = np.searchsorted(path, np.linspace(0, path[-1], limit))
    return [images[i] for i in np.unique(indices)]


def references(im, tracks, k):
    ids = np.array([p.point3D_id for p in im.points2D if p.has_point3D()
                    and p.point3D_id in tracks], dtype=np.int64)
    if len(ids) < 24:
        return None
    pose = im.cam_from_world().matrix()
    xyz = np.array([tracks[i] for i in ids]) @ pose[:, :3].T + pose[:, 3]
    xy = (xyz @ k.T)[:, :2] / xyz[:, 2:] - .5
    return ids, xy, xyz[:, 2]


def anchored(depth, refs, return_ids=False):
    """Fit only on four of five tracks. All observations of a track share the split."""
    if refs is None:
        return None
    ids, xy, z = refs
    raw = map_coordinates(depth, xy.T[::-1], order=1, cval=np.nan)
    valid = np.isfinite(raw) & (raw > 0) & np.isfinite(z) & (z > 0)
    fit = valid & (ids % 5 != 0)
    check = valid & ~fit
    if fit.sum() < 20:
        return None
    log_ratio = np.log(z[fit] / raw[fit])
    center = np.median(log_ratio)
    # A single scale compresses distant walls. Estimate a robust depth-dependent
    # correction, bounded outside the range actually covered by observations.
    logs_fit = np.log(raw[fit])
    pivot = np.median(logs_fit)
    design = np.column_stack([np.ones_like(logs_fit), logs_fit - pivot])
    params = np.array([center, 0.])
    for _ in range(5):
        weights = 1 / np.maximum(.035, np.abs(log_ratio - design @ params))
        normal = design.T * weights
        params = np.linalg.solve(normal @ design + np.diag([0., 4.]), normal @ log_ratio)
        params[1] = np.clip(params[1], -.5, 1.)
    residual = log_ratio - design @ params
    keep = np.abs(residual) < np.clip(5 * np.median(np.abs(residual)), .08, .52)
    if keep.sum() < 16:
        return None
    # Smooth the bias in position + log depth, without propagating across silhouettes.
    h, w = depth.shape
    scale = max(h, w)
    observed = np.column_stack((xy[fit][keep] / scale, np.log(raw[fit][keep]) * .6))
    tree = cKDTree(observed)
    # Reject incoherent depth using only fit tracks, without the point itself.
    d, idx = tree.query(observed, k=7)
    discrepancy = np.abs(residual[keep] - np.median(residual[keep][idx[:, 1:]], axis=1))
    if np.median(discrepancy) > .075:
        return None
    grid = np.mgrid[:h:4, :w:4]
    logs = np.log(np.maximum(depth[::4, ::4], 1e-6))
    query = np.column_stack([grid[1].ravel() / scale, grid[0].ravel() / scale, logs.ravel() * .6])
    d, idx = tree.query(query, k=12)
    weight = np.exp(-.5 * (d / .085) ** 2) / (.014 + d)
    shift = (weight * residual[keep][idx]).sum(1) / (weight.sum(1) + 4)
    local = map_coordinates(shift.reshape(logs.shape), np.indices((h, w), dtype=np.float32) / 4,
                            order=1, mode="nearest")
    low, high = np.percentile(logs_fit[keep], [1, 99])
    bias = params[0] + params[1] * (np.clip(np.log(depth.clip(1e-6)), low, high) - pivot)
    corrected = depth * np.exp((bias + local).astype(np.float32))
    test = map_coordinates(corrected, xy[check].T[::-1], order=1)
    errors = np.column_stack([np.abs(raw[check] * np.exp(center) / z[check] - 1),
                              np.abs(test / z[check] - 1)])
    lo, hi = np.percentile(z[fit][keep], [1, 99])
    result = corrected, (lo * .38, hi * 2.5), errors
    return (*result, ids[check]) if return_ids else result


def image_shape(images):
    sizes = [im.camera.width / im.camera.height for im in images]
    aspect = float(np.median(sizes))
    w = max(56, round(SIDE * min(1., aspect) / 14) * 14)
    h = max(56, round(SIDE * min(1., 1/aspect) / 14) * 14)
    return h, w


def prepare(model, folder, images, tracks, shape=None, predict=infer):
    h, w = shape or image_shape(images)
    colors, cameras, ex = [], [], []
    for im in images:
        camera = im.camera
        with Image.open(folder / im.name) as src:
            colors.append(np.asarray(src.convert("RGB").resize((w, h), Image.Resampling.LANCZOS)))
        cameras.append(np.diag([w / camera.width, h / camera.height, 1.]) @ camera.calibration_matrix())
        pose = np.eye(4)
        pose[:3] = im.cam_from_world().matrix()
        ex.append(pose)
    refs = [references(im, tracks, k) for im, k in zip(images, cameras)]
    raw, conf = predict(model, np.stack(colors), np.stack(ex), np.stack(cameras), refs)
    frames = []
    for i, im in enumerate(images):
        k = cameras[i]
        valid = np.isfinite(raw[i]).all() and (raw[i] > 0).all() and np.isfinite(conf[i]).all()
        result = anchored(raw[i], refs[i], return_ids=True) if valid else None
        if result is None:
            frames.append(None)
            continue
        depth, limits, errors, check_ids = result
        mask = (depth > limits[0]) & (depth < limits[1]) & (conf[i] >= np.percentile(conf[i], 5))
        mask[[0, -1], :] = mask[:, [0, -1]] = False
        frames.append(dict(depth=depth, mask=mask, errors=errors, check_ids=check_ids, k=k.astype(np.float32), rgb=colors[i],
                           r=ex[i][:3, :3].astype(np.float32), eye=im.projection_center().astype(np.float32)))
    return frames


def samples(frame, neighbors, stride, offset, cells=None):
    """Keep support in another camera, including agreement in color and parallax."""
    depth, k, r, eye = (frame[key] for key in ("depth", "k", "r", "eye"))
    fx, fy = k[0, 0], k[1, 1]
    dy, dx = np.gradient(gaussian_filter(np.log(depth.clip(1e-6)), .85))
    mask = frame["mask"] & (dx*dx + dy*dy < .045**2)
    sy, sx = offset % stride, (offset // stride) % stride
    y, x = np.where(mask[sy::stride, sx::stride])
    y, x = sy + stride*y, sx + stride*x
    z = depth[y, x]
    rays = np.column_stack(((x + .5 - k[0, 2])/fx, (y + .5 - k[1, 2])/fy, np.ones_like(z))).astype(np.float32)
    direction = rays @ r
    xyz = direction * z[:, None] + eye
    color = frame["rgb"][y, x].astype(np.float32)
    weighted = np.zeros_like(z)
    summed = np.zeros_like(z)
    for other in neighbors:
        if other is None:
            continue
        h, w = other["depth"].shape
        camera = (xyz - other["eye"]) @ other["r"].T
        uv = camera @ other["k"].T
        oz = camera[:, 2]
        uv = uv[:, :2] / oz.clip(1e-6)[:, None]
        ok = np.flatnonzero((oz > 0) & (uv[:, 0] >= 0) & (uv[:, 0] < w) & (uv[:, 1] >= 0) & (uv[:, 1] < h))
        u, v = uv[ok].astype(np.int32).T
        # Pixel centres are at i + .5 in COLMAP. Interpolate before testing round-trip error.
        coords = (uv[ok] - .5).T[::-1]
        diff = map_coordinates(other["depth"], coords, order=1, mode="nearest") / oz[ok] - 1
        error = np.abs(color[ok] - other["rgb"][v, u]).mean(1)
        parallax = np.linalg.norm(np.cross(direction[ok], eye-other["eye"]), axis=1) / oz[ok]
        match = other["mask"][v, u] & (np.abs(diff) < .045) & (error < 38) & (parallax > .008)
        # Reproject the sampled point back to the first camera. An occluder or
        # incorrect depth can agree in colour but miss the original pixel.
        back = (other["eye"] - eye) @ r.T
        denom = z[ok] * (1 + diff) - diff * back[2]
        shift = (rays[ok, :2] * back[2] - back[:2]) * (diff / denom.clip(1e-6))[:, None]
        match &= (denom > 0) & ((shift[:, 0]*fx)**2 + (shift[:, 1]*fy)**2 < 1.75**2)
        if "classes" in frame and "classes" in other:
            left, right = frame["classes"][y[ok], x[ok]], other["classes"][v, u]
            match &= (left == 0) | (right == 0) | (left == right)
        weight = np.exp(-((diff/.03)**2 + (error/30)**2)) * match
        summed[ok] += weight
        along = direction[ok] @ other["r"][2]
        weighted[ok] += weight * diff * oz[ok] / along.clip(.45)
    keep = summed > .32
    if not keep.any():
        return None
    x, y = x[keep], y[keep]
    if cells is not None:
        height, width = depth.shape
        # Record support before thinning. Require at least three corroborated pixels per tile.
        tiles = (y * 12 // height) * 16 + (x * 16 // width)
        cells[:] = np.bincount(tiles, minlength=192) >= 3
    strength = summed[keep]
    z = z[keep] + weighted[keep] / (2 + strength)
    xyz = direction[keep] * z[:, None] + eye
    # Anisotropic footprint tangent to the estimated surface, thin along its normal.
    tangent = dx[y, x, None] * rays[keep]
    tangent[:, 0] += 1 / fx
    vertical = dy[y, x, None] * rays[keep]
    vertical[:, 1] += 1 / fy
    normal = np.cross(tangent, vertical)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True).clip(1e-12)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True).clip(1e-12)
    axes = np.stack([tangent, np.cross(normal, tangent), normal], axis=1) @ r
    quat = Rotation.from_matrix(axes.transpose(0, 2, 1)).as_quat()[:, [3, 0, 1, 2]]
    footprint = z / np.sqrt(fx*fy)
    facing = np.abs((normal * rays[keep]).sum(1)).clip(.3, 1.)
    return np.column_stack([xyz, color[keep], quat, footprint, facing, strength]).astype(np.float32)


def fuse(chunks):
    data = np.concatenate(chunks)
    # Thin regions seen many times first. Choose one supported sample per voxel.
    cell = np.median(data[:, 10]) * np.clip(np.sqrt(len(data) / MAX_SPLATS) * .8, .65, 2.)
    strength = data[:, 12] * data[:, 11] / data[:, 10]
    order = np.argsort(-strength)
    voxels = np.floor(data[order, :3] / cell).astype(np.int64)
    keys = np.ascontiguousarray(voxels).view(np.dtype((np.void, 3 * voxels.itemsize))).ravel()
    _, first = np.unique(keys, return_index=True)
    data = data[order[first]]
    # Randomize spatial order for the viewer's uniform mobile subsampling.
    np.random.default_rng(0).shuffle(data)
    return data[:MAX_SPLATS]


def write_splats(file, data, stride, name="DA3-Small"):
    xyz, rgb, quat = data[:, :3], data[:, 3:6], data[:, 6:10]
    step, facing, support = data[:, 10:].T
    radius = step * (.85 + .35 * (stride - 1))
    scale = np.column_stack([radius / np.sqrt(facing), radius, .23 * step])
    opacity = np.clip(.75 + .4 * support, .8, 2.3)
    rows = np.column_stack((xyz, (rgb / 255 - .5) / .28209479, opacity, np.log(scale), quat)).astype("<f4")
    if not np.isfinite(rows).all():
        raise ValueError("Non-finite gaussian")
    fields = "x y z f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3"
    header = ["ply", "format binary_little_endian 1.0", f"comment Visual estimate {name}, not survey data",
              f"element vertex {len(rows)}", *("property float " + s for s in fields.split()), "end_header", ""]
    with file.open("wb") as handle:
        handle.write("\n".join(header).encode("ascii"))
        rows.tofile(handle)


def seeded_dataset(rec, data, root, dest):
    """A disposable copy for the visual fit. Never add AI points to the survey."""
    import pycolmap
    import shutil
    folder = dest / "seeded"
    (folder / "sparse").mkdir(parents=True)
    (folder / "images").mkdir()
    limit = 12000 if len(rec.images) <= 24 else 22000
    selected = data[data[:, 12] > 1.75][:limit]
    if len(selected) < 100:
        raise ValueError("Too few supported seeds")
    for xyz, rgb in zip(selected[:, :3].astype(np.float64), selected[:, 3:6].astype(np.uint8)):
        rec.add_point3D(xyz, pycolmap.Track(), rgb)
    rec.write(folder / "sparse")
    for im in rec.images.values():
        original = root / "dataset/images" / im.name
        link = folder / "images" / im.name
        try:
            link.hardlink_to(original)
        except OSError:
            shutil.copyfile(original, link)
    return len(selected)


def revisits(visible, i):
    """Find other passes through the same area using calibrated feature tracks."""
    candidates = []
    for j, ids in enumerate(visible):
        if abs(i - j) <= 3:
            continue
        shared = len(visible[i] & ids)
        if shared >= 30 and shared >= .12 * min(len(visible[i]), len(ids)):
            candidates.append((shared, j))
    return [j for _, j in sorted(candidates, reverse=True)[:2]]


def reconstruct(root, dest, model=None, seed=False, trial=None):
    import pycolmap
    import torch
    if trial not in (None, "baseline", "pi3x") or seed and trial:
        raise ValueError("Invalid depth profile")
    challenger = trial == "pi3x"
    load, predict = network, infer
    if challenger:
        import pi3x_depth as provider
        load, predict = provider.network, provider.infer
    start = time.perf_counter()
    torch.cuda.reset_peak_memory_stats()
    print("STUDIO neural", flush=True)
    rec = pycolmap.Reconstruction(root / "dataset/sparse")
    ordered = sorted(rec.images.values(), key=lambda im: im.name)
    # Brush evaluates positions 0,5,10,... . Never feed those images to DA3.
    images = keyframes([im for i, im in enumerate(ordered) if not seed or i % 5])
    points = rec.points3D
    tracks = {i: points[i].xyz for i in stable_tracks(points)}
    if len(images) < 3 or len(tracks) < 36:
        raise ValueError("Too few triangulated references")
    shape = image_shape(images)
    folder = root / "dataset/images"
    semantic, vision = {}, None
    if (ENGINE / scan_vision.WEIGHTS).is_file():
        try:
            semantic, vision = scan_vision.recognize(ENGINE, folder, images, tracks, shape)
        except Exception as error:
            # Optional detector failures must not disable depth-only installations.
            vision = dict(unavailable=True)
            print("Vision unavailable:", type(error).__name__, file=sys.stderr)
        torch.cuda.empty_cache()
    if model is None:
        model = load()
    # Overlap two views on either side. Each frame contributes exactly once.
    stride = max(1, int(np.ceil(np.sqrt(len(images) * SIDE**2 / 3400000))))
    chunks, errors, missing = [], [], []
    frames = []
    visible = []
    # Bound the larger network's attention window, identical in both comparison passes.
    batch = 6 if trial else BATCH
    for block in np.array_split(np.arange(len(images)), int(np.ceil(len(images) / batch))):
        first = max(int(block[0])-2, 0)
        window = images[first:int(block[-1])+3]
        inferred = prepare(model, folder, window, tracks, shape, predict)
        for index in block:
            im = images[index]
            frame = inferred[index-first]
            if frame is not None and im.name in semantic:
                frame["classes"] = semantic.pop(im.name)
                frame["mask"] &= scan_vision.boundary_mask(frame["classes"], frame["depth"])
            frames.append(frame)
            visible.append({p.point3D_id for p in im.points2D
                            if frame is not None and p.has_point3D() and p.point3D_id in tracks})
        print(f"STUDIO neural {block[-1]+1} {len(images)}", flush=True)
    checks_by_view = []
    cells = np.zeros((len(images), 192), dtype=bool) if trial else None
    links = set()
    for i, frame in enumerate(frames):
        group = frames[max(0, i-3):i] + frames[i+1:i+4]
        for j in revisits(visible, i):
            group.append(frames[j])
            links.add((min(i, j), max(i, j)))
        support = cells[i] if trial else None
        chunk = samples(frame, group, stride, i, support) if frame is not None else None
        if chunk is None or len(chunk) < 100:
            if trial:
                support.fill(False)
            missing.append(int(Path(images[i].name).stem) + 1)
            continue
        chunks.append(chunk)
        errors.append(frame["errors"])
        if trial:
            ids = frame["check_ids"]
            checks_by_view.append(np.column_stack((np.full_like(ids, i), ids, frame["errors"][:, 1])))
    if len(chunks) < 3 or len(chunks) < len(images) * .55:
        raise ValueError("Insufficient multiview consistency")
    print("STUDIO fusing", flush=True)
    data = fuse(chunks)
    if len(data) < 1500:
        raise ValueError("Insufficient surface")
    if seed:
        seeds = seeded_dataset(rec, data, root, dest)
    elif challenger:
        write_splats(dest / "pi3x.ply", data, stride, "Pi3X")
    else:
        write_splats(dest / "tour.ply", data, stride)
    checks = np.concatenate(errors)
    report = dict(model="Pi3X" if challenger else "DA3-SMALL", side=SIDE, selected=len(images), used=len(chunks), missing=missing,
                  splats=len(data), observations=len(checks), seconds=round(time.perf_counter()-start, 2),
                  peakMiB=round(torch.cuda.max_memory_allocated() / 1048576))
    report["revisitPairs"] = len(links)
    if vision is not None:
        report["vision"] = vision
    if seed:
        report.update(seeds=seeds)
    if len(checks) >= 20:
        median, p90 = np.percentile(checks, [50, 90], axis=0)
        report.update(rawMedian=round(float(median[0])*100, 2), adjustedMedian=round(float(median[1])*100, 2),
                      rawP90=round(float(p90[0])*100, 2), adjustedP90=round(float(p90[1])*100, 2))
    if trial:
        observations = dict(checks=np.concatenate(checks_by_view), cells=cells,
                            names=np.array([im.name for im in images]), shape=shape)
        if challenger:
            with np.load(dest / "baseline.npz", allow_pickle=False) as baseline:
                if any(not np.array_equal(baseline[key], observations[key]) for key in ("names", "shape")):
                    raise ValueError("Comparison camera mismatch")
                report["pair"] = provider.paired(baseline, observations)
                shared = (baseline["cells"].any(axis=1) & cells.any(axis=1))
            views = [int(Path(im.name).stem)+1 for im, ok in zip(images, shared) if ok]
            if len(views) >= 3:
                try:
                    report["pair"]["views"] = provider.preview(root, dest, views)
                except (OSError, ValueError, KeyError, IndexError):
                    pass  # A missing contact sheet must not discard a valid comparison.
        else:
            np.savez(dest / "baseline.npz", **observations)
    name = "pi3x.json" if challenger else "neural.json"
    (dest / name).write_text(json.dumps(report, allow_nan=False), encoding="utf-8")
    return report


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        import pycolmap
        result, _ = infer(network(), np.zeros((3, 224, 224, 3), np.uint8),
                          np.tile(np.eye(4), (3, 1, 1)), np.tile([[180, 0, 112], [0, 180, 112], [0, 0, 1]], (3, 1, 1)))
        if result.shape != (3, 224, 224) or not np.isfinite(result).all():
            raise RuntimeError("Invalid depth output")
        if (ENGINE / scan_vision.WEIGHTS).is_file():
            import torch
            with torch.inference_mode():
                scan_vision.detector(ENGINE)([torch.zeros((3, 224, 224), device="cuda")])
    elif sys.argv[1:] == ["--compare"]:
        from scan_metrics import compare
        result = compare(Path("dataset/images"), Path("control"), Path("eval_1500"), every=5)
        result.pop("pairs")
        Path("paired.json").write_text(json.dumps(result, allow_nan=False), encoding="utf-8")
    elif sys.argv[1:] in (["--baseline"], ["--pi3x"]):
        reconstruct(Path.cwd(), Path.cwd(), trial=sys.argv[1][2:])
    else:
        reconstruct(Path.cwd(), Path.cwd(), seed=sys.argv[1:] == ["--seed"])
