# Veritas Desk

An AI fake news detector that does not just guess. Paste a story and it predicts
whether it is fake, then runs it through an eight step verification pipeline:
claim extraction, source provenance, lateral reading, temporal alignment,
linguistic forensics, media checks, taxonomy and a calibrated verdict.

**Live demo:** https://rook-jpg.github.io/veritas-desk/

<p>
  <img src="assets/analyzer-result.png" alt="The analyzer showing a pipeline of eight steps, claims found and manipulation markers" width="62%">
  <img src="assets/analyzer-mobile.png" alt="The analyzer on a 390 pixel wide phone" width="24%">
</p>

## Design

Follows the MotionCraft workflow: understand the product, pick an experience that
fits it, then build. A tool whose product is credibility should not look like a
generic blue SaaS dashboard, so the direction is a forensic evidence desk: warm
paper, ink text, an editorial serif (Fraunces) over Inter, and one red proof-stamp
accent.

Motion only shows the analysis happening. Pipeline steps check off in sequence, the
gauge sweeps and the percentage counts up, and the verdict stamps in. It is native
CSS and vanilla JavaScript with no animation dependencies, and all of it switches
off under `prefers-reduced-motion`. Loading, empty, error and skipped states are
all designed rather than left blank, and steps that cannot run are shown as skipped
instead of hidden.

Checked at a 390px viewport (no horizontal overflow, no touch target under 32px)
and with reduced motion emulated (every step visible immediately).

---

## Two ways to run it

| | Live demo (GitHub Pages) | Full app (local) |
| :--- | :--- | :--- |
| Claim extraction | yes | yes |
| Source and provenance audit | yes | yes |
| Temporal alignment | yes | yes |
| Linguistic forensics | yes | yes |
| Taxonomy and verdict | yes | yes |
| Trained scikit-learn model | no | yes, included |
| Google Fact Check lookup | no | yes, with a free API key |
| Accounts and saved sessions | no, there is no server | yes, SQLite |

The live demo runs the analysis entirely in your browser, so it works with no
server and no account. The two steps it cannot do need a backend and an API key,
and it says so in the pipeline output rather than pretending.

## Calling the API from the live site

The live demo runs in the browser, so it never calls the API. If you want the
Pages site to use a real backend, three things have to line up. All three were
missing, which is why cross-origin calls failed silently:

1. **The backend must allow the page's origin.** `app.py` sends
   `Access-Control-Allow-Origin` for every origin listed in `CORS_ORIGINS`. The
   default already includes `https://rook-jpg.github.io`.
2. **The page must know where the API is.** Set `window.VD_API_BASE` in
   `docs/config.js`. Without it the page only ever calls `/api/` on its own
   origin, which on GitHub Pages is a 404.
3. **The session cookie must survive the cross-site hop.** A cookie marked
   `SameSite=Lax` is not sent on a cross-site fetch, so login silently fails.
   Run the backend with `CROSS_SITE_COOKIES=1` to get `SameSite=None; Secure`,
   which requires HTTPS.

```
CORS_ORIGINS=https://rook-jpg.github.io \
CROSS_SITE_COOKIES=1 \
SECRET_KEY=<a long random string> \
python app.py
```

`GET /api/health` is a cheap probe you can point an uptime check at.

## Run it locally

1. Open this folder in VS Code, then open a terminal.
2. `cd backend`
3. `python -m venv .venv` then activate it (Windows: `.venv\Scripts\activate`,
   macOS and Linux: `source .venv/bin/activate`)
4. `pip install -r requirements.txt`
5. **The model ships already trained** in `backend/model.joblib`, so predictions work on the first run. To retrain:
   - Put the dataset CSVs in `backend/data/`.
   - `python train.py --csv data/train.csv --test data/test.csv`
   - Read [MODEL.md](MODEL.md) before quoting the accuracy it prints.
6. `python app.py` and open http://127.0.0.1:5000

### Optional: live fact-check lookup

Get a free Google Fact Check Tools API key and set it before running:

```
set GOOGLE_FACTCHECK_KEY=yourkey      (Windows)
export GOOGLE_FACTCHECK_KEY=yourkey   (macOS, Linux)
```

Also set `SECRET_KEY` to a long random string. Without it the app falls back to a
development default, which is fine locally and wrong anywhere public.

## Project layout

```
backend/          Flask API
  app.py          routes, accounts, sessions
  pipeline.py     the eight step pipeline
  model.py        trained classifier wrapper, label 1 = fake
  train.py        trains model.joblib from the Kaggle CSVs
  data/           put Fake.csv and True.csv here, never committed
docs/             the frontend, and the GitHub Pages site
  index.html      analyzer
  app.js          UI and API calls
  engine.js       browser port of the local pipeline steps
  about.html      how it works
  login.html      sign in and register
```

`docs/` is served by GitHub Pages and by Flask at the same time, so there is one
copy of the frontend rather than two that drift apart.

## How the verdict is reached

The pipeline extracts up to eight checkable sentences and skips opinion. It then
audits the source domain, including an impostor check that catches lookalikes
such as `reuters.com.xyz`. Linguistic rules score six kinds of manipulation
marker plus ALL-CAPS density, repeated exclamation marks and headline body
mismatch. Those signals feed a verdict of TRUE, MOSTLY_TRUE, MISLEADING, FALSE,
SATIRE or UNVERIFIED with a confidence score and a written reason.

**One quirk worth knowing.** Without a trained model the fake probability is
`0.2 + risk`, so it never drops below 20%. That also makes the MOSTLY_TRUE branch
unreachable in fallback mode, because it needs a probability at or below 0.1.
Train the model and the full range opens up.

## Limitations

- **Results are decision support, not a ruling.** Always check primary sources.
- **The model is only as good as its training data.** It scores 97.62% on a
  held-out split of its own corpus but 56.94% on a different corpus, because that
  data separates by source formatting rather than by truth. See [MODEL.md](MODEL.md).
- **Linguistic rules are heuristics.** Outrage wording is a signal, not proof,
  and honest reporting sometimes carries it.
- **No image or video forensics.** Step 6 is reported as skipped.
- **The live demo cannot refute anything.** With no fact-check lookup, claims
  stay UNVERIFIED, which is honest but less useful than the local app.
- **Accounts on the local app are minimal.** A single SQLite table, hashed
  passwords, no password reset, no email verification, no rate limiting.

## License

MIT. See [LICENSE](LICENSE).
