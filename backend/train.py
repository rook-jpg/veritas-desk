"""Train the fake-news classifier and report held-out accuracy.

Usage (Kaggle 'Fake and Real News' dataset, the Fake.csv / True.csv pair):
    python train.py --fake data/Fake.csv --real data/True.csv

Or one CSV with columns text,label (label: fake/real or 1/0):
    python train.py --csv data/news.csv

Or train on one file and score on a separate held-out file, which is the honest
way to report accuracy because the split is fixed before training starts:
    python train.py --csv data/train.csv --test data/test.csv

Label polarity
--------------
Word labels (fake / real / true / false) are unambiguous. A 0/1 file is not:
published datasets disagree about which value means fake, and getting it
backwards produces a model that calls real reporting fake while still scoring
97% on its own split, because accuracy cannot see polarity. So for 0/1 files the
class whose articles are overwhelmingly Reuters wire copy is taken as the real
one, and the decision is printed. Override it with --polarity if you know better.

The reader sniffs the separator, so comma, semicolon and tab files all work.
"""
import argparse, sys
import joblib, pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from model import MODEL_PATH, clean

WORD_LABELS = {"fake": 1, "false": 1, "real": 0, "true": 0}
REUTERS = r"\(Reuters\)"


def read_csv(path):
    """Read a dataset whose separator may be comma, semicolon or tab."""
    return pd.read_csv(path, sep=None, engine="python")


def detect_polarity(df, lab):
    """Return (mapping, note) for a 0/1 file, using wire-copy rate as the tell."""
    rate = {}
    for value in ("0", "1"):
        selected = lab == value
        if selected.any():
            rate[value] = df.loc[selected, "text"].fillna("").str.contains(REUTERS).mean()
    if not rate:
        return {"0": 0, "1": 1}, "no rows to test, assuming 0 = real"
    real_value = max(rate, key=rate.get)
    fake_value = "1" if real_value == "0" else "0"
    note = (f"detected {real_value} = real ({rate[real_value]:.0%} Reuters wire copy), "
            f"{fake_value} = fake ({rate.get(fake_value, 0):.0%})")
    return {real_value: 0, fake_value: 1}, note


def prepare(df, polarity="auto"):
    """Normalise one frame into columns text and label."""
    df = df.copy()
    lab = df["label"].astype(str).str.strip().str.lower()
    mapped = lab.map(WORD_LABELS)

    if mapped.isna().any():
        if polarity == "one-is-fake":
            numeric = {"0": 0, "1": 1}
            note = "forced 1 = fake by --polarity"
        elif polarity == "one-is-real":
            numeric = {"0": 1, "1": 0}
            note = "forced 1 = real by --polarity"
        else:
            numeric, note = detect_polarity(df, lab)
        print(f"Label polarity: {note}")
        mapped = lab.map(numeric)

    df["label"] = mapped
    body = df["text"].fillna("")
    if "title" in df:
        body = df["title"].fillna("") + ". " + body
    df["text"] = body.map(clean)
    df = df.dropna(subset=["label"]).drop_duplicates(subset="text")
    return df[df["text"].str.split().str.len() > 10]


def load_data(a):
    if a.csv:
        df = read_csv(a.csv)
    else:
        fake, real = read_csv(a.fake), read_csv(a.real)
        fake["label"], real["label"] = "fake", "real"
        df = pd.concat([fake, real], ignore_index=True)
    return prepare(df, a.polarity)


def build():
    return make_pipeline(
        TfidfVectorizer(stop_words="english", ngram_range=(1, 2), min_df=3, max_df=0.8,
                        sublinear_tf=True, max_features=200_000),
        LogisticRegression(C=5, max_iter=1000))


def report(y_true, pred, heading):
    acc = accuracy_score(y_true, pred)
    print(f"\n{heading}: {acc:.2%}")
    print(classification_report(y_true, pred, target_names=["real", "fake"], digits=3))
    tn, fp, fn, tp = confusion_matrix(y_true, pred).ravel()
    print(f"confusion matrix  real called real {tn}  real called fake {fp}  "
          f"fake called real {fn}  fake called fake {tp}")
    return acc


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--fake"); p.add_argument("--real")
    p.add_argument("--csv"); p.add_argument("--test")
    p.add_argument("--polarity", default="auto",
                   choices=["auto", "one-is-fake", "one-is-real"])
    a = p.parse_args()
    if not a.csv and not (a.fake and a.real):
        sys.exit(__doc__)

    df = load_data(a)
    print(f"Training on {len(df)} articles "
          f"({int(df.label.sum())} fake / {int((1 - df.label).sum())} real)")

    clf = build()

    if a.test:
        # Fixed split: fit on everything given, score on a file never seen before.
        clf.fit(df["text"], df["label"].astype(int))
        held = prepare(read_csv(a.test), a.polarity)
        print(f"Scoring on {len(held)} held-out articles from {a.test}")
        acc = report(held["label"].astype(int), clf.predict(held["text"]), "Held-out accuracy")
    else:
        X_tr, X_te, y_tr, y_te = train_test_split(
            df["text"], df["label"].astype(int), test_size=0.2,
            stratify=df["label"], random_state=42)
        clf.fit(X_tr, y_tr)
        acc = report(y_te, clf.predict(X_te), "Held-out accuracy")

    if acc < 0.80:
        print("WARNING: accuracy is below 80%. Use more or better data.")
    joblib.dump(clf, MODEL_PATH)
    print(f"Saved model to {MODEL_PATH}")


if __name__ == "__main__":
    main()
