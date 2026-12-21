/* Browser port of backend/pipeline.py, used by the static demo.
 *
 * Covers steps 1, 2, 4, 5, 7 and 8 of the pipeline: claim extraction, source
 * audit, temporal check, linguistic forensics, taxonomy and verdict. Steps 3
 * (Google Fact Check) and 6 (media forensics) need a server and an API key, so
 * they are reported as skipped rather than faked.
 *
 * The trained scikit-learn model cannot run here either, so the prediction uses
 * the same heuristic fallback the Flask app uses when model.joblib is missing.
 */
(function (global) {
  'use strict';

  var TRUSTED = ["reuters.com", "apnews.com", "bbc.com", "bbc.co.uk", "nytimes.com",
    "washingtonpost.com", "theguardian.com", "npr.org", "aljazeera.com", "bloomberg.com",
    "wsj.com", "who.int", "cdc.gov", "nih.gov", "nasa.gov", "un.org", "europa.eu", "gov.uk"];
  var ODD_TLDS = [".xyz", ".top", ".click", ".buzz", ".info", ".co.com"];

  var RULES = [
    ["Emotional or outrage wording", /\b(shocking|unbelievable|miracle|bombshell|explosive|outrageous|horrifying|devastating|insane|disgusting|terrifying|slams|destroys)\b/gi, 0.06, 0.24],
    ["Conspiracy framing", /(they (don['\u2019]t|do not) want you to know|mainstream media|cover[- ]?up|wake up|hidden truth|deep state|hoax|globalists?|sheeple|big pharma)/gi, 0.12, 0.30],
    ["Coercive urgency", /(share (this )?(now|before)|forward this|before it['\u2019]?s (deleted|banned)|going viral|must see|spread the word)/gi, 0.10, 0.20],
    ["Clickbait phrasing", /(you won['\u2019]?t believe|doctors hate|one weird trick|what happens next)/gi, 0.10, 0.20],
    ["Absolute claims", /\b(always|never|everyone|nobody|100%|guaranteed|proven|every single)\b/gi, 0.03, 0.12],
    ["Vague attribution", /(sources say|experts say|people are saying|many people|reportedly|allegedly|insiders|they say)/gi, 0.08, 0.24]
  ];
  var ATTRIB = /(according to|said in a statement|told reporters|press release|study published|peer-reviewed|spokesperson|official data|confirmed by|reported by)/i;
  var OPINION = /\b(i think|i believe|in my opinion|should|must|best|worst|terrible|beautiful)\b/i;
  var MONTHS = "(january|february|march|april|may|june|july|august|september|october|november|december)";

  function hits(rx, s) { var m = s.match(rx); return m ? m.length : 0; }

  function similarity(a, b) {
    if (!a.length || !b.length) return 0;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return 1 - prev[b.length] / Math.max(a.length, b.length);
  }

  function decompose(text) {
    var claims = [];
    var sentences = text.trim().split(/(?<=[.!?])\s+/);
    for (var i = 0; i < sentences.length; i++) {
      var s = sentences[i];
      if (s.split(/\s+/).filter(Boolean).length < 5) continue;
      if (OPINION.test(s)) continue;
      var hasFact = /\d/.test(s) || /[a-z,;:]\s+[A-Z][a-z]/.test(s);
      if (!hasFact) continue;
      var when = s.match(new RegExp("\\b(19|20)\\d{2}\\b|" + MONTHS, "i"));
      claims.push({
        statement: s.slice(0, 240),
        when: when ? when[0] : null,
        attributed: ATTRIB.test(s),
        status: "UNVERIFIED",
        evidence_source: "No primary source checked"
      });
      if (claims.length === 8) break;
    }
    return claims;
  }

  function provenance(url) {
    if (!url) return { origin: "Unknown (no URL supplied)", trusted: false, impostor: false, notes: [] };
    var host = "";
    try {
      host = (new URL(url.indexOf("//") > -1 ? url : "//" + url, "https://invalid.local").hostname || "").toLowerCase();
    } catch (e) {
      host = String(url).toLowerCase();
    }
    if (host.indexOf("www.") === 0) host = host.slice(4);
    var notes = [], trusted = false, impostor = false;
    if (TRUSTED.some(function (t) { return host === t || host.slice(-(t.length + 1)) === "." + t; })) {
      trusted = true;
    } else {
      var core = host.split(".")[0];
      for (var i = 0; i < TRUSTED.length; i++) {
        var t = TRUSTED[i], tcore = t.split(".")[0];
        if (similarity(host, t) >= 0.82 || (tcore.length >= 5 && core.indexOf(tcore) > -1)) {
          impostor = true;
          notes.push("Domain resembles " + t);
          break;
        }
      }
      if (ODD_TLDS.some(function (x) { return host.slice(-x.length) === x; })) {
        notes.push("Unusual top-level domain");
      }
    }
    return { origin: host || url, trusted: trusted, impostor: impostor, notes: notes };
  }

  function temporal(text) {
    var years = (text.match(/\b(?:19|20)\d{2}\b/g) || []).map(Number);
    if (!years.length) return "UNCONFIRMED";
    var now = new Date().getFullYear();
    if (Math.max.apply(null, years) < now - 1 && /\b(breaking|just in|today|this week|right now)\b/i.test(text)) {
      return "OUTDATED_RECYCLED";
    }
    return "MATCH";
  }

  function forensics(text, headline, body) {
    var flags = [], risk = 0, i;
    for (i = 0; i < RULES.length; i++) {
      var label = RULES[i][0], n = hits(RULES[i][1], text);
      if (n) { risk += Math.min(n * RULES[i][2], RULES[i][3]); flags.push(label + " (" + n + ")"); }
    }
    var words = text.split(/\s+/).filter(Boolean);
    var caps = hits(/\b[A-Z]{3,}\b/g, text);
    if (words.length && caps / words.length > 0.08) {
      risk += 0.12;
      flags.push("Heavy ALL-CAPS use (" + caps + " words)");
    }
    var ex = (text.match(/!/g) || []).length;
    if (ex > 2) {
      risk += Math.min((ex - 2) * 0.03, 0.10);
      flags.push("Repeated exclamation marks (" + ex + ")");
    }
    if (headline && body) {
      var hw = {}, bw = {}, shared = 0, total = 0;
      (headline.toLowerCase().match(/[a-z]{4,}/g) || []).forEach(function (w) { hw[w] = 1; });
      (body.toLowerCase().match(/[a-z]{4,}/g) || []).forEach(function (w) { bw[w] = 1; });
      for (var w in hw) { total++; if (bw[w]) shared++; }
      if (total && shared / total < 0.25) {
        risk += 0.15;
        flags.push("Headline does not match body text");
      }
    }
    return { flags: flags, risk: Math.min(risk, 1) };
  }

  function analyze(text, headline, url) {
    headline = headline || "";
    url = url || "";
    var body = String(text || "").trim();
    var full = headline ? headline + ". " + body : body;

    var claims = decompose(full);
    var prov = provenance(url);
    var temp = temporal(full);
    var f = forensics(full, headline, body);
    var flags = f.flags, risk = f.risk;

    var pFake = Math.min(0.9, 0.2 + risk);
    var prediction = {
      label: pFake >= 0.5 ? "LIKELY FAKE" : "LIKELY REAL",
      fake_probability: Math.round(pFake * 1000) / 1000,
      source: "heuristic fallback (browser)"
    };

    var statuses = claims.map(function (c) { return c.status; });
    var attributed = claims.some(function (c) { return c.attributed; });
    var distortion = "NONE", verdict = "UNVERIFIED", conf = 0.4;
    var why = "No primary source could confirm or refute the claims, so the verdict stays Unverified.";

    if (statuses.indexOf("REFUTED") > -1) {
      verdict = "FALSE"; conf = 0.9; distortion = "FABRICATED";
      why = "A fact-checking organization has already rated at least one claim as false.";
    } else if (claims.length && statuses.filter(function (s) { return s === "VERIFIED"; }).length === claims.length) {
      verdict = "TRUE"; conf = 0.85;
      why = "Every extracted claim matches an independent fact-check.";
    } else if (prov.impostor) {
      verdict = "MISLEADING"; conf = 0.8; distortion = "IMPOSTOR";
      why = "The domain closely resembles an established outlet, which suggests impersonation.";
    } else if (pFake >= 0.9 && risk >= 0.2) {
      verdict = "MISLEADING";
      conf = Math.round(Math.min(0.9, Math.max(0.65, pFake - 0.05)) * 100) / 100;
      distortion = "MISLEADING";
      why = "The wording matches known fake stories and shows manipulation markers; no primary source has refuted it yet.";
    } else if (pFake <= 0.1 && attributed && risk < 0.15) {
      verdict = "MOSTLY_TRUE"; conf = 0.72;
      why = "Named sourcing and neutral wording match credible reporting; not independently corroborated here.";
    }
    if (temp === "OUTDATED_RECYCLED" && verdict === "UNVERIFIED") {
      verdict = "MISLEADING"; distortion = "FALSE_CONTEXT"; conf = 0.7;
      why = "An older event appears to be presented as current news.";
    }

    return {
      claim_summary: claims.length ? claims[0].statement : body.slice(0, 160),
      atomic_claims: claims.map(function (c) {
        return { statement: c.statement, status: c.status, evidence_source: c.evidence_source };
      }),
      provenance_audit: {
        earliest_origin: prov.origin,
        temporal_alignment: temp,
        media_integrity: "NOT_APPLICABLE"
      },
      verdict: verdict,
      distortion_category: distortion,
      confidence_score: conf,
      reasoning_explanation: why,
      prediction: prediction,
      flags: flags,
      steps: [
        { name: "1 Claim decomposition", status: "done", note: claims.length + " factual claims extracted" },
        { name: "2 Source and provenance", status: (prov.impostor || !url) ? "warn" : "done",
          note: prov.origin + (prov.notes.length ? " \u00b7 " + prov.notes.join("; ") : "") },
        { name: "3 Lateral reading", status: "skip", note: "Skipped: needs the Python server and a fact-check API key" },
        { name: "4 Temporal alignment", status: temp === "OUTDATED_RECYCLED" ? "warn" : "done", note: temp },
        { name: "5 Linguistic forensics", status: flags.length ? "warn" : "done",
          note: flags.length ? flags.length + " manipulation markers" : "No markers found" },
        { name: "6 Media forensics", status: "skip", note: "No media attached" },
        { name: "7 Taxonomy", status: "done", note: distortion },
        { name: "8 Verdict calibration", status: "done", note: verdict + " at " + conf.toFixed(2) }
      ]
    };
  }

  global.Engine = { analyze: analyze };
})(window);
