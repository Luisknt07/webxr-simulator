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
from scan_depth import OFFSETS, aerial_patch, depth_budget, patch, refine, support_views, sweep_depth

engine = runpy.run_path(str(ROOT / 'apps/api/server/align-photos.py'))
flight_pairs = engine["flight_pairs"]


class FlightTest(unittest.TestCase):
    def test_retrieval_handles_vertical_passes_and_blank_walls(self):
        tiles = np.random.default_rng(19).uniform(0., 255., (48, 16, 12)).astype(np.float32)
        tiles[32, :13] = tiles[2, 3:]
        pairs = engine['revisit_pairs'](tiles)
        self.assertIn((2, 32), pairs)
        self.assertTrue(all(j-i >= 12 for i, j in pairs))
        self.assertLessEqual(len(pairs), 24)
        self.assertEqual(engine['revisit_pairs'](np.zeros_like(tiles)), [])

    def test_return_pass_can_support_a_handheld_scan(self):
        tracks = [set(range(i, i+80)) for i in range(40)]
        tracks[-1] = tracks[0]
        views = support_views(0, tracks, tracks[0])
        self.assertIn(39, views)
        self.assertIn(1, views)
        self.assertNotIn(0, views)
        self.assertEqual(len(views), len(set(views)))

    def test_whole_frame_sweep_recovers_known_depth_without_filling_blank_regions(self):
        # Baseline 0.16 at f=100 and z=2 corresponds to 8 pixels either way.
        rng = np.random.default_rng(80)
        texture = rng.integers(30, 220, (72, 140)).astype(np.float32)
        texture[:, 52:88] = 155
        views = [texture[:, x:x+112] for x in (14, 22, 6)]
        cameras = [(np.array([x, 0., 0.]), np.eye(3), np.array([100., 100.]),
                    np.array([55.5, 35.5])) for x in (0., .16, -.16)]
        anchors = np.tile([0., 0., 2.], (32, 1))
        cloud, _, x = sweep_depth(cameras, views, anchors)
        self.assertGreater(len(cloud), 2500)
        self.assertFalse(((x > 42) & (x < 69)).any())
        self.assertLess(np.median(abs(cloud[:, 2]-2.)), .04)
        # A duplicate exposure cannot supply a baseline.
        self.assertIsNone(sweep_depth([cameras[0]]*3, views, anchors))
        for third in (0, 1):
            self.assertIsNone(sweep_depth(cameras[:2]+[cameras[third]], views[:2]+[views[third]], anchors))
        blank = np.zeros_like(views[0])
        self.assertEqual(len(sweep_depth(cameras, [views[0], views[1], blank], anchors)[0]), 0)

    def test_subpixel_depth_checks_the_full_patch_in_all_three_views(self):
        # An analytic textured plane at 5 m with a fractional-pixel disparity.
        # At the right edge the peak used to clip a support patch and move
        # estimates by several centimetres even in a noiseless capture.
        rng = np.random.default_rng(80)
        h, w, f, z = 180, 390, 550., 5.
        y, x = np.mgrid[:h, :w]
        samples = np.column_stack([rng.integers(108, 291, 2048), rng.integers(8, 171, 2048)])
        initial = rng.uniform(.98*z, 1.02*z, len(samples))
        for phase in (.11, .34, .68, .9):
            frames, images = [], []
            for u in (0., -100-phase, 86-phase):
                frames.append((np.array([u*z/f, 0., 0.]), np.eye(3),
                               np.array([f, f]), np.array([w/2, h/2])))
                a = x+u
                texture = 126+42*np.sin(.4*a+.2*y)+41*np.cos(.8*a-.7*y)+39*np.sin(1.2*a+1.5*y)
                images.append(texture.astype(np.float32))
            points, uv = refine(frames, images, samples, initial, True)
            self.assertGreater(len(points), .92*len(samples))
            self.assertEqual(len(uv), len(points))
            self.assertLess(np.max(np.abs(points[:, 2]-z)), .001)
            # A second exposure from the same position supplies no third ray.
            for warp in (True, False):
                empty, coords = refine(frames[:2]+frames[1:2], images[:2]+images[1:2], samples, initial, warp)
                self.assertEqual(empty.shape, (0, 3))
                self.assertEqual(coords.shape, (0, 2))

    def test_scan_depth_profiles(self):
        limits = [1280, 1600, 2048, 3072, 4096, 8192]
        self.assertEqual([depth_budget(size) for size in limits],
                         [80000, 140000, 200000, 325000, 450000, 800000])

    def test_native_retry_changes_matching_only(self):
        main = engine["main"]
        model = Mock()
        model.reg_image_ids.return_value = []
        align = Mock(side_effect=[(None, None, None, {}), (model, None, {'views': 6}, {'threads': 8})])
        export = Mock(return_value=0)
        with replace.dict(main.__globals__, align=align, level=Mock(), export_scene=export):
            self.assertEqual(main(8192, "photo", True, scan=True, shared_lens=True), 0)
        self.assertEqual([call.args[1] for call in align.call_args_list], [3072, 1600])
        self.assertEqual(export.call_args.args[3], 8192)
        self.assertEqual(export.call_args.args[-2:], (2, 1600))
        self.assertEqual(export.call_args.kwargs['guidance']['views'], 6)
        self.assertEqual(export.call_args.kwargs['performance']['threads'], 8)
        self.assertEqual(engine["matching_sizes"](8192, False), (3200,))
        self.assertEqual(engine["matching_sizes"](1600, True), (1600,))

    def test_failed_alignment_does_not_export_a_scene(self):
        main = engine["main"]
        align = Mock(return_value=(None, None, None, {}))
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
