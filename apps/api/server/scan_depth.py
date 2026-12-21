"""Bounded three-view stereo for Studio's calibrated pinhole images.
Sparse tracks seed searches, never interpolation across unobserved surfaces.
"""
from functools import lru_cache
import numpy as np
import pycolmap as sfm

OFFSETS = np.array([[x, y] for y in (-3, -1, 0, 1, 3) for x in (-3, -1, 0, 1, 3)], np.float32)
STEPS = np.arange(-4, 5, dtype=np.float64)


def project(camera, points):
    center, axes, focal, principal = camera
    local = (points - center) @ axes.T
    return local[..., :2] / np.maximum(local[..., 2:], 1e-8) * focal + principal, local[..., 2]


def camera_frame(image):
    c = image.camera
    # The pixel center of the first sample is (0.5, 0.5) in COLMAP.
    return (image.projection_center(), image.cam_from_world().rotation.matrix(),
            np.array([c.focal_length_x, c.focal_length_y]),
            np.array([c.principal_point_x, c.principal_point_y]) - .5)


def patch(image, xy):
    """Sub-pixel, zero mean, unit length patches. Flat and clipped patches score zero."""
    height, width = image.shape
    valid = ((xy[..., 0] >= 3) & (xy[..., 1] >= 3) &
             (xy[..., 0] < width - 4) & (xy[..., 1] < height - 4))
    center = np.where(valid[..., None], xy, 4).astype(np.float32)
    origin = np.floor(center).astype(np.int32)
    frac = center - origin.astype(np.float32)
    u, v = frac[..., 0:1], frac[..., 1:2]
    x = origin[..., 0:1] + OFFSETS[:, 0].astype(np.int32)
    y = origin[..., 1:2] + OFFSETS[:, 1].astype(np.int32)
    values = ((image[y, x]*(1-u) + image[y, x+1]*u)*(1-v) +
              (image[y+1, x]*(1-u) + image[y+1, x+1]*u)*v)
    values -= values.mean(axis=-1, keepdims=True)
    norm = np.sqrt(np.sum(values**2, axis=-1))
    return values / np.where(valid & (norm >= 30), norm, np.inf)[..., None]


def aerial_patch(gray, local, values, delta, focal, principal):
    """Project a fronto-parallel patch at each candidate depth.

    The axes of two nadir passes may be reversed. Rotating only the centre
    of a patch compares different ground details even at the correct depth.
    """
    offsets = values[..., None, None] * delta
    cloud = local[..., None, :] + offsets
    z = cloud[..., 2]
    xy = cloud[..., :2] / np.maximum(cloud[..., 2:], 1e-8) * focal + principal
    height, width = gray.shape
    valid = np.all((z > 0) & (xy[..., 0] >= 0) & (xy[..., 0] < width-1) &
                   (xy[..., 1] >= 0) & (xy[..., 1] < height-1), axis=-1)
    xy = np.where(valid[..., None, None], xy, 0)
    origin = np.floor(xy).astype(np.int32)
    x, y = origin[..., 0], origin[..., 1]
    u, v = (xy-origin).astype(np.float32).transpose(3, 0, 1, 2)
    samples = ((gray[y, x]*(1-u) + gray[y, x+1]*u)*(1-v) +
               (gray[y+1, x]*(1-u) + gray[y+1, x+1]*u)*v)
    samples -= samples.mean(axis=-1, keepdims=True)
    norm = np.sqrt(np.sum(samples**2, axis=-1))
    return samples / np.where(valid & (norm >= 30), norm, np.inf)[..., None]


def refine(frames, grays, uv, depth, aerial=False):
    center, axes, focal, principal = frames[0]
    rays = np.column_stack(((uv-principal)/focal, np.ones(len(uv)))) @ axes
    reference = patch(grays[0], uv)
    origin = rays * depth[:, None]
    # Local disparity derivative sizes the depth sweep for the actual baseline.
    changes = []
    for other in frames[1:]:
        before, _ = project(other, center+origin)
        after, _ = project(other, center+origin*1.01)
        changes.append(np.linalg.norm(after-before, axis=1)*100)
    baseline = np.maximum(*changes)
    step = .9 / np.maximum(baseline, 32)
    values = depth[:, None] / (1 + step[:, None]*STEPS)
    world = center + rays[:, None, :] * values[..., None]
    checks = []
    for other, gray in zip(frames[1:], grays[1:]):
        if aerial:
            local = (world-other[0]) @ other[1].T
            delta = (OFFSETS / focal) @ axes[:2] @ other[1].T
            candidate = aerial_patch(gray, local, values, delta, other[2], other[3])
            z = local[..., 2]
        else:
            xy, z = project(other, world)
            candidate = patch(gray, xy)
        similarity = np.sum(candidate*reference[:, None, :], axis=2)
        checks.append(np.where(z > 0, similarity, -1))
    scores = (checks[0] + checks[1])*.5
    best = np.argmax(scores, axis=1)
    rows = np.arange(len(best))
    peak = scores[rows, best]
    alternate = np.max(np.where(np.abs(STEPS[best, None]-STEPS) >= 2, scores, -1), axis=1)
    good = ((best > 0) & (best < len(STEPS)-1) & (baseline >= 32) &
            (np.minimum(*changes) >= 8) & (peak - alternate > .045))
    for test in checks:
        good &= (test[rows, best] >= .90) & (np.abs(np.argmax(test, axis=1)-best) <= 1)
    # Fit a parabola only around an unambiguous interior maximum.
    rows = rows[good]
    j = best[good]
    left, right = scores[rows, j-1], scores[rows, j+1]
    delta = .5*(right-left)/np.maximum(2*peak[good]-left-right, 1e-6)
    z = depth[good]/(1 + step[good]*(STEPS[j]+np.clip(delta, -.5, .5)))
    return center+rays[good]*z[:, None], uv[good]


