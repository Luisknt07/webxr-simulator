"""Pack the local CC0 concrete maps into one mipmap-ready WebP per tier (Pillow)."""
import json
from hashlib import sha256
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FOLDER = ROOT / "modules/logistica-industrial/assets/materials/pbr"


def read_map(channel, edge):
    filename = FOLDER / f"concrete-{channel}-{edge}.jpg"
    with Image.open(filename) as image:
        if image.size != (edge, edge):
            raise ValueError(f"Unexpected dimensions in {filename.name}")
        return image.convert("RGB")


def main():
    receipt = FOLDER / "manifest.json"
    original = receipt.read_bytes()
    manifest = json.loads(original)
    concrete = next(asset for asset in manifest["assets"] if asset["key"] == "concrete")
    for edge in (512, 1024):
        normal = read_map("normal", edge)
        packed = Image.merge("RGBA", (
            normal.getchannel("R"), normal.getchannel("G"),
            read_map("roughness", edge).getchannel("R"),
            read_map("neutral", edge).getchannel("R"),
        ))
        output = FOLDER / f"concrete-detail-{edge}.webp"
        packed.save(output, quality=87, method=6)
        content = output.read_bytes()
        concrete["variants"][str(edge)]["detail"] = {
            "path": output.relative_to(ROOT).as_posix(),
            "bytes": len(content),
            "sha256": sha256(content).hexdigest(),
        }
    newline = "\r\n" if b"\r\n" in original else "\n"
    receipt.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline=newline)


if __name__ == "__main__":
    main()
