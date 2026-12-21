# Veritas Desk

An AI fake news detector that does not just guess. Paste a story and it predicts
whether it is fake, then runs it through an eight step verification pipeline:
claim extraction, source provenance, lateral reading, temporal alignment,
linguistic forensics, media checks, taxonomy and a calibrated verdict.

**Live demo:** https://rook-jpg.github.io/veritas-desk/

---

## Two ways to run it

| | Live demo (GitHub Pages) | Full app (local) |
| :--- | :--- | :--- |
| Claim extraction | yes | yes |
| Source and provenance audit | yes | yes |
| Temporal alignment | yes | yes |
| Linguistic forensics | yes | yes |
| Taxonomy and verdict | yes | yes |
| Trained scikit-learn model | no | yes, after you train it |
| Google Fact Check lookup | no | yes, with a free API key |
| Accounts and saved sessions | no, there is no server | yes, SQLite |

The live demo runs the analysis entirely in your browser, so it works with no
server and no account. The two steps it cannot do need a backend and an API key,
and it says so in the pipeline output rather than pretending.

## Run it locally

1. Open this folder in VS Code, then open a terminal.
2. `cd backend`
3. `python -m venv .venv` then activate it (Windows: `.venv\Scripts\activate`,
   macOS and Linux: `source .venv/bin/activate`)
4. `pip install -r requirements.txt`
5. **Train the model** for real predictions:
   - Download the "Fake and Real News Dataset" from Kaggle (Clément Bisaillon).
   - Put `Fake.csv` and `True.csv` into `backend/data/`.
   - `python train.py --fake data/Fake.csv --real data/True.csv`
   - The script prints the measured accuracy on 20% held-out articles.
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
- **The model is only as good as its training data.** It learns the Kaggle
  corpus, so it is strongest on US political news from that period and weaker on
  anything else.
- **Linguistic rules are heuristics.** Outrage wording is a signal, not proof,
  and honest reporting sometimes carries it.
- **No image or video forensics.** Step 6 is reported as skipped.
- **The live demo cannot refute anything.** With no fact-check lookup, claims
  stay UNVERIFIED, which is honest but less useful than the local app.
- **Accounts on the local app are minimal.** A single SQLite table, hashed
  passwords, no password reset, no email verification, no rate limiting.

## License

MIT. See [LICENSE](LICENSE).
