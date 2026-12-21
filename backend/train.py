"""Train the fake-news classifier and report held-out accuracy.

Usage (Kaggle 'Fake and Real News' dataset):
    python train.py --fake data/Fake.csv --real data/True.csv
Or one CSV with columns  text,label  (label: fake/real or 1/0):
    python train.py --csv data/news.csv
"""
import argparse, sys
import joblib, pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from model import MODEL_PATH, clean


def load_data(a):
    if a.csv:
        df = pd.read_csv(a.csv)
        df["label"] = df["label"].astype(str).str.lower().map(
            {"fake": 1, "1": 1, "false": 1, "real": 0, "0": 0, "true": 0})
    else:
        f, r = pd.read_csv(a.fake), pd.read_csv(a.real)
        f["label"], r["label"] = 1, 0
        df = pd.concat([f, r], ignore_index=True)
    body = df["text"].fillna("")
    if "title" in df:
        body = df["title"].fillna("") + ". " + body
    df["text"] = body.map(clean)
    df = df.dropna(subset=["label"]).drop_duplicates(subset="text")
    return df[df["text"].str.split().str.len() > 10]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--fake"); p.add_argument("--real"); p.add_argument("--csv")
    a = p.parse_args()
    if not a.csv and not (a.fake and a.real):
        sys.exit(__doc__)
    df = load_data(a)
    print(f"Training on {len(df)} articles ({int(df.label.sum())} fake / {int((1 - df.label).sum())} real)")
    X_tr, X_te, y_tr, y_te = train_test_split(df["text"], df["label"].astype(int),
                                              test_size=0.2, stratify=df["label"], random_state=42)
    clf = make_pipeline(
        TfidfVectorizer(stop_words="english", ngram_range=(1, 2), min_df=3, max_df=0.8,
                        sublinear_tf=True, max_features=200_000),
        LogisticRegression(C=5, max_iter=1000))
    clf.fit(X_tr, y_tr)
    pred = clf.predict(X_te)
    acc = accuracy_score(y_te, pred)
    print(f"\nHeld-out accuracy: {acc:.2%}\n")
    print(classification_report(y_te, pred, target_names=["real", "fake"]))
    if acc < 0.80:
        print("WARNING: accuracy is below 80%. Use more or better data.")
    joblib.dump(clf, MODEL_PATH)
    print(f"Saved model to {MODEL_PATH}")


if __name__ == "__main__":
    main()
