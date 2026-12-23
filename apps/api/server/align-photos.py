"""Local camera calibration for Studio. The job directory only contains numbered images."""
import base64
import json
import os
import time
from itertools import islice
from functools import lru_cache
import sys
import shutil
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "data/photo-engine/lib"))
import numpy as np
import pycolmap as sfm
sys.path.insert(0, str(Path(__file__).resolve().parent))
from scan_depth import (angular_field, confirmed_fields, densify, depth_budget, field_side,
                        grow, neighbourhood, preview_cloud, project, stable_tracks, support_triplets, write_cloud)
from scan_metrics import appearance


def stage(name):
    print("STUDIO " + name, flush=True)


def unit(vector):
    length = np.linalg.norm(vector)
    if length < 1e-7:
        raise ValueError("Degenerate orientation")
    return vector / length


def level(model, photos, aerial=False):
    # COLMAP cameras look along +Z with +Y down. Keep a right-handed frame.
    axes = np.array([i.cam_from_world().rotation.matrix() for i in photos])
    # Nadir drone captures face the ground. Use the sensor's top edge for
    # heading even when a lawnmower flight reverses its yaw at every row.
    up = unit(np.median(-axes[:, 2 if aerial else 1], axis=0))
    forward = -axes[0, 1] if aerial else axes[np.argmin(np.abs(axes[:, 2] @ up)), 2]
    right = unit(np.cross(forward, up))
    basis = np.stack([right, up, np.cross(right, up)])
    origin = np.median([i.projection_center() for i in photos], axis=0)
    model.transform(sfm.Sim3d(1., sfm.Rotation3d(basis), -basis @ origin))


def faces():
    # Local pinholes share the calibrated center. X right, Y down, Z forward.
    for look, down in [((0, 0, 1), (0, 1, 0)), ((1, 0, 0), (0, 1, 0)),
                       ((0, 0, -1), (0, 1, 0)), ((-1, 0, 0), (0, 1, 0)),
                       ((0, -1, 0), (0, 0, 1)), ((0, 1, 0), (0, 0, -1))]:
        yield np.array([np.cross(down, look), down, look], dtype=float)


def rays_to_face(pixels, camera, pinhole, orientation):
    # Reproject camera rays in short strips. Interpolate through the longitude
    # seam and clamp at the poles. No new physical viewpoints are inferred.
    height, width, _ = pixels.shape
    side = pinhole.width
    output = np.empty((side, side, 3), np.uint8)
    x = (np.arange(side) + .5 - side / 2) / pinhole.focal_length
    for start in range(0, side, 64):
        y = x[start:start + 64]
        xx, yy = np.meshgrid(x, y)
        directions = np.stack((xx, yy, np.ones_like(xx)), axis=-1).reshape(-1, 3) @ orientation
        coords = camera.img_from_cam(directions) - .5
        u, v = coords[:, 0], np.clip(coords[:, 1], 0, height - 1)
        i = np.floor(u).astype(int)
        j = v.astype(int)
        a, b = (u - i)[:, None], (v - j)[:, None]
        k = np.minimum(j + 1, height - 1)
        left, right = i % width, (i + 1) % width
        top = pixels[j, left] * (1 - a) + pixels[j, right] * a
        bottom = pixels[k, left] * (1 - a) + pixels[k, right] * a
        output[start:start + len(y)] = np.rint(top * (1 - b) + bottom * b).reshape(len(y), side, 3)
    return output


