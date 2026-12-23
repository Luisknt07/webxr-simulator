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


def independent_centers(frames):
    """Three images must provide three viewpoints, even on a return pass."""
    a, b, c = (f[0] for f in frames)
    squared = [d @ d for d in (a-b, a-c, b-c)]
    # Relative to the longest baseline, not to unknown world units. Suppress
    # sub-percent registration jitter between repeated exposures.
    return min(squared) > max(squared)*1e-4


def refine(frames, grays, uv, depth, warp=False):
    if not independent_centers(frames):
        return np.empty((0, 3)), uv[:0]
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
    def matches(directions, values, template):
        world = center + directions[:, None, :] * values[..., None]
        checks = []
        for other, gray in zip(frames[1:], grays[1:]):
            if warp:
                local = (world-other[0]) @ other[1].T
                delta = (OFFSETS / focal) @ axes[:2] @ other[1].T
                candidate = aerial_patch(gray, local, values, delta, other[2], other[3])
                z = local[..., 2]
            else:
                xy, z = project(other, world)
                candidate = patch(gray, xy)
            similarity = np.sum(candidate*template[:, None, :], axis=2)
            checks.append(np.where(z > 0, similarity, -1))
        return checks

    values = depth[:, None] / (1 + step[:, None]*STEPS)
    checks = matches(rays, values, reference)
    scores = (checks[0] + checks[1])*.5
    best = np.argmax(scores, axis=1)
    rows = np.arange(len(best))
    peak = scores[rows, best]
    alternate = np.max(np.where(np.abs(STEPS[best, None]-STEPS) >= 2, scores, -1), axis=1)
    good = ((best > 0) & (best < len(STEPS)-1) & (baseline >= 32) &
            (np.minimum(*changes) >= 8) & (peak - alternate > .045))
    for test in checks:
        good &= (test[rows, best] >= .90) & (np.abs(np.argmax(test, axis=1)-best) <= 1)
    rows = rows[good]
    if not len(rows):
        return np.empty((0, 3)), uv[good]
    # Sample around the coarse optimum at subpixel spacing. A parabola
    # fit over a full pixel biases depth at sharp edges and foreshortening.
    spacing = .36
    steps = STEPS[best[rows], None] + np.arange(-2, 3)*spacing
    values = depth[rows, None] / (1 + step[rows, None]*steps)
    fine = matches(rays[rows], values, reference[rows])
    costs = (fine[0] + fine[1])*.5
    peak = np.argmax(costs, axis=1)
    keep = (peak > 0) & (peak < 4)
    indices = np.arange(len(rows))
    inner = np.clip(peak, 1, 3)
    for test in fine:
        # Do not fit a peak against an invalid neighbour (off-frame, flat
        # texture or occlusion). Both support cameras must see the bracket.
        keep &= ((np.abs(np.argmax(test, axis=1)-peak) <= 1) &
                 (test[indices, peak] >= .90) &
                 (test[indices, inner-1] > 0) & (test[indices, inner+1] > 0))
    i = np.flatnonzero(keep)
    j = peak[i]
    left, mid, right = costs[i, j-1], costs[i, j], costs[i, j+1]
    delta = .5*(right-left)/np.maximum(2*mid-left-right, 1e-6)
    selected = rows[i]
    z = depth[selected]/(1 + step[selected]*(steps[i, j] + spacing*np.clip(delta, -.5, .5)))
    return center+rays[selected]*z[:, None], uv[selected]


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


def grow(frames, grays, anchors, cap, passes, warp=False):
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
            added, coords = refine(frames, grays, uv[start:start+1024], z[start:start+1024], warp)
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


def preview_cloud(root, stage, xyz, rgb):
    """Only advertise closed, bounded samples. Keep the original model intact."""
    if len(xyz) < 100:
        return
    try:
        write_cloud(root / (stage + ".ply"), xyz, rgb)
        print("STUDIO cloud", stage, len(xyz), flush=True)
    except OSError:
        pass  # A missing preview must not discard the model.


def depth_budget(limit):
    """Interpolate intermediate photo sizes, keeping the mobile and native bounds."""
    return int(np.interp(limit, [1280, 1600, 2048, 4096, 8192],
                         [80000, 140000, 200000, 450000, 800000]))


def stable_tracks(points):
    return (k for k, p in points.items() if p.track.length() >= 3 and
            np.isfinite(p.xyz).all() and 0 <= p.error <= .8)


def box_sum(values, radius=3):
    """Summed windows for all the samples in an inverse depth plane."""
    inside = np.pad(values, ((1, 0), (1, 0))).cumsum(0, dtype=np.float64).cumsum(1)
    side = 2 * radius + 1
    return (inside[side:, side:] + inside[:-side, :-side] -
            inside[:-side, side:] - inside[side:, :-side]).astype(np.float32)


