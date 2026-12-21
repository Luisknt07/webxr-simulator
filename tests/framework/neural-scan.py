"""Synthetic, offline regression tests for the optional Studio depth environment."""
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "apps/api/server"))
import neural_scan as scan
from scan_metrics import compare


class DepthTests(unittest.TestCase):
    def test_reference_split_and_local_correction(self):
        y, x = np.mgrid[:76, :100]
        depth = (1 + x / 70 + y / 60).astype(np.float32)
        xy = np.column_stack([x[4::6, 4::6].ravel(), y[4::6, 4::6].ravel()])
        ids = np.arange(len(xy))
        z = 3 * depth[xy[:, 1], xy[:, 0]]**1.25
        adjusted, limits, error = scan.anchored(depth, (ids, xy, z))
        self.assertLess(np.median(error[:, 1]), np.median(error[:, 0]) * .25)
        z[ids % 5 == 0] *= 2
        same, bounds, other = scan.anchored(depth, (ids, xy, z))
        np.testing.assert_array_equal(same, adjusted)
        self.assertEqual(bounds, limits)
        self.assertGreater(np.median(other[:, 1]), .45)
        self.assertIsNone(scan.anchored(depth, (ids[:15], xy[:15], z[:15])))

    def test_a_supported_plane_but_not_duplicate_occluded_or_mismatched_views(self):
        depth = np.full((36, 44), 3, np.float32)
        f = dict(depth=depth, k=np.array([[44., 0, 22], [0, 44., 18], [0, 0, 1]], np.float32),
                 r=np.eye(3, dtype=np.float32), eye=np.zeros(3, np.float32), mask=depth > 0,
                 rgb=np.full((*depth.shape, 3), 160, np.uint8))
        other = dict(f, eye=np.array([.18, 0., 0.], np.float32))
        for neighbor in (f, None, dict(other, depth=depth/2), dict(other, rgb=0*f["rgb"])):
            self.assertIsNone(scan.samples(f, [neighbor], 1, 0))
        chunk = scan.samples(f, [other], 1, 0)
        self.assertGreater(len(chunk), 1000)
        np.testing.assert_allclose(chunk[:, 2], 3)
        np.testing.assert_allclose(np.linalg.norm(chunk[:, 6:10], axis=1), 1)
        fused = scan.fuse([chunk, chunk])
        self.assertEqual(len(chunk), len(fused))
        with tempfile.TemporaryDirectory() as tmp:
            ply = Path(tmp) / "tour.ply"
            scan.write_splats(ply, fused, 1)
            header, data = ply.read_bytes().split(b"end_header\n")
            self.assertIn(b"property float opacity", header)
            rows = np.frombuffer(data, "<f4").reshape(-1, 14)
            self.assertEqual(len(chunk), len(rows))
            self.assertTrue(np.isfinite(rows).all())
            self.assertTrue((rows[:, 9] < rows[:, 7]).all())

    def test_comparison_requires_identical_cameras_and_pixel_grid(self):
        with tempfile.TemporaryDirectory() as tmp:
            a, b, c = [Path(tmp) / k for k in "abc"]
            for folder in (a, b, c):
                folder.mkdir()
                for name in ("01.png", "02.png"):
                    Image.new("RGB", (32, 20), "gray" if folder != b else "black").save(folder / name)
            report = compare(a, b, c)
            self.assertEqual(report["improved"], [2, 2])
            Image.new("RGB", (32, 21)).save(c / "02.png")
            with self.assertRaises(ValueError):
                compare(a, b, c)
            (c / "02.png").unlink()
            with self.assertRaises(ValueError):
                compare(a, b, c)


if __name__ == "__main__":
    unittest.main()
