"""Local OWLv2 proposals, optional SAM 3 masks and gravity-aligned Boxer volumes."""
from hashlib import file_digest
import os
from pathlib import Path
import sys

import numpy as np
from PIL import Image

ENGINE = Path(__file__).resolve().parents[3] / 'data/photo-engine'
WEIGHTS = {
    'boxernet_hw960in2x6d768-c88128f8.ckpt': 'd5a30b348a8f5b0e5990ff3aa0e8f473ce77d860da22586322e7f47abc83ca6f',
    'dinov3_vits16plus_pretrain_lvd1689m-4057cbaa.pth': '4057cbaaad8c16657adb09d6815f28d4164eeba30532fde23f0d17313124caea',
    'owlv2-base-patch16-ensemble.pt': '14aa78ffe7b13e5b3ebf55845bc9a07e339a095cfd88f4c4e8f726b38ce1ebbf',
}
SAM_SHA = '6d06f0a5f84e435071fe6603e61d0b4cc7b40e0d39d487cfd4d67d8cc11cc14a'
LABELS = {
    'door': 'Puerta', 'window': 'Ventana', 'cabinet': 'Armario', 'shelf': 'Estante',
    'bed': 'Cama', 'sofa': 'Sofá', 'chair': 'Silla', 'table': 'Mesa', 'desk': 'Escritorio',
    'television': 'Televisor', 'computer monitor': 'Monitor', 'potted plant': 'Planta',
    'bottle': 'Botella', 'vase': 'Jarrón', 'stuffed animal': 'Peluche', 'lamp': 'Lámpara',
    'refrigerator': 'Refrigerador', 'sink': 'Lavabo', 'backpack': 'Mochila',
    'suitcase': 'Maleta', 'laptop': 'Portátil', 'painting': 'Cuadro', 'cardboard box': 'Caja',
}
# Studio is Y up, looking along -Z. Boxer is Z up with gravity along -Z.
TO_BOXER = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], np.float32)


def verify(path, expected):
    with path.open('rb') as stream:
        if file_digest(stream, 'sha256').hexdigest() != expected:
            raise ValueError(f'Unexpected weights in {path.name}')


def overlap(a, b):
    lo = np.maximum(a[:2], b[:2])
    hi = np.minimum(a[2:], b[2:])
    area = np.prod(np.maximum(hi - lo, 0))
    return area / max(1., np.prod(a[2:] - a[:2]) + np.prod(b[2:] - b[:2]) - area)


class Masks:
    """Compute one image embedding, then condition instance masks on each proposal."""
    def __init__(self):
        folder = ENGINE / 'sam3'
        verify(folder / 'model.safetensors', SAM_SHA)
        sys.path.insert(0, str(ENGINE / 'sam3-lib'))
        from transformers import Sam3Model, Sam3Processor
        self.processor = Sam3Processor.from_pretrained(folder, local_files_only=True)
        self.model = Sam3Model.from_pretrained(folder, local_files_only=True, use_safetensors=True).eval().to('cuda')

    def refine(self, image, proposals):
        h, w = image.height, image.width
        values = self.processor(images=image, return_tensors='pt').pixel_values.to('cuda')
        vision = self.model.get_vision_features(pixel_values=values)
        for item in proposals:
            box = item['rect']
            prompt = self.processor(text=item['prompt'], input_boxes=[[box.tolist()]],
                                    original_sizes=[[h, w]], return_tensors='pt').to('cuda')
            prompt.pop('original_sizes', None)
            out = self.model(vision_embeds=vision, **prompt)
            result = self.processor.post_process_instance_segmentation(
                out, threshold=.5, mask_threshold=.5, target_sizes=[[h, w]])[0]
            candidates = [(overlap(box, b), i) for i, b in enumerate(result['boxes'].cpu().numpy())]
            score, index = max(candidates, default=(0., -1))
            if score >= .5:
                item['mask'] = result['masks'][index].bool().cpu().numpy()