def sweep_depth(frames, grays, anchors):
    """Search the full field at reduced resolution, including areas without SIFT seeds."""
    (center, axes, focal, principal), ref = frames[0], grays[0]
    h, w = ref.shape
    if min(h, w) < 20 or not independent_centers(frames):
        return None
    _, z = project(frames[0], anchors)
    z = z[z > 0]
    if len(z) < 20:
        return None
    near, far = np.percentile(z, (3, 97))
    base = np.median(z)
    low, high = 1/(1.5*far), 1/(.64*near)
    y, x = np.mgrid[:h, :w].astype(np.float32)
    rx, ry = (x-principal[0])/focal[0], (y-principal[1])/focal[1]
    cameras, speeds = [], []
    for (eye, basis, f, pp), gray in zip(frames[1:], grays[1:]):
        rot, t = basis @ axes.T, basis @ (center-eye)
        speeds.append(np.linalg.norm(t[:2])*np.mean(f))
        rays = [(r[0]*rx + r[1]*ry + r[2]).astype(np.float32) for r in rot]
        cameras.append((rays, t.astype(np.float32), f.astype(np.float32), pp.astype(np.float32), gray))
    if max(speeds) < 3*base or min(speeds) < .5*base:
        return None
    levels = int(np.clip(np.ceil((high-low)*max(speeds)*1.4), 24, 96))
    depths = np.linspace(low, high, levels, dtype=np.float32)
    score = np.empty((levels, h-6, w-6), np.float32)
    mean = box_sum(ref)/49
    variance = np.maximum(box_sum(ref*ref)-49*mean**2, 0)
    # Warp the whole patch, including roll and perspective. No scores on
    # uniform regions, outside the target, or from a single auxiliary view.
    for k, inv in enumerate(depths):
        total = score[k]
        total.fill(0)
        for (a,b,c), t, f, pp, image in cameras:
            den = c + t[2]*inv
            q = 1/np.maximum(.001, den)
            u, v = (a+t[0]*inv)*q*f[0]+pp[0], (b+t[1]*inv)*q*f[1]+pp[1]
            valid = (den>.15) & (u>=0) & (v>=0) & (u<image.shape[1]-1) & (v<image.shape[0]-1)
            u[~valid] = 0
            v[~valid] = 0
            i, j = u.astype(np.int32), v.astype(np.int32)
            u -= i
            v -= j
            warped = ((1-v)*((1-u)*image[j,i]+u*image[j,i+1])+
                      v*((1-u)*image[j+1,i]+u*image[j+1,i+1]))
            s = box_sum(warped)
            var = box_sum(warped*warped)-s*s/49
            cross = box_sum(ref*warped)-s*mean
            corr = cross/np.sqrt(np.maximum(variance*var, 1))
            ok = ((var > 150) & (variance > 150) & (box_sum(valid) == 49) &
                  (np.abs(s/49-mean) < 28) & (corr > .72))
            total += np.where(ok, .5*corr, -1)
    peak = score.argmax(0)
    yy, xx = np.indices(peak.shape)
    best = score[peak, yy, xx]
    inner = np.clip(peak, 1, levels-2)
    left, right = score[inner-1,yy,xx], score[inner+1,yy,xx]
    for k, plane in enumerate(score):
        plane[np.abs(peak-k)<=2] = -1
    keep = (best>.83) & (best-score.max(0)>.04) & (inner==peak)
    delta = np.clip(.5*(right-left)/np.maximum(2*best-left-right, .00001), -.5, .5)
    inv = depths[peak]+delta*(depths[1]-depths[0])
    # Thin, isolated fragments are not valid neighbourhoods.
    checked = np.where(keep, inv, 0)
    pad = np.pad(checked, 1)
    support = np.zeros_like(checked)
    for i in range(3):
        for j in range(3):
            support += np.abs(pad[j:j+h-6, i:i+w-6]-inv) < .055*inv
    # A shallow score peak is also usable when most adjacent pixels have
    # independent, unambiguous matches on the same surface. Keep the actual
    # optimum for that ray. Never fill a flat patch by extrapolating depth.
    keep = (support >= 5) & (keep | ((best > .89) & (inner == peak)))
    y, x = yy[keep]+3, xx[keep]+3
    rays = np.column_stack((rx[y,x], ry[y,x], np.ones(len(x))))
    return center + (rays @ axes)/inv[keep,None], y, x


