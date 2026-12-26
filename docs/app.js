const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const page = document.body.dataset.page;
let STANDALONE = false;
const motionOK = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = ms => new Promise(r => setTimeout(r, motionOK ? ms : 0));

// Where the JSON API lives. Empty means same origin, which is right when Flask
// serves this page. config.js can point it at a deployed backend.
const API_BASE = String(window.VD_API_BASE || '').replace(/\/+$/, '');

async function api(path, body) {
  const r = await fetch(API_BASE + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {'Content-Type': 'application/json'},
    credentials: 'include', // send the session cookie, same origin or not
    body: body ? JSON.stringify(body) : undefined
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Is the Python server running?');
  return d;
}

async function init() {
  let me = null;
  try { me = await api('me'); } catch (e) { STANDALONE = true; }

  // No Python server (GitHub Pages): run the local analysis in the browser.
  if (STANDALONE) {
    if (page === 'login') { location.replace('index.html'); return; }
    ['signin', 'logout'].forEach(id => { const el = $(id); if (el) el.hidden = true; });
    const main = document.querySelector('main');
    // The demo notice belongs on the analyzer only, not on About.
    if (main && page === 'analyzer') {
      const b = document.createElement('div');
      b.className = 'note';
      b.innerHTML = '<p><b>Live demo.</b> Runs entirely in your browser: claims, source audit, dates, wording and verdict. The fact-check lookup and the trained model need the Python server, so this demo uses the heuristic fallback. The README shows how to run the full pipeline.</p>';
      const hero = main.querySelector('.hero');
      main.insertBefore(b, hero ? hero.nextSibling : main.firstChild);
    }
    return;
  }

  if (page === 'login' && me) return location.href = '/index.html';
  if (page === 'analyzer' && !me) return location.href = '/login.html';
  if ($('who')) {
    if (me) { $('who').textContent = me.name; $('logout').hidden = false; }
    else $('signin').hidden = false;
  }
  if (me && $('modelNote') && !me.model_trained)
    $('modelNote').hidden = false;
}

function setupLogin() {
  let mode = 'login';
  const tabs = document.querySelectorAll('.tabs button');
  tabs.forEach(b => b.addEventListener('click', () => {
    mode = b.dataset.mode; tabs.forEach(t => t.classList.toggle('on', t === b));
    $('nameField').hidden = mode === 'login';
    $('submit').querySelector('span:last-child').textContent = mode === 'login' ? 'Sign in' : 'Create account';
    tabs.forEach(t => t.setAttribute('aria-selected', t === b));
    $('err').textContent = '';
  }));
  $('authForm').addEventListener('submit', async e => {
    e.preventDefault(); $('err').textContent = ''; $('submit').disabled = true; $('submit').classList.add('busy');
    try {
      await api(mode, {name: $('name').value, email: $('email').value, password: $('password').value});
      location.href = '/index.html';
    } catch (x) { $('err').textContent = x.message; }
    $('submit').disabled = false; $('submit').classList.remove('busy');
  });
}

const SAMPLES = {
  fake: {headline: 'SHOCKING miracle cure doctors HATE', text: "SHOCKING!!! Doctors HATE this one weird trick. The mainstream media doesn't want you to know the hidden truth about the miracle cure BIG PHARMA is hiding! It is 100% guaranteed to work for everyone. SHARE THIS NOW before it's deleted!!!"},
  real: {headline: 'Council approves road repair budget', text: "The city council voted 7–2 on Tuesday to approve a $4.2 million budget for road repairs, according to a statement from the mayor's office. A spokesperson said work will begin in March 2027 and will finish within eight months. Council member Dana Ruiz told reporters the plan follows an engineering report published in October."}
};

const verdictClass = v => ({TRUE:'c-good', MOSTLY_TRUE:'c-good', MISLEADING:'c-warn', FALSE:'c-bad', SATIRE:'c-neu', UNVERIFIED:'c-neu'}[v] || 'c-neu');
const statusClass = s => ({VERIFIED:'c-good', REFUTED:'c-bad'}[s] || 'c-neu');

function render(r) {
  const p = r.prediction, pct = Math.round(p.fake_probability * 100), fake = p.label === 'LIKELY FAKE';
  $('result').innerHTML = `
    <div class="gauge ${fake ? 'is-fake' : 'is-real'}"><svg viewBox="0 0 200 110" role="img" aria-label="Fake probability ${pct} percent">
      <path class="arc bg" d="M10 100 A90 90 0 0 1 190 100" pathLength="283"/>
      <path class="arc fg" id="fg" d="M10 100 A90 90 0 0 1 190 100" pathLength="283"/></svg>
      <div class="num">${pct}%</div></div>
    <p class="cap">chance this text is fake · ${esc(p.source)}</p>
    <div class="verdict"><span class="stamp ${fake ? 'c-bad' : 'c-good'}">${p.label}</span>
      <span class="chip ${verdictClass(r.verdict)}">${r.verdict.replace('_', ' ')} · ${r.confidence_score.toFixed(2)}</span></div>
    <p class="why">${esc(r.reasoning_explanation)}</p>`;
  requestAnimationFrame(() => requestAnimationFrame(() => $('fg').style.strokeDashoffset = 283 - 283 * p.fake_probability));
  countUp($('result').querySelector('.num'), pct);
  $('steps').innerHTML = r.steps.map((s, i) => `<li class="${s.status}" style="animation-delay:${motionOK ? i * 120 : 0}ms"><i></i><div><b>${esc(s.name)}</b><span>${esc(s.note)}</span></div></li>`).join('');
  $('claims').innerHTML = r.atomic_claims.length ? r.atomic_claims.map((c, i) =>
    `<li style="animation-delay:${motionOK ? 200 + i * 90 : 0}ms"><span class="chip ${statusClass(c.status)}">${c.status}</span><br>${esc(c.statement)}</li>`).join('')
    : '<li>No checkable factual claims were found.</li>';
  $('flags').innerHTML = r.flags.length ? r.flags.map((f, i) => `<span class="chip c-warn" style="animation-delay:${motionOK ? 300 + i * 70 : 0}ms">${esc(f)}</span>`).join('') : '<span class="chip c-good">No manipulation markers</span>';
  $('json').textContent = JSON.stringify({claim_summary: r.claim_summary, atomic_claims: r.atomic_claims, provenance_audit: r.provenance_audit, verdict: r.verdict, distortion_category: r.distortion_category, confidence_score: r.confidence_score, reasoning_explanation: r.reasoning_explanation}, null, 2);
  $('out').hidden = false;
}

function setBusy(on) {
  $('go').disabled = on;
  $('go').classList.toggle('busy', on);
  $('golabel').textContent = on ? 'Analyzing…' : 'Analyze';
  $('go').setAttribute('aria-busy', on);
}

function showEmpty() {
  $('result').innerHTML = '<div class="empty"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="27" cy="27" r="16"/><path d="M39 39l14 14"/><path d="M20 27l5 5 9-10"/></svg><b>No story checked yet</b>Add some text, or try one of the examples, and the verdict will appear here.</div>';
}

function updateCount() {
  const t = $('text').value.trim();
  const n = t ? t.split(/\s+/).length : 0;
  $('wc').textContent = n;
  $('hint').textContent = n === 0 ? 'Longer text gives a more reliable read'
    : n < 25 ? 'Short text: the read will be rough'
    : 'Enough text for a reasonable read';
}

function countUp(el, to) {
  if (!el) return;
  if (!motionOK) { el.textContent = to + '%'; return; }
  const t0 = performance.now(), dur = 1100;
  const tick = now => {
    const k = Math.min(1, (now - t0) / dur), eased = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(to * eased) + '%';
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Scroll reveal: sections fade up once as they enter view.
function setupReveal() {
  const items = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window) || !motionOK) { items.forEach(i => i.classList.add('in')); return; }
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), {threshold: 0.12});
  items.forEach(i => io.observe(i));
}

