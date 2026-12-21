# Model card

What the classifier is, what it scores, and why the headline accuracy is not the
number you should trust.

## What it is

| Field | Value |
| :--- | :--- |
| Type | TF-IDF bag of words, 1 and 2 grams, 200,000 features, sublinear term frequency |
| Classifier | Logistic regression, C = 5, lbfgs, max 1000 iterations |
| Labels | 1 = fake, 0 = real |
| Preprocessing | `model.clean()` strips URLs and the `CITY (Reuters) -` dateline |
| Trained on | 24,340 articles, 13,242 real and 11,098 fake |
| Held-out on | 8,111 articles the model never saw |
| Artifact | `backend/model.joblib`, 9.7 MB |
| Reproduce | `python train.py --csv data/train.csv --test data/test.csv` |

The data is the ISOT *Fake and Real News* corpus, the same one the Kaggle
instructions point at, taken from a public mirror of its train and test splits.

## Results

| Evaluation | Accuracy | What it means |
| :--- | :--- | :--- |
| Held-out split of the training corpus | **97.62%** | Almost perfect, on text that looks like the training text |
| Trained on corpus A, tested on a different corpus B (6,335 articles) | **56.94%** | Barely better than a coin toss |
| Trained on corpus B, tested on corpus A | **67.27%** | Still weak |

Held-out confusion matrix: 4274 real called real, 86 real called fake,
107 fake called real, 3644 fake called fake.

The 97.62% is real, in the narrow sense that the model had never seen those
articles. It is not evidence that the model can tell true from false in general,
and the cross-corpus rows are why.

## Why the accuracy collapses

The two corpora are separable by *formatting*, not by truth. The most
discriminative features are:

- Fake side: `featured image`, `getty images`, `read more`, `video`, `watch`
- Real side: `reuters`, `said`, weekday names, `washington`

So the model learned "does this read like a wire-service story or like a blog
post". That is a source-style classifier. It will happily call a carefully
written lie from a reputable-looking outlet real, and a factually correct post
from an unfamiliar blog fake.

Stripping those tokens and retraining did not help: 56.73% against 56.94%, a
change inside the noise. The problem is the dataset, not the vocabulary.

## A polarity bug worth recording

The first training run mapped `1` to fake and scored 97.62%, the same number,
because accuracy is blind to polarity. That model called real Reuters reporting
fake. Two independent checks caught it:

1. Cross-corpus accuracy fell *below* chance, at 43.4%, which inversion predicts.
2. The top "fake" features were Reuters datelines and weekdays.

`train.py` now refuses to guess silently. For a `0`/`1` file it decides polarity
from the wire-copy rate, prints the decision, and accepts `--polarity` to
override. Any accuracy figure reported for a binary classifier should come with
the confusion matrix for exactly this reason.

## What would actually work

Article-level fake/real classification on these corpora is close to a solved
toy problem and close to useless in practice. Better directions, in order of
value:

1. Claim-level verification against fact-check databases, which the pipeline
   already does in step 3 when `GOOGLE_FACTCHECK_KEY` is set. This is the honest
   core of the tool.
2. A dataset labelled by adjudicated claim truth rather than by publisher, such
   as LIAR or FakeNewsNet, accepting that those are far smaller.
3. Keep the linguistic forensics as an explainable signal and stop presenting a
   single probability as if it were a truth score.

Until then the web demo runs the heuristic fallback and says so on the page,
because a model that is 57% accurate on unseen sources should not be shown
telling someone a story is 90% likely to be fake.
