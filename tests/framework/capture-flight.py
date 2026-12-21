"""Run with the local Studio photo dependencies installed."""
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import Mock, patch as replace

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'data/photo-engine/lib'))
sys.path.insert(0, str(ROOT / 'apps/api/server'))
import numpy as np
from scan_depth import OFFSETS, aerial_patch, depth_budget, patch

engine = runpy.run_path(str(ROOT / 'apps/api/server/align-photos.py'))
flight_pairs = engine["flight_pairs"]


class FlightTest(unittest.TestCase):
    def test_scan_depth_profiles(self):
        limits = [1280, 1600, 2048, 3072, 4096, 8192]
        self.assertEqual([depth_budget(size) for size in limits],
                         [80000, 140000, 200000, 325000, 450000, 800000])

    def test_native_retry_changes_matching_only(self):
        main = engine["main"]
        model = Mock()
        model.reg_image_ids.return_value = []
        align = Mock(side_effect=[(None, None), (model, None)])
        export = Mock(return_value=0)
        with replace.dict(main.__globals__, align=align, level=Mock(), export_scene=export):
            self.assertEqual(main(8192, "photo", True, scan=True, shared_lens=True), 0)
        self.assertEqual([call.args[1] for call in align.call_args_list], [3072, 1600])
        self.assertEqual(export.call_args.args[3], 8192)
        self.assertEqual(export.call_args.args[-2:], (2, 1600))
        self.assertEqual(engine["matching_sizes"](8192, False), (3200,))
        self.assertEqual(engine["matching_sizes"](1600, True), (1600,))

    def test_failed_alignment_does_not_export_a_scene(self):
        main = engine["main"]
        align = Mock(return_value=(None, None))
        export = Mock()
        with replace.dict(main.__globals__, align=align, stage=Mock(), export_scene=export):
            self.assertEqual(main(3072, "photo", True, scan=True, shared_lens=True), 2)
        self.assertEqual(align.call_count, 2)
        export.assert_not_called()

    def test_cross_strip(self):
        names = [f'{i:04}.jpg' for i in range(40)]
        geo = {name: (1. + (i // 20) * .00004, -2. + min(i, 39-i) * .00003)
               for i, name in enumerate(names)}
        pairs = flight_pairs(names, geo)
        self.assertIn((names[2], names[-3]), pairs)
        self.assertEqual(len(pairs), len(set(pairs)))
        self.assertTrue(all((a, b) in pairs for a, b in zip(names, names[1:])))
        self.assertEqual(flight_pairs(names, {n: (1., 1.) for n in names}), [])
        self.assertEqual(flight_pairs(names, {names[0]: (1., 1.)}), [])

    def test_reversed_heading(self):
        rng = np.random.default_rng(77)
        img = rng.integers(0, 256, size=(60, 80), dtype=np.uint8)
        principal = np.array([39.5, 29.5])
        focal = np.array([85., 85.])
        uv = np.array([[23.25, 30.65], [34.4, 23.45]])
        values = np.full((2, 1), 2.)
        local = np.column_stack([(principal-uv) / focal, np.ones(2)])[:, None, :] * values[..., None]
        delta = np.column_stack([-OFFSETS / focal, np.zeros(len(OFFSETS))])
        predicted = aerial_patch(img[::-1, ::-1], local, values, delta, focal, principal)
        expected = patch(img, uv)
        np.testing.assert_allclose(predicted[:, 0], expected, atol=.0001)
        # Off-image and behind-camera projections cannot acquire consensus.
        self.assertFalse(aerial_patch(img, -local, values, delta, focal, principal).any())
        self.assertFalse(aerial_patch(img, local+100., values, delta, focal, principal).any())


if __name__ == '__main__':
    unittest.main()
