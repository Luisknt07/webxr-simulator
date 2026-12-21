"""Local instance masks. Only repeated observations sharing 3D tracks produce pins."""
from collections import Counter
from hashlib import file_digest
from pathlib import Path
import time

import numpy as np
from PIL import Image
from scipy.ndimage import maximum_filter, minimum_filter

WEIGHTS = 'maskrcnn_resnet50_fpn_v2_coco-73cbd019.pth'
SHA = '73cbd0190fcbe3ba339921fbce2c3a0b6bb9126c9a133c85e43a2a8e060a109e'
# COCO identifiers. People are excluded from visual depth proposals, never tagged.
LABELS = {
    2: "Bicicleta", 3: "Auto", 4: "Motocicleta", 5: "Avión", 6: "Autobús", 7: "Tren",
    8: "Camión", 9: "Barco", 10: "Semáforo", 11: "Hidrante", 13: "Señal de alto", 15: "Banco",
    27: "Mochila", 28: "Paraguas", 31: "Bolso", 33: "Maleta", 37: "Pelota", 41: "Patineta",
    44: "Botella", 46: "Copa", 47: "Taza", 48: "Tenedor", 49: "Cuchillo", 50: "Cuchara",
    51: "Cuenco", 62: "Silla", 63: "Sofá", 64: "Planta", 65: "Cama", 67: "Mesa",
    70: "Inodoro", 72: "Televisor", 73: "Portátil", 74: "Ratón", 75: "Control remoto",
    76: "Teclado", 77: "Teléfono", 78: "Microondas", 79: "Horno", 80: "Tostadora",
    81: "Lavabo", 82: "Refrigerador", 84: "Libro", 85: "Reloj", 86: "Jarrón",
    87: "Tijeras", 88: "Peluche", 89: "Secador", 90: "Cepillo de dientes"
}


def detector(engine):
    import torch
    from torchvision.models.detection import maskrcnn_resnet50_fpn_v2
    path = engine / WEIGHTS
    with path.open('rb') as f:
        if file_digest(f, "sha256").hexdigest() != SHA:
            raise ValueError("Unexpected detector weights")
        f.seek(0)
        state = torch.load(f, map_location="cpu", weights_only=True)
    net = maskrcnn_resnet50_fpn_v2(weights=None, weights_backbone=None,
                                    box_score_thresh=.68, box_detections_per_img=24)
    net.load_state_dict(state, strict=True)
    return net.to("cuda").eval()


