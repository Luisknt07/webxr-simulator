"""Fit camera-relative shape priors to multi-view tracks without assigning physical scale."""
from base64 import b64encode
from collections import Counter
import json
from pathlib import Path
import sys
import time

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from object_models import Detector

LIMIT = 24
MIN_SUPPORT = 6


def axes(yaw):
    c, s = np.cos(yaw), np.sin(yaw)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def ground(item, view, ids, uv, xyz, eye, forward):
    """Fit the front half of an oriented box to observed rays inside the instance."""
    lo, hi = np.split(item['rect'], 2)
    center, size, yaw = item['center'], item['size'], item['yaw']
    if (item['quality'] < .15 or np.min(size) < .005 or not np.isfinite(
            np.r_[lo, hi, center, size, yaw, item['quality'], item['score']]).all()):
        return None
    valid = ((uv >= lo) & (uv < hi)).all(axis=1)
    if 'mask' in item:
        mask = item['mask']
        x, y = (uv[valid] * mask.shape[::-1]).astype(int).T
        valid[valid] = mask[y, x]
    else:
        # Trim the loose edges of rectangle-only detections.
        edge = .06 * (hi - lo)
        valid &= ((uv >= lo + edge) & (uv < hi - edge)).all(axis=1)
        if 'exclude' in item:
            mask = item['exclude']
            x, y = (uv[valid] * mask.shape[::-1]).astype(int).T
            valid[valid] = ~mask[y, x]
    if valid.sum() < MIN_SUPPORT:
        return None
    rotation = axes(yaw)
    # Ray-box intersections in the predicted local frame. Estimate a single
    # positive scale with the median, rejecting tracks on the distant background.
    rays = (xyz[valid] - eye) @ rotation
    local = center @ rotation
    with np.errstate(divide='ignore', invalid='ignore'):
        near = (local - size / 2) / rays
        far = (local + size / 2) / rays
    enter = np.minimum(near, far).max(axis=1)
    leave = np.maximum(near, far).min(axis=1)
    hit = (enter > 0) & (leave > enter) & (rays @ (rotation.T @ forward) > 0)
    if hit.sum() < MIN_SUPPORT:
        return None
    scales = 1. / (enter[hit] * .76 + leave[hit] * .24)
    scale = np.median(scales)
    position = eye + center * scale
    extent = size * scale
    fitted = np.abs((xyz[valid] - position) @ rotation)
    keep = hit & (fitted <= extent * .62).all(axis=1)
    if keep.sum() < MIN_SUPPORT or keep.sum() < .2 * valid.sum():
        return None
    return dict(label=item['label'], center=position, size=extent, yaw=yaw, view=view,
                score=item['quality'] * item['score'], ids=set(ids[valid][keep]))


def compatible(a, b):
    if a['label'] != b['label'] or a['view'] == b['view']:
        return 0.
    shared = len(a['ids'] & b['ids'])
    ratio = shared / min(len(a['ids']), len(b['ids']))
    if shared < MIN_SUPPORT or ratio < .16:
        return 0.
    small, large = sorted([np.linalg.norm(a['size']), np.linalg.norm(b['size'])])
    distance = np.linalg.norm(a['center'] - b['center'])
    return ratio if small > .42 * large and distance < .48 * small else 0.


def volume(label, center, size, yaw, views, support, kind='object'):
    return dict(label=label, center=center.tolist(), size=size.tolist(),
                yaw=float(np.degrees(yaw) % 360), views=int(views), support=int(support), kind=kind)


def coverage(a, b):
    """Fraction of the smaller oriented volume covered by the intersection."""
    # Work in A's local coordinates and clip B's footprint along four edges.
    p = (np.asarray(b['center']) - a['center']) @ axes(np.radians(a['yaw']))
    w, h, d = np.asarray(a['size']) / 2
    u, v, z = np.asarray(b['size']) / 2
    rise = min(h, p[1] + v) - max(-h, p[1] - v)
    if rise <= 0:
        return 0.
    corners = np.array([[-u, 0, -z], [u, 0, -z], [u, 0, z], [-u, 0, z]])
    points = (p + corners @ axes(np.radians(b['yaw'] - a['yaw'])).T)[:, [0, 2]]
    for axis, sign, edge in [(0, 1, w), (0, -1, w), (1, 1, d), (1, -1, d)]:
        clipped = []
        start = points[-1]
        for end in points:
            first = sign * start[axis] - edge
            last = sign * end[axis] - edge
            if (first <= 0) != (last <= 0):
                clipped.append(start + (end - start) * first / (first - last))
            if last <= 0:
                clipped.append(end)
            start = end
        if len(clipped) < 3:
            return 0.
        points = clipped
    x, y = np.array(points).T
    area = .5 * abs(x @ np.roll(y, 1) - y @ np.roll(x, 1))
    return area * rise / (8 * min(w * h * d, u * v * z))


