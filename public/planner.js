// AASECT Certification Investment Planner (browser). Calculations run locally on every change.
import { plan, money, round2 } from './planner-engine.js';

const $app = document.getElementById('planner');
const $bar = document.getElementById('summary-bar');
const STORE = 'nwioi-planner-v1';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (n) => `${round2(n)} hour${round2(n) === 1 ? '' : 's'}`;

let cfg = null;
const freshDetail = () => ({ unit: 'hours', academicCore: '', academicSkills: '', aasectCore: '', aasectSkills: '', otherCore: '', otherSkills: '' });
const fresh = () => ({
  path: null,
  edu: { mode: 'simple', core: 0, coreLive: 0, skills: 0, skillsLive: 0, detail: freshDetail() },
  includeSup: false,
  sup: { individual: 0, group: 0, primary: 0, exception: false, individualRate: '', groupRate: '', groupMode: 'hour', sessionHours: '', useArrangement: false },
  sar: { done: false, budget: '' },
  open: {},
});
let state = fresh();
const load = () => { try { const s = JSON.parse(sessionStorage.getItem(STORE)); if (s && typeof s === 'object') state = { ...fresh(), ...s, edu: { ...fresh().edu, ...s.edu, detail: { ...freshDetail(), ...(s.edu?.detail || {}) } }, sup: { ...fresh().sup, ...s.sup }, sar: { ...fresh().sar, ...s.sar }, open: s.open || {} }; } catch { /* storage unavailable */ } };
const save = () => { try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch { /* storage unavailable */ } };

const P = () => cfg.paths.find((p) => p.path === state.path);
const defaults = () => cfg.supervision.defaults;
const sessionDefault = () => defaults().groupSessionHours[state.path] ?? defaults().groupSessionHours.default;
const rateOr = (v, d) => (v === '' || v === null || v === undefined ? d : v);
function engineInput() {
  return {
    education: state.edu,
    includeSupervision: state.includeSup,
    supervision: {
      ...state.sup,
      individualRate: rateOr(state.sup.individualRate, defaults().individualPerHour),
      groupRate: rateOr(state.sup.groupRate, defaults().groupPerHour),
      sessionHours: rateOr(state.sup.sessionHours, sessionDefault()),
    },
    sar: state.sar,
  };
}
const compute = () => plan(P(), cfg, engineInput());

// ---------------------------------------------------------------- building blocks
const det = (id, summary, body, cls = '') => `<details class="explain ${cls}" id="${id}" ${state.open[id] ? 'open' : ''}><summary>${summary}</summary><div class="explain-body">${body}</div></details>`;
function slider(id, key, label, max, value, hint = '', step = 1, suffix = `of ${max}`) {
  return `<div class="slider" data-slider="${key}">
    <div class="slider-head"><label for="${id}">${label}</label>
      <span class="slider-val"><input type="number" class="slider-num" id="${id}-num" data-key="${key}" min="0" max="${max}" step="${step}" inputmode="decimal" value="${value}" aria-label="${esc(label.replace(/<[^>]+>/g, ''))} (hours)"> <span class="muted small" data-suffix="${key}">${suffix}</span></span></div>
    <input type="range" id="${id}" data-key="${key}" min="0" max="${max}" step="${step}" value="${value}">
    ${hint ? `<p class="small muted slider-hint">${hint}</p>` : ''}
  </div>`;
}
const bar = (segments, label) => `<div class="pbar" role="img" aria-label="${esc(label)}">${segments.filter((s) => s.v > 0).map((s) => `<span class="pbar-seg ${s.cls}" style="width:${Math.max(0, Math.min(100, s.v))}%"></span>`).join('')}</div>`;

