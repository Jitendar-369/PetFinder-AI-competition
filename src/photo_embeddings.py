"""Turn each listing's first photo into numbers with small pretrained image models.

Runs on Kaggle with a GPU. Try it here on a few photos with: --limit 32 --untrained
"""

import argparse
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd
import timm
import torch
from PIL import Image, ImageFilter, ImageStat

# Licences allow open reuse. The input is squashed to 224 x 224 so nothing is cropped away
# and a browser can do the same with one canvas call.
BACKBONES = {
    "mobilenet": "mobilenetv3_small_100.lamb_in1k",
    "effnet": "tf_efficientnet_lite0.in1k",
    "dinov2": "vit_small_patch14_dinov2.lvd142m",
    "clip": "vit_base_patch32_clip_224.openai",
}
SIZE = 224
STATS = ["width", "height", "aspect", "brightness", "contrast", "saturation", "red_minus_blue", "sharpness"]


class Photos(torch.utils.data.Dataset):
    def __init__(self, paths):
        self.paths = paths

    def __len__(self):
        return len(self.paths)

    def __getitem__(self, i):
        with Image.open(self.paths[i]) as raw:
            image = raw.convert("RGB")
        width, height = image.size
        small = image.resize((SIZE, SIZE), Image.BICUBIC)
        gray, rgb = small.convert("L"), ImageStat.Stat(small).mean
        edges = np.asarray(gray, float) - np.asarray(gray.filter(ImageFilter.GaussianBlur(1)), float)
        stats = [width, height, width / height, ImageStat.Stat(gray).mean[0], ImageStat.Stat(gray).stddev[0],
                 ImageStat.Stat(small.convert("HSV")).mean[1], rgb[0] - rgb[2], edges.std()]
        return np.asarray(small).copy(), np.array(stats, dtype=np.float32)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", default="/kaggle/input" if Path("/kaggle/input").exists() else "data")
    parser.add_argument("--out", default="." if Path("/kaggle/input").exists() else "outputs")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--untrained", action="store_true", help="random weights, to test the code without a download")
    args, _ = parser.parse_known_args()

    start = time.time()
    folder = next(p for p in Path(args.data).rglob("train_images") if p.is_dir())
    csv = next(p for p in folder.parent.rglob("train.csv") if "AdoptionSpeed" in pd.read_csv(p, nrows=0).columns)
    ids = [i for i in pd.read_csv(csv)["PetID"] if (folder / f"{i}-1.jpg").exists()][: args.limit]
    print(f"{len(ids):,} listings with a photo", flush=True)

    device = "cuda" if torch.cuda.is_available() else "cpu"
    models = {}
    for key, name in BACKBONES.items():
        model = timm.create_model(name, pretrained=not args.untrained, num_classes=0,
                                  **({"img_size": SIZE} if key == "dinov2" else {})).eval().to(device)
        config = model.pretrained_cfg
        mean, std = (torch.tensor(config[k], device=device).view(1, 3, 1, 1) for k in ("mean", "std"))
        millions = sum(p.numel() for p in model.parameters()) / 1e6
        models[key] = (model, mean, std)
        print(f"{key}: {name}, {millions:.1f}M weights, licence {config.get('license')}", flush=True)

    loader = torch.utils.data.DataLoader(Photos([folder / f"{i}-1.jpg" for i in ids]), batch_size=128,
                                         num_workers=4 if device == "cuda" else 0)
    found = {key: [] for key in models}
    stats = []
    with torch.inference_mode():
        for pixels, batch_stats in loader:
            pixels = pixels.to(device).permute(0, 3, 1, 2).float() / 255
            stats.append(batch_stats.numpy())
            for key, (model, mean, std) in models.items():
                found[key].append(model((pixels - mean) / std).float().cpu().numpy().astype(np.float16))
    arrays = {key: np.concatenate(parts) for key, parts in found.items()}
    arrays["stats"] = np.concatenate(stats)
    assert all(len(a) == len(ids) and np.isfinite(a).all() for a in arrays.values())
    out = Path(args.out)
    out.mkdir(exist_ok=True)
    np.savez_compressed(out / "photo_embeddings.npz", ids=np.array(ids), **arrays)
    print(json.dumps({k: a.shape for k, a in arrays.items()}), f"{time.time() - start:.0f} s on {device}")


if __name__ == "__main__":
    main()
