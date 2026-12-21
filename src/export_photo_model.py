"""Compress the photo model for the browser and score every first photo with the compressed copy.

Runs on Kaggle with internet on. The model takes a 224 x 224 picture as plain 0-255 values, so the
browser only has to shrink the photo. shrink() must match the one in web/photo.js.
"""

import argparse
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image

NAME, SIZE = "vit_small_patch14_dinov2.lvd142m", 224


def shrink_weights(length):
    """Share of each input pixel that falls in each output pixel (area average)."""
    edges = np.arange(SIZE + 1) * length / SIZE
    pixel = np.arange(length)
    overlap = np.minimum(edges[1:, None], pixel + 1) - np.maximum(edges[:-1, None], pixel)
    return np.clip(overlap, 0, None) * SIZE / length


def shrink(pixels):
    height, width, _ = pixels.shape
    rows = np.tensordot(shrink_weights(height), pixels.astype(np.float64), axes=(1, 0))
    both = np.tensordot(shrink_weights(width), rows, axes=(1, 1)).transpose(1, 0, 2)
    # The tiny extra makes exact halves round up in every language.
    return np.floor(both + 0.5 + 1e-6).clip(0, 255).astype(np.uint8)


def read(path):
    with Image.open(path) as image:
        return shrink(np.asarray(image.convert("RGB")))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int)
    args, _ = parser.parse_known_args()
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "onnx", "onnxruntime"], check=True)

    import onnxruntime as ort
    import timm
    import torch
    from joblib import Parallel, delayed
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from onnxruntime.quantization.shape_inference import quant_pre_process

    timm.layers.set_fused_attn(False)
    backbone = timm.create_model(NAME, pretrained=True, num_classes=0, img_size=SIZE).eval()

    class FromPixels(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.backbone = backbone
            for key in ("mean", "std"):
                self.register_buffer(key, torch.tensor(backbone.pretrained_cfg[key]).view(1, 3, 1, 1) * 255)

        def forward(self, pixels):
            return self.backbone((pixels.permute(0, 3, 1, 2) - self.mean) / self.std)

    model = FromPixels().eval()
    torch.onnx.export(model, torch.zeros(2, SIZE, SIZE, 3), "full.onnx", input_names=["pixels"], output_names=["features"],
                      dynamic_axes={"pixels": {0: "n"}, "features": {0: "n"}}, opset_version=17, dynamo=False)
    quant_pre_process("full.onnx", "ready.onnx", skip_symbolic_shape=True)
    quantize_dynamic("ready.onnx", "photo-model.onnx", op_types_to_quantize=["MatMul"], per_channel=True,
                     weight_type=QuantType.QInt8, extra_options={"MatMulConstBOnly": True})
    for f in ("full.onnx", "photo-model.onnx"):
        print(f, f"{Path(f).stat().st_size / 1e6:.1f} MB", flush=True)

    folder = next(p for p in Path("/kaggle/input").rglob("train_images") if p.is_dir())
    csv = next(p for p in folder.parent.rglob("train.csv") if "AdoptionSpeed" in pd.read_csv(p, nrows=0).columns)
    ids = [i for i in pd.read_csv(csv)["PetID"] if (folder / f"{i}-1.jpg").exists()][: args.limit]
    start = time.time()
    pixels = np.stack(Parallel(n_jobs=-1)(delayed(read)(folder / f"{i}-1.jpg") for i in ids))
    print(f"{len(ids):,} photos read in {time.time() - start:.0f} s", flush=True)

    small = ort.InferenceSession("photo-model.onnx", providers=["CPUExecutionProvider"])
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model.to(device)
    found = {"dinov2_small": [], "dinov2_full": []}
    start = time.time()
    with torch.inference_mode():
        for i in range(0, len(ids), 32):
            batch = pixels[i:i + 32].astype(np.float32)
            found["dinov2_small"].append(small.run(None, {"pixels": batch})[0].astype(np.float32))
            found["dinov2_full"].append(model(torch.from_numpy(batch).to(device)).cpu().numpy())
            if i % 3200 == 0:
                print(i, f"{time.time() - start:.0f} s", flush=True)
    arrays = {k: np.concatenate(v) for k, v in found.items()}
    a, b = arrays.values()
    cosine = (a * b).sum(1) / np.linalg.norm(a, axis=1) / np.linalg.norm(b, axis=1)
    print("compressed against full, cosine similarity:", np.percentile(cosine, [1, 50]).round(4))
    np.savez_compressed("photo_features.npz", ids=np.array(ids), **{k: v.astype(np.float16) for k, v in arrays.items()})
    Path("full.onnx").unlink()
    Path("ready.onnx").unlink()


if __name__ == "__main__":
    main()