def spherical_dataset(root, model, photos, limit):
    # Training consumes pinholes. Only the original spherical observations
    # participated in triangulation, never six copies of the same station.
    images, sparse = root / "dataset/images", root / "dataset/sparse"
    images.mkdir(parents=True)
    sparse.mkdir()
    dataset = sfm.Reconstruction()
    side = min(max(384, limit // 2), 2560, min(p.camera.width for p in photos) // 3)
    side -= side % 2
    pinhole = sfm.Camera.create_from_model_id(1, sfm.CameraModelId.SIMPLE_PINHOLE, side * .47, side, side)
    dataset.add_camera_with_trivial_rig(pinhole)
    for point in model.points3D.values():
        dataset.add_point3D(point.xyz, sfm.Track(), point.color)
    for index, photo in enumerate(photos):
        pixels = sfm.Bitmap.read(root / "input" / photo.name, True).to_array()
        for face, orientation in enumerate(faces()):
            ident = 6 * index + face + 1
            name = f"{index:04d}-{face}.jpg"
            pose = sfm.Rigid3d(sfm.Rotation3d(orientation), np.zeros(3)) * photo.cam_from_world()
            image = sfm.Image(name=name, camera_id=1, image_id=ident)
            dataset.add_image_with_trivial_frame(image, pose)
            tile = sfm.Bitmap.from_array(rays_to_face(pixels, photo.camera, pinhole, orientation))
            tile.set_jpeg_quality(97)
            if not tile.write(images / name):
                raise RuntimeError("Failed to write perspective view")
    dataset.write(sparse)


def spherical_tracks(points, photos):
    """Filter landmarks before they are used as seeds for depth propagation."""
    reliable = set(stable_tracks(points))
    if len(reliable) < 100 or len(photos) < 3:
        return
    # Count a track once per station. Require measurable triangulation
    # across its rays, in the same pixel units as the stereo search.
    keys = sorted(reliable)
    rows = {q: i for i, q in enumerate(keys)}
    positions = np.array([points[q].xyz for q in keys])
    observed, eyes = [], []
    hits = np.zeros(len(keys), dtype=np.int32)
    first_ray = np.zeros_like(positions)
    shift = np.zeros(len(keys))
    for photo in photos:
        eye = photo.projection_center()
        eyes.append(eye)
        track = {q.point3D_id for q in photo.points2D if q.has_point3D()} & reliable
        observed.append(track)
        if not track:
            continue
        ix = np.array([rows[q] for q in track])
        ray = positions[ix] - eye
        ray /= np.maximum(1e-9, np.linalg.norm(ray, axis=1, keepdims=True))
        unseen = hits[ix] == 0
        first_ray[ix[unseen]] = ray[unseen]
        hits[ix] += 1
        angle = np.linalg.norm(np.cross(first_ray[ix], ray), axis=1)
        shift[ix] = np.maximum(shift[ix], angle * photo.camera.width / (2*np.pi))
    reliable = {keys[i] for i in np.flatnonzero((hits >= 3) & (shift >= 32))}
    if len(reliable) < 100:
        return
    return positions, rows, eyes, reliable, [track & reliable for track in observed], shift


def spherical_cloud(root, model, photos, limit):
    """Verify dense samples across physical cameras, including at the panorama seam."""
    points = model.points3D
    tracks = spherical_tracks(points, photos)
    if not tracks:
        return
    positions, rows, eyes, reliable, observed, shift = tracks
    budget = depth_budget(limit)
    passes = min(6, max(3, budget // 70000))
    side = min(1024, limit // 2, min(p.camera.width for p in photos) // 3)
    side -= side % 2
    if side < 192:
        return
    pinhole = sfm.Camera.create_from_model_id(1, sfm.CameraModelId.SIMPLE_PINHOLE, side * .47, side, side)
    focal = np.full(2, pinhole.focal_length)
    principal = np.full(2, (side-1)/2)
    cap = budget // (6 * passes)
    field_cap = min(3*budget, 800000) // (6 * passes)
    # The same virtual axes at all stations remove camera roll. Orient the
    # tiles in world space, then back-project into each original panorama.
    xyz, colors, stations = [], [], []
    tested = 0
    orientations = tuple(faces())

    @lru_cache(maxsize=6)
    def tile(face, index):
        # Keep only the small tiles. A single original panorama can exceed
        # 100 MiB after decoding. Two support triplets often share a station.
        photo = photos[index]
        orientation = orientations[face] @ photo.cam_from_world().rotation.matrix().T
        pixels = sfm.Bitmap.read(root / "input" / photo.name, True).to_array()
        rgb = rays_to_face(pixels, photo.camera, pinhole, orientation)
        return rgb, rgb[..., 0]//4 + rgb[..., 1]//2 + rgb[..., 2]//4

    for face, axes in enumerate(orientations):
        frames = [(eye, axes, focal, principal) for eye in eyes]
        pools = []
        for frame, track in zip(frames, observed):
            ids = sorted(track)
            if len(ids) < 20:
                pools.append(set())
                continue
            uv, depth = project(frame, positions[[rows[q] for q in ids]])
            inside = (depth > 0) & (uv >= 4).all(axis=1) & (uv < side-4).all(axis=1)
            pools.append({ids[i] for i in np.flatnonzero(inside)})
        preferred = min(.22, max(.09, 48/focal[0]))
        choices = support_triplets(frames, pools, points, preferred=(preferred, preferred*1.5))
        groups = list(islice(choices, passes))
        fields = []
        for indices, common in groups:
            color = tile(face, indices[0])[0]
            grays = [tile(face, i)[1] for i in indices]
            rig = [frames[i] for i in indices]
            anchors = positions[[rows[q] for q in sorted(common)]]
            if len(groups) > 1:
                field = angular_field(rig, [tile(face, i)[0] for i in indices], anchors, field_side(budget))
                if field:
                    fields.append((indices, field))
            attempts, accepted, samples = grow(rig, grays, anchors, cap, 10, warp=True)
            tested += attempts
            if not samples:
                continue
            cloud, xy = np.concatenate(accepted), np.concatenate(samples)
            # Reject isolated coincidences. The neighbours provide support
            # only, without interpolating, rounding or shifting any vertex.
            z = (cloud-rig[0][0]) @ axes[2]
            x, y = xy.T
            depth = np.zeros((side, side))
            depth[y, x] = z
            neighbours = sum(np.abs(depth[y+dy, x+dx]-z) < .025*z
                             for dy in (-2, 0, 2) for dx in (-2, 0, 2) if dx or dy)
            valid = neighbours >= 2
            if valid.sum() < 16:
                continue
            xyz.append(cloud[valid])
            colors.append(color[y[valid], x[valid]])
            stations.append((face, indices, False))
        for indices, cloud, rgb in confirmed_fields(fields, field_cap):
            xyz.append(cloud)
            colors.append(rgb)
            stations.append((face, indices, True))
    tile.cache_clear()
    if not xyz:
        return
    # Preserve reliable sparse tracks even on faces with no dense support.
    ids = sorted(reliable)
    base = positions[[rows[q] for q in ids]]
    rgb = np.array([points[q].color for q in ids])
    combined = np.concatenate([base, *xyz])
    distance = np.median(np.linalg.norm(base-eyes[0], axis=1))
    cell = max(1e-9, .45*distance/focal[0])
    _, first = np.unique(np.floor(combined/cell), axis=0, return_index=True)
    additions = np.sort(first[first >= len(base)])
    # Sparse points with a high error-to-disparity ratio must also have
    # spatial support. Preserve isolated but well-conditioned tracks on thin
    # structures. Retain the original cloud if this would reduce its count.
    candidate = np.r_[np.arange(len(base)), additions]
    supported = neighbourhood(combined[candidate], 6*distance/focal[0])
    precise = np.array([points[q].error <= .008*shift[rows[q]] for q in ids])
    retain = np.flatnonzero(precise | supported[:len(base)])
    if len(retain)+len(additions) <= len(points):
        return
    keep = np.r_[retain, additions]
    write_cloud(root / "points.ply", combined[keep], np.concatenate([rgb, *colors])[keep])
    # Only project a new vertex into the three stations that verified it.
    # Never use a second virtual face as a new camera for angular depth.
    observations, directions = {}, set()
    start = len(base)
    confirmed = 0
    for (face, group, field), cloud in zip(stations, xyz):
        stop = start + len(cloud)
        indices = additions[np.searchsorted(additions, start):np.searchsorted(additions, stop)]
        if len(indices):
            directions.add(face)
            if field:
                confirmed += len(indices)
            observed_points = combined[indices]
            for i in group:
                observations.setdefault(photos[i].image_id, []).append(observed_points)
        start = stop
    stats = {"anchors": len(retain), "tested": tested, "added": len(additions), "points": len(keep),
             "directions": len(directions), "confirmed": confirmed, "stations": len(observations)}
    return stats, {ids[i] for i in retain}, observations


def flight_pairs(names, gps):
    """Keep short temporal links, then search nearby frames in different bearings.

    Coordinates only rank candidates. No GPS value constrains the solution,
    supplies height above ground or enters the delivered camera path.
    """
    n = len(names)
    good = [(i, gps[key]) for i, key in enumerate(names) if key in gps]
    if len(good) < max(5, .70 * n):
        return []
    ids = np.asarray([i for i, _ in good])
    coords = np.radians([p[:2] for _, p in good])
    lon = (coords[:, 1] - coords[0, 1] + np.pi) % (2 * np.pi) - np.pi
    xy = 6371000. * np.column_stack([lon * np.cos(np.median(coords[:, 0])),
                                     coords[:, 0] - coords[0, 0]])
    if not np.isfinite(xy).all() or np.max(np.ptp(xy, axis=0)) > 50000:
        return []
    if len(np.unique(np.rint(xy * 10), axis=0)) < len(ids) * .6:
        return []
    delta = xy[None, :, :] - xy[:, None, :]
    dist = np.linalg.norm(delta, axis=2)
    dist[dist < .1] = np.inf
    step = float(np.median(np.min(dist, axis=1)))
    if not np.isfinite(step):
        return []
    pairs = set()

    def link(i, j):
        if 0 <= j < n and i != j:
            pairs.add((min(i, j), max(i, j)))

    for i in range(n):
        # Retain a chain even on repeats. Fill missing GPS with time neighbours.
        reach = 3 if names[i] in gps else 8
        for j in range(i - reach, i + reach + 1):
            link(i, j)
    for k, i in enumerate(ids):
        adjacent = np.argsort(dist[k], kind='stable')
        rays = []
        for other in adjacent:
            d = dist[k, other]
            if d > 6 * step:
                break
            ray = delta[k, other] / d
            if any(ray @ seen > .86 for seen in rays):
                continue
            rays.append(ray)
            link(i, ids[other])
            if len(rays) == 6:
                break
        for other in adjacent[:6]:
            if dist[k, other] <= 4 * step:
                link(i, ids[other])
    return [(names[i], names[j]) for i, j in sorted(pairs)]


def match_flight(db, matching, device=sfm.Device.cpu):
    database = sfm.Database.open(db)
    try:
        images = database.read_all_images()
        names = {image.image_id: image.name for image in images}
        gps = {}
        for prior in database.read_all_pose_priors():
            if prior.coordinate_system != sfm.PosePriorCoordinateSystem.WGS84:
                continue
            lat, lon = prior.position[:2]
            name = names.get(prior.corr_data_id.id)
            if name and abs(lat) < 89.99 and abs(lon) <= 180 and (lat or lon):
                gps[name] = (lat, lon)
    finally:
        database.close()
    pairs = flight_pairs(sorted(names.values()), gps)
    report = {"located": len(gps), "pairs": len(pairs), "fallback": False}
    if not pairs:
        return report
    pair_file = db.parent / "overlap.txt"
    pair_file.write_text("".join(f"{a} {b}\n" for a, b in pairs), encoding="ascii")
    options = sfm.ImportedPairingOptions(match_list_path=pair_file, block_size=48)
    sfm.match_image_pairs(db, matching_options=matching, pairing_options=options, device=device)
    # Look for disconnected strips before spending time on bundle adjustment.
    database = sfm.Database.open(db)
    try:
        links = {i: set() for i in names}
        for ident, geometry in zip(*database.read_two_view_geometries()):
            if len(geometry.inlier_matches) < 20:
                continue
            a, b = sfm.pair_id_to_image_pair(ident)
            links[a].add(b)
            links[b].add(a)
    finally:
        database.close()
    visited = {next(iter(links))}
    queue = list(visited)
    for i in queue:
        queue.extend(links[i] - visited)
        visited.update(links[i])
    report["supported"] = len(visited)
    report["fallback"] = len(visited) < len(names) or any(len(neighbours) < 2 for neighbours in links.values())
    return report


def revisit_pairs(values):
    """Retrieve distant viewpoints, including overlap between high and low passes."""
    n = len(values)
    if n < 16:
        return []
    best = np.full((n, n), -1., np.float32)

    def unit_rows(patches):
        a = patches.reshape(n, -1).astype(np.float32)
        a = a - a.mean(axis=1, keepdims=True)
        return a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 6 * np.sqrt(a.shape[1]))

    for dy, dx in ((0, 0), (3, 0), (6, 0), (0, 3)):
        a = unit_rows(values[:, dy:, dx:])
        b = unit_rows(values[:, :16-dy, :12-dx])
        match = a @ b.T
        best = np.maximum(best, np.maximum(match, match.T))
    result = set()
    for i in range(n):
        taken = []
        for j in np.argsort(-best[i]):
            if len(taken) >= 3 or best[i, j] < .64:
                break
            if abs(i-j) < 12 or any(abs(j-k) < 5 for k in taken):
                continue
            taken.append(int(j))
            result.add((int(min(i, j)), int(max(i, j))))
    # A doorway often produces dozens of nearly identical pairs. Spread
    # the CPU budget across returns to different parts of the route.
    ranked = sorted(result, key=lambda pair: (-float(best[pair]), pair))
    selected = []
    for a, b in ranked:
        if any(abs(a-i) < 3 and abs(b-j) < 3 for i, j in selected):
            continue
        selected.append((a, b))
        if len(selected) >= max(12, n//2):
            break
    return sorted(selected)


def match_revisits(source, db, matching, device=sfm.Device.cpu):
    # Retrieval only proposes pairs. SIFT, geometric verification and the
    # mapper determine whether they can be used in the same coordinate frame.
    files = sorted(source.iterdir())
    tiles = []
    for file in files:
        img = sfm.Bitmap.read(file, True).to_array()
        h, w = img.shape[:2]
        patch = img[np.ix_(((np.arange(96)+.5)*h/96).astype(int),
                           ((np.arange(72)+.5)*w/72).astype(int))][..., :3]
        tiles.append(patch.reshape(16, 6, 12, 6, 3).mean(axis=(1, 3, 4), dtype=np.float32))
        del img
    pairs = revisit_pairs(np.stack(tiles))
    if not pairs:
        return
    links = [(files[i].name, files[j].name) for i, j in pairs]
    database = sfm.Database.open(db)
    try:
        ids = {i.name: i.image_id for i in database.read_all_images()}
        links = [(a, b) for a, b in links if not database.exists_two_view_geometry(ids[a], ids[b])]
    finally:
        database.close()
    if not links:
        return
    file = db.with_suffix(".pairs")
    file.write_text("".join(f"{a} {b}\n" for a, b in links), encoding="ascii")
    options = sfm.ImportedPairingOptions(match_list_path=file, block_size=48)
    sfm.match_image_pairs(db, matching_options=matching, pairing_options=options, device=device)
    database = sfm.Database.open(db)
    try:
        supported = sum(1 for a, b in links if database.exists_two_view_geometry(ids[a], ids[b])
                        and len(database.read_two_view_geometry(ids[a], ids[b]).inlier_matches) >= 20)
    finally:
        database.close()
    return {"candidates": len(links), "supported": supported}


def photo_threads(logical, override=None):
    # Leave room for Studio, the mobile preview and the desktop compositor.
    available = max(1, logical or 1)
    if override and override.isdecimal():
        return max(1, min(available, 32, int(override)))
    return min(12, max(1, available-2))


def guided_pairs(rows):
    """Suggest matches, never substitute IMU headings for calibrated poses."""
    groups = {}
    for i, row in enumerate(rows):
        if row is not None:
            groups.setdefault(row[0], []).append(i)
    pairs, cross = set(), set()
    for indices in groups.values():
        views = np.array([rows[i] for i in indices], dtype=float)
        yaw, pitch = np.deg2rad(views[:, 2:4]).T
        axes = np.stack([np.sin(yaw)*np.cos(pitch), np.cos(yaw)*np.cos(pitch), np.sin(pitch)], axis=1)
        # Use full vectors through the seam and the poles. Roll does not
        # change the optical axis. Reserve margin for drift and translation.
        separation = np.rad2deg(np.arccos(np.clip(axes @ axes.T, -1, 1)))
        field = np.maximum(views[:, 5], views[:, 6])
        for k, i in enumerate(indices):
            counts = {}
            # A repeated heading alone is ambiguous in long corridors. Give
            # neighbouring stations priority within the same angular band.
            cost = separation[k]
            if len(indices) > 32:
                cost = cost + np.minimum(20., 2.5*np.abs(views[:, 1]-views[k, 1]))
            for j in np.argsort(cost, kind="stable"):
                if j == k or separation[k, j] > .85*max(field[k], field[j])+8:
                    continue
                station = views[j, 1]
                same = station == views[k, 1]
                if counts.get(station, 0) >= (2 if same else 3):
                    continue
                pair = tuple(sorted((i, indices[j])))
                pairs.add(pair)
                if not same:
                    cross.add(pair)
                counts[station] = counts.get(station, 0)+1
                if sum(counts.values()) >= 10:
                    break
    return sorted(pairs), cross


def guided_matches(source, db, rows, matching, device):
    names = sorted(f.name for f in source.iterdir())
    if len(names) != len(rows):
        raise ValueError("Invalid guide length")
    stations = {tuple(row[:2]) for row in rows if row}
    pairs, cross = guided_pairs(rows)
    report = dict(views=sum(r is not None for r in rows), stations=len(stations),
                  candidates=len(cross), supported=0, reduced=False)
    # Sparse guides, separate meridians and long walks keep the ordinary
    # sequential/exhaustive search. Add distant overlaps without replacing it.
    fast = (12 <= len(rows) <= 32 and all(rows) and len({r[0] for r in rows}) == 1
            and bool(cross) and len(pairs) < len(rows)*(len(rows)-1)//2)
    if not fast and len(rows) <= 32:
        return report, cross
    if pairs:
        match_list = db.with_suffix(".guided")
        match_list.write_text("".join(f"{names[i]} {names[j]}\n" for i, j in pairs), encoding="ascii")
        options = sfm.ImportedPairingOptions(match_list_path=match_list, block_size=48)
        sfm.match_image_pairs(db, matching_options=matching, pairing_options=options, device=device)
        if fast:
            supported = supported_pairs(db)
            # Include the complete fallback if support is weak or disconnected.
            report["reduced"] = strong_graph(supported, len(rows)) and len(cross & supported) >= len(rows)//2
    return report, cross


def supported_pairs(db):
    database = sfm.Database.open(db)
    try:
        ids = {im.image_id: int(Path(im.name).stem) for im in database.read_all_images()}
        return {tuple(sorted(ids[i] for i in sfm.pair_id_to_image_pair(ident)))
                for ident, g in zip(*database.read_two_view_geometries()) if len(g.inlier_matches) >= 20}
    finally:
        database.close()


def strong_graph(edges, count):
    links = [set() for _ in range(count)]
    for a, b in edges:
        links[a].add(b)
        links[b].add(a)
    visited, queue = {0}, [0]
    for i in queue:
        queue.extend(links[i]-visited)
        visited.update(links[i])
    return len(visited) == count and all(len(row) >= 2 for row in links)


def matching_sizes(limit, handheld):
    # Camera registration uses a separate pyramid. A failed high-resolution
    # match can recover at a coarser scale without reducing the final images.
    size = min(3072 if handheld else 3200, max(1600, limit))
    if handheld and size > 1600:
        return (size, 1600)
    return (size,)


def align(root, size, mode, scan, shared_lens, aerial_gps):
    source = root / "input"
    db = root / f"poses-{size}.db"
    sparse = root / f"sparse-{size}"
    sparse.mkdir()
    count = len(list(source.iterdir()))
    sphere = mode == 'sphere'
    threads = photo_threads(os.cpu_count(), os.getenv("SMARTTWIN_PHOTO_THREADS"))
    gpu = sfm.has_cuda and os.getenv("SMARTTWIN_PHOTO_DEVICE", "auto") != "cpu"
    device = sfm.Device.cuda if gpu else sfm.Device.cpu
    performance = dict(threads=threads, device="CUDA" if gpu else "CPU")
    start = time.perf_counter()
    stage("features")
    extraction = sfm.FeatureExtractionOptions()
    extraction.max_image_size = size
    extraction.num_threads = threads
    extraction.use_gpu = gpu
    reader = sfm.ImageReaderOptions()
    camera_mode = sfm.CameraMode.AUTO
    if shared_lens and scan and not sphere:
        # Browser captures omit EXIF. Fit a single focal length and radial
        # distortion over the entire sweep instead of one pair per image.
        reader.default_focal_length_factor = .8
        camera_mode = sfm.CameraMode.SINGLE
    if sphere:
        reader.camera_model = "EQUIRECTANGULAR"
        extraction.max_image_size = max(2048, extraction.max_image_size)
    sfm.extract_features(db, source, reader_options=reader, extraction_options=extraction,
                         camera_mode=sfm.CameraMode.PER_IMAGE if sphere else camera_mode,
                         device=device)

    extracted = time.perf_counter()
    stage("matching")
    matching = sfm.FeatureMatchingOptions()
    matching.num_threads = threads
    matching.use_gpu = gpu
    guidance = None
    hints = root / "orientations.json"
    if mode == "photo" and scan and hints.is_file():
        rows = json.loads(hints.read_text(encoding="utf8"))
        guidance, cross = guided_matches(source, db, rows, matching, device)
    flight = None
    if mode == "aerial" and aerial_gps and count > 32:
        flight = match_flight(db, matching, device)
    if count <= 32:
        if not guidance or not guidance["reduced"]:
            sfm.match_exhaustive(db, matching_options=matching, device=device)
    elif not flight or not flight["pairs"] or flight["fallback"]:
        # Filenames follow capture order. Include longer baselines for loops.
        pairs = sfm.SequentialPairingOptions(overlap=9, quadratic_overlap=True)
        sfm.match_sequential(db, matching_options=matching, pairing_options=pairs, device=device)

    # Extra comparisons are reserved for long multi-pass captures. On
    # ordinary sequences the sequential quadratic matching is sufficient.
    if mode == "photo" and count > 160:
        stage("revisiting")
        revisit = match_revisits(source, db, matching, device)
        (root / "revisits.json").write_text(json.dumps(revisit), encoding="ascii")

    matched = time.perf_counter()
    stage("mapping")
    options = sfm.IncrementalPipelineOptions()
    options.min_model_size = 4
    options.num_threads = threads
    if count > 160 or flight and flight["pairs"] and not flight["fallback"]:
        # Dense cross-strip tracks can otherwise trigger a full adjustment
        # after only a few cameras. Keep the final global optimisation.
        options.ba_global_frames_ratio = 1.35
        options.ba_global_points_ratio = 1.35
        options.ba_global_function_tolerance = 1e-6
        options.ba_local_function_tolerance = 1e-5
    if sphere:
        options.ba_refine_focal_length = False
        options.ba_refine_extra_params = False
        # A forward walk has useful side/back parallax on a sphere.
        options.mapper.init_max_forward_motion = 1.
        options.mapper.init_min_tri_angle = 3.
        options.mapper.init_min_num_inliers = 40
    elif shared_lens and scan:
        # Allow a short translation between consecutive steps of the sweep.
        options.mapper.init_min_tri_angle = 5.
        options.mapper.init_max_forward_motion = .98
    def register(directory):
        models = sfm.incremental_mapping(db, source, directory, options=options)
        for model in sorted(models.values(), key=lambda m: (m.num_reg_images(), m.num_points3D()), reverse=True):
            if model.num_reg_images() < 4 or model.num_points3D() < 100:
                continue
            if scan and next(islice(stable_tracks(model.points3D), 99, 100), None) is None:
                continue
            return model

    model = register(sparse)
    if guidance:
        if guidance["reduced"] and (model is None or model.num_reg_images() < count):
            # Calibrated cameras outrank inertial guesses. Retry missing views
            # without pruning, reusing descriptors and the validated pairs.
            stage("matching")
            sfm.match_exhaustive(db, matching_options=matching, device=device)
            guidance["reduced"] = False
            stage("mapping")
            retry = root / f"complete-{size}"
            retry.mkdir()
            other = register(retry)
            if other is not None and (model is None or other.num_reg_images() >= model.num_reg_images()):
                model = other
        guidance["supported"] = len(cross & supported_pairs(db))
    performance.update(extraction=round(extracted-start, 3), matching=round(matched-extracted, 3))
    return model, flight, guidance, performance


def main(limit, mode, points_only, scan=False, shared_lens=False, aerial_gps=False):
    root = Path.cwd()
    start = time.perf_counter()
    sizes = matching_sizes(limit, scan and shared_lens and mode == "photo")
    for attempt, size in enumerate(sizes, 1):
        model, flight, guidance, performance = align(root, size, mode, scan, shared_lens, aerial_gps)
        if model is not None:
            break
    else:
        stage("insufficient")
        return 2

    performance["seconds"] = round(time.perf_counter()-start, 3)
    photos = sorted((model.images[i] for i in model.reg_image_ids()), key=lambda i: i.name)
    level(model, photos, mode == 'aerial')
    return export_scene(root, model, photos, limit, mode == "sphere", points_only, scan,
                        flight, mode == "aerial", attempt, size, guidance=guidance, performance=performance)


def angular_depth(image, model, retained=None, dense=()):
    """Compact, relative range for short transitions. Never insert synthetic points."""
    eye = image.projection_center()
    observations = [(p.xy[0], p.xy[1], np.linalg.norm(model.points3D[p.point3D_id].xyz - eye))
                    for p in image.points2D if p.has_point3D() and
                    (retained is None or p.point3D_id in retained)]
    observations = np.asarray(observations).reshape(-1, 3)
    if dense:
        vectors = np.concatenate(dense) - eye
        uv = image.camera.img_from_cam(vectors @ image.cam_from_world().rotation.matrix().T)
        measured = np.column_stack((uv, np.linalg.norm(vectors, axis=1)))
        observations = np.concatenate([observations, measured[np.isfinite(measured).all(axis=1)]])
    if len(observations) < 64:
        return None
    x, y, distance = observations.T
    scale = float(np.median(distance))
    if scale <= 1e-7 or not np.isfinite(scale):
        return None
    # Cells wrap in longitude. Invert latitude for the WebGL data texture.
    cols = (64 * x / image.camera.width).astype(int) % 64
    rows = 31 - np.clip((32 * y / image.camera.height).astype(int), 0, 31)
    cell = rows * 64 + cols
    log_distance = np.log2(np.clip(distance / scale, .125, 8.))
    order = np.lexsort((log_distance, cell))
    keys, begin, counts = np.unique(cell[order], return_index=True, return_counts=True)
    grid = np.full(2048, np.nan)
    grid[keys] = log_distance[order[begin + counts // 2]]
    grid = grid.reshape(32, 64)
    # Propagate the median range across empty angular cells, keeping supported
    # observations fixed. At most six rings, then fall back to the scene median.
    for _ in range(6):
        if np.isfinite(grid).all():
            break
        padded = np.pad(grid, ((1, 1), (0, 0)), mode="edge")
        near = np.stack([np.roll(grid, 1, 1), np.roll(grid, -1, 1), padded[2:], padded[:-2]])
        count = np.sum(np.isfinite(near), axis=0)
        grid = np.where(np.isnan(grid) & (count > 0), np.nansum(near, axis=0) / np.maximum(count, 1), grid)
    encoded = np.rint(128 + 40 * np.nan_to_num(grid)).astype(np.uint8)
    return {"radius": scale, "grid": base64.b64encode(encoded.tobytes()).decode("ascii")}


def track_coverage(photos, total):
    """Use common triangulated tracks, not the apparent density of rendered splats."""
    missing = set(range(1, total + 1))
    previous = None
    links = []
    for photo in photos:
        index = int(Path(photo.name).stem) + 1
        missing.discard(index)
        observed = {p.point3D_id for p in photo.points2D if p.has_point3D()}
        if previous is not None:
            start, prior = previous
            common = len(prior & observed)
            fraction = common / max(1, min(len(prior), len(observed)))
            links.append((start, index, common, fraction))
        previous = index, observed
    return {"missing": sorted(missing), "minShared": min(p[2] for p in links),
            "weak": [[a, b, n] for a, b, n, ratio in links if n < 30 or ratio < .08]}


def evidence(root, photos, sphere):
    """Store the exact reconstruction inputs and calibrated stations once.
    Only numbered station offsets are returned to the authenticated API.
    """
    index = {}
    with zipfile.ZipFile(root / "capture.zip", "x", compression=zipfile.ZIP_STORED) as archive:
        for name in ("plan.json", "cameras.json", "points.ply"):
            archive.write(root / name, name)
        for item in sorted((root / "calibrated").glob("*.bin")):
            archive.write(item, "calibrated/" + item.name)
        inputs = sorted((root / "input").iterdir())
        registered = {p.name for p in photos}
        def store(item, name):
            with item.open("rb") as src, archive.open(name, "w") as dst:
                start = archive.fp.tell()
                shutil.copyfileobj(src, dst, 1024**2)
                return {"offset": start, "size": archive.fp.tell() - start}

        total = 0
        for item in inputs:
            record = store(item, "input/" + item.name)
            if item.name not in registered:
                continue
            if not sphere:
                corrected = root / "dataset/images" / item.name
                total += corrected.stat().st_size
                if total > 2 * 1024**3:
                    raise ValueError("Inspection dataset exceeds two GiB")
                record = store(corrected, "stations/" + item.name)
            if record["size"] > 48 * 1024**2:
                raise ValueError("Calibrated image exceeds the inspection budget")
            index[int(item.stem)] = record
    (root / "stations.json").write_text(json.dumps(index), encoding="utf-8")


def export_scene(root, model, photos, limit, sphere, points_only, scan, flight, aerial, attempt, size, guidance=None, performance=None):
    source = root / "input"
    calibrated = root / "calibrated"
    calibrated.mkdir()
    model.write(calibrated)
    if scan:
        points = model.points3D
        anchors = list(islice(stable_tracks(points), 40000))
        preview_cloud(root, "anchors", np.array([points[k].xyz for k in anchors]),
                      np.array([points[k].color for k in anchors]))
    stage("undistort")
    if not scan:
        model.export_PLY(root / 'points.ply')
    detail, retained, dense = None, None, {}
    if sphere:
        if points_only:
            stage("densifying")
            refined = spherical_cloud(root, model, photos, limit)
            if refined:
                detail, retained, dense = refined
            else:
                detail = {"added": 0, "points": model.num_points3D()}
        else:
            spherical_dataset(root, model, photos, limit)
        rectified = model
    else:
        warp = sfm.UndistortCameraOptions(max_image_size=limit, blank_pixels=0.)
        sfm.undistort_images(root / "dataset", calibrated, source,
                             undistort_options=warp, jpeg_quality=98, num_threads=2)
        rectified = sfm.Reconstruction(root / "dataset" / "sparse")
    poses = []
    for photo in photos:
        image = rectified.images[photo.image_id]
        c = image.camera
        coverage = [1.5, .9] if sphere else [min(c.principal_point_x, c.width - c.principal_point_x) / c.focal_length_x,
                    min(c.principal_point_y, c.height - c.principal_point_y) / c.focal_length_y]
        rotation = image.cam_from_world().rotation.matrix()
        original = photo.camera
        poses.append({"index": int(Path(image.name).stem), "name": image.name,
                      "original": {"model": original.model_name, "width": original.width,
                                   "height": original.height, "params": original.params.tolist()},
                      "projection": "sphere" if sphere else "pinhole",
                      "width": c.width, "height": c.height,
                      "intrinsics": [] if sphere else [c.focal_length_x, c.focal_length_y,
                                                      c.principal_point_x, c.principal_point_y],
                      "eye": image.projection_center().tolist(), "forward": rotation[2].tolist(),
                      "right": rotation[0].tolist(), "up": (-rotation[1]).tolist(),
                      "lens": np.clip(coverage, .05, 3.).tolist()})
        if sphere:
            depth = angular_depth(image, model, retained, dense.get(image.image_id))
            if depth:
                poses[-1]["depth"] = depth
    info = {"coverage": track_coverage(photos, len(list(source.iterdir()))),
            "aligned": len(poses), "points": model.num_points3D(),
            "errorPx": round(model.compute_mean_reprojection_error(), 3), "poses": poses}
    if guidance:
        info["guidance"] = guidance
    if performance:
        info["performance"] = performance
    if detail is not None:
        info["spherical"] = detail
        info["points"] = detail["points"]
    if (root / "revisits.json").is_file():
        info["revisits"] = json.loads((root / "revisits.json").read_text(encoding="ascii"))
    if flight:
        info["flight"] = flight
    if scan:
        if sphere:
            raise ValueError("Scanning requires perspective views")
        stage("densifying")
        info["scan"] = densify(root, rectified, [rectified.images[p.image_id] for p in photos], limit, aerial=aerial)
        info["scan"].update(attempts=attempt, matchingPx=size,
                            calibratedPx=max(max(p["width"], p["height"]) for p in poses))
        info["points"] = info["scan"]["points"]
    (root / "cameras.json").write_text(json.dumps(info, allow_nan=False), encoding="utf-8")
    if (root / "plan.json").is_file():
        stage("archiving")
        evidence(root, photos, sphere)
    return 0


def evaluate(root, detail=False):
    """Select the fit duration on held-out colours, with all poses calibrated."""
    images = {p.stem: p for p in (root / "dataset/images").iterdir()
              if p.is_file() and p.stem.isdigit() and p.suffix in (".jpg", ".png")}
    scores, regions = [], {}
    expected = None
    for step in range(1, 5):
        step *= 1500 if detail else 750
        views, structural, maps = {}, {}, {}
        for render in sorted((root / f"eval_{step}").glob("*.png")):
            key = render.stem
            if key not in images:
                raise ValueError("Unmatched evaluation frame")
            ref = sfm.Bitmap.read(images[key], True).to_array()
            test = sfm.Bitmap.read(render, True).to_array()
            if ref.shape != test.shape or ref.size == 0:
                raise ValueError("Mismatched evaluation frame")
            index = int(key)+1
            views[index], structural[index], maps[index] = appearance(ref, test)
        if len(views) < 2 or (expected is not None and views.keys() != expected):
            raise ValueError("Incomplete comparison")
        expected = views.keys()
        weak = min(views, key=views.get)
        regions[step] = maps[weak]
        scores.append({"step": step, "psnr": round(float(np.mean(list(views.values()))), 2),
                       "ssim": round(float(np.mean(list(structural.values()))), 5),
                       "weakest": weak, "minimum": views[weak]})
    # Treat tiny changes in the mean as ties. Prefer detail and the worst
    # camera in that band, then the earlier stage if both scores match.
    top = max(s["psnr"] for s in scores)
    best = max((s for s in scores if s["psnr"] >= top-.15),
               key=lambda s: (round(s["ssim"], 3), s["minimum"], -s["step"]))
    grid = regions[best["step"]]
    report = {**best, "reserved": len(expected), "samples": scores,
              "residuals": grid, "region": int(np.argmax(grid))}
    (root / "quality.json").write_text(json.dumps(report, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    if sys.argv[1:] in (["--evaluate"], ["--evaluate", "--detail"]):
        evaluate(Path.cwd(), "--detail" in sys.argv)
        sys.exit(0)
    sys.exit(main(int(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else "photo", "points" in sys.argv[3:], "--scan" in sys.argv[3:],
                  "--shared-lens" in sys.argv[3:], "--aerial-gps" in sys.argv[3:]))