def angular_field(rig, colors, anchors, max_side):
    """Estimate one reduced perspective depth field from a spherical triplet."""
    side = colors[0].shape[0]
    size = min(side//2, max_side)
    scale = size/side
    frames = [(eye, axes, f*scale, (pp+.5)*scale-.5) for eye, axes, f, pp in rig]
    grays = []
    for rgb in colors:
        if size == side//2:
            gray = (rgb[..., 0]//4 + rgb[..., 1]//2 + rgb[..., 2]//4).astype(np.float32)
            gray = gray.reshape(size, 2, size, 2).mean((1, 3))
        else:
            bitmap = sfm.Bitmap.from_array(rgb)
            bitmap.rescale(size, size)
            pixels = bitmap.to_array()
            gray = (pixels[:,:,0]*.25 + pixels[:,:,1]*.5 + pixels[:,:,2]*.25).astype(np.float32)
        grays.append(gray)
    result = sweep_depth(frames, grays, anchors)
    if result is None or not len(result[0]):
        return
    xyz, y, x = result
    frame = frames[0]
    depth = np.zeros((size, size))
    depth[y, x] = (xyz-frame[0]) @ frame[1][2]
    return frame, xyz, depth, colors[0][((y+.5)/scale).astype(int), ((x+.5)/scale).astype(int)]


def confirmed_fields(fields, cap):
    """Keep measured rays only where a different three-station fit agrees.

    Compare depths at the projected pixel in another reference image. Require
    sub-pixel agreement relative to the footprint at that depth. A second
    ordering of the same cameras, an occlusion or an empty cell cannot vote.
    """
    for group, (_, xyz, _, rgb) in fields:
        keep = np.zeros(len(xyz), dtype=bool)
        for other, (frame, _, depth, _) in fields:
            if set(group) == set(other):
                continue
            uv, z = project(frame, xyz)
            x, y = np.rint(uv).astype(np.int64).T
            active = np.flatnonzero(~keep & (z > 0) & (x >= 0) & (x < depth.shape[1]) &
                                    (y >= 0) & (y < depth.shape[0]))
            measured = depth[y[active], x[active]]
            keep[active] = (measured > 0) & (np.abs(measured-z[active])*frame[2][0] <= .18*z[active])
        selected = np.flatnonzero(keep)
        if len(selected) > cap:
            selected = selected[np.linspace(0, len(selected)-1, cap, dtype=np.int32)]
        if len(selected):
            yield group, xyz[selected], rgb[selected]


def field_side(budget):
    return 256 if budget < 200000 else 320 if budget < 450000 else 384


def support_triplets(frames, pools, points, close=False, preferred=(.09, .14)):
    """Prioritize shared tracks and lateral baselines between three different stations."""
    seen, remaining = set(), set(range(len(frames)))
    while remaining:
        i = max(remaining, key=lambda k: len(pools[k]-seen)+.18*len(pools[k]))
        remaining.remove(i)
        own = pools[i]
        if len(own)<32:
            continue
        eye, axes = frames[i][:2]
        distance = np.median([np.linalg.norm(points[k].xyz-eye) for k in own])
        neighbours = []
        for j, frame in enumerate(frames):
            if i == j or axes[2] @ frame[1][2] < .79:
                continue
            shift = axes[:2] @ (frame[0]-eye) / max(1e-8, distance)
            length = np.linalg.norm(shift)
            if length < .016 or length > .36:
                continue
            # Short baselines preserve objects that disappear behind another
            # surface on a longer step. Still require actual parallax.
            weight = min(1, length/.034, (.051/length)**3) if close else min(1, length/preferred[0], preferred[1]/length)
            neighbours.append((len(own & pools[j])*weight, j, shift/length, weight))
        top = sorted(neighbours, reverse=True)[:10]
        best, choice = 0, None
        for a, (_, j, v, weight) in enumerate(top):
            for _, k, u, factor in top[a+1:]:
                if not independent_centers((frames[i], frames[j], frames[k])):
                    continue
                ids = own & pools[j] & pools[k]
                merit = len(ids)*(1-.45*(u @ v))*weight*factor
                if len(ids)>=20 and merit>best:
                    choice = (j, k, ids)
                    best = merit
        if not choice:
            continue
        j, k, ids = choice
        seen.update(ids)
        yield (i, j, k), ids


def wide_cloud(root, photos, frames, tracks, reliable, points, budget, close=False):
    """Distribute a bounded sweep across distinctive viewpoints, including return visits."""
    side = 256 if close else field_side(budget)
    limit = min(len(photos), 10 if budget < 200000 else 16 if budget < 450000 else 24)

    @lru_cache(maxsize=4)
    def reduced(i):
        bitmap = sfm.Bitmap.read(root / "dataset/images" / photos[i].name, True)
        c = photos[i].camera
        dims = np.array([c.width, c.height])
        size = np.rint(dims * min(1, side / max(dims))).astype(int)
        bitmap.rescale(int(size[0]), int(size[1]))
        rgb = bitmap.to_array()
        eye, axes, focal, principal = frames[i]
        scale = size / dims
        return ((eye, axes, focal*scale, (principal+.5)*scale-.5),
                (rgb[:,:,0]*.25+rgb[:,:,1]*.5+rgb[:,:,2]*.25).astype(np.float32), rgb)

    pools = [observed & reliable for observed in tracks]
    results = []
    for (i, j, k), ids in support_triplets(frames, pools, points, close):
        rig, images, colors = zip(*(reduced(m) for m in (i,j,k)))
        sample = sweep_depth(rig, images, np.array([points[q].xyz for q in ids]))
        if sample is not None:
            xyz, y, x = sample
            results.append((xyz, colors[0][y,x,:3]))
            if len(results) >= limit:
                break
    return results


def support_views(i, tracks, own, aerial=False):
    """A return pass can see the same surface from much closer than a neighbour in time."""
    if len(tracks) <= 24:
        return [j for j in range(len(tracks)) if j != i]
    ranked = sorted((j for j in range(len(tracks)) if j != i),
                    key=lambda j: -len(own & tracks[j]))
    if aerial:
        return ranked[:10]
    nearby = [j for j in range(max(i-4, 0), min(i+5, len(tracks))) if j != i]
    return list(dict.fromkeys(nearby + ranked[:8]))


def neighbourhood(xyz, radius):
    """Require two neighbours. Shift cells so a boundary cannot split a cluster."""
    near = np.zeros(len(xyz), bool)
    for shift in np.ndindex(2, 2, 2):
        cells = np.floor(xyz/radius+np.array(shift)*.5)
        _, labels, counts = np.unique(cells, axis=0, return_inverse=True, return_counts=True)
        near |= counts[labels.reshape(-1)] >= 3
    return near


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
        neighbours = support_views(i, tracks, own, aerial)
        # Prefer shared, distinct baselines, including the two ends of the path.
        pairs = [(j, k) for j in neighbours for k in neighbours
                 if j < k and independent_centers((frame, frames[j], frames[k]))]
        def merit(pair):
            a, b = pair
            shared = len(own & tracks[a] & tracks[b])
            distances = [np.linalg.norm(frames[j][0]-frame[0]) for j in (a,b)]
            spread = np.linalg.norm(frames[a][0]-frames[b][0])
            return shared * (min(distances)+spread*.5)**.25

        # Spend spare probes on a second baseline, prioritising additional
        # tracks. A reference pixel can only contribute one depth.
        short = len(photos) <= 24 or aerial
        remaining = cap
        used, emitted = set(), set()
        for _ in range(3):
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
            # Warp patches for tilted shots as well as crossing flight strips.
            warp = aerial or any(frame[1][k] @ other[1][k] < .98 for other in group[1:] for k in (0, 1, 2))
            attempts, accepted, samples = grow(group, grays, anchors, remaining, 18 if short else 7, warp)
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
    planes = [] if aerial else wide_cloud(root, photos, frames, tracks, reliable, points, budget)
    # A second, lower resolution pass for high-detail scans uses closer
    # viewpoints. All samples must pass the same three-camera checks.
    if not aerial and budget >= 450000:
        planes.extend(wide_cloud(root, photos, frames, tracks, reliable, points, budget, close=True))
    local_count = sum(map(len, xyz))
    for field, color in planes:
        xyz.append(field)
        rgb.append(color)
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
    near = neighbourhood(xyz[keep], radius)
    # A reduced field has a larger pixel footprint than the fine probes.
    # Test these samples at their own resolution, without relaxing the
    # full-resolution filter or changing any reconstructed coordinates.
    field = np.flatnonzero(keep >= local_count)
    if field.size:
        resolution = max(photos[0].camera.width, photos[0].camera.height)
        size = 2.25*distance*resolution/(field_side(budget)*np.mean(frames[0][2]))
        if size > radius:
            for shift in (0., .5):
                bins = np.floor(xyz[keep[field]]/size + shift)
                _, labels, counts = np.unique(bins, axis=0, return_inverse=True, return_counts=True)
                near[field] |= counts[labels.reshape(-1)] >= 4
    isolated = int(np.sum(~near))
    keep = keep[near]
    if len(keep) < 100:
        raise ValueError("Degenerate reconstruction")
    write_cloud(root / "points.ply", xyz[keep], rgb[keep])
    sample = keep[np.linspace(0, len(keep)-1, min(40000, len(keep)), dtype=int)]
    preview_cloud(root, "dense", xyz[sample], rgb[sample])
    return {"isolated": isolated, "anchors": len(base), "tested": tested, "matched": matched, "groups": groups,
            "fields": len(planes), "fieldMatches": sum(len(field) for field, _ in planes),
            "added": int(np.sum(keep >= len(base))), "points": len(keep)}
