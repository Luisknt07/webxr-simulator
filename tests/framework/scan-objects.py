"""CPU contracts for the optional local instance stage. No weights or private photos."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'apps/api/server'))
from scan_objects import axes, coverage, fuse, ground, silhouette, walls
from object_models import TO_BOXER


class Objects(unittest.TestCase):
    def test_unscaled_rays_ignore_background_and_masked_points(self):
        data = dict(center=np.array([0., 0., -2.]), size=np.array([1., 1., .5]), yaw=0.,
                    rect=np.array([0., 0., 1., 1.]), label='Mesa', score=.5, quality=.9)
        ids = np.arange(18)
        points = np.array([[i % 4 * .13, i // 4 * .1, -1.87] for i in ids])
        points[-5:, 2] = -9.
        uv = np.array([[.25, .4]] * 16 + [[.8, .4]] * 2)
        uv[0, 0] = .8
        eye, forward = np.zeros(3), np.array([0., 0., -1.])
        mask = np.zeros((4, 4), bool)
        mask[:, :2] = True
        for scale in (.05, 1., 80.):
            fit = ground(dict(data, mask=mask), 0, ids, uv, points * scale, eye, forward)
            self.assertEqual(fit['ids'], set(range(1, 13)))
            np.testing.assert_allclose(fit['size'], data['size'] * scale, rtol=.02)
            self.assertIsNone(ground(data, 0, ids, uv, points * scale, eye, -forward))
        self.assertIsNone(ground(dict(data, quality=np.nan), 1, ids, uv, points, eye, forward))

    def test_agreement_requires_distinct_cameras_and_common_evidence(self):
        tracks = {k: [k % 7 * .03, 0., 0.] for k in range(21)}
        obs = dict(label='Mesa', view=1, ids=set(range(7)), size=np.array([2., 1., .8]),
                   center=np.zeros(3), yaw=0., score=.8)
        self.assertFalse(fuse([obs, obs], tracks)[0])
        self.assertFalse(fuse([obs, dict(obs, view=2, ids=set(range(7, 14)))], tracks)[0])
        other = dict(obs, view=2, yaw=np.pi / 2, size=np.array([.8, 1., 2.]))
        kept, _ = fuse([obs, other], tracks)
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0]['size'], [2., 1., .8])
        self.assertEqual(kept[0]['views'], 2)
        self.assertAlmostEqual(coverage(kept[0], dict(kept[0], yaw=180)), 1.)
        self.assertEqual(coverage(kept[0], dict(kept[0], center=[0, 2., 0])), 0.)

    def test_partial_duplicates_and_distinct_nearby_instances(self):
        tracks, observations = {}, []
        for i, x in enumerate([0, .1, 1.02]):
            ids = set(range(i * 10, i * 10 + 10))
            tracks.update({k: [x, k % 10 * .02, 0.] for k in ids})
            for view in range(2):
                observations.append(dict(label='Silla', view=view, score=.85, ids=ids,
                                         center=np.array([x, 0., 0.]), size=np.ones(3), yaw=.15))
        items, _ = fuse(observations, tracks)
        self.assertEqual(len(items), 2)
        self.assertEqual([o['center'][0] for o in items], [0, 1.02])

    def test_silhouette_requires_votes_and_verified_support(self):
        from base64 import b64decode
        # Orthographic toy views. The original box is rotated 90 degrees:
        # negative world X maps to negative local Z.
        projection = np.array([[.5, 0., 0., .5], [0., .5, 0., .5], [0., 0., 0., 1.]])
        mask = np.zeros((80, 80), bool)
        mask[:, :40] = True
        item = dict(projection=projection, silhouette=mask)
        obj = dict(center=[0., 0., 0.], size=[2., 2., 2.], yaw=90.)
        refs = np.array([[0., 0., -.5]] * 8)
        silhouette(obj, [item], refs)
        self.assertNotIn('mask', obj)
        silhouette(obj, [item, item], -refs)
        self.assertNotIn('mask', obj)
        silhouette(obj, [item, item, dict(item, silhouette=~mask)], refs)
        self.assertEqual(obj['mask']['views'], 3)
        bits = np.frombuffer(b64decode(obj['mask']['bits']), dtype=np.uint8)
        cells = np.unpackbits(bits, bitorder='little').reshape(24, 24, 24)
        self.assertTrue(cells[:12].all())
        self.assertFalse(cells[12:].any())

    def test_wall_support_and_gravity(self):
        np.testing.assert_allclose(TO_BOXER @ np.array([0, -1, 0]), [0, 0, -1])
        rng = np.random.default_rng(53)
        points = rng.uniform(-2, 2, (600, 3))
        points[:, 2] = -2.
        tracks = dict(enumerate(points @ axes(.6)))
        result = walls(tracks, {k: 3 for k in tracks}, set(), np.zeros((3, 3)))
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]['kind'], 'plane')
        self.assertEqual(result[0]['views'], 2)
        self.assertFalse(walls(tracks, {k: 1 for k in tracks}, set(), np.zeros((3, 3))))
        self.assertFalse(walls(tracks, {k: 3 for k in tracks}, set(tracks), np.zeros((3, 3))))


def check_sam_contract():
    """Offline interface check only. Small random network, no trained weights."""
    import os
    import torch
    from PIL import Image
    from object_models import ENGINE, Masks
    os.environ['HF_HUB_OFFLINE'] = '1'
    sys.path.insert(0, str(ENGINE / 'sam3-lib'))
    from transformers import Sam3Config, Sam3Model, Sam3ImageProcessor, Sam3Processor, CLIPTokenizer
    torch.set_num_threads(4)
    torch.manual_seed(59)
    config = Sam3Config()
    config.text_config.vocab_size = 8
    backbone = config.vision_config.backbone_config
    backbone.global_attn_indexes = [0]
    for encoder, heads in [(config.text_config, 4), (backbone, 2)]:
        encoder.num_hidden_layers = 1
        encoder.hidden_size = 128
        encoder.num_attention_heads = heads
        encoder.intermediate_size = 256
    adapter = Masks.__new__(Masks)
    tokenizer = CLIPTokenizer(vocab={'<|startoftext|>': 0, '<|endoftext|>': 1}, merges=[])
    adapter.processor = Sam3Processor(image_processor=Sam3ImageProcessor(), tokenizer=tokenizer)
    adapter.model = Sam3Model(config).to('cuda').eval()
    with torch.inference_mode():
        adapter.refine(Image.new('RGB', (400, 380)), [
            dict(prompt='chair', rect=np.array([0., 0., 250., 300.])),
            dict(prompt='desk', rect=np.array([25., 40., 280., 310.]))])
    print('SAM 3 interface OK (random weights only)')


if __name__ == '__main__':
    if sys.argv[1:] == ['--sam3-synthetic']:
        check_sam_contract()
    else:
        unittest.main()
