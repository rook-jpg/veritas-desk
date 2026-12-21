"""Eight-step verification pipeline from the Fake News Detection Skill specification."""
import datetime, difflib, json, os, re, urllib.parse, urllib.request
import model

TRUSTED = ["reuters.com", "apnews.com", "bbc.com", "bbc.co.uk", "nytimes.com", "washingtonpost.com",
           "theguardian.com", "npr.org", "aljazeera.com", "bloomberg.com", "wsj.com", "who.int",
           "cdc.gov", "nih.gov", "nasa.gov", "un.org", "europa.eu", "gov.uk"]
ODD_TLDS = (".xyz", ".top", ".click", ".buzz", ".info", ".co.com")

FORENSIC_RULES = [  # (label, regex, weight per hit, cap)
    ("Emotional or outrage wording", r"\b(shocking|unbelievable|miracle|bombshell|explosive|outrageous|horrifying|devastating|insane|disgusting|terrifying|slams|destroys)\b", 0.06, 0.24),
    ("Conspiracy framing", r"(they (don['’]t|do not) want you to know|mainstream media|cover[- ]?up|wake up|hidden truth|deep state|hoax|globalists?|sheeple|big pharma)", 0.12, 0.30),
    ("Coercive urgency", r"(share (this )?(now|before)|forward this|before it['’]?s (deleted|banned)|going viral|must see|spread the word)", 0.10, 0.20),
    ("Clickbait phrasing", r"(you won['’]?t believe|doctors hate|one weird trick|what happens next)", 0.10, 0.20),
    ("Absolute claims", r"\b(always|never|everyone|nobody|100%|guaranteed|proven|every single)\b", 0.03, 0.12),
    ("Vague attribution", r"(sources say|experts say|people are saying|many people|reportedly|allegedly|insiders|they say)", 0.08, 0.24),
]
ATTRIB = re.compile(r"(according to|said in a statement|told reporters|press release|study published|peer-reviewed|spokesperson|official data|confirmed by|reported by)", re.I)
OPINION = re.compile(r"\b(i think|i believe|in my opinion|should|must|best|worst|terrible|beautiful)\b", re.I)
MONTHS = r"(january|february|march|april|may|june|july|august|september|october|november|december)"


def decompose(text):
    """Step 1: pull verifiable factual sentences, skip opinion."""
    claims = []
    for s in re.split(r"(?<=[.!?])\s+", text.strip()):
        if len(s.split()) < 5 or OPINION.search(s):
            continue
        has_fact = re.search(r"\d", s) or re.search(r"(?<!^)(?<![.!?] )\b[A-Z][a-z]+", s)
        if has_fact:
            when = re.search(r"\b(19|20)\d{2}\b|" + MONTHS, s, re.I)
            claims.append({"statement": s[:240], "when": when.group(0) if when else None,
                           "attributed": bool(ATTRIB.search(s)), "status": "UNVERIFIED",
                           "evidence_source": "No primary source checked"})
        if len(claims) == 8:
            break
    return claims


def provenance(url):
    """Step 2: domain audit, impostor and typosquat check."""
    if not url:
        return {"origin": "Unknown (no URL supplied)", "trusted": False, "impostor": False, "notes": []}
    host = (urllib.parse.urlparse(url if "//" in url else "//" + url).hostname or "").lower()
    host = host[4:] if host.startswith("www.") else host
    notes, trusted, impostor = [], False, False
    if any(host == t or host.endswith("." + t) for t in TRUSTED):
        trusted = True
    else:
        core = host.split(".")[0]
        for t in TRUSTED:
            tcore = t.split(".")[0]
            if difflib.SequenceMatcher(None, host, t).ratio() >= 0.82 or (len(tcore) >= 5 and tcore in core):
                impostor = True
                notes.append(f"Domain resembles {t}")
                break
        if host.endswith(ODD_TLDS):
            notes.append("Unusual top-level domain")
    return {"origin": host or url, "trusted": trusted, "impostor": impostor, "notes": notes}


def temporal(text):
    """Step 4: flag old events presented as current."""
    years = [int(y) for y in re.findall(r"\b((?:19|20)\d{2})\b", text)]
    now = datetime.date.today().year
    if not years:
        return "UNCONFIRMED"
    if max(years) < now - 1 and re.search(r"\b(breaking|just in|today|this week|right now)\b", text, re.I):
        return "OUTDATED_RECYCLED"
    return "MATCH"


def forensics(text, headline, body):
    """Step 5: linguistic and statistical markers. Returns (flags, risk 0-1)."""
    flags, risk = [], 0.0
    for label, rx, w, cap in FORENSIC_RULES:
        n = len(re.findall(rx, text, re.I))
        if n:
            risk += min(n * w, cap)
            flags.append(f"{label} ({n})")
    words = text.split()
    caps = len(re.findall(r"\b[A-Z]{3,}\b", text))
    if words and caps / len(words) > 0.08:
        risk += 0.12; flags.append(f"Heavy ALL-CAPS use ({caps} words)")
    ex = text.count("!")
    if ex > 2:
        risk += min((ex - 2) * 0.03, 0.10); flags.append(f"Repeated exclamation marks ({ex})")
    if headline and body:
        hw = set(re.findall(r"[a-z]{4,}", headline.lower()))
        bw = set(re.findall(r"[a-z]{4,}", body.lower()))
        if hw and len(hw & bw) / len(hw) < 0.25:
            risk += 0.15; flags.append("Headline does not match body text")
    return flags, min(risk, 1.0)


