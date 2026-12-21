"""Flask server: serves the frontend and the JSON API.  Run: python app.py"""
import os, sqlite3
from pathlib import Path
from flask import Flask, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash
import model, pipeline

ROOT = Path(__file__).parent
app = Flask(__name__, static_folder=str(ROOT.parent / "docs"), static_url_path="")
app.secret_key = os.getenv("SECRET_KEY", "change-me-in-production")
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax")
DB = ROOT / "users.db"


def db():
    c = sqlite3.connect(DB)
    c.execute("CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE, pw TEXT)")
    return c


def err(msg, code=400):
    return jsonify(error=msg), code


@app.get("/")
def home():
    return app.send_static_file("index.html")


@app.post("/api/register")
def register():
    d = request.get_json(silent=True) or {}
    name, email, pw = d.get("name", "").strip(), d.get("email", "").strip().lower(), d.get("password", "")
    if not name or "@" not in email or len(pw) < 8:
        return err("Enter a name, a valid email and a password of at least 8 characters.")
    try:
        with db() as c:
            cur = c.execute("INSERT INTO users (name,email,pw) VALUES (?,?,?)",
                            (name, email, generate_password_hash(pw)))
    except sqlite3.IntegrityError:
        return err("An account with this email already exists.", 409)
    session["uid"], session["name"] = cur.lastrowid, name
    return jsonify(name=name)


@app.post("/api/login")
def login():
    d = request.get_json(silent=True) or {}
    row = db().execute("SELECT id,name,pw FROM users WHERE email=?",
                       (d.get("email", "").strip().lower(),)).fetchone()
    if not row or not check_password_hash(row[2], d.get("password", "")):
        return err("Incorrect email or password.", 401)
    session["uid"], session["name"] = row[0], row[1]
    return jsonify(name=row[1])


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@app.get("/api/me")
def me():
    if "uid" not in session:
        return err("Not signed in.", 401)
    return jsonify(name=session["name"], model_trained=model.available())


@app.post("/api/analyze")
def analyze():
    if "uid" not in session:
        return err("Please sign in first.", 401)
    d = request.get_json(silent=True) or {}
    text = (d.get("text") or "").strip()
    if len(text.split()) < 8:
        return err("Paste at least a full sentence (8+ words) so there is something to analyze.")
    return jsonify(pipeline.analyze(text[:20000], (d.get("headline") or "")[:300], (d.get("url") or "")[:300]))


if __name__ == "__main__":
    print("Model:", "trained" if model.available() else "NOT trained yet (run python train.py)")
    app.run(debug=True)