def redundant(a, b):
    # Same-class duplicate proposals can use disjoint tracks after an occlusion.
    # A broad enclosing object may contain smaller objects of another class.
    if a['label'] != b['label']:
        return False
    return coverage(a, b) > .38


def silhouette(obj, group, interior):
    """A visual hull in the original box frame, used only to reject samples.

    A 24-cubed bit grid is small enough to keep in the editable document. It
    contains no photographs. Never introduce new points from a silhouette.
    """
    masks = [o for o in group if 'projection' in o]
    if len(masks) < 2:
        return
    side = 24
    centers = (np.indices((side,) * 3)[::-1].reshape(3, -1).T + .5) / side - .5
    world = (centers * obj['size']) @ axes(np.radians(obj['yaw'])).T + obj['center']
    seen = np.zeros(len(world), np.int32)
    votes = np.zeros_like(seen)
    for item in masks:
        p, mask = item['projection'], item['silhouette']
        image = world @ p[:, :3].T + p[:, 3]
        valid = (image[:, 2] > 0) & (image[:, :2] >= 0).all(1) & (image[:, :2] < image[:, 2:]).all(1)
        u, v = (image[valid, :2] / image[valid, 2:] * mask.shape[::-1]).astype(int).T
        seen[valid] += 1
        votes[valid] += mask[v, u]
    keep = (votes >= 2) & (votes * 5 >= seen * 3)
    # Only attach a mask if it retains most verified interior references.
    x, y, z = np.clip(((interior / obj['size'] + .5) * side).astype(int), 0, side - 1).T
    if .005 < keep.mean() < .98 and keep[x + side * (y + side * z)].mean() >= .65:
        bits = np.packbits(keep, bitorder='little')
        obj['mask'] = dict(bits=b64encode(bits.tobytes()).decode('ascii'), views=len(masks))


def fuse(observations, tracks):
    """Associate by shared 3D IDs, with at most one observation per camera."""
    groups = []
    for o in sorted(observations, key=lambda p: -p['score']):
        best, score = None, 0.
        for group in groups:
            if any(other['view'] == o['view'] for other in group):
                continue
            weight = compatible(o, group[0])
            if weight > score:
                best, score = group, weight
        if best is None:
            groups.append([o])
        else:
            best.append(o)

    proposals = []
    for group in groups:
        if len(group) < 2:
            continue
        shared = [k for k, n in Counter(i for o in group for i in o['ids']).items() if n >= 2]
        pts = np.array([tracks[k] for k in shared])
        yaw = np.array([o['yaw'] for o in group])
        # Equivalent quarter turns must also swap width and depth.
        turns = np.rint((yaw - yaw[0]) / (np.pi / 2))
        angle = np.median(yaw - turns * (np.pi / 2))
        sizes = [o['size'][[2, 1, 0]] if t % 2 else o['size'] for o, t in zip(group, turns)]
        center = np.median([o['center'] for o in group], axis=0)
        extent = np.median(sizes, axis=0)
        local = (pts - center) @ axes(angle)
        interior = (np.abs(local) <= extent * .5).all(axis=1)
        if interior.sum() < MIN_SUPPORT or interior.sum() < .45 * len(shared):
            continue
        used = {k for k, flag in zip(shared, interior) if flag}
        # Count only cameras actually supporting the final volume.
        n = sum(len(o['ids'] & used) >= 4 for o in group)
        if n >= 2:
            obj = volume(group[0]['label'], center, extent, angle, n, len(used))
            silhouette(obj, [o for o in group if len(o['ids'] & used) >= 4], local[interior])
            proposals.append((obj, used))
    kept, claimed = [], set()
    for obj, ids in sorted(proposals, key=lambda row: (-row[0]['views'], -len(row[1]))):
        if len(ids & claimed) < .55 * len(ids) and not any(redundant(obj, other) for other in kept):
            kept.append(obj)
            claimed.update(ids)
    return kept, claimed


