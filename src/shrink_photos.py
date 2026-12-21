"""Write every first photo, shrunk to 224 x 224, to outputs/photos.bin for score_photos.mjs."""

import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pandas as pd

from export_photo_model import read
from train_baseline import find_train_csv


def main():
    csv = find_train_csv("data")
    folder = csv.parent.parent / "train_images"
    ids = [i for i in pd.read_csv(csv)["PetID"] if (folder / f"{i}-1.jpg").exists()]
    with ProcessPoolExecutor(8) as pool, open("outputs/photos.bin", "wb") as out:
        for pixels in pool.map(read, [folder / f"{i}-1.jpg" for i in ids], chunksize=64):
            out.write(pixels.tobytes())
    Path("outputs/photo_ids.json").write_text(json.dumps(ids))
    print(f"{len(ids):,} photos")


if __name__ == "__main__":
    main()
