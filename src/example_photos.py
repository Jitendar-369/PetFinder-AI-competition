"""Makes web/pets: a photo for each made-up pet in web/animals.json, from free photos of other animals.

All of them are CC0 or in the public domain, so anyone may use them. The page of each one was read on 2026-12-30.
Writes web/pets/ID.jpg, web/pets/sources.txt, and the photo and look of each pet in web/animals.json.

python src/example_photos.py    # downloads about 4 MB the first time
"""

import base64
import json
import time
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

import numpy as np
from PIL import Image, ImageOps

from export_photo_model import read
from make_twins import describe

RAW, SITE = Path("outputs/example-photos"), Path("web")
SIZE = 640, 480
MOST_BYTES = 60000  # as for the photos that rescuers send, so the list loads on slow phones
WIDTH = 1280  # of the copies to download
PAUSE = 3  # seconds between two downloads
COMMONS = "https://commons.wikimedia.org/wiki/"
PXHERE = "https://pxhere.com/en/photo/1603650", "https://c.pxhere.com/images/f2/6c/329f3765a98ea8927e390081454a-1603650.jpg!d"

# After each pet: the file on Wikimedia Commons, who made it, its licence, and the part to keep, as left, top, right and
# bottom in shares of the whole photo.
PHOTOS = {
    "kopi": ("Avu su.jpg", "Komavo", "CC0", (0.225, 0, 0.975, 1)),
    "mocha": ("Dog, Sitting, Nafplio.jpg", "Trajan 117 CE", "CC0", (0.03, 0, 0.919, 1)),
    "biskut": ("Cute street puppy.jpg", "Monikaa Baskar", "CC0", (0, 0.15, 1, 0.711)),
    "oren": ("Red tabby staring at the camera.jpg", "Roc0ast3r", "CC0", (0, 0.06, 1, 0.723)),
    "awan": ("Litter of kittens.jpg", "Jan-Mallander", "CC0", (0.255, 0.005, 0.825, 0.774)),
    "hitam": ("065-Barcelona-Cat-1 (2016 photo; cropped 2020).jpg", "MartinThoma", "CC0", (0, 0.03, 1, 0.78)),
    "bella": ("Afra 008.jpg", "Herwig Kavallar", "public domain", (0.17, 0.12, 0.97, 0.92)),
    "tompok": ("Kitten in makeup box.jpg", "RobotBlanket", "CC0", (0.17, 0.07, 0.85, 0.75)),
    "jaguh": (PXHERE, "Pijarn Jangsawang", "CC0", (0.04, 0, 0.929, 1)),
    "putih": ("White cat (27248630195).jpg", "jasminerebecca42", "CC0", (0.02, 0, 0.909, 1)),
}


def addresses(source):
    """The page of a photo, and where a copy of it is."""
    if source is PXHERE:
        return source
    name = quote(source.replace(" ", "_"))
    return f"{COMMONS}File:{name}", f"{COMMONS}Special:FilePath/{name}?width={WIDTH}"


def download(address, target):
    if target.exists():
        return
    with urlopen(Request(address, headers={"User-Agent": "example-photos/1.0"}), timeout=60) as answer:
        target.write_bytes(answer.read())
    time.sleep(PAUSE)


def small_copy(source, part, target):
    """The chosen part, without hidden data such as the place it was taken."""
    with Image.open(source) as image:
        image = ImageOps.exif_transpose(image).convert("RGB")
        box = [round(share * side) for share, side in zip(part, image.size * 2)]
        copy = image.crop(box).resize(SIZE, Image.LANCZOS)
    copy.info.clear()  # Pillow would save the comment of the original again
    for quality in range(80, 40, -5):
        copy.save(target, quality=quality, optimize=True)
        if target.stat().st_size <= MOST_BYTES:
            return


def pack(numbers):
    """As packLook in web/twin-core.js."""
    return base64.b64encode(np.clip(np.round(numbers * 10), -127, 127).astype(np.int8).tobytes()).decode()


def main():
    folder = SITE / "pets"
    for path in (RAW, folder):
        path.mkdir(parents=True, exist_ok=True)
    sources = ["The photos of the ten made-up pets show other animals. All are CC0 or in the public domain.", ""]
    for pet, (source, author, licence, part) in PHOTOS.items():
        page, address = addresses(source)
        download(address, RAW / f"{pet}.jpg")
        small_copy(RAW / f"{pet}.jpg", part, folder / f"{pet}.jpg")
        sources.append(f"{pet}.jpg: {author}, {licence}, {page}")
    (folder / "sources.txt").write_text("\n".join(sources) + "\n", encoding="utf-8", newline="\n")

    looks = describe("example_photo", {pet: read(folder / f"{pet}.jpg") for pet in PHOTOS})
    listed = json.loads((SITE / "animals.json").read_text(encoding="utf-8"))
    for animal in listed["animals"]:
        animal |= {"photo": f"pets/{animal['id']}.jpg", "look": pack(looks[animal["id"]])}
    lines = ",\n".join(f"    {json.dumps(animal, ensure_ascii=False)}" for animal in listed["animals"])
    note = json.dumps(listed["note"], ensure_ascii=False)
    (SITE / "animals.json").write_text(f'{{\n  "note": {note},\n  "animals": [\n{lines}\n  ]\n}}\n', encoding="utf-8", newline="\n")
    print({pet: (folder / f"{pet}.jpg").stat().st_size for pet in PHOTOS})


if __name__ == "__main__":
    main()