// ---------------------------------------------------------------- page
function render() {
  const p = state.path ? P() : null;
  $app.innerHTML = `
  <section class="hero">
    <p class="kicker">Free planning tool · No account or email needed</p>
    <h1>AASECT Certification Investment Planner</h1>
    <p class="subtitle">Your Education. Your Pathway. Your Savings.</p>
    <p class="lede">You’ve already invested in your education and professional development. Discover how your previous training may count toward AASECT certification, avoid unnecessary coursework, and estimate your remaining financial investment.</p>
    ${cfg.preview ? '<p class="preview-note">Preview for review. Not yet published.</p>' : ''}
  </section>

  <section class="card step" aria-labelledby="path-h">
    <div class="step-head"><h2 id="path-h">Choose your certification pathway</h2>
      ${p ? '<button type="button" class="link-btn" data-reset data-testid="start-over">Start over</button>' : ''}</div>
    <div class="path-grid" role="radiogroup" aria-labelledby="path-h">
      ${cfg.paths.map((x) => `<label class="path-card"><input type="radio" name="path" value="${x.path}" ${state.path === x.path ? 'checked' : ''}><span class="path-name">${esc(x.name)}</span><span class="small muted">${x.supervision.total} supervision hours · ${x.supervision.minMonths}+ months</span></label>`).join('')}
    </div>
  </section>

  ${p ? `
  ${educationSection(p)}
  ${supervisionSection(p)}
  ${sarSection()}
  <section class="card summary" id="summary" aria-labelledby="sum-h"><h2 id="sum-h">Your estimated remaining investment</h2><div id="summary-body" aria-live="polite"></div></section>
  ${ctaSection()}
  ${det('sources', `Official AASECT sources (checked ${esc(cfg.checkedLabel)})`, `<ul class="small">${p.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join('')}</ul><p class="small muted">Requirements were checked against the official AASECT pages on ${esc(cfg.checkedLabel)} (requirements version ${esc(p.version)}). Applicants are held to the requirements in effect when they sign a supervision contract.</p>`)}
  ` : '<p class="muted center pick-prompt">Choose a pathway to start. It takes about three minutes.</p>'}
  `;
  if (p) update();
  else renderBar(null);
}

