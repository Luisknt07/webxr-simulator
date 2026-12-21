"""Photo quality on corresponding views. Can also compare two folders of renders."""
import numpy as np


def appearance(ref, test):
    """RGB PSNR, block SSIM on luminance and a 6 by 4 map of local disagreement."""
    delta = (test.astype(np.float32) - ref) / 255.
    squared = np.mean(delta*delta, axis=2)
    psnr = round(float(-10*np.log10(max(np.mean(squared), 1e-8))), 2)
    h, w = (s//8*8 for s in ref.shape[:2])

    def blocks(image):
        y = image[:h, :w, :3].astype(np.float32) @ np.array([.299, .587, .114], np.float32)/255
        return y.reshape(h//8, 8, w//8, 8).transpose(0, 2, 1, 3).reshape(-1, 64)
    a, b = blocks(ref), blocks(test)
    ma, mb = a.mean(1), b.mean(1)
    a -= ma[:, None]
    b -= mb[:, None]
    ssim = ((2*ma*mb+.0001)/(ma*ma+mb*mb+.0001)
            * (2*(a*b).mean(1)+.0009)/((a*a).mean(1)+(b*b).mean(1)+.0009))
    cells = [round(float(np.sqrt(tile.mean())), 4)
             for row in np.array_split(squared, 4) for tile in np.array_split(row, 6, axis=1)]
    return psnr, round(float(ssim.mean()), 5), cells


def compare(reference, baseline, candidate, every=1):
    """Both methods must render every requested camera at the same resolution."""
    from PIL import Image
    if every < 1:
        raise ValueError("El intervalo debe ser positivo")

    def index(folder):
        paths = [p for p in sorted(folder.iterdir()) if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg")]
        items = {p.stem: p for p in paths}
        if len(paths) != len(items):
            raise ValueError("Hay nombres de cámara duplicados")
        return items

    ref, before, after = map(index, (reference, baseline, candidate))
    names = list(ref)[::every]
    if len(names) < 2 or set(names) != set(before) or set(names) != set(after):
        raise ValueError("Se necesitan las mismas cámaras reservadas en ambas carpetas, al menos dos")
    scores = []
    for name in names:
        with Image.open(ref[name]) as original, Image.open(before[name]) as a, Image.open(after[name]) as b:
            w, h = a.size
            if a.size != b.size or w > original.width or h > original.height or min(w, h) < 8:
                raise ValueError(f"Resoluciones incompatibles en {name}")
            if abs(w * original.height - h * original.width) > max(original.size):
                raise ValueError(f"Recorte o proporción diferente en {name}")
            # Only the reference can be downscaled. Never resize either contestant.
            rgb = np.asarray(original.convert("RGB").resize((w, h), Image.Resampling.LANCZOS))
            if "A" in a.getbands() or "A" in b.getbands():
                for im in (a, b):
                    if "A" in im.getbands() and im.getchannel("A").getextrema()[0] < 255:
                        raise ValueError("Compón ambas imágenes sobre el mismo fondo antes de comparar")
            scores.append([appearance(rgb, np.asarray(im.convert("RGB")))[:2] for im in (a, b)])
    values = np.array(scores)
    delta = values[:, 1] - values[:, 0]
    return {"views": len(names), "metrics": ["PSNR_dB", "SSIM_blocks_8x8"],
            "baseline": values[:, 0].mean(0).round(5).tolist(), "candidate": values[:, 1].mean(0).round(5).tolist(),
            "improved": (delta > 0).sum(0).tolist(), "worstDelta": delta.min(0).round(5).tolist(),
            "pairs": dict(zip(names, scores))}


if __name__ == "__main__":
    import argparse
    import json
    from pathlib import Path
    parser = argparse.ArgumentParser(description="Comparación local por cámara de dos reconstrucciones")
    for field in ("reference", "baseline", "candidate"):
        parser.add_argument(field, type=Path)
    parser.add_argument("--every", type=int, default=1)
    print(json.dumps(compare(**vars(parser.parse_args())), allow_nan=False, indent=2))
