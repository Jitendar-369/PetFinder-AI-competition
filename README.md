# Tails Win

Tails Win helps rescuers raise money for the dogs and cats likely to wait longest for a home. It is an entry for the [PetFinder.my - AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good) hackathon, and is not a PetFinder.my service.

**Payments are simulated. Nobody can be charged.**

| Page | Who it's for | What it does |
|---|---|---|
| `index.html` | Everyone | The home page: three ways to give, and a way in for rescuers and staff |
| `check.html` | Rescuers | Estimates the risk of waiting over 100 days, from the details and the first photo, and lists what to improve in the listing |
| `browse.html` | Donors | Lists made-up animals, longest expected wait first, and can choose one at random, weighted by risk |
| `feed.html` | Donors | Shows how many cats and dogs of a made-up shelter a gift feeds for a day, with a demo checkout, a card, and a link that carries on the count |
| `twin.html` | Donors | Finds the example animals that look most like a photo of the visitor's own pet |
| `sponsor.html` | Donors | Shows what a gift covers after fees, with a demo checkout, a shareable link and a card |
| `review.html` | Shelter or platform staff | Flags photos and stories used on more than one sponsor page |

Everything runs in the visitor's browser. There is no server, database or tracking. A sponsor link carries the animal's details itself, so anyone with the link can read them.

## Run the site

```
python -m http.server 5173 --bind 127.0.0.1 --directory web
```

Then open http://localhost:5173. Any static host can serve the `web` folder.

## Rebuild the model

You need Python 3.12 or later, Node 22 or later, and the competition data unzipped into `data/`. The data is past listings from PetFinder.my, shared for the competition. It is not included here, and its licence does not allow sharing it.

```
pip install -r requirements.txt
python src/train_baseline.py      # scores against simple baselines
python src/analyze.py             # calibration and feature importance
python src/backtest_funding.py     # do donations reach animals that really wait?
python src/export_site_data.py    # web/site-data.json
python src/export_model.py        # web/model.json
python src/validate_abuse.py      # photo and story matching study
python src/build_notebook.py      # notebooks/tails-win.ipynb
```

The photo model is a compressed copy of DINOv2 (ViT-S/14), made by `src/export_photo_model.py` on Kaggle. To retrain what sits on top of it:

```
python src/shrink_photos.py            # photos at 224 x 224, about 2 GB in outputs/
node src/score_photos.mjs 9            # describe each photo with the browser's own engine (20 minutes)
python src/photo_score.py              # test on unseen rescuers
python src/photo_score.py --export     # web/photo-trees.json
```

The twin page compares a photo with 100 past listings: 50 cats and 50 dogs. Their photos belong to PetFinder.my and may not be offered for download, so `web/twins` is not in this repository. Without it, the page says that the animals couldn't load. To test the matching and make the folder:

```
python src/validate_twins.py --prepare    # one more photo of each animal, 1.3 GB in outputs/
node src/score_photos.mjs 5 twin_photo    # describe them (20 minutes)
python src/validate_twins.py              # test on unseen rescuers
python src/make_twins.py                  # web/twins
```

`twins.enc` is that folder, locked with a key. Only the publishing step in `.github/workflows/pages.yml` can open it. To lock a new folder, or to publish your own copy, run this in Git Bash or any Unix shell, and save the key as the repository secret `TWINS_KEY`:

```
openssl rand -hex 32 | tr -d '\r\n' > outputs/twins-key.txt    # skip this to keep the same key
tar -czf - -C web twins | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -pass file:outputs/twins-key.txt -out twins.enc
```

When no animal is close enough, the page says "No close twin yet". The line is `CLOSE` in `src/validate_twins.py`. To set it, Claude compared the photos of 197 pairs of pets with the scores hidden. Below the line, 1 of 39 pairs looked alike.

`src/photo_embeddings.py` and `src/compare_photo_models.py` hold the first comparison of four image models.

## Retrain on new listings

1. Replace the competition files in `data/` with new ones that keep the same names and columns: `train/train.csv`, the breed, colour and state label files, and `train_images/`. `AdoptionSpeed` must be 4 for animals not adopted after 100 days.
2. Choose new example animals for the twin page, at the top of `src/make_twins.py`, and check that `CLOSE` still suits them.
3. Run the commands above in order, then the tests below.
4. Update the test results quoted at the bottom of `index.html`, `check.html`, `browse.html`, `feed.html` and `twin.html`.
5. Put the `web` folder on any static host. For GitHub Pages, lock `web/twins` again first.

DINOv2 itself never needs retraining. Only the photo score, the two LightGBM models and the twin matching are fitted again. The trained files are:

- `web/model.json`: the model for details only
- `web/photo-trees.json`: the photo score, and the model that uses it
- `web/twins/matching.json`: the twin matching, inside `twins.enc`
- `web/photo-model.onnx`: the compressed DINOv2

Everything needed to run or retrain them is open source.

## Tests

```
node --test tests/pages.test.mjs     # links between the pages, and what the home page promises
node --test tests/sponsor.test.mjs   # fees, care days, sponsor links
node --test tests/browse.test.mjs    # donor list order, filters and the random choice
node --test tests/feed.test.mjs      # what a gift feeds, the shelter's order and its links
node --test tests/twin.test.mjs      # twin matching, and the example animals if web/twins is there
node tests/parity.mjs                # browser model against Python (after export_model.py)
node tests/photo-parity.mjs          # photo scoring against Python (needs decoded photos in outputs/photo_pixels)
node --test tests/abuse.test.mjs     # browser matching against Python (after validate_abuse.py)
```

## Known limits

- The model describes patterns in old listings. It can't show that a change gets an animal adopted sooner.
- Nobody verifies rescuers. A live version would need identity checks and payment against receipts.
- Reuse checks miss mirrored and heavily cropped photos, and any fake with its own photo and story.
- People opening a shared sponsor link don't see the photo, because photos are never uploaded.
- The twin page has only 50 cats and 50 dogs. About 1 pet in 25 has no close match, and the page says so.
- `feed.html` counts only the gifts made in one browser and in the link that was opened. One count for everyone needs a server.
- There is no donation data, so how many people would give is an assumption.

Price sources and dates are in `web/prices.json`. The method and results are in `notebooks/tails-win.ipynb`.

This project was built with help from Claude, an AI assistant.

## Licence

Code: MIT, see `LICENSE`. The photo model and the software that runs it have their own licences, in `web/vendor/LICENSES.txt`. The competition data, including the photos on the twin page, keeps its own terms.
