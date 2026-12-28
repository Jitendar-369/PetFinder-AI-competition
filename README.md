# Tails Win

Tails Win lets people feed the rescue dogs and cats that will probably wait longest for a home. It is an entry for the [PetFinder.my - AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good) hackathon, and is not a PetFinder.my service.

**Try it: https://jitendar-369.github.io/PetFinder-AI-competition/**

**Payments are simulated. Nobody can be charged.**

| Page | Who it's for | What it does |
|---|---|---|
| `index.html` | Everyone | The home page: three ways to give food, and a way in for rescuers and staff |
| `browse.html` | Donors | Lists the pets. Those without food come first, then the longest expected wait. It can also choose one at random, weighted by risk |
| `feed.html` | Donors | Feeds a whole shelter, or one pet with `#pet=<id>`. A slider shows what a gift feeds, then come a demo payment, a thank-you and a family photo to keep |
| `twin.html` | Donors | Finds the past listing that looks most like a photo of the visitor's own pet, and a similar pet that can be fed today |
| `check.html` | Rescuers | Estimates how long a pet may wait, says what to improve in the listing, and sends the pet to the list |
| `review.html` | Shelter or platform staff | Shows each new pet before donors see it. Points out reused photos and stories, payment details in a story, and photos without a cat or dog |

The models run in the visitor's browser, so a donor's photo never leaves the device. There is no tracking. The pets that rescuers send in, and the food people pay for, are kept in a free Firebase database, because every donor has to see the same list. `sponsor.html` only forwards old links.

## Run the site

```
node tests/store-server.mjs 5173
```

Then open http://localhost:5173. This needs Node 22 or later, and nothing to install. It serves the `web` folder with a stand-in for the shared list, which follows the same rules and forgets everything when it stops. The staff password there is `staff`. With `real` at the end of the command, the pages use the real list from `web/store.json` instead.

## Set up the shared list

Any static host can serve the `web` folder. `web/store.json` names the list of the live site, and your own copy needs its own. Without one, the site works with its ten made-up pets, but nobody else sees a gift or a new pet. The list needs a free Firebase project, without a payment card:

1. Create a project in the [Firebase console](https://console.firebase.google.com). It doesn't need Google Analytics.
2. Create a Firestore database: Standard edition, a location near your donors, production mode.
3. Replace everything in its Rules tab with `firestore.rules`, and publish.
4. Under Authentication, turn on Email/Password and add the user `staff@example.com` with a strong password. Then turn off sign-up, under Settings and User actions. Don't skip this step: until that user exists, anyone could register the address and act as staff.
5. In the project settings, add a web app. Put its project ID and API key into `web/store.json`. The key is not a secret: the rules decide who may do what.

For another staff address, change it in `firestore.rules` and `web/store.json`.

The free plan allows 50,000 reads and 20,000 writes a day. A page reads every listed pet and its food once. With 30 real pets on the list, that is about 70 reads, so the free plan covers about 700 page views a day. After that, the site goes on with the made-up pets until the next day.

## Rebuild the model

You need Python 3.12 or later, Node 22 or later, and the competition data unzipped into `data/`. The data is past listings from PetFinder.my, shared for the competition. It is not included here, and its licence does not allow sharing it.

```
pip install -r requirements.txt
python src/train_baseline.py      # scores against simple baselines
python src/analyze.py             # calibration and feature importance
python src/backtest_funding.py    # do donations reach animals that really wait?
python src/validate_order.py      # the order donors see, by the pet and how long it has waited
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
4. Update the test results quoted at the bottom of the pages.
5. Put the `web` folder on any static host. For GitHub Pages, lock `web/twins` again first.

DINOv2 itself never needs retraining. Only the photo score, the two LightGBM models and the twin matching are fitted again. The trained files are:

- `web/model.json`: the model for details only
- `web/photo-trees.json`: the photo score, and the model that uses it
- `web/twins/matching.json`: the twin matching, inside `twins.enc`
- `web/photo-model.onnx`: the compressed DINOv2

Everything needed to run or retrain them is open source.

## Tests

```
node --test tests/*.test.mjs
```

- `pages`: links between the pages, link previews, and what the pages promise
- `pet`: a pet's details, its link, and the words donors read
- `browse`: the order of the list, filters and the random choice
- `feed`: what a gift feeds, and who eats first
- `store`: the shared list, used by a donor, a rescuer, a staff member and a cheat
- `twin`: twin matching, and the example animals if `web/twins` is there
- `abuse`: reuse checks, compared with Python if `src/validate_abuse.py` has run

Two more compare the browser with Python:

```
node tests/parity.mjs          # the model, after export_model.py
node tests/photo-parity.mjs    # the photo score, needs decoded photos in outputs/photo_pixels
```

## Known limits

- The model describes patterns in old listings. It can't show that a change gets an animal adopted sooner.
- Nobody verifies rescuers. A live version would need identity checks and payment against receipts.
- Payments are pretend, so anyone can add food to the shared count. The rules only keep each gift to a normal size. In a live version, only the payment provider's confirmation would add food.
- Anyone can send a pet to the staff's queue, so a bot could fill it. A sign-in for rescuers or Firebase App Check would stop that.
- Reuse checks miss mirrored and heavily cropped photos, and any fake with its own photo and story.
- The twin page has only 50 cats and 50 dogs. About 1 pet in 25 has no close match, and the page says so.
- There is no donation data, so how many people would give is an assumption.

Price sources and dates are in `web/prices.json`. The method and results are in `notebooks/tails-win.ipynb`.

This project was built with help from Claude, an AI assistant.

## Licence

Code: MIT, see `LICENSE`. The photo model and the software that runs it have their own licences, in `web/vendor/LICENSES.txt`. The competition data, including the photos on the twin page, keeps its own terms.