function setupAnalyzer() {
  $('go').addEventListener('click', async () => {
    $('err').textContent = '';
    const payload = {headline: $('headline').value, url: $('url').value, text: $('text').value};
    if (!payload.text.trim()) {
      $('err').textContent = 'Paste some text first, or try one of the examples.';
      $('text').focus();
      return;
    }
    setBusy(true);
    $('result').innerHTML = '<div class="skel" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';
    $('out').hidden = true;
    try {
      const started = Date.now();
      const result = STANDALONE
        ? Engine.analyze(payload.text, payload.headline, payload.url)
        : await api('analyze', payload);
      // The local engine answers instantly. A short minimum keeps the loading
      // state readable instead of flashing, and is skipped for reduced motion.
      await sleep(Math.max(0, 650 - (Date.now() - started)));
      render(result);
      if (window.innerWidth < 820) $('result').scrollIntoView({behavior: motionOK ? 'smooth' : 'auto', block: 'start'});
    }
    catch (x) {
      showEmpty();
      $('err').textContent = x.message;
      if (/sign in/i.test(x.message)) location.href = '/login.html';
    }
    setBusy(false);
  });
  $('clear').addEventListener('click', () => {
    ['headline', 'url', 'text'].forEach(i => $(i).value = '');
    $('out').hidden = true; $('err').textContent = ''; showEmpty(); updateCount();
  });
  $('text').addEventListener('input', updateCount);
  // Ctrl or Cmd + Enter analyses from the keyboard.
  $('text').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') $('go').click(); });
  document.querySelectorAll('[data-s]').forEach(b => b.addEventListener('click', () => {
    const s = SAMPLES[b.dataset.s]; $('headline').value = s.headline; $('text').value = s.text; $('url').value = '';
    $('err').textContent = ''; updateCount();
    document.querySelectorAll('[data-s]').forEach(x => x.setAttribute('aria-pressed', x === b));
  }));
  updateCount();
}

if ($('logout')) $('logout').addEventListener('click', async () => { await api('logout', {}); location.href = '/login.html'; });
if (page === 'login') setupLogin();
if (page === 'analyzer') setupAnalyzer();
setupReveal();
init();