class Detector:
    def __init__(self, sam=False):
        os.environ.update(HF_HUB_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1')
        sys.path.extend(str(ENGINE / name) for name in ('boxer-lib', 'boxer-source'))
        import torch
        torch.set_num_threads(min(4, torch.get_num_threads()))
        if not torch.cuda.is_available():
            raise RuntimeError('CUDA unavailable')
        folder = ENGINE / 'boxer-weights'
        for name, digest in WEIGHTS.items():
            verify(folder / name, digest)
        from boxernet import dinov3_wrapper
        from boxernet.boxernet import BoxerNet
        from owl import owl_wrapper
        from utils.demo_utils import DEFAULT_BOXERNET_CKPT
        dinov3_wrapper.CKPT_PATH = str(folder)
        owl_wrapper._CKPT_PATH = str(folder / Path(owl_wrapper._CKPT_PATH).name)
        self.boxer = BoxerNet.load_from_checkpoint(str(folder / DEFAULT_BOXERNET_CKPT))
        self.owl = owl_wrapper.OwlWrapper('cuda', list(LABELS), min_confidence=.13, warmup=False)
        # The upstream CUDA wrapper invokes torch.compile. Use the original
        # module on the workstation (no Triton requirement on Windows).
        if sys.platform == 'win32':
            self.owl.vision_detector = getattr(self.owl.vision_detector, '_orig_mod', self.owl.vision_detector)
        self.masks = None
        self.sam_failed = False
        if sam:
            try:
                self.masks = Masks()
            except Exception as exc:
                self.sam_failed = True
                print('SAM 3 unavailable:', type(exc).__name__, file=sys.stderr)
        self.instances_net = None
        if not self.masks:
            import scan_vision
            if (ENGINE / scan_vision.WEIGHTS).is_file():
                try:
                    self.instances_net = scan_vision.detector(ENGINE)
                except Exception as exc:
                    print('Instance masks unavailable:', type(exc).__name__, file=sys.stderr)

    def instances(self, image, items):
        """Use the station's existing instance masks when SAM 3 is absent."""
        import torch
        import scan_vision
        rgb = image.copy()
        rgb.thumbnail((1333, 1333), Image.Resampling.LANCZOS)
        pixels = torch.from_numpy(np.array(rgb)).permute(2, 0, 1).float().to('cuda') / 255
        pred = self.instances_net([pixels])[0]
        side = self.boxer.hw
        masks = torch.nn.functional.interpolate(pred['masks'], size=(side, side), mode='bilinear',
                                                 align_corners=False)[:, 0].cpu().numpy()
        boxes = pred['boxes'].cpu().numpy() * ([side / rgb.width, side / rgb.height] * 2)
        labels = pred['labels'].tolist()
        known = {label: prompt for prompt, label in LABELS.items()}
        people = np.zeros((side, side), bool)
        kept = []
        for mask, rect, label, score in zip(masks, boxes, labels, pred['scores'].tolist()):
            if label == 1:
                people |= mask > .35
            name = scan_vision.LABELS.get(label)
            if name not in known or score < .83 or (mask > .7).sum() < .001 * side**2:
                continue
            if any(overlap(o['rect'], rect) > .65 for o in kept):
                continue
            kept.append(dict(prompt=known[name], label=name, score=score, rect=rect, mask=mask > .7))
        # Keep architectural categories and high-confidence non-overlapping
        # proposals. Do not let a weak rectangle replace an instance mask.
        for o in items:
            if o['label'] in scan_vision.LABELS.values() and o['score'] < .30:
                continue
            if any(overlap(o['rect'], k['rect']) > .50 for k in kept):
                continue
            kept.append(o)
        for o in kept:
            if 'mask' in o:
                o['mask'] &= ~people
            elif people.any():
                o['exclude'] = people
        return kept[:16]

    def predict(self, image, intrinsics, rotation, check=False):
        import torch
        from utils.tw.camera import get_pinhole_camera
        from utils.tw.pose import PoseTW
        side = self.boxer.hw
        scale = np.array([side / image.width, side / image.height] * 2)
        k = np.array(intrinsics, np.float32) * scale
        k[2:] -= .5  # COLMAP pixel centres start at (.5, .5).
        cam = get_pinhole_camera(k.astype(np.float32), side, side)
        pose = PoseTW.from_Rt(torch.tensor(TO_BOXER @ rotation.T, dtype=torch.float32), torch.zeros(3))
        rgb = image.resize((side, side), Image.Resampling.LANCZOS)
        pixels = torch.from_numpy(np.array(rgb)).permute(2, 0, 1).float()
        boxes, scores, labels, _ = self.owl(pixels[None])
        items = []
        for j in scores.argsort(descending=True).tolist():
            rect = boxes[j, [0, 2, 1, 3]].numpy().clip(0, side)
            if min(rect[2:] - rect[:2]) < side * .04 or any(overlap(rect, x['rect']) > .7 for x in items):
                continue
            prompt = list(LABELS)[int(labels[j])]
            items.append(dict(prompt=prompt, label=LABELS[prompt], score=float(scores[j]), rect=rect))
            if len(items) >= 16:
                break
        if self.instances_net is not None and not check:
            items = self.instances(image, items)
        if check:
            items = [dict(prompt='chair', label='Silla', score=1., rect=np.array([200., 200., 700., 700.]))]
        if not items:
            return []
        if self.masks:
            try:
                self.masks.refine(rgb, items)
                for item in items:
                    if 'mask' in item:
                        item['sam'] = True
            except Exception as exc:
                self.masks = None
                self.sam_failed = True
                if check:
                    raise
                print('SAM 3 unavailable:', type(exc).__name__, file=sys.stderr)
        # The scan has no metric scale. Request monocular priors, never feed
        # arbitrary COLMAP units as metres. Fit priors to observations later.
        data = dict(img0=pixels / 255., cam0=cam, T_world_rig0=pose, sdp_w=torch.zeros(0, 3),
                    bb2d=torch.from_numpy(np.stack([o['rect'][[0, 2, 1, 3]] for o in items])))
        output = self.boxer(data)['obbs_pr_w'].cpu()[0]
        centers = output.bb3_center_world.numpy() @ TO_BOXER
        sizes = output.bb3_diagonal.numpy()[:, [0, 2, 1]]
        axes = output.T_world_object.R.numpy()[:, :, 0] @ TO_BOXER
        for i, item in enumerate(items):
            item.update(center=centers[i], size=sizes[i], yaw=np.arctan2(-axes[i, 2], axes[i, 0]),
                        quality=float(output.prob[i].item()))
            item['rect'] = item['rect'] / side
        return items
