"""Text classifier wrapper. Label convention: 1 = fake, 0 = real."""
import re
from pathlib import Path

MODEL_PATH = Path(__file__).parent / "model.joblib"
_model = None


def clean(text: str) -> str:
    """Remove URLs and the agency tag that leaks the label in the Kaggle dataset."""
    text = re.sub(r"https?://\S+", " ", text or "")
    text = re.sub(r"^.{0,80}?\(Reuters\)\s*-?\s*", "", text)
    return re.sub(r"\s+", " ", text).strip()


def load():
    global _model
    if _model is None and MODEL_PATH.exists():
        import joblib
        _model = joblib.load(MODEL_PATH)
    return _model


def available() -> bool:
    return MODEL_PATH.exists()


def predict_fake_probability(text: str):
    """Return P(fake) from the trained model, or None if no model is trained yet."""
    m = load()
    if m is None:
        return None
    idx = list(m.classes_).index(1)
    return float(m.predict_proba([clean(text)])[0][idx])