function educationSection(p) {
  const e = state.edu, simple = e.mode !== 'detailed';
  return `<section class="card step" aria-labelledby="edu-h">
    <div class="step-head"><h2 id="edu-h"><span class="step-n">1</span> Your previous education</h2></div>
    <p class="small muted">Slide to the hours you’ve already completed that may count. Rough numbers are fine.</p>
    <div id="edu-sliders" class="${simple ? '' : 'is-derived'}">
      ${slider('core', 'core', 'Core Knowledge Areas (CKA)', p.core.total, e.core, simple ? '' : 'Calculated from your detailed entry below.')}
      ${slider('coreLive', 'coreLive', 'Of those, live hours', p.core.total, e.coreLive, 'In person or live online.', 1, `${p.core.live} needed`)}
      ${slider('skills', 'skills', esc(p.skills.label), p.skills.total, e.skills, simple ? '' : 'Calculated from your detailed entry below.')}
      <label class="toggle small verify"><input type="checkbox" data-skills-verified ${e.skillsVerified ? 'checked' : ''}> My skills training has been verified as eligible for this pathway</label>
      ${slider('skillsLive', 'skillsLive', 'Of those, live hours', p.skills.total, e.skillsLive, 'In person or live online.', 1, `${p.skills.live} needed`)}
    </div>
    ${det('detail', 'Enter by source instead (optional)', detailEntry(p), 'detail')}
    <div id="edu-results"></div>
    ${det('how-counts', 'How AASECT counts previous education', `<ul class="small">
      <li>College and graduate coursework counts hour for hour: a 3-credit semester course is 45 hours.</li>
      <li>AASECT-approved continuing education counts hour for hour.</li>
      <li>CE from other certifying bodies (such as APA, NCHEC or ACCME) counts at half value: 2 credits = 1 hour.</li>
      <li>Core Knowledge and skills training are counted separately. The same hour can’t count in both.</li>
      <li>Live (synchronous) means in person or live online. ${p.core.live} of the ${p.core.total} Core Knowledge hours and ${p.skills.live} of the ${p.skills.total} skills hours must be live.</li>
    </ul>`)}
    ${det('review', 'Requirements that need individual review', `<p class="small">The planner can’t check these. An admissions review or AASECT will:</p><ul class="small">${p.review.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`)}
  </section>`;
}

function detailEntry(p) {
  const d = state.edu.detail;
  const row = (key, label, hint) => `<tr><th scope="row">${label}<span class="small muted">${hint}</span></th>
      <td><input type="number" min="0" step="0.5" inputmode="decimal" data-detail="${key}Core" value="${esc(d[key + 'Core'])}" aria-label="${esc(label)}: Core Knowledge" placeholder="0"></td>
      <td><input type="number" min="0" step="0.5" inputmode="decimal" data-detail="${key}Skills" value="${esc(d[key + 'Skills'])}" aria-label="${esc(label)}: skills training" placeholder="0"></td></tr>`;
  return `<p class="small">Enter hours by where you earned them. The sliders above then show what AASECT would count, so nothing is counted twice.</p>
    <div class="unit seg" role="radiogroup" aria-label="Academic units"><span class="small">Academic coursework in</span>
      ${[['hours', 'class hours'], ['credits', 'semester credits']].map(([k, l]) => `<label><input type="radio" name="unit" value="${k}" ${d.unit === k ? 'checked' : ''}> ${l}</label>`).join('')}</div>
    <div class="table-wrap"><table class="detail-table"><thead><tr><th scope="col"><span class="sr-only">Source</span></th><th scope="col">Core Knowledge</th><th scope="col">Skills training</th></tr></thead><tbody>
      ${row('academic', 'Academic or graduate coursework', d.unit === 'credits' ? ' · 1 credit = 15 hours' : ' · hour for hour')}
      ${row('aasect', 'AASECT-approved CE', ' · hour for hour')}
      ${row('other', 'Non-AASECT CE', ' · Core Knowledge at half value; skills held for review')}
    </tbody></table></div>
    <p class="small"><button type="button" class="link-btn" id="use-sliders" data-mode="simple" ${state.edu.mode === 'detailed' ? '' : 'hidden'}>Use the sliders instead</button></p>`;
}

function supervisionSection(p) {
  const sp = p.supervision, d = defaults();
  const R = state.sup.exception && sp.exception ? sp.exception : sp;
  // Keep completed hours within what AASECT allows for this pathway.
  state.sup.individual = Math.min(state.sup.individual, R.total);
  state.sup.group = Math.min(state.sup.group, R.groupMax);
  state.sup.primary = Math.min(state.sup.primary, state.sup.individual);
  const s = state.sup;
  const arr = cfg.supervision.educatorArrangement;
  return `<section class="card step" aria-labelledby="sup-h">
    <div class="step-head"><h2 id="sup-h"><span class="step-n">2</span> Your supervision <span class="optional">optional</span></h2></div>
    <label class="toggle"><input type="checkbox" data-include-sup ${state.includeSup ? 'checked' : ''}> Include supervision in my estimate</label>
    <div id="sup-body" ${state.includeSup ? '' : 'hidden'}>
      <p class="small">Your supervisor should be someone who aligns with your professional goals, learning style and areas of interest. ${p.path === 'sexuality_educator' ? '' : 'You are not required to purchase supervision through NWIOI for the Counselor or Therapist pathways.'}</p>
      <p class="small muted" data-testid="sup-rule">AASECT requires <strong>${R.total} hours</strong> with ${sp.supervisorTypes.length > 1 ? 'an ' + sp.supervisorTypes.join(' or an ') : 'an ' + esc(sp.supervisorTypes[0])}: ${R.primaryMin && R.primaryMin === R.individualMin ? `at least ${R.individualMin} individual hours with your primary supervisor` : `at least ${R.individualMin} individual${R.primaryMin ? ` (${R.primaryMin} of them with your primary supervisor)` : ''}`}, and no more than ${R.groupMax} group hours count, over at least ${sp.minMonths} months${sp.maxPerMonth ? ` (up to ${sp.maxPerMonth} hours a month)` : ''}.</p>
      ${sp.exception ? `<label class="toggle small"><input type="checkbox" data-sup-flag="exception" ${s.exception ? 'checked' : ''}> I have ${esc(sp.exception.label)}</label>` : ''}
      <h3 class="sub">Supervision you’ve completed</h3>
      ${slider('supInd', 'individual', 'Individual supervision hours', R.total, s.individual)}
      ${slider('supGrp', 'group', 'Group supervision hours', R.groupMax, s.group, `AASECT counts no more than ${R.groupMax} group hours.`, 0.5, `max ${R.groupMax}`)}
      ${R.primaryMin ? slider('supPrim', 'primary', 'Of those individual hours, with your primary supervisor', s.individual, s.primary, '', 0.5, `of ${s.individual}`) : ''}
      <h3 class="sub">Your expected rates <span class="small muted">· planning assumptions, not NWIOI prices</span></h3>
      <div class="rates">
        <label class="rate"><span>Individual, per hour</span><span class="money-in">$<input type="number" min="0" step="5" inputmode="decimal" data-rate="individualRate" value="${esc(s.individualRate)}" placeholder="${d.individualPerHour}"></span></label>
        <label class="rate"><span>Group, ${s.groupMode === 'session' ? 'per session per student' : 'per hour per student'}</span><span class="money-in">$<input type="number" min="0" step="5" inputmode="decimal" data-rate="groupRate" value="${esc(s.groupRate)}" placeholder="${d.groupPerHour}"></span></label>
        <div class="rate seg" role="radiogroup" aria-label="Group rate unit">${[['hour', 'Per hour'], ['session', 'Per session']].map(([k, l]) => `<label><input type="radio" name="groupMode" value="${k}" ${s.groupMode === k ? 'checked' : ''}> ${l}</label>`).join('')}</div>
        ${s.groupMode === 'session' ? `<label class="rate"><span>Session length (hours)</span><input type="number" min="0.5" step="0.5" inputmode="decimal" data-rate="sessionHours" value="${esc(s.sessionHours)}" placeholder="${sessionDefault()}"></label>` : ''}
      </div>
      ${p.path === arr.path ? `<div class="arrangement" id="arrangement"></div>` : ''}
      <div id="sup-results"></div>
      <p class="small muted">The most economical arrangement isn’t necessarily the best professional or educational fit.</p>
    </div>
  </section>`;
}

function sarSection() {
  const s = state.sar;
  return `<section class="card step" aria-labelledby="sar-h">
    <div class="step-head"><h2 id="sar-h"><span class="step-n">3</span> Sexuality Attitude Reassessment (SAR)</h2></div>
    <label class="toggle"><input type="checkbox" data-sar-done ${s.done ? 'checked' : ''}> I have already completed an eligible Sexuality Attitude Reassessment (SAR).</label>
    <div id="sar-cost" ${s.done ? 'hidden' : ''}><label class="rate"><span>Estimated SAR cost</span><span class="money-in">$<input type="number" min="0" step="25" inputmode="decimal" data-sar-budget value="${esc(s.budget)}" placeholder="${cfg.sar.defaultBudget}"></span></label>
      <p class="small muted">A suggested planning budget. You can complete an eligible, AASECT-approved SAR (at least ${P().sar.hours} hours) through an appropriate provider.</p></div>
  </section>`;
}

function ctaSection() {
  const L = cfg.links;
  return `<section class="card cta-card" aria-labelledby="cta-h">
    <h2 id="cta-h">Your education. Your supervisor. Your certification journey.</h2>
    <ul class="promises"><li>Don’t pay twice for education you’ve already completed.</li><li>Don’t commit to a full program before understanding what you actually need.</li></ul>
    <div class="cta-row">
      <a class="btn primary" href="${esc(L.bookCall)}" target="_blank" rel="noopener" data-testid="cta-book">Book a Free Admissions Call</a>
      <a class="btn" href="${esc(L.offerings)}" target="_blank" rel="noopener" data-testid="cta-offerings">Explore NWIOI’s Educational Offerings</a>
    </div>
    <p class="small"><a href="${esc(L.review)}" target="_blank" rel="noopener" data-testid="cta-review">Request a Review of My Previous Education</a></p>
    <p class="small muted">Your results stay in this browser. Nothing you enter is sent to NWIOI.</p>
  </section>`;
}

// ---------------------------------------------------------------- live results (no inputs re-rendered)
function update() {
  const r = compute(), p = P(), e = r.education, s = r.supervision, sum = r.summary;
  // Sliders that are derived or capped follow the engine.
  if (state.edu.mode === 'detailed') { setSlider('core', e.entered.core, true); setSlider('skills', e.entered.skills, true); }
  const us = $app.querySelector('#use-sliders');
  if (us) us.hidden = state.edu.mode !== 'detailed';
  setLiveMax('coreLive', e.counted.core); setLiveMax('skillsLive', e.counted.skills);

  const pct = (n) => (e.required ? (n / e.required) * 100 : 0);
  // One recommendation, with both routes priced side by side.
  const tuition = money(cfg.pricing.core.tuitionWithTax);
  const book = `<a class="btn primary" href="${esc(cfg.links.bookCall)}" target="_blank" rel="noopener" data-testid="edu-book">Book a Free Admissions Call</a>`;
  let msg;
  if (e.recommendation === 'none') {
    msg = '<p class="rec-msg" data-testid="rec">No education gaps are estimated from what you entered.</p><p class="small" data-testid="rec-detail">You may not need to buy more coursework. Have your transcripts and certificates reviewed to confirm what counts.</p>';
  } else if (e.recommendation === 'core') {
    msg = `<p class="rec-kicker">Recommended</p><p class="rec-msg" data-testid="rec">Our 99-CEU Core may be a good fit for your remaining educational needs.</p>
      <p class="small" data-testid="rec-detail">It’s the structured “easy button”: one enrollment covering 99 CEUs, including 30 live hours, instead of finding and scheduling individual courses.</p>`;
  } else {
    msg = `<p class="rec-kicker">Recommended</p><p class="rec-msg" data-testid="rec">You may not need a full certification education program. Based on your previous training, an individualized educational pathway may save you both time and money.</p>
      <p class="small" data-testid="rec-detail">À la carte: take only the individual courses you still need.</p>`;
  }
  const routes = e.remaining > 0 ? `<div class="need" data-testid="routes">
      <div class="need-row"><span>99-CEU Core tuition<span class="small muted">including applicable education sales tax</span></span><strong data-testid="core-tuition">${tuition}</strong></div>
      <div class="need-row"><span>Estimated coursework hours still needed<span class="small muted">${e.remainingCore} Core Knowledge · ${e.remainingSkills} skills training · ${e.remainingLive} of them live</span></span><strong data-testid="hours-needed">${h(e.remaining)}</strong></div>
      <div class="need-row"><span>Still needed after the 99-CEU Core<span class="small muted">${e.core.after ? `${e.core.remainingCoreAfter} Core Knowledge · ${e.core.remainingSkillsAfter} skills training` : 'The Core would cover your remaining hours'}</span></span><strong data-testid="hours-after-core">${h(e.core.after)}</strong></div>
      <p class="small">To find out which individual courses you can take and what they’ll cost, book a free admissions call.</p>
      ${book}
    </div>` : '';
  const reviewBox = e.review.length ? `<div class="review-box" data-testid="review"><p class="small"><strong>For review</strong> (AASECT decides):</p><ul class="small">${e.review.map((x) => `<li data-review="${x.key}">${esc(x.text)}</li>`).join('')}</ul></div>` : '';
  $app.querySelector('#edu-results').innerHTML = `
    <div class="edu-progress">
      <div class="pbar-label"><span><strong>${h(e.eligible)}</strong> potentially complete</span><span><strong>${h(e.remaining)}</strong> remaining of ${e.required}</span></div>
      ${bar([{ v: pct(e.eligible), cls: 'done' }, { v: pct(e.remaining), cls: 'todo' }], `${e.eligible} of ${e.required} education hours potentially complete`)}
    </div>
    <div class="tiles">
      <div class="tile"><span class="tile-l">Core Knowledge remaining</span><strong data-testid="rem-core">${h(e.remainingCore)}</strong><span class="small muted">${e.remainingCoreLive} live</span></div>
      <div class="tile"><span class="tile-l">Skills training remaining</span><strong data-testid="rem-skills">${h(e.remainingSkills)}</strong><span class="small muted">${e.remainingSkillsLive} live</span></div>
      <div class="tile"><span class="tile-l">Live hours remaining</span><strong data-testid="rem-live">${h(e.remainingLive)}</strong><span class="small muted">${e.remainingCoreLive} CKA · ${e.remainingSkillsLive} skills</span></div>
      <div class="tile save"><span class="tile-l">Potential savings</span><strong data-testid="edu-savings">${h(e.savingsHours)}</strong><span class="small">you may not need to repeat</span></div>
    </div>
    ${e.notes.map((n) => `<p class="small note" data-testid="edu-note">${esc(n)}</p>`).join('')}
    <div class="rec">${msg}</div>
    ${routes}
    ${reviewBox}
    <p class="small muted" data-testid="aasect-decides">NWIOI provides continuing education. AASECT decides which hours count and awards certification.</p>
    ${det('edu-math', 'How we estimated this', `<ul class="small">
      <li><strong>Potential savings</strong> are the ${h(e.savingsHours)} of your previous education that may count toward the ${e.required} required hours, so you may not need to repeat them. Acceptance of prior education isn’t guaranteed.</li>
      <li><strong>99-CEU Core</strong> (30 live hours, 69 self-paced; ${tuition} including applicable education sales tax): ${e.core.useful} of its 99 CEUs would fill requirements you still have${e.core.after ? `; ${h(e.core.after)} would still be needed after it` : ''}.</li>
      <li><strong>Individual courses:</strong> which ones you can take and what they cost are confirmed with admissions, so they aren’t priced here.</li>
      <li>We recommend the Core when at least ${cfg.pricing.core.fitMinUsefulCeus} of its 99 CEUs would fill requirements you still have, including its live skills training.</li>
    </ul>`)}`;

  // Supervision
  const supR = $app.querySelector('#sup-results');
  if (supR) {
    const sp = p.supervision, T = Math.max(s.required, s.completed.individual + s.completed.groupCounted + s.remaining);
    const w = (n) => (n / T) * 100;
    supR.innerHTML = `
      ${bar([{ v: w(Math.min(s.completed.individual, T)), cls: 'done' }, { v: w(s.completed.groupCounted), cls: 'done2' }, { v: w(s.remainingIndividual), cls: 'todo' }, { v: w(s.remainingGroup), cls: 'todo2' }], 'Supervision completed and recommended remaining hours')}
      <ul class="legend small"><li><i class="done"></i>Completed individual ${s.completed.individual}</li><li><i class="done2"></i>Completed group ${s.completed.groupCounted}${s.completed.groupExcess ? ` (${s.completed.groupExcess} over the group limit)` : ''}</li><li><i class="todo"></i>Remaining individual ${s.remainingIndividual}</li><li><i class="todo2"></i>Remaining group ${s.remainingGroup}</li></ul>
      <table class="rows"><tbody>
        <tr><th scope="row">Remaining individual hours</th><td data-testid="sup-ind">${round2(s.remainingIndividual)}</td></tr>
        <tr><th scope="row">Remaining group hours</th><td data-testid="sup-grp">${round2(s.remainingGroup)}${s.sessions ? ` <span class="small muted">(${s.sessions} session${s.sessions === 1 ? '' : 's'})</span>` : ''}</td></tr>
        ${s.primaryMin ? `<tr><th scope="row">Still needed with your primary supervisor</th><td data-testid="sup-prim">${round2(s.remainingPrimary)}</td></tr>` : ''}
        ${s.usingArrangement ? '' : `<tr><th scope="row">Individual supervision cost</th><td>${money(s.individualCost)}</td></tr><tr><th scope="row">Group supervision cost</th><td>${money(s.groupCost)}</td></tr>`}
        <tr class="total"><th scope="row">Total estimated supervision</th><td data-testid="sup-total">${money(s.total)}</td></tr>
        <tr class="save"><th scope="row">Savings vs. all individual (${money(s.allIndividual)})<span class="small" data-testid="sup-rate-basis">${rateBasis(s)}</span></th><td data-testid="sup-savings">${money(s.savings)}</td></tr>
      </tbody></table>
      <p class="small muted" data-testid="sup-explain">${s.remaining === 0 ? 'Your completed hours may already meet the supervision requirement.' : s.usingArrangement ? 'Using NWIOI’s Sexuality Educator arrangement.' : s.groupCheaper ? `Group hours are used where AASECT allows because they cost less${s.sessions ? `, counting whole sessions (${s.sessions} × ${money(s.sessionRate)})${s.extraSessionHours ? ` including ${h(s.extraSessionHours)} you’d pay for but not need` : ''}` : ` per hour (${money(s.groupHourly)})`}.` : s.remainingIndividual > s.mustBeIndividual ? 'Individual hours cost the same or less than group at these rates (counting whole group sessions), so we recommend individual hours.' : 'The remaining hours must be individual supervision.'}${s.monthsAtMax ? ` At ${sp.maxPerMonth} hours a month, the remaining hours take at least ${s.monthsAtMax} months; the overall ${s.minMonths}-month minimum still applies.` : ` AASECT requires at least ${s.minMonths} months of supervision in total.`}${s.exceptionApplied ? ' The experience exception needs an endorsement of clinical skill history and confirmation with AASECT.' : ''}</p>
      ${s.exceptionPrimaryUnconfirmed ? `<p class="small note" data-testid="exception-primary"><strong>For review:</strong> AASECT doesn’t say whether primary-supervisor hours are required under the experience exception (the standard requirement is ${s.exceptionPrimaryReference} individual hours with your primary supervisor). They aren’t included in this estimate until AASECT confirms. The exception’s other rules (25 hours, at least half individual, ${s.minMonths} months) are included.</p>` : ''}`;
    const ar = $app.querySelector('#arrangement');
    if (ar) {
      const a = cfg.supervision.educatorArrangement;
      ar.innerHTML = `<label class="toggle ${s.arrangementAvailable ? '' : 'is-off'}"><input type="checkbox" data-arrangement ${s.usingArrangement ? 'checked' : ''} ${s.arrangementAvailable ? '' : 'disabled'}> <span><strong>${esc(a.title)}: ${money(a.price)}</strong><br><span class="small">${esc(a.description)}</span>${s.arrangementAvailable ? '' : '<br><span class="small muted">Available as a full arrangement when you haven’t completed supervision yet. Ask admissions about partial plans.</span>'}</span></label>`;
    }
  }

  // Summary
  const savingsLine = (label, v, testid, base) => `<tr class="save"><th scope="row">${label}<span class="small muted">${base}</span></th><td data-testid="${testid}">${money(v)}</td></tr>`;
  $app.querySelector('#summary-body').innerHTML = `
    <table class="rows big"><tbody>
      <tr><th scope="row">Education<span class="small muted">${e.recommendation === 'core' ? '99-CEU Core tuition, including applicable education sales tax' : e.recommendation === 'none' ? 'No education gaps estimated' : 'Individual courses: cost confirmed with admissions'}</span></th><td data-testid="sum-edu">${sum.education === null ? '<span class="muted small">Not priced</span>' : money(sum.education)}</td></tr>
      <tr><th scope="row">Supervision</th><td data-testid="sum-sup">${sum.supervision === null ? '<span class="muted small">Not included</span>' : money(sum.supervision)}</td></tr>
      <tr><th scope="row">SAR</th><td data-testid="sum-sar">${money(sum.sar)}</td></tr>
      <tr class="total"><th scope="row">Total estimated remaining investment</th><td data-testid="sum-total">${money(sum.total)}</td></tr>
    </tbody></table>
    ${sum.educationUnpricedHours ? `<p class="small note" data-testid="edu-unpriced">This total doesn’t include ${h(sum.educationUnpricedHours)} of individual coursework${e.recommendation === 'core' ? ' still needed after the Core' : ''}. <a href="${esc(cfg.links.bookCall)}" target="_blank" rel="noopener">Book a Free Admissions Call</a> to find out which individual courses you can take and what they’ll cost.</p>` : ''}
    ${sum.supervision === null ? '<p class="small note" data-testid="sup-excluded">Supervision isn’t included in this total. AASECT still requires it; add it in step 2 to estimate it.</p>' : ''}
    <div class="savings-box"><h3>Potential savings</h3><table class="rows"><tbody>
      <tr class="save"><th scope="row">Previous education<span class="small muted">hours you may not need to repeat, of ${e.required}</span></th><td data-testid="sum-save-edu">${h(sum.savingsEducationHours)}</td></tr>
      ${state.includeSup ? savingsLine('Optimized supervision', sum.savingsSupervision, 'sum-save-sup', `<span data-testid="sum-rate-basis">${rateBasis(s)}</span>, vs. all remaining supervision individually`) : ''}
    </tbody></table></div>
    <p class="small muted">Estimates for planning only. Prices include 8% education sales tax where it applies. Supervision and SAR figures use your own assumptions. Acceptance of previous education is decided by AASECT.</p>`;
  renderBar(sum);
  save();
}

// "at your rates" only when every rate the figures depend on was entered; otherwise a default was used.
function rateBasis(s) {
  const own = s.ratesUsed.every((k) => state.sup[k] !== '' && state.sup[k] !== null && state.sup[k] !== undefined);
  return own ? 'at your rates' : 'using estimated rates';
}

function setSlider(key, value, disabled) {
  for (const el of $app.querySelectorAll(`[data-key="${key}"]`)) { if (document.activeElement !== el) el.value = round2(value); el.disabled = Boolean(disabled); }
}
function setLiveMax(key, max) {
  for (const el of $app.querySelectorAll(`[data-key="${key}"]`)) el.max = max;
  const v = Math.min(state.edu[key], max);
  if (v !== state.edu[key]) { state.edu[key] = v; setSlider(key, v); }
}

// Compact sticky summary on phones; hidden while typing (keyboard) or when the summary card is on screen.
let summaryVisible = false;
function renderBar(sum) {
  if (!sum) { $bar.hidden = true; document.body.classList.remove('has-bar'); return; }
  $bar.hidden = false;
  document.body.classList.add('has-bar');
  $bar.innerHTML = `<div class="bar-inner"><span><span class="small">Remaining investment</span><strong data-testid="bar-total">${money(sum.total)}</strong></span>
    <span class="bar-save"><span class="small">Potential savings</span><strong data-testid="bar-save">${h(sum.savingsEducationHours)}</strong></span>
    <a class="btn small-btn" href="#summary">Breakdown</a></div>`;
  syncBar();
}
const isField = (el) => el?.matches?.('input[type=number], input[type=text], textarea, select');
function syncBar() { $bar.classList.toggle('is-hidden', summaryVisible || isField(document.activeElement)); }
document.addEventListener('focusin', syncBar);
document.addEventListener('focusout', () => setTimeout(syncBar, 0));
const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { summaryVisible = es.some((x) => x.isIntersecting); syncBar(); }) : null;
const watchSummary = () => { io?.disconnect(); const s = document.getElementById('summary'); if (s) io?.observe(s); };