def associate(observations, tracks, frames=0):
    # One track per object per frame. Reject label-only merges and repeated
    # nearby chairs with no common evidence in registered space.
    groups = []
    for shot, label, confidence, ids in observations:
        if label not in LABELS or confidence < .77 or len(ids) < 4:
            continue
        best, score = None, 0.
        for group in groups:
            if label != group["label"] or shot in group["photos"]:
                continue
            shared = len(group["ids"].keys() & ids)
            ratio = shared / min(len(group["ids"]), len(ids))
            if shared >= 4 and ratio >= .12 and ratio > score:
                best, score = group, ratio
        if best is None:
            best = dict(label=label, photos={}, confidence=[], ids=Counter())
            groups.append(best)
        best["photos"][shot] = ids
        best["confidence"].append(confidence)
        best["ids"].update(ids)
    # A second pass can bridge a track split at a turn. Never merge instances
    # seen simultaneously or clusters with only the category in common.
    groups.sort(key=lambda g: -len(g["photos"]))
    for i, a in enumerate(groups):
        if not a["photos"]:
            continue
        for b in groups[i+1:]:
            if not b["photos"] or a["label"] != b["label"] or a["photos"].keys() & b["photos"].keys():
                continue
            common = len(a["ids"].keys() & b["ids"].keys())
            minimum = min(len(a["ids"]), len(b["ids"]))
            if common >= 4 and (common >= .08 * minimum or common >= 24):
                a["photos"].update(b["photos"])
                a["confidence"].extend(b["confidence"])
                a["ids"].update(b["ids"])
                b["photos"].clear()

    result = []
    for g in groups:
        ids = sorted(i for i, n in g["ids"].items() if n >= 2)
        # On long routes demand more than a brief flicker at the edge of a frame.
        if len(ids) < 4 or len(g["photos"]) < min(4, max(2, (frames + 5)//6)):
            continue
        if np.median(g["confidence"]) < .85:
            continue
        positions = np.array([tracks[i] for i in ids])
        d = np.linalg.norm(positions - np.median(positions, axis=0), axis=1)
        # Snap to an actual triangulated point rather than the air inside a chair.
        votes = np.array([g["ids"][i] for i in ids])
        cost = d / max(1e-9, np.percentile(d, 75)) - .8 * votes / votes.max()
        index = np.argmin(cost)
        pin_views = sorted(s for s, hits in g["photos"].items() if ids[index] in hits)
        result.append(dict(label=LABELS[g["label"]], position=positions[index].tolist(), support=len(ids),
                           views=sorted(g["photos"]), pinViews=pin_views,
                           confidence=round(float(np.median(g["confidence"])), 3)))
    return sorted(result, key=lambda g: (-len(g["views"]), -g["support"]))[:32]


def recognize(engine, folder, images, tracks, size):
    import torch
    started = time.perf_counter()
    net = detector(engine)
    semantic, records, sightings = {}, [], {}
    print("STUDIO recognizing", flush=True)
    with torch.inference_mode():
        for im in images:
            with Image.open(folder / im.name) as src:
                src.thumbnail((1333, 1333), Image.Resampling.LANCZOS)
                pixels = np.array(src.convert('RGB'))
            x = torch.from_numpy(pixels).to("cuda").permute(2, 0, 1).float() / 255
            pred = net([x])[0]
            labels, scores = pred['labels'].tolist(), pred['scores'].tolist()
            if not labels:
                semantic[im.name] = np.zeros(size, np.uint8)
                continue
            masks = torch.nn.functional.interpolate(pred['masks'], size=size, mode='bilinear',
                                                      align_corners=False)[:, 0].cpu().numpy()
            h, w = size
            classes = np.zeros(size, np.uint8)
            people = np.zeros(size, bool)
            for mask, label in zip(masks, labels):
                if label == 1:
                    people |= mask > .4
            classes[maximum_filter(people, size=5)] = 1
            feats = [(int(p.point3D_id), p.xy) for p in im.points2D
                     if p.has_point3D() and p.point3D_id in tracks]
            if feats:
                xy = np.array([f[1] for f in feats]) * [w/im.camera.width, h/im.camera.height]
                u, v = np.clip(xy.astype(int), 0, [w-1, h-1]).T
            for mask, label, score in zip(masks, labels, scores):
                if label not in LABELS or score < .77:
                    continue
                inside = (mask > .72) & (classes == 0)
                classes[inside] = label
                if score >= .9 and inside.sum() >= .0015 * h * w:
                    sightings.setdefault(label, set()).add(im.name)
                if feats:
                    ids = {feats[i][0] for i in np.flatnonzero(inside[v, u])}
                    if len(ids) >= 4:
                        records.append((int(Path(im.name).stem)+1, label, score, ids))
            semantic[im.name] = classes
            del pred, x
    objects = associate(records, tracks, len(images))
    pinned = {o["label"] for o in objects}
    # Repeated 2D sightings on blank screens or smooth surfaces are useful
    # evidence, but they cannot supply a reliable 3D position.
    flat = [LABELS[label] for label, photos in sightings.items()
            if len(photos) >= 3 and LABELS[label] not in pinned]
    return semantic, dict(model="Mask R-CNN v2", frames=len(images), detections=len(records),
                          seconds=round(time.perf_counter()-started, 2), objects=objects, flat=sorted(flat))


def boundary_mask(classes, depth):
    # Skip mixed-depth pixels on silhouettes, but retain edges on flat posters.
    span = maximum_filter(depth, size=3) - minimum_filter(depth, size=3)
    edge = maximum_filter(classes, size=3) != minimum_filter(classes, size=3)
    return (classes != 1) & ~(edge & (span > .025*depth))