def candidates(frame, shape, anchors, cap):
    xy, depth = project(frame, anchors)
    height, width = shape
    ok = ((depth > 1e-6) & (xy[:, 0] >= 4) & (xy[:, 0] < width-4) &
          (xy[:, 1] >= 4) & (xy[:, 1] < height-4))
    xy, depth = xy[ok], depth[ok]
    # One anchor per cell. Test nearby offsets, keeping a uniform budget
    # across the image instead of exhausting it on the first textured wall.
    cell = int(np.clip(np.sqrt(width*height*8/cap), 5, 20))
    grid = np.floor(xy/cell).astype(np.int32)
    _, first = np.unique(grid[:, 0]+width*grid[:, 1], return_index=True)
    offsets = np.array([[x, y] for x in (-1, 0, 1) for y in (-1, 0, 1) if x or y])
    uv = np.rint(xy[first, None]+offsets*max(2, cell//3)).reshape(-1, 2).astype(np.int32)
    z = np.repeat(depth[first], len(offsets))
    if len(z) > cap:
        take = np.linspace(0, len(z)-1, cap, dtype=np.int32)
        return uv[take], z[take]
    return uv, z


def grow(frames, grays, anchors, cap, passes, aerial=False):
    """Propagate only verified depths. Re-test each pixel in all three images."""
    height, width = grays[0].shape
    uv, z = candidates(frames[0], (height, width), anchors, cap)
    seen = np.zeros(height*width, dtype=bool)
    offsets = np.array([(x, y) for x in (-2, 0, 2) for y in (-2, 0, 2) if x or y], np.int32)
    center, axes = frames[0][:2]
    accepted, samples = [], []
    tested = 0
    for _ in range(passes):
        good = ((uv[:, 0] >= 4) & (uv[:, 0] < width-4) &
                (uv[:, 1] >= 4) & (uv[:, 1] < height-4))
        uv, z = uv[good], z[good]
        pixels, first = np.unique(uv[:, 1]*width + uv[:, 0], return_index=True)
        keep = first[~seen[pixels]]
        if len(keep) > cap-tested:
            keep = keep[np.linspace(0, len(keep)-1, cap-tested, dtype=np.int32)]
        if not len(keep):
            break
        uv, z = uv[keep], z[keep]
        seen[uv[:, 1]*width + uv[:, 0]] = True
        tested += len(uv)
        previous = len(samples)
        for start in range(0, len(z), 1024):
            added, coords = refine(frames, grays, uv[start:start+1024], z[start:start+1024], aerial)
            if len(added):
                accepted.append(added)
                samples.append(coords)
        if previous == len(samples) or tested >= cap:
            break
        depth = (np.concatenate(accepted[previous:])-center) @ axes[2]
        uv = (np.concatenate(samples[previous:])[:, None] + offsets).reshape(-1, 2)
        z = np.repeat(depth, len(offsets))
    return tested, accepted, samples


def write_cloud(path, xyz, rgb):
    points = np.empty(len(xyz), dtype=[("xyz", "<f4", 3), ("rgb", "u1", 3)])
    points["xyz"], points["rgb"] = xyz, rgb
    with path.open("wb") as dest:
        dest.write(("ply\nformat binary_little_endian 1.0\nelement vertex %d\n"
                    "property float x\nproperty float y\nproperty float z\n"
                    "property uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n"
                    % len(xyz)).encode("ascii"))
        points.tofile(dest)


def depth_budget(limit):
    """Interpolate intermediate photo sizes, keeping the mobile and native bounds."""
    return int(np.interp(limit, [1280, 1600, 2048, 4096, 8192],
                         [80000, 140000, 200000, 450000, 800000]))


def stable_tracks(points):
    return (k for k, p in points.items() if p.track.length() >= 3 and
            np.isfinite(p.xyz).all() and 0 <= p.error <= .8)


def densify(root, model, photos, limit, aerial=False):
    budget = depth_budget(limit)
    frames = [camera_frame(p) for p in photos]
    tracks = [{q.point3D_id for q in p.points2D if q.has_point3D()} for p in photos]
    points = model.points3D
    reliable = set(stable_tracks(points))
    if len(reliable) < 100:
        raise ValueError("Insufficient stable tracks for scanning")
    base = np.array([points[k].xyz for k in sorted(reliable)])
    colors = np.array([points[k].color for k in sorted(reliable)])
    xyz, rgb = [base], [colors]
    tested = matched = groups = 0

    @lru_cache(maxsize=3)
    def pixels(i):
        image = sfm.Bitmap.read(root / "dataset/images" / photos[i].name, True).to_array()
        if image.ndim == 2:
            return image
        # Retain only one byte per pixel between reference views.
        return (image[..., 0]//4 + image[..., 1]//2 + image[..., 2]//4)

    if aerial:
        budget = min(budget * 2, 800000)
    cap = budget//len(photos)
    for i, frame in enumerate(frames):
        own = tracks[i] & reliable
        neighbours = [j for j in range(max(i-4, 0), min(i+5, len(photos))) if j != i]
        if len(photos) <= 24:
            neighbours = [j for j in range(len(photos)) if j != i]
        elif aerial:
            # Adjacent flight strips can be dozens of files apart.
            candidates3d = [j for j in range(len(photos)) if j != i]
            neighbours = sorted(candidates3d, key=lambda j: -len(own & tracks[j]))[:10]
        # Prefer shared, distinct baselines, including the two ends of the path.
        pairs = [(j, k) for j in neighbours for k in neighbours if j < k]
        def merit(pair):
            a, b = pair
            shared = len(own & tracks[a] & tracks[b])
            distances = [np.linalg.norm(frames[j][0]-frame[0]) for j in (a,b)]
            spread = np.linalg.norm(frames[a][0]-frames[b][0])
            if len(photos) <= 24 or aerial:
                return shared * (min(distances)+spread*.5)**.25
            return shared * (min(distances)+spread*.5)**.75

        # Spend spare probes on a second baseline, prioritising additional
        # tracks. A reference pixel can only contribute one depth.
        short = len(photos) <= 24 or aerial
        remaining = cap
        used, emitted = set(), set()
        for _ in range(3 if short else 1):
            if not pairs or remaining < 100:
                break
            def rank(pair):
                common = own & tracks[pair[0]] & tracks[pair[1]]
                if len(common) < 32:
                    return -1
                return merit(pair) * (1-.65*len(common & used)/len(common))

            a, b = max(pairs, key=rank)
            pairs.remove((a, b))
            ids = own & tracks[a] & tracks[b]
            if len(ids) < 32:
                break
            used.update(ids)
            groups += 1
            anchors = np.array([points[k].xyz for k in sorted(ids)])
            group = [frame, frames[a], frames[b]]
            grays = [pixels(j) for j in (i, a, b)]
            attempts, accepted, samples = grow(group, grays, anchors, remaining, 18 if short else 1, aerial)
            tested += attempts
            remaining -= attempts
            del grays
            if samples:
                cloud = np.concatenate(accepted)
                xy = np.concatenate(samples)
                keys = xy[:, 1]*photos[i].camera.width + xy[:, 0]
                fresh = np.array([key not in emitted for key in keys])
                emitted.update(keys)
                xy, cloud = xy[fresh], cloud[fresh]
                matched += len(cloud)
                xyz.append(cloud)
                image = sfm.Bitmap.read(root / "dataset/images" / photos[i].name, True).to_array()
                rgb.append(image[xy[:, 1], xy[:, 0], :3])
                del image

    pixels.cache_clear()
    xyz, rgb = np.concatenate(xyz), np.concatenate(rgb)
    # Suppress near-duplicates using a fraction of the median pixel footprint.
    distance = np.median(np.linalg.norm(base-frames[0][0], axis=1))
    cell = max(1e-9, .45*distance/np.mean(frames[0][2]))
    _, first = np.unique(np.floor(xyz/cell), axis=0, return_index=True)
    keep = np.sort(first)
    # Reject isolated vertices. Shift the support cubes to avoid losing
    # clusters that straddle a grid boundary. Never move accepted vertices.
    # Cap the effective focal length: a higher resolution image alone does
    # not increase the number of reliable correspondences per square metre.
    radius = 6*distance/min(1600, np.mean(frames[0][2]))
    near = np.zeros(len(keep), bool)
    for shift in np.ndindex(2, 2, 2):
        cells = np.floor(xyz[keep]/radius+np.array(shift)*.5)
        _, labels, counts = np.unique(cells, axis=0, return_inverse=True, return_counts=True)
        near |= counts[labels.reshape(-1)] >= 3
    isolated = int(np.sum(~near))
    keep = keep[near]
    if len(keep) < 100:
        raise ValueError("Degenerate reconstruction")
    write_cloud(root / "points.ply", xyz[keep], rgb[keep])
    return {"isolated": isolated, "anchors": len(base), "tested": tested, "matched": matched, "groups": groups,
            "added": int(np.sum(keep >= len(base))), "points": len(keep)}
