"""Offline comparison and coverage tests, no network or weights required."""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'apps/api/server'))
import neural_scan as scan
from pi3x_depth import paired, camera_poses


class Comparison(unittest.TestCase):
    def case(self, value=.02):
        rows = np.array([(cam, track, value) for cam in range(4) for track in range(24)])
        return dict(cells=np.ones((4, 192), dtype=bool), checks=rows)

    def test_camera_to_world(self):
        world = np.array([[0., 0., -1., 3.], [0., 1., 0., 1.], [1., 0., 0., -.4], [0., 0., 0., 1.]])
        result = camera_poses(np.stack((np.eye(4), world)))
        np.testing.assert_allclose(result[1, :3, 3], [.4, -1., 3.])
        np.testing.assert_allclose(result[1] @ world, np.eye(4))

    def test_pair_by_id_not_row_number_or_model_summary(self):
        left, right = self.case(), self.case(.01)
        right["checks"] = right["checks"][::-1]
        right["checks"][:15, 1] += 100
        right["checks"][:15, 2] = 5
        result = paired(left, right)
        self.assertEqual(result["observations"], 81)
        self.assertEqual(result["median"], [2., 1.])
        self.assertEqual(result["p90"], [2., 1.])
        self.assertEqual(result["reason"], "improved")

    def test_missing_and_worse_cases(self):
        a, b = self.case(), self.case(.01)
        self.assertEqual(paired(a, a)["reason"], "baseline")
        self.assertEqual(paired(a, self.case(.0198))["reason"], "baseline")
        b["checks"][:20, 2] = .08
        self.assertEqual(paired(a, b)["reason"], "baseline")
        b = self.case(.01)
        b["cells"][:, :30] = False
        self.assertEqual(paired(a, b)["reason"], "coverage")
        b["cells"][:] = True
        b["cells"][0] = False
        self.assertEqual(paired(a, b)["lostViews"], 1)
        b["checks"][:, 1] += 1000
        self.assertEqual(paired(a, b)["reason"], "few")

    def test_sparse_hints_protect_reserved_points_and_handle_occlusion(self):
        from pi3x_depth import sparse_depth
        ids = np.array([5, 1, 2, 3, 4, 8, 10])
        xy = np.array([[2, 1], [1, 1], [1, 1], [-2, 1], [4, 1], [1, 2], [1, 1]])
        z = np.array([7., 3., 4., 2., 1., np.nan, .5])
        expected = np.zeros((3, 4))
        expected[1, 1] = 3
        np.testing.assert_array_equal(sparse_depth((ids, xy, z), expected.shape), expected)
        z[ids % 5 == 0] *= .01
        np.testing.assert_array_equal(sparse_depth((ids, xy, z), expected.shape), expected)
        self.assertFalse(sparse_depth(None, (10, 12)).any())

    def test_paired_previews_have_matching_scale_and_frontmost_colour(self):
        import json
        import tempfile
        from PIL import Image
        from pi3x_depth import preview
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            cameras = [dict(index=i, width=448, height=280, intrinsics=[240, 240, 224, 140],
                            eye=[0, 0, 0], forward=[0, 0, 1], up=[0, -1, 0], right=[1, 0, 0])
                       for i in range(4)]
            (root / 'cameras.json').write_text(json.dumps({"poses": cameras}))
            x, y = np.mgrid[-20:20, -20:20].reshape(2, -1)
            data = np.zeros((len(x), 13), np.float32)
            data[:, 0] = x / 240
            data[:, 1] = y / 240
            data[:, 2] = data[:, 6] = 1
            data[:, 10:] = .25
            for label, index in [('tour', 3), ('pi3x', 4)]:
                data[:, 3:6] = 0
                data[:, index] = 255
                distant = data.copy()
                distant[:, :3] *= 3
                distant[:, 3:6] = 0
                scan.write_splats(root / (label + '.ply'), np.vstack([data, distant]), 1)
            ids = preview(root, root, [1, 2, 3, 4])
            self.assertEqual(len(set(ids)), 3)
            with Image.open(root / 'depth-pair.jpg') as image:
                self.assertEqual(image.size, (896, 840))
                self.assertGreater(image.getpixel((224, 140))[0], 225)
                self.assertGreater(image.getpixel((672, 140))[1], 225)
            for camera in cameras:
                camera.update(width=252, height=448, intrinsics=[240, 240, 126, 224])
            (root / 'cameras.json').write_text(json.dumps({"poses": cameras}))
            preview(root, root, [1, 2, 3, 4])
            with Image.open(root / 'depth-pair.jpg') as image:
                self.assertEqual(image.size, (504, 1344))

    def test_tiles_require_another_optical_center(self):
        z = np.full((60, 80), 2., np.float32)
        frame = dict(rgb=np.full((60, 80, 3), 120, np.uint8), depth=z, r=np.eye(3, dtype=np.float32),
                     k=np.array([[80., 0., 40.], [0., 80., 30.], [0., 0., 1.]], np.float32),
                     eye=np.zeros(3, np.float32), mask=z > 0)
        cells = np.zeros(192, dtype=bool)
        self.assertIsNone(scan.samples(frame, [frame], 1, 0, cells))
        self.assertFalse(cells.any())
        scan.samples(frame, [dict(frame, eye=np.array([.15, 0., 0.]))], 1, 0, cells)
        self.assertGreater(cells.sum(), 150)
        self.assertLess(cells.sum(), 192)


if __name__ == '__main__':
    unittest.main()
