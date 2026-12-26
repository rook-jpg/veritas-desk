"""Flask server: serves the frontend and the JSON API.  Run: python app.py

Two deployment shapes are supported:

  Same origin   Flask serves docs/ and the API together (the default).
                Nothing to configure.

  Split origin  The frontend sits on GitHub Pages and the API runs elsewhere
                (Render, Fly, a VPS). Set CORS_ORIGINS to the frontend origin,
                CROSS_SITE_COOKIES=1 for the session cookie, and point the page
                at the API with window.VD_API_BASE in docs/config.js.
"""
import os, sqlite3
from contextlib import contextmanager
from pathlib import Path
from flask import Flask, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash
import model, pipeline

ROOT = Path(__file__).parent

# Origins allowed to call this API from a browser. Comma separated, no trailing slash.
ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in os.getenv(
    "CORS_ORIGINS",
    "https://rook-jpg.github.io,http://localhost:5000,http://127.0.0.1:5000,http://localhost:5173",
).split(",") if o.strip()]

app = Flask(__name__, static_folder=str(ROOT.parent / "docs"), static_url_path="")

_secret = os.getenv("SECRET_KEY", "")
if not _secret:
    _secret = "dev-only-not-for-deployment"
    print("WARNING: SECRET_KEY is not set, so session cookies can be forged. "
          "Set SECRET_KEY before exposing this server.")
app.secret_key = _secret

# A cookie is only sent on a cross-site fetch when SameSite=None, and browsers
# only accept SameSite=None together with Secure. So cross-site needs both.
CROSS_SITE = os.getenv("CROSS_SITE_COOKIES", "0") == "1"
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="None" if CROSS_SITE else "Lax",
    SESSION_COOKIE_SECURE=CROSS_SITE,
)

DB = ROOT / "users.db"


@contextmanager
def db():
    """Open a connection, commit, and always close it.

    `with sqlite3.connect(...)` commits on success but never closes the handle,
    so the old version leaked one connection per request.
    """
    conn = sqlite3.connect(DB)
    try:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS users "
            "(id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE, pw TEXT)"
        )
        yield conn
        conn.commit()
    finally:
        conn.close()


def err(msg, code=400):
    return jsonify(error=msg), code


@app.after_request
def add_cors(resp):
    """Answer cross-origin browser calls.

    Without this the browser blocks the response before JavaScript sees it, so
    the frontend cannot tell CORS apart from a dead server.
    """
    origin = request.headers.get("Origin", "")
    if origin in ALLOWED_ORIGINS:
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Access-Control-Allow-Credentials"] = "true"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
        resp.headers["Access-Control-Max-Age"] = "600"
    resp.headers.add("Vary", "Origin")
    return resp


@app.get("/api/health")
def health():
    """Cheap probe so a frontend or uptime check can find the API."""
    return jsonify(ok=True, model_trained=model.available())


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
            uid = cur.lastrowid
    except sqlite3.IntegrityError:
        return err("An account with this email already exists.", 409)
    session["uid"], session["name"] = uid, name
    return jsonify(name=name)


@app.post("/api/login")
def login():
    d = request.get_json(silent=True) or {}
    with db() as c:
        row = c.execute("SELECT id,name,pw FROM users WHERE email=?",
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
    print("Allowed browser origins:", ", ".join(ALLOWED_ORIGINS))
    # Debug mode exposes the Werkzeug console, which is remote code execution if
    # reachable. Opt in explicitly instead of shipping it on by default.
    app.run(host=os.getenv("HOST", "127.0.0.1"),
            port=int(os.getenv("PORT", "5000")),
            debug=os.getenv("FLASK_DEBUG", "0") == "1")
