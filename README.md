# Tails Win

Tails Win lets people feed the rescue dogs and cats that will probably wait longest for a home. It is an entry for the [PetFinder.my - AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good) hackathon, and is not a PetFinder.my service.

**Try it: https://jitendar-369.github.io/PetFinder-AI-competition/**

**Payments are simulated. Nobody can be charged.**

| Page | Who it's for | What it does |
|---|---|---|
| `index.html` | Everyone | The home page: three ways to give food, and a way in for rescuers and staff |
| `browse.html` | Donors | Lists the pets. Those without food come first, then the longest expected wait. It can also choose one at random, weighted by risk. A card says who fed the pet, if that donor wants it to |
| `feed.html` | Donors | Feeds all the pets, or one with `#pet=<id>`, once or every month. A slider shows what a gift feeds, then come a demo payment, a thank-you and a family photo to keep. Only then can donors leave a first name for the list. The rescuer of a pet also sees there how it is doing, and can say that it found a home |
| `twin.html` | Donors | Finds the past listing that looks most like a photo of the visitor's own pet, and a similar pet that can be fed today |
| `check.html` | Rescuers | Estimates how long a pet may wait, says what to improve in the listing, and sends the pet to the list. The rescuer can correct it there later |
| `review.html` | Shelter or platform staff | Shows each new pet, each correction and each donor's name before others see it. Points out reused photos and stories, payment details in a story, very long waits, photos without a cat or dog, and what visitors reported. Colleagues are added and removed there too |

The models run in the visitor's browser, so a donor's photo never leaves the device. There is no tracking, and donors and rescuers need no account. The pets that rescuers send in, the food people pay for and the names donors leave are kept in a free Firebase database, because every donor has to see the same list. `sponsor.html` only forwards old links.

## How the shared list works

- A person checks every new pet and every correction. Until then, donors don't see the new pet, or still see the old details.
- Each staff member has a sign-in of their own, and only the main password can add and remove colleagues. The rules look up who is on the staff list at every step, so someone who is removed is locked out at once. An account that isn't on that list opens nothing.
- The device that sent a pet keeps its key. Besides the staff, only that key can correct the pet, take it off the list, or say that it found a home. A private link brings it to another device. `web/lock.js` explains how it works.
- The rescuer says now and then that the pet is still waiting. After 60 days without a word, it leaves the list.
- Sending a pet costs the browser a small puzzle, and at most 100 new pets can wait for a check. So a bot can't flood the list cheaply.
- After a gift, donors can leave a first name or a nickname, and the pet's card says "Liya fed Biskut for 9 days". They see it at once, others only after a person has checked it. It goes when that food is used up. If they fed everyone, it stands above the list for a week. There are no amounts and no ranking, and at most 100 names can wait for a check.
- The database enforces this with `firestore.rules`, whatever a visitor's browser sends. Only the pages themselves count the 60 days, and know when a name has to go.

## Where the money would go

Payments are simulated. In a live version:

- A Malaysian payment company such as Billplz would take the gifts. Its fees are in `web/prices.json`, and each payment shows them. Tails Win would keep nothing.
- The food money would wait in an account that holds only gifts. Once a week it would go to the shelter or rescuer who looks after the pet, after a check of who they are and whose bank account it is.
- They would send a photo of the food receipt. Without it, the next money would wait.
- A monthly gift would be paid by card. If the pet finds a home, it moves on to the next one in line.

This needs a small server, for the payment company's messages, the monthly payments, and e-mails to rescuers. The demo has none, so it remembers a monthly gift only on the donor's own device, and nothing is paid again after a month.

## Run the site

```
node tests/store-server.mjs 5173
```

Then open http://localhost:5173. This needs Node 22 or later, and nothing to install. It serves the `web` folder with a stand-in for the shared list, which follows the same rules and forgets everything when it stops. The main staff password there is `staff`, with the e-mail left empty. It sends no e-mails. With `real` at the end of the command, the pages use the real list from `web/store.json` instead.

## Set up the shared list