// ---------------------------------------------------------------- events
const n = (v) => (v === '' ? 0 : Math.max(0, Number(v) || 0));
$app.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.dataset.key) {
    const key = t.dataset.key;
    const supKeys = ['individual', 'group', 'primary'];
    const max = Number(t.max) || Infinity;
    const v = Math.min(n(t.value), max);
    if (t.value !== '' && Number(t.value) !== v) t.value = v; // show the corrected value right away
    if (supKeys.includes(key)) state.sup[key] = v; else state.edu[key] = v;
    for (const el of $app.querySelectorAll(`[data-key="${key}"]`)) if (el !== t) el.value = v;
    if (key === 'individual') {
      for (const el of $app.querySelectorAll('[data-key="primary"]')) el.max = v;
      const suf = $app.querySelector('[data-suffix="primary"]'); if (suf) suf.textContent = `of ${v}`;
      if (state.sup.primary > v) { state.sup.primary = v; setSlider('primary', v); }
    }
    update();
  } else if (t.dataset.detail) {
    state.edu.detail[t.dataset.detail] = t.value === '' ? '' : n(t.value);
    if (state.edu.mode !== 'detailed') { state.edu.mode = 'detailed'; $app.querySelector('#edu-sliders').classList.add('is-derived'); }
    update();
  } else if (t.dataset.rate) { state.sup[t.dataset.rate] = t.value === '' ? '' : n(t.value); update(); }
  else if ('sarBudget' in t.dataset) { state.sar.budget = t.value === '' ? '' : n(t.value); update(); }
});
$app.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.name === 'path') {
    // Pathway-specific answers (skills training, supervision) start fresh; Core Knowledge and SAR carry over.
    const keep = { core: state.edu.core, coreLive: state.edu.coreLive, detail: state.edu.detail, mode: state.edu.mode };
    const prev = state.path;
    state.path = t.value;
    if (prev && prev !== t.value) { state.edu = { ...fresh().edu, ...keep, detail: { ...keep.detail, academicSkills: '', aasectSkills: '', otherSkills: '' } }; state.sup = { ...fresh().sup, individualRate: state.sup.individualRate, groupRate: state.sup.groupRate }; }
    render(); watchSummary();
    $app.querySelector(`input[name="path"][value="${t.value}"]`)?.focus();
  } else if (t.name === 'unit') { state.edu.detail.unit = t.value; update(); }
  else if (t.name === 'groupMode') { state.sup.groupMode = t.value; rerenderSection('sup-h', supervisionSection(P())); }
  else if ('includeSup' in t.dataset) { state.includeSup = t.checked; $app.querySelector('#sup-body').hidden = !t.checked; update(); }
  else if ('skillsVerified' in t.dataset) { state.edu.skillsVerified = t.checked; update(); }
  else if (t.dataset.supFlag) { state.sup[t.dataset.supFlag] = t.checked; rerenderSection('sup-h', supervisionSection(P())); $app.querySelector('[data-sup-flag]')?.focus(); }
  else if ('arrangement' in t.dataset) { state.sup.useArrangement = t.checked; update(); }
  else if ('sarDone' in t.dataset) { state.sar.done = t.checked; $app.querySelector('#sar-cost').hidden = t.checked; update(); }
});
$app.addEventListener('click', (ev) => {
  const t = ev.target.closest('button');
  if (!t) return;
  if ('reset' in t.dataset) {
    state = fresh();
    try { sessionStorage.removeItem(STORE); } catch { /* storage unavailable */ }
    render(); watchSummary();
    window.scrollTo({ top: 0 });
    $app.querySelector('input[name="path"]')?.focus();
  } else if (t.dataset.mode === 'simple') {
    state.edu.mode = 'simple'; state.edu.detail = freshDetail();
    rerenderSection('edu-h', educationSection(P()));
  }
});
$app.addEventListener('toggle', (ev) => { if (ev.target.matches?.('details')) { state.open[ev.target.id] = ev.target.open; save(); } }, true);
function rerenderSection(headingId, html) {
  const sec = $app.querySelector(`#${headingId}`)?.closest('section');
  if (!sec) return;
  const y = window.scrollY;
  sec.outerHTML = html;
  window.scrollTo(0, y);
  update();
}

(async () => {
  try {
    cfg = await (await fetch('/api/planner-config')).json();
    load();
    if (state.path && !cfg.paths.some((p) => p.path === state.path)) state = fresh();
    render(); watchSummary();
    $app.setAttribute('aria-busy', 'false');
  } catch {
    $app.innerHTML = '<div class="card"><p>The planner couldn’t load. Please try again later.</p></div>';
  }
})();