def walls(tracks, visible, claimed, eyes):
    """Propose observed vertical patches only. Never extrapolate to a full room."""
    ids = [k for k in tracks if k not in claimed and visible.get(k, 0).bit_count() >= 2]
    if len(ids) < 96:
        return []
    rng = np.random.default_rng(15)
    if len(ids) > 18000:
        ids = rng.choice(ids, 18000, replace=False)
    pts = np.array([tracks[k] for k in ids])
    origin = np.median(eyes, axis=0)
    radius = np.median(np.linalg.norm(pts - origin, axis=1))
    if radius <= 1e-8:
        return []
    nearby = np.linalg.norm(pts - origin, axis=1) < 3.5 * radius
    pts = pts[nearby]
    cameras = np.array([visible[k] for k in ids], dtype=np.uint32)[nearby]
    result = []
    for _ in range(6):
        if len(pts) < 96:
            break
        # Constrain RANSAC to horizontal normals and refine by total least squares.
        plan = pts[:, [0, 2]]
        a, b = plan[rng.integers(len(pts), size=(2, 180))]
        normals = (a - b)[:, ::-1] * [1, -1]
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
        distinct = np.linalg.norm(a - b, axis=1) > .24 * radius
        normals = normals[distinct]
        if not len(normals):
            break
        anchor = a[distinct]
        distances = np.sum(normals * anchor, axis=1)
        delta = np.abs(plan @ normals.T - distances)
        threshold = radius * .009
        hits = delta < threshold
        ix = hits.sum(axis=0).argmax()
        patch = plan[hits[:, ix]]
        if len(patch) < 96:
            break
        normal = np.linalg.eigh(np.cov(patch.T))[1][:, 0]
        inside = np.abs((plan - patch.mean(axis=0)) @ normal) < threshold
        points, pts = pts[inside], pts[~inside]
        support, cameras = cameras[inside], cameras[~inside]
        if len(points) < 96:
            continue
        yaw = np.arctan2(*normal)
        basis = axes(yaw)
        local = points @ basis
        lo, hi = np.quantile(local, [.02, .98], axis=0)
        extent = hi - lo
        if (extent[0] < .46 * radius or extent[1] < .42 * radius or
                lo[1] > origin[1] or hi[1] < origin[1] or
                abs((origin @ basis)[2] - lo[2]) < .16 * radius):
            continue
        cells = np.histogram2d(*local[:, :2].T, bins=5, range=list(zip(lo, hi))[:2])[0]
        if (cells >= 2).sum() < 14:
            continue
        extent[2] = max(extent[2], .01 * radius)
        in_bounds = ((local >= lo) & (local <= hi)).all(axis=1)
        count = sum(np.count_nonzero(support[in_bounds] & (1 << i)) >= MIN_SUPPORT for i in range(len(eyes)))
        if count >= 2:
            result.append(volume('Posible pared', basis @ ((hi + lo) / 2), extent, yaw,
                                 count, in_bounds.sum(), 'plane'))
    return result


def analyze(root, detector, progress=True):
    import pycolmap
    import torch
    from scan_depth import stable_tracks
    from neural_scan import keyframes
    start = time.perf_counter()
    rec = pycolmap.Reconstruction(root / 'dataset/sparse')
    points = rec.points3D
    tracks = {i: points[i].xyz for i in stable_tracks(points)}
    images = keyframes(sorted(rec.images.values(), key=lambda im: im.name), LIMIT)
    observed, visible, eyes = [], {}, []
    total = masked = instances = 0
    for j, im in enumerate(images):
        if progress:
            print('STUDIO objects', j + 1, len(images), flush=True)
        c = im.camera
        valid = [p for p in im.points2D if p.has_point3D() and p.point3D_id in tracks]
        ids = np.array([p.point3D_id for p in valid], dtype=np.int64)
        for k in ids:
            visible[k] = visible.get(k, 0) | (1 << j)
        eye = im.projection_center()
        eyes.append(eye)
        if len(ids) < MIN_SUPPORT:
            continue
        rot = im.cam_from_world().rotation.matrix()
        uv = np.array([p.xy for p in valid]) / [c.width, c.height]
        xyz = np.array([tracks[k] for k in ids])
        with Image.open(root / 'dataset/images' / im.name) as img, torch.inference_mode():
            items = detector.predict(img.convert('RGB'), [c.focal_length_x, c.focal_length_y,
                                                         c.principal_point_x, c.principal_point_y], rot)
        for item in items:
            total += 1
            masked += int(item.get('sam', False))
            instances += int('mask' in item and not item.get('sam'))
            obj = ground(item, j, ids, uv, xyz, eye, rot[2])
            if obj:
                if 'mask' in item:
                    projection = c.calibration_matrix() @ im.cam_from_world().matrix()
                    projection[:2] /= np.array([[c.width], [c.height]])
                    obj.update(projection=projection, silhouette=item['mask'][::4, ::4].copy())
                observed.append(obj)
    objects, claimed = fuse(observed, tracks)
    objects.extend(walls(tracks, visible, claimed, eyes))
    return dict(version=1, frames=len(images), detections=total, masked=masked, instances=instances,
                samFailed=detector.sam_failed, seconds=round(time.perf_counter() - start, 2),
                volumes=objects[:32])


if __name__ == '__main__':
    import torch
    model = Detector('--sam3' in sys.argv)
    if '--check' in sys.argv:
        with torch.inference_mode():
            result = model.predict(Image.new('RGB', (720, 960), '#667788'), [800, 800, 360, 480],
                                   np.diag([1., -1., -1.]), check=True)
        if model.sam_failed or len(result) != 1 or not np.isfinite(result[0]['size']).all():
            raise RuntimeError('Object model check failed')
    else:
        report = analyze(Path.cwd(), model)
        Path('objects.json').write_text(json.dumps(report, allow_nan=False), encoding='utf-8')