def fact_check(claims):
    """Step 3: lateral reading via Google Fact Check Tools (needs GOOGLE_FACTCHECK_KEY)."""
    key = os.getenv("GOOGLE_FACTCHECK_KEY")
    if not key:
        return False
    for c in claims[:3]:
        try:
            q = urllib.parse.urlencode({"query": c["statement"][:200], "key": key, "languageCode": "en"})
            with urllib.request.urlopen("https://factchecktools.googleapis.com/v1alpha1/claims:search?" + q, timeout=6) as r:
                found = json.load(r).get("claims", [])
            if not found:
                continue
            rev = found[0]["claimReview"][0]
            rating = rev.get("textualRating", "").lower()
            if re.search(r"false|fake|pants|incorrect|fabricat", rating):
                c["status"] = "REFUTED"
            elif re.search(r"\b(true|correct|accurate)\b", rating) and "mostly" not in rating:
                c["status"] = "VERIFIED"
            c["evidence_source"] = f'{rev.get("publisher", {}).get("name", "Fact-checker")}: {rev.get("url", "")}'
        except Exception:
            continue
    return True


def analyze(text, headline="", url=""):
    body = text.strip()
    full = f"{headline}. {body}" if headline else body
    claims = decompose(full)
    prov = provenance(url)
    temp = temporal(full)
    flags, risk = forensics(full, headline, body)
    checked = fact_check(claims)

    p_ml = model.predict_fake_probability(full)
    using_model = p_ml is not None
    p_fake = p_ml if using_model else min(0.9, 0.2 + risk)
    prediction = {"label": "LIKELY FAKE" if p_fake >= 0.5 else "LIKELY REAL",
                  "fake_probability": round(p_fake, 3),
                  "source": "trained model" if using_model else "heuristic fallback"}

    statuses = [c["status"] for c in claims]
    attributed = any(c["attributed"] for c in claims)
    distortion, verdict, conf = "NONE", "UNVERIFIED", 0.4
    why = "No primary source could confirm or refute the claims, so the verdict stays Unverified."
    if "REFUTED" in statuses:
        verdict, conf, distortion = "FALSE", 0.9, "FABRICATED"
        why = "A fact-checking organization has already rated at least one claim as false."
    elif claims and statuses.count("VERIFIED") == len(claims):
        verdict, conf = "TRUE", 0.85
        why = "Every extracted claim matches an independent fact-check."
    elif prov["impostor"]:
        verdict, conf, distortion = "MISLEADING", 0.8, "IMPOSTOR"
        why = "The domain closely resembles an established outlet, which suggests impersonation."
    elif p_fake >= 0.9 and risk >= 0.2:
        verdict, conf, distortion = "MISLEADING", round(min(0.9, max(0.65, p_fake - 0.05)), 2), "MISLEADING"
        why = "The wording matches known fake stories and shows manipulation markers; no primary source has refuted it yet."
    elif p_fake <= 0.1 and attributed and risk < 0.15:
        verdict, conf = "MOSTLY_TRUE", 0.72
        why = "Named sourcing and neutral wording match credible reporting; not independently corroborated here."
    if temp == "OUTDATED_RECYCLED" and verdict == "UNVERIFIED":
        verdict, distortion, conf = "MISLEADING", "FALSE_CONTEXT", 0.7
        why = "An older event appears to be presented as current news."

    steps = [
        ("1 Claim decomposition", "done", f"{len(claims)} factual claims extracted"),
        ("2 Source and provenance", "warn" if prov["impostor"] or not url else "done",
         prov["origin"] + (" · " + "; ".join(prov["notes"]) if prov["notes"] else "")),
        ("3 Lateral reading", "done" if checked else "skip",
         "Fact-check database queried" if checked else "Skipped: set GOOGLE_FACTCHECK_KEY"),
        ("4 Temporal alignment", "warn" if temp == "OUTDATED_RECYCLED" else "done", temp),
        ("5 Linguistic forensics", "warn" if flags else "done",
         f"{len(flags)} manipulation markers" if flags else "No markers found"),
        ("6 Media forensics", "skip", "No media attached"),
        ("7 Taxonomy", "done", distortion),
        ("8 Verdict calibration", "done", f"{verdict} at {conf:.2f}"),
    ]
    return {
        "claim_summary": claims[0]["statement"] if claims else body[:160],
        "atomic_claims": [{k: c[k] for k in ("statement", "status", "evidence_source")} for c in claims],
        "provenance_audit": {"earliest_origin": prov["origin"], "temporal_alignment": temp, "media_integrity": "NOT_APPLICABLE"},
        "verdict": verdict, "distortion_category": distortion, "confidence_score": conf,
        "reasoning_explanation": why,
        "prediction": prediction, "flags": flags,
        "steps": [{"name": a, "status": b, "note": c} for a, b, c in steps],
    }
