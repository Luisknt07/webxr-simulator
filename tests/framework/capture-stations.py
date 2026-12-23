"""Synthetic multi-station scan. Use only the local photo runtime."""
import json
import runpy
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'data/photo-engine/lib'))
import numpy as np
import pycolmap as sfm


def fixture(folder):
    """A textured interior, three depth planes, four optical centres and six headings."""
    folder.mkdir(parents=True, exist_ok=False)
    (folder / 'input').mkdir()
    rng = np.random.default_rng(314)
    patterns = []
    for _ in range(3):
        grid = rng.integers(15, 245, (256, 512, 3), dtype=np.uint8)
        patterns.append(grid)
    y, x = np.mgrid[:384, :512]
    x, y = (x - 255.5) / 425., (y - 191.5) / 425.
    rows = []
    for station, eye in enumerate([-.66, -.22, .22, .66], 1):
        for yaw in [-50, -30, -10, 10, 30, 50]:
            a = np.deg2rad(yaw)
            dx, dz = np.sin(a)+x*np.cos(a), np.cos(a)-x*np.sin(a)
            for i, z in enumerate([5., 3.7, 2.6]):
                u, v = eye+z*dx/dz, station*.04+z*y/dz
                scale = 48/z
                colour = patterns[i][np.floor(v*scale).astype(int) % 256, np.floor(u*scale).astype(int) % 512]
                if i == 0:
                    pixels = colour
                else:
                    keep = (np.abs(v-.3*i)<.78) & (np.abs((u+i*.94) % 2.8-1.4)<.43)
                    pixels[keep] = colour[keep]
            path = folder / 'input' / f'{len(rows):04}.png'
            sfm.Bitmap.from_array(pixels).write(str(path))
            rows.append([1, station, yaw, 0, 0, 62.1, 48.6])
    (folder / 'orientations.json').write_text(json.dumps(rows), encoding='utf8')


engine = runpy.run_path(str(ROOT / 'apps/api/server/align-photos.py'))


class StationTests(unittest.TestCase):
    def test_cpu_reserves_cores_with_a_bounded_override(self):
        threads = engine['photo_threads']
        self.assertEqual([threads(n) for n in [None, 1, 4, 8, 32]], [1, 1, 2, 6, 12])
        self.assertEqual(threads(32, '4'), 4)
        self.assertEqual(threads(4, '50'), 4)
        self.assertEqual(threads(8, '-1'), 6)

    def test_no_cross_zone_and_no_fake_baselines(self):
        rows = [[1, 1, 179, 0, 0, 60, 45], [1, 2, -179, 0, 0, 60, 45],
                [2, 3, 180, 0, 0, 60, 45], [1, 1, 170, 0, 0, 60, 45],
                [1, 2, 0, 0, 0, 60, 45], None]
        pairs, cross = engine['guided_pairs'](rows)
        self.assertEqual(cross, {(0, 1), (1, 3)})
        self.assertEqual(set(pairs)-cross, {(0, 3)})
        self.assertEqual(engine['guided_pairs']([None]*50), ([], set()))
        self.assertFalse(engine['guided_pairs']([rows[0]]*15)[1])

    def test_near_poles_and_long_walks(self):
        rows = [[1, i+1, -179 if i % 2 else 0, 88, 0, 40, 58] for i in range(640)]
        pairs, cross = engine['guided_pairs'](rows)
        self.assertTrue((0, 1) in cross)
        self.assertLessEqual(len(pairs), 10*len(rows))
        self.assertEqual(len(set(pairs)), len(pairs))

    def test_disconnected_or_weak_graph_keeps_exhaustive_search(self):
        linked = engine['strong_graph']
        two = {(0, 1), (1, 2), (0, 2), (3, 4), (4, 5), (3, 5)}
        self.assertFalse(linked(two, 6))
        self.assertFalse(linked(two | {(1, 3), (0, 6)}, 7))
        self.assertTrue(linked(two | {(1, 3)}, 6))


if __name__ == '__main__':
    if sys.argv[1:2] == ['--fixture']:
        fixture(Path(sys.argv[2]))
    else:
        unittest.main()
