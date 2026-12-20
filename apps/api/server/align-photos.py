"""Local camera calibration for Studio. The job directory only contains numbered images."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "data/photo-engine/lib"))
import numpy as np
import pycolmap as sfm


def stage(name):
    print("STUDIO " + name, flush=True)


def unit(vector):
    length = np.linalg.norm(vector)
    if length < 1e-7:
        raise ValueError("Degenerate orientation")
    return vector / length


def level(model, photos):
    # COLMAP cameras look along +Z with +Y down. Keep a right-handed frame.
    axes = np.array([i.cam_from_world().rotation.matrix() for i in photos])
    up = unit(np.median(-axes[:, 1], axis=0))
    forward = axes[np.argmin(np.abs(axes[:, 2] @ up)), 2]
    right = unit(np.cross(forward, up))
    basis = np.stack([right, up, np.cross(right, up)])
    origin = np.median([i.projection_center() for i in photos], axis=0)
    model.transform(sfm.Sim3d(1., sfm.Rotation3d(basis), -basis @ origin))


def main(limit):
    root = Path.cwd()
    source = root / "input"
    db = root / "poses.db"
    sparse = root / "sparse"
    sparse.mkdir()
    count = len(list(source.iterdir()))
    threads = 4
    stage("features")
    extraction = sfm.FeatureExtractionOptions()
    extraction.max_image_size = min(3200, max(1600, limit))
    extraction.num_threads = threads
    sfm.extract_features(db, source, extraction_options=extraction, device=sfm.Device.cpu)

    stage("matching")
    matching = sfm.FeatureMatchingOptions()
    matching.num_threads = threads
    if count <= 32:
        sfm.match_exhaustive(db, matching_options=matching, device=sfm.Device.cpu)
    else:
        # Filenames follow capture order. Include longer baselines for loops.
        pairs = sfm.SequentialPairingOptions(overlap=9, quadratic_overlap=True)
        sfm.match_sequential(db, matching_options=matching, pairing_options=pairs, device=sfm.Device.cpu)

    stage("mapping")
    options = sfm.IncrementalPipelineOptions()
    options.min_model_size = 4
    options.num_threads = threads
    models = sfm.incremental_mapping(db, source, sparse, options=options)
    model = max(models.values(), key=lambda m: (m.num_reg_images(), m.num_points3D()), default=None)
    if model is None or model.num_reg_images() < 4 or model.num_points3D() < 100:
        stage("insufficient")
        return 2

    photos = sorted((model.images[i] for i in model.reg_image_ids()), key=lambda i: i.name)
    level(model, photos)
    calibrated = root / "calibrated"
    calibrated.mkdir()
    model.write(calibrated)
    stage("undistort")
    warp = sfm.UndistortCameraOptions(max_image_size=limit, blank_pixels=0.)
    sfm.undistort_images(root / "dataset", calibrated, source,
                         undistort_options=warp, jpeg_quality=98, num_threads=2)
    # Preserve the calibrated angular coverage after lens correction.
    rectified = sfm.Reconstruction(root / "dataset" / "sparse")
    poses = []
    for photo in photos:
        image = rectified.images[photo.image_id]
        c = image.camera
        coverage = [min(c.principal_point_x, c.width - c.principal_point_x) / c.focal_length_x,
                    min(c.principal_point_y, c.height - c.principal_point_y) / c.focal_length_y]
        rotation = image.cam_from_world().rotation.matrix()
        poses.append({"index": int(Path(image.name).stem), "name": image.name,
                      "eye": image.projection_center().tolist(), "forward": rotation[2].tolist(),
                      "right": rotation[0].tolist(), "up": (-rotation[1]).tolist(),
                      "lens": np.clip(coverage, .05, 3.).tolist()})
    info = {"aligned": len(poses), "points": model.num_points3D(),
            "errorPx": round(model.compute_mean_reprojection_error(), 3), "poses": poses}
    (root / "cameras.json").write_text(json.dumps(info, allow_nan=False), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(int(sys.argv[1])))
