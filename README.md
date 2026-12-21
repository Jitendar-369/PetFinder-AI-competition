# Paw Forward

Paw Forward helps rescuers raise money for the dogs and cats likely to wait longest for a home. It is an entry for the [PetFinder.my - AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good) hackathon, and is not a PetFinder.my service.

**Payments are simulated. Nobody can be charged.**

| Page | Who it's for | What it does |
|---|---|---|
| `index.html` | Rescuers | Estimates the risk of waiting over 100 days and lists what to improve in the listing |
| `browse.html` | Donors | Lists made-up animals, longest expected wait first, and can choose one at random, weighted by risk |
| `sponsor.html` | Donors | Shows what a gift covers after fees, with a demo checkout, a shareable link and a card |
| `review.html` | Shelter or platform staff | Flags photos and stories used on more than one sponsor page |

Everything runs in the visitor's browser. There is no server, database or tracking. A sponsor link carries the animal's details itself, so anyone with the link can read them.

## Run the site

```
python -m http.server 5173 --bind 127.0.0.1 --directory web
```

Then open http://localhost:5173. Any static host can serve the `web` folder.

## Rebuild the model

You need Python 3.12 or later, Node 22 or later, and the competition data unzipped into `data/`. The data is not included here, and its licence does not allow sharing it.

```
pip install -r requirements.txt
python src/train_baseline.py      # scores against simple baselines
python src/analyze.py             # calibration and feature importance
python src/backtest_funding.py     # do donations reach animals that really wait?
python src/export_site_data.py    # web/site-data.json
python src/export_model.py        # web/model.json
python src/validate_abuse.py      # photo and story matching study
python src/build_notebook.py      # notebooks/paw-forward.ipynb
```

## Tests

```
node --test tests/sponsor.test.mjs   # fees, care days, sponsor links
node --test tests/browse.test.mjs    # donor list order, filters and the random choice
node tests/parity.mjs                # browser model against Python (after export_model.py)
node --test tests/abuse.test.mjs     # browser matching against Python (after validate_abuse.py)
```

## Known limits

- The model describes patterns in old listings. It can't show that a change gets an animal adopted sooner.
- Nobody verifies rescuers. A live version would need identity checks and payment against receipts.
- Reuse checks miss mirrored and heavily cropped photos, and any fake with its own photo and story.
- People opening a shared sponsor link don't see the photo, because photos are never uploaded.
- There is no donation data, so how many people would give is an assumption.

Price sources and dates are in `web/prices.json`. The method and results are in `notebooks/paw-forward.ipynb`.

This project was built with help from Claude, an AI assistant.

## Licence

Code: MIT, see `LICENSE`. The competition data keeps its own terms.