Any static host can serve the `web` folder. `web/store.json` names the list of the live site, and your own copy needs its own. Without one, the site works with its ten made-up pets, but nobody else sees a gift or a new pet. The list needs a free Firebase project, without a payment card:

1. Create a project in the [Firebase console](https://console.firebase.google.com). It doesn't need Google Analytics.
2. Create a Firestore database: Standard edition, a location near your donors, production mode.
3. Replace everything in its Rules tab with `firestore.rules`, and publish.
4. Under Authentication, turn on Email/Password and add the user `staff@example.com` with a strong password. Don't skip this step: until that user exists, anyone could register the address and act as staff. This is the main password. On the staff page, use it with the e-mail left empty, and add your colleagues there. Leave sign-up switched on, because adding a colleague makes an account for them.
5. In the project settings, add a web app. Put its project ID and API key into `web/store.json`. The key is not a secret: the rules decide who may do what.

The main staff address, and `zeros`, the length of the puzzle for a new pet, are in both `firestore.rules` and `web/store.json`. Change them in both.

The free plan allows 50,000 reads and 20,000 writes a day, and 10 GB of downloads a month. A page reads every listed pet and its food once, and a photo when it comes into view. With 30 real pets on the list, that is about 75 reads, and one more for each photo of about 30 KB. So the free plan covers 400 to 600 page views a day, depending on how many photos people look at. After that, the site goes on with the made-up pets until the allowance starts again.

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

The ten pets marked "Example" are made up, and their photos show other animals. These photos are free for any use, and `web/pets/sources.txt` says who took them. To download and cut them again, and to describe them for the twin page:

```
python src/example_photos.py
```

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
- `pet`: a pet's details, its link, and the words donors and rescuers read
- `browse`: the order of the list, filters and the random choice
- `feed`: what a gift feeds, and who eats first
- `names`: what the list says about donors, and when a name goes
- `monthly`: the next payment day, and where a monthly gift goes when its pet has found a home
- `store`: the shared list, used by donors, rescuers, staff and a cheat
- `twin`: twin matching, and the example animals if `web/twins` is there
- `abuse`: what staff see, and the reuse checks, compared with Python if `src/validate_abuse.py` has run

The `store` tests use the stand-in for the list. They can also check the real `firestore.rules` in Google's Firestore emulator, a Java program that `firebase setup:emulators:firestore` downloads. Start it with the rules, then run the tests in another terminal (in PowerShell, set the address with `$env:FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080"` first):

```
java -jar cloud-firestore-emulator-v1.19.8.jar --host 127.0.0.1 --port 8080 --rules firestore.rules
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test tests/store.test.mjs
```

Two more compare the browser with Python:

```
node tests/parity.mjs          # the model, after export_model.py
node tests/photo-parity.mjs    # the photo score, needs decoded photos in outputs/photo_pixels
```

## Known limits

- The model describes patterns in old listings. It can't show that a change gets an animal adopted sooner.
- Nobody checks who the rescuers are. A live version would have to, before it pays out any money.
- Rescuers get no e-mail. They see news on the site only.
- The account of a removed colleague stays in Firebase until someone deletes it there. It opens nothing.
- Payments are pretend, so anyone can add food to the shared count, and leave a name. The rules only keep each gift to a normal size. In a live version, only the payment provider's confirmation would add food or a name.
- A strong computer could still fill the 100 places for new pets, and any script the 100 places for names. Staff can delete them together, and Firebase App Check would stop it in a live version.
- Reuse checks miss mirrored and heavily cropped photos, and any fake with its own photo and story.
- The twin page has only 50 cats and 50 dogs. About 1 pet in 25 has no close match, and the page says so.
- There is no donation data, so how many people would give is an assumption.

Price sources and dates are in `web/prices.json`. The method and results are in `notebooks/tails-win.ipynb`.

This project was built with help from Claude, an AI assistant.

## Licence

Code: MIT, see `LICENSE`. The photo model and the software that runs it have their own licences, in `web/vendor/LICENSES.txt`. The competition data, including the photos on the twin page, keeps its own terms. The photos of the ten example pets are CC0 or in the public domain.
