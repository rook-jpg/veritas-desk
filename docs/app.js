const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const page = document.body.dataset.page;
let STANDALONE = false;

async function api(path, body) {
  const r = await fetch('/api/' + path, {method: body ? 'POST' : 'GET', headers: {'Content-Type': 'application/json'}, body: body ? JSON.stringify(body) : undefined});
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
    if (main) {
      const b = document.createElement('div');
      b.className = 'note';
      b.style.marginBottom = '20px';
      b.innerHTML = '<p><b>Live demo.</b> This page runs the analysis in your browser: claim extraction, source audit, temporal check, linguistic forensics and verdict. The Google Fact Check lookup and the trained model need the Python server, so this demo uses the heuristic fallback. The README shows how to run the full pipeline locally.</p>';
      main.insertBefore(b, main.firstChild);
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
    $('submit').textContent = mode === 'login' ? 'Sign in' : 'Create account';
    $('err').textContent = '';
  }));
  $('authForm').addEventListener('submit', async e => {
    e.preventDefault(); $('err').textContent = ''; $('submit').disabled = true;
    try {
      await api(mode, {name: $('name').value, email: $('email').value, password: $('password').value});
      location.href = '/index.html';
    } catch (x) { $('err').textContent = x.message; }
    $('submit').disabled = false;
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
  const color = fake ? 'var(--bad)' : 'var(--good)';
  $('result').innerHTML = `
    <div class="gauge"><svg viewBox="0 0 200 110" role="img" aria-label="Fake probability ${pct} percent">
      <path class="arc bg" d="M10 100 A90 90 0 0 1 190 100" pathLength="283"/>
      <path class="arc fg" id="fg" d="M10 100 A90 90 0 0 1 190 100" pathLength="283" style="stroke:${color}"/></svg>
      <div class="num">${pct}%</div></div>
    <p class="cap">chance this text is fake · ${esc(p.source)}</p>
    <div class="verdict"><span class="chip ${fake ? 'c-bad' : 'c-good'}">${p.label}</span>
      <span class="chip ${verdictClass(r.verdict)}">${r.verdict.replace('_', ' ')} · ${r.confidence_score.toFixed(2)}</span></div>
    <p class="why">${esc(r.reasoning_explanation)}</p>`;
  requestAnimationFrame(() => requestAnimationFrame(() => $('fg').style.strokeDashoffset = 283 - 283 * p.fake_probability));
  $('steps').innerHTML = r.steps.map(s => `<li class="${s.status}"><i></i><div><b>${esc(s.name)}</b><span>${esc(s.note)}</span></div></li>`).join('');
  $('claims').innerHTML = r.atomic_claims.length ? r.atomic_claims.map(c =>
    `<li><span class="chip ${statusClass(c.status)}">${c.status}</span><br>${esc(c.statement)}</li>`).join('')
    : '<li>No checkable factual claims were found.</li>';
  $('flags').innerHTML = r.flags.length ? r.flags.map(f => `<span class="chip c-warn">${esc(f)}</span>`).join('') : '<span class="chip c-good">No manipulation markers</span>';
  $('json').textContent = JSON.stringify({claim_summary: r.claim_summary, atomic_claims: r.atomic_claims, provenance_audit: r.provenance_audit, verdict: r.verdict, distortion_category: r.distortion_category, confidence_score: r.confidence_score, reasoning_explanation: r.reasoning_explanation}, null, 2);
  $('out').hidden = false;
}

function setupAnalyzer() {
  $('go').addEventListener('click', async () => {
    $('err').textContent = ''; $('go').disabled = true; $('go').textContent = 'Analyzing…';
    const payload = {headline: $('headline').value, url: $('url').value, text: $('text').value};
    try {
      const result = STANDALONE
        ? Engine.analyze(payload.text, payload.headline, payload.url)
        : await api('analyze', payload);
      render(result);
    }
    catch (x) { $('err').textContent = x.message; if (/sign in/i.test(x.message)) location.href = '/login.html'; }
    $('go').disabled = false; $('go').textContent = 'Analyze';
  });
  $('clear').addEventListener('click', () => { ['headline', 'url', 'text'].forEach(i => $(i).value = ''); $('out').hidden = true; $('err').textContent = ''; });
  document.querySelectorAll('[data-s]').forEach(b => b.addEventListener('click', () => {
    const s = SAMPLES[b.dataset.s]; $('headline').value = s.headline; $('text').value = s.text; $('url').value = '';
  }));
}

if ($('logout')) $('logout').addEventListener('click', async () => { await api('logout', {}); location.href = '/login.html'; });
if (page === 'login') setupLogin();
if (page === 'analyzer') setupAnalyzer();
init();
