// Track finder, one short flow:
//   "Build on the training you've already done." → credential → one rough
//   prior-hours estimate (category breakdown optional) → result right below →
//   Core Program and À La Carte as two short rows, with the full comparison and
//   the individual-course builder behind secondary links.
// All pricing comes from POST /api/track-estimate (server-side catalog).
const $main = document.getElementById('finder');
const $bar = document.getElementById('price-bar');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PLANNING_COPY = 'This is a planning estimate. We’ll review your prior training and coursework options together and confirm your NWIOI tuition before you enroll.';
const STORE_KEY = 'nwioi-finder-v8';
const CKA_URL = 'https://www.aasect.org/certification/core-knowledge-areas';
const ACADEMIC_URL = 'https://www.aasect.org/career/academic-qualifications';
const TUITION_OVERRIDE = (() => { try { const v = new URLSearchParams(location.search).get('educatorTuition'); return v && Number(v) > 0 ? Number(v) : null; } catch { return null; } })();
const PLANNING_NOTE = 'NWIOI can help you review your transcripts and CE certificates and identify what you may still need. AASECT makes the final determination about which hours count toward certification.';
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n) => (n <= 10 ? WORDS[n] : String(n));

let config = null;
let result = null;
const freshAla = () => ({ coreCeus: null, skillsCeus: null, sar: null, individualHours: null, groupSessions: null });
const freshAdditional = () => ({ nwioiCeus: null, outsideCost: null });
// mode: null | 'ala' (individual-course builder open)
const freshCollege = () => ({ answer: null, unit: null, amount: null });
const freshCe = () => ({ answer: null, amount: null, approval: null, aasect: null, other: null, unsure: null });
const freshPrior = () => ({ academicUnit: 'hours', academic: null, aasect: null, other: null, uncertain: null, unsure: false });
const fresh = () => ({ path: null, mode: null, prior: freshPrior(), core: null, skills: null, liveCore: null, liveSkills: null, supInd: null, supGrp: null, liveSkillsDone: null, coreFromFollowup: false, includeSupervision: false, sar: null, docs: [], byTrack: {}, pendingTransfer: null, notice: null, additional: freshAdditional(), alaCarte: freshAla() });
let state = fresh();

const deciding = () => state.path === 'deciding';
const pathCfg = () => config.paths.find((p) => p.path === state.path);
const known = (p) => p && p.amount !== null && p.amount !== undefined;
const maxFor = (key) => pathCfg().benchmarks[key];
const hasCategories = () => state.core !== null || state.skills !== null || state.liveCore !== null || state.liveSkills !== null || (state.docs || []).length > 0;
function load() {
  try {
    const s = JSON.parse(sessionStorage.getItem(STORE_KEY));
    if (s) state = { ...fresh(), ...s, prior: { ...freshPrior(), ...(s.prior || {}) }, docs: Array.isArray(s.docs) ? s.docs : [], byTrack: s.byTrack && typeof s.byTrack === 'object' ? s.byTrack : {}, additional: { ...freshAdditional(), ...(s.additional || {}) }, alaCarte: { ...freshAla(), ...(s.alaCarte || {}) } };
  } catch { /* storage unavailable */ }
}
function save() { try { sessionStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* storage unavailable */ } }

// ------------------------------------------------------------------ helpers
function linkHtml(link, label, cls = '', testid = '') {
  const t = testid ? ` data-testid="${testid}"` : '';
  if (!link) return `<span class="${cls} disabled" aria-disabled="true"${t}>${esc(label)} <span class="small">(link coming soon)</span></span>`;
  return `<a class="${cls}" href="${esc(link.url)}" target="_blank" rel="noopener"${t}>${esc(label)}</a>${link.placeholder ? ' <span class="chip warn">Placeholder link · preview</span>' : ''}`;
}
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const openState = {};
const det = (id, summary, body, testid = '', cls = 'expand') => `<details id="${id}" class="${cls}"${openState[id] ? ' open' : ''}${testid ? ` data-testid="${testid}"` : ''}><summary>${summary}</summary>${body}</details>`;
const itemList = (items, testid) => `<ul class="item-list" data-testid="${testid}">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
const draftChip = (on) => (on ? ' <span class="chip warn">Draft · preview only</span>' : '');

function statusText(v) {
  if (v === null || v === undefined) return 'Not answered yet';
  if (v === 'unsure') return 'You’re not sure';
  return `${v} hour${v === 1 ? '' : 's'}`;
}

function hoursQuestion(key, title, hint, max, scaleLabel) {
  const v = state[key];
  const answered = v !== null && v !== undefined, unsure = v === 'unsure';
  const n = typeof v === 'number' ? v : 0;
  return `
  <fieldset class="hours-q ${answered ? '' : 'unanswered'} ${unsure ? 'is-unsure' : ''}" data-q="${key}">
    <legend id="${key}-legend">${esc(title)}</legend>
    <p class="small muted" id="${key}-hint">${hint}</p>
    <div class="slider-row">
      <input type="range" min="0" max="${max}" step="1" value="${unsure ? 0 : n}" id="${key}-range" data-range="${key}"
        aria-labelledby="${key}-legend" aria-describedby="${key}-hint ${key}-status" aria-valuetext="${esc(statusText(v))}">
      <span class="num"><input type="number" inputmode="numeric" min="0" max="${max}" step="1" id="${key}-num" data-num="${key}"
        value="${answered && !unsure ? n : ''}" placeholder="—" aria-label="${esc(title)} (hours)"> <span aria-hidden="true">hours</span></span>
    </div>
    <div class="scale small muted" aria-hidden="true"><span>0</span><span>${max} · ${esc(scaleLabel)}</span></div>
    <div class="between q-foot">
      <span class="q-status small" id="${key}-status" aria-live="polite"><strong>${esc(statusText(v))}</strong></span>
      <span class="row">
        <button type="button" class="chip-btn" data-zero="${key}" aria-pressed="${answered && !unsure && n === 0}">None yet</button>
        <button type="button" class="chip-btn" data-unsure="${key}" aria-pressed="${unsure}">I’m not sure</button>
      </span>
    </div>
  </fieldset>`;
}

const radioGroup = (name, legend, options, value) => `
  <fieldset><legend>${esc(legend)}</legend>
    <div class="seg">${options.map(([k, l]) => `<label><input type="radio" name="${name}" value="${k}" ${value === k ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
  </fieldset>`;

const PAYMENT_NOTE = 'Tuition and payment amounts are estimates. NWIOI will confirm your final tuition and payment schedule with you.';

// Core tuition and payment choices together. Prior training never changes these amounts.
function paymentOptions() {
  const core = result.tracks.core;
  const opts = core.paymentOptions || [];
  if (!opts.length) return '';
  const row = (o) => `<li class="pay-opt" data-testid="pay-${o.key}">
      <span class="pay-name"><strong>${esc(o.label)}</strong>${o.discountPercent ? ` <span class="pay-off" data-testid="pay-${o.key}-basis">${o.discountPercent}% off program tuition (${esc(core.price.display || '')})</span>` : ` <span class="pay-off muted">program tuition (${esc(core.price.display || '')}), no discount</span>`}</span>
      <span class="pay-amt">${o.monthly ? `<strong data-testid="pay-${o.key}-monthly">${esc(o.monthlyDisplay)}</strong><span class="small">/month</span>` : `<strong data-testid="pay-${o.key}-total">${esc(o.totalDisplay)}</strong>`}</span>
      <span class="pay-detail small">${o.monthly ? `<span data-testid="pay-${o.key}-total">${esc(o.totalDisplay)}</span> total${o.finalDisplay ? ` · final payment ${esc(o.finalDisplay)}` : ''}` : 'total, paid once'}</span>
    </li>`;
  return `<div class="payments" data-testid="payments">
    <h4 class="pay-h">Payment plans (program tuition only)</h4>
    <p class="small muted">Discounts apply to program tuition only, not to remaining coursework, SAR or supervision.</p>
    <ul class="pay-list">${opts.map(row).join('')}</ul>
    <p class="small muted" data-testid="payment-note">${esc(PAYMENT_NOTE)} No installment fees.${core.paymentDraft ? ' <span class="chip warn">Draft · preview only</span>' : ''}</p>
    ${equityBlock()}
  </div>`;
}

function equityBlock() {
  const s = result?.scholarship;
  if (!s) return '';
  const pl = s.plan;
  return `<details id="equity" class="equity"${openState.equity ? ' open' : ''} data-testid="scholarship">
    <summary>Equity Scholarship</summary>
    <p class="small">${esc(s.copy)}</p>
    ${pl ? `<p class="small" data-testid="equity-plan"><strong>${s.discountPercent}% off program tuition (${esc(result.tracks.core.price.display || '')}): <span data-testid="equity-total">${esc(pl.totalDisplay)}</span> total</strong>, or ${s.months} monthly payments of <span data-testid="equity-monthly">${esc(pl.monthlyDisplay)}</span>${pl.finalDisplay ? ` (final payment ${esc(pl.finalDisplay)})` : ''}. No added fees.</p>` : ''}
    <p class="small muted">The scholarship rate stands on its own: one tuition discount per enrollment. Availability and eligibility are confirmed by NWIOI.${s.seats ? ` <span data-testid="equity-seats">${plural(s.seats.remaining, 'seat')} remaining${s.seats.year ? ` for ${s.seats.year}` : ''} (admissions record as of ${esc(s.seats.asOf)}).</span>` : ''}</p>
    <div class="row">${linkHtml(s.inquiry, 'Ask about the Equity Scholarship', 'btn', 'equity')} ${linkHtml(s.application, 'Scholarship application form', 'small', 'scholarship-apply')}</div>
  </details>`;
}

// ------------------------------------------------------------------ page one: what you've already learned
const reqOf = (p, key) => p.requirements.find((r) => r.key === key);
function requirementsGuide(p) {
  const b = p.benchmarks;
  const core = reqOf(p, 'core'), tr = reqOf(p, 'training');
  const official = p.sources?.[0];
  const areaList = (q) => `<ol class="areas small" type="A">${(q.areas || []).map((a) => `<li>${esc(a.label)}</li>`).join('')}</ol>`;
  const couples = (tr.conditional || []).find((c) => c.key === 'couples');
  return `
  <section class="guide" data-testid="guide" aria-labelledby="guide-h">
    <h2 id="guide-h" class="guide-h">AASECT education requirements</h2>
    <div class="table-wrap"><table class="guide-table" data-testid="guide-table">
      <thead><tr><th scope="col">Requirement</th><th scope="col">What it means</th></tr></thead>
      <tbody>
        <tr><th scope="row"><strong>${b.core} hours</strong> · Core Knowledge Areas (CKAs)</th><td>What you know about human sexuality. At least <strong>${b.coreLiveMin} hours must be live</strong>, in person or online.</td></tr>
        <tr><th scope="row"><strong>${b.skills} hours</strong> · ${esc(b.trainingLabel)}</th><td>How you apply what you know in <strong>${esc(tr.specificLabel || p.pathName.toLowerCase().replace('sex therapist', 'sex therapy'))}</strong>. At least <strong>${b.skillsLiveMin} hours must be live</strong>, in person or online.</td></tr>
      </tbody>
    </table></div>
    <p class="small sar-note" data-testid="sar-note">Those are the <strong>${b.education} coursework hours</strong>. Separately, AASECT also requires <strong>${b.sarHours} hours of Sexuality Attitude Reassessment (SAR)</strong>, an AASECT-sponsored or approved experience.</p>
    ${det('full-reqs', 'See the full education requirements', `
      <h3 class="small-h">Core Knowledge Areas</h3>
      <p class="small">At least ${core.areaMin} hours in each of the ${core.areas?.length || 17} areas, and no more than ${core.areaMax} hours in any one area count toward the ${b.core}. At least ${b.coreLiveMin} of the ${b.core} hours must be live. Areas G, H, K and L are time sensitive. The same hour can’t count toward both Core Knowledge and skills training.</p>
      ${areaList(core)}
      <h3 class="small-h">${esc(b.trainingLabel)}</h3>
      <p class="small">At least ${tr.areaMin} hours in each content area and no more than ${tr.areaMax} in any one. At least ${b.skillsLiveMin} of the ${b.skills} hours must be live.${tr.specificMin ? ` A portion may be general ${p.path === 'sexuality_educator' ? 'education' : 'counseling'} training, but <strong>at least ${tr.specificMin} hours must be specific to ${esc(tr.specificLabel)}</strong>.` : ''}${couples ? ` If you have no documented graduate or postgraduate training in couples counseling, <strong>${couples.hours} of the ${b.skills} hours must be couples counseling training</strong>.` : ''}</p>
      ${areaList(tr)}
      <p class="small">${linkHtml({ url: CKA_URL }, 'AASECT Core Knowledge Areas', '', 'cka-link')} · ${official ? linkHtml({ url: official.url }, official.title, '', 'official-link') : ''}</p>`, 'full-reqs')}
  </section>`;
}


const ynu = (name, value) => `<div class="seg">${[['yes', 'Yes'], ['no', 'No'], ['unsure', 'I’m not sure']].map(([k, l]) => `<label><input type="radio" name="${name}" value="${k}" ${value === k ? 'checked' : ''}> ${l}</label>`).join('')}</div>`;
const numField = (id, attr, label, value, hint = '', step = '1') => `<div class="field"><label for="${id}">${label}</label>
  <input type="number" id="${id}" ${attr} min="0" step="${step}" inputmode="decimal" value="${value ?? ''}" placeholder="—">${hint ? `<span class="small muted">${hint}</span>` : ''}</div>`;

// Track-specific answers (skills, live skills, supervision) belong to one credential. Common answers
// (prior coursework sources, Core Knowledge, SAR) carry across.
const TRACK_KEYS = ['skills', 'liveSkills', 'liveSkillsDone', 'supInd', 'supGrp'];
const trackName = (path) => config.paths.find((x) => x.path === path)?.pathName || path;
function switchTrack(next) {
  const prev = state.path;
  if (prev && prev !== 'deciding') state.byTrack[prev] = Object.fromEntries(TRACK_KEYS.map((k) => [k, state[k]]));
  state.path = next;
  state.pendingTransfer = null;
  state.alaCarte = freshAla();
  if (next === 'deciding') return;
  const saved = state.byTrack[next];
  const from = prev && prev !== 'deciding' ? state.byTrack[prev] : null;
  for (const k of TRACK_KEYS) state[k] = saved ? saved[k] ?? null : null;
  if (!saved && from && TRACK_KEYS.some((k) => from[k] !== null && from[k] !== undefined)) state.pendingTransfer = { from: prev, values: from };
  if (typeof state.core === 'number') state.core = Math.min(state.core, maxFor('core'));
}

function transferPrompt() {
  const t = state.pendingTransfer;
  if (!t) return '';
  const fromCfg = config.paths.find((x) => x.path === t.from);
  const v = t.values, lines = [];
  if (v.skills !== null && v.skills !== undefined) lines.push(`${v.skills === 'unsure' ? 'unsure' : `${v.skills} hours`} of ${esc(fromCfg?.benchmarks?.trainingLabel || 'skills training')}`);
  if (v.liveSkills !== null && v.liveSkills !== undefined) lines.push(`${v.liveSkills} live skills class hours`);
  if (v.supInd !== null && v.supInd !== undefined) lines.push(`${v.supInd} individual supervision hours`);
  if (v.supGrp !== null && v.supGrp !== undefined) lines.push(`${v.supGrp} group supervision hours`);
  return `<div class="notice transfer" role="alert" data-testid="transfer-prompt">
    <p><strong>Check your ${esc(trackName(t.from))} answers.</strong> You entered ${lines.join(', ')} for ${esc(trackName(t.from))}. Skills training and supervision are specific to each credential, so we haven’t counted them for ${esc(trackName(state.path))}.</p>
    <div class="row"><button type="button" class="btn" data-transfer="use" data-testid="transfer-use">They also apply to ${esc(trackName(state.path))}</button>
    <button type="button" class="btn" data-transfer="fresh" data-testid="transfer-fresh">Start these fresh</button></div>
  </div>`;
}

function credentialPicker() {
  const ti = config.trackInfo || {};
  const opts = config.paths.filter((x) => x.enabled);
  return `<fieldset class="cred-picker"><legend class="q-legend">Which credential are you working toward?</legend>
    <div class="cred-grid">${opts.map((x) => `<label class="cred-card${state.path === x.path ? ' is-on' : ''}"><input type="radio" name="path" value="${x.path}" ${state.path === x.path ? 'checked' : ''}>
      <span class="cred-name">${esc(x.pathName)}</span><span class="small muted" data-testid="summary-${x.path}">${esc(ti[x.path]?.summary || '')}</span></label>`).join('')}
      <label class="cred-card${deciding() ? ' is-on' : ''}"><input type="radio" name="path" value="deciding" ${deciding() ? 'checked' : ''}><span class="cred-name">I’m still deciding</span><span class="small muted">Compare the three credentials side by side.</span></label>
    </div></fieldset>`;
}

function decidingComparison() {
  const ti = config.trackInfo || {};
  const opts = config.paths.filter((x) => x.enabled);
  const row = (label, f) => `<tr><th scope="row">${label}</th>${opts.map((x) => `<td>${f(x)}</td>`).join('')}</tr>`;
  return `<section class="card" data-testid="deciding">
    <h2>Compare the credentials</h2>
    <div class="table-wrap"><table class="compare-table" data-testid="deciding-table">
      <thead><tr><th scope="col"><span class="sr-only">Detail</span></th>${opts.map((x) => `<th scope="col">${esc(x.pathName)}</th>`).join('')}</tr></thead>
      <tbody>
        ${row('Who it’s for', (x) => esc(ti[x.path]?.summary || ''))}
        ${row('Degree', (x) => esc(ti[x.path]?.degree || ''))}
        ${row('Skills training', (x) => `60 hours of ${esc((ti[x.path]?.focus || '').toLowerCase())}`)}
        ${row('Supervision', (x) => `${x.benchmarks.supervision} hours over at least ${x.benchmarks.minMonths} months`)}
        ${row('NWIOI 99-hour program', (x) => (ti[x.path]?.tuition ? `$${Number(ti[x.path].tuition).toLocaleString('en-US')}${ti[x.path].durationMonths ? `, ${ti[x.path].durationMonths} months` : ''}` : 'Ask admissions'))}
      </tbody></table></div>
    <p class="small">Every credential also needs 90 Core Knowledge hours and a 14-hour SAR.</p>
    <div class="cta">${linkHtml(config.links.calendar || config.links.scheduling, 'Talk it through with admissions', 'btn primary', 'primary-cta')}</div>
  </section>`;
}

function priorQuestion(p) {
  const b = p.benchmarks;
  const pr = state.prior;
  const acadHint = pr.academicUnit === 'credits'
    ? `1 semester credit = 15 class hours.${pr.academic > 0 ? ` <strong data-testid="credits-out">= ${Math.round(pr.academic * 15 * 100) / 100} class hours</strong>` : ''}`
    : 'Only the part of a course spent on sexuality topics.';
  const num = (id, key, step = '1') => `<input type="number" id="${id}" data-prior="${key}" min="0" step="${step}" inputmode="decimal" value="${pr[key] ?? ''}" placeholder="—" aria-describedby="${id}-hint">`;
  const row = (id, label, input, hint) => `<div class="prior-row">
        <label class="prior-label" for="${id}">${label}</label>
        <div class="prior-input">${input}</div>
        <span class="prior-hint small muted" id="${id}-hint">${hint}</span>
      </div>`;
  const units = `<div class="unit-toggle seg" role="radiogroup" aria-label="College coursework units">${[['hours', 'Class hours'], ['credits', 'Semester credits']].map(([k, l]) => `<label><input type="radio" name="academicUnit" value="${k}" ${pr.academicUnit === k ? 'checked' : ''}> ${l}</label>`).join('')}</div>`;
  if (pr.uncertain > 0) openState['not-sure'] = true;
  return `
  ${transferPrompt()}
  ${state.notice ? `<p class="notice small" role="status" data-testid="input-notice">${esc(state.notice)}</p>` : ''}
  <section class="step prior-step" data-testid="quick-estimate" aria-labelledby="quick-h">
    <div class="prior-head">
      <h2 id="quick-h" class="step-h">Your prior coursework</h2>
      <button type="button" class="chip-btn" data-prior-none data-testid="prior-none">I don’t have prior coursework</button>
    </div>
    <p class="small muted prior-intro">Rough numbers are fine. Leave a row blank if you’re not sure.</p>
    <div class="prior-rows">
      ${row('prior-academic', 'College or university coursework', `${num('prior-academic', 'academic', pr.academicUnit === 'credits' ? '0.5' : '1')}${units}`, acadHint)}
      ${row('prior-aasect', 'AASECT-approved credits', num('prior-aasect', 'aasect'), 'Count hour for hour.')}
      ${row('prior-other', 'Credits from another certifying body', num('prior-other', 'other'), 'APA, NCHEC, ACCME and similar. Count at half value.')}
    </div>
    ${det('not-sure', 'Not sure what counts?', `
      <p class="small">AASECT counts college coursework and continuing education on sexuality topics. Other training, such as workshops without certifying-body credit, is reviewed case by case. Enter those hours here and we’ll review them with you. They aren’t counted until confirmed.</p>
      <div class="prior-rows">${row('prior-uncertain', 'Coursework you’re not sure about', num('prior-uncertain', 'uncertain'), 'Hours held for review.')}</div>
      <p class="small">${linkHtml({ url: ACADEMIC_URL }, 'AASECT degree requirements', 'small', 'academic-link')}</p>`, 'not-sure', 'expand not-sure')}
  </section>`;
}

function detailedReview(p) {
  const b = p.benchmarks;
  return `
  ${det('by-category', 'Detailed Review (optional): hours by category and live classes', `
    <p class="small">Refines your estimate. When you enter <strong>both</strong> category totals, we use them instead of the quick totals above, so nothing is counted twice. Live class hours are part of each total.</p>
    ${hoursQuestion('core', 'Core Knowledge hours', `Up to ${b.core} hours. The same for every credential.`, b.core, 'core knowledge')}
    ${numField('live-core', 'data-live="liveCore"', `Of those, live class hours (${b.coreLiveMin} required)`, state.liveCore, 'In person or live online. Leave blank if you don’t know.')}
    <p class="small live-issue" data-testid="live-issue-core">${esc(result?.prior?.liveIssues?.find((x) => x.key === 'core')?.message || '')}</p>
    ${hoursQuestion('skills', b.trainingLabel, `Up to ${b.skills} hours.`, b.skills, 'skills training')}
    ${numField('live-skills', 'data-live="liveSkills"', `Of those, live class hours (${b.skillsLiveMin} required)`, state.liveSkills, 'In person or live online. Leave blank if you don’t know.')}
    <p class="small live-issue" data-testid="live-issue-skills">${esc(result?.prior?.liveIssues?.find((x) => x.key === 'skills')?.message || '')}</p>
    <div class="doc-upload" data-testid="doc-upload">
      <h3 class="sub-h">Transcripts and certificates</h3>
      <p class="small muted">The estimator reads the file to suggest hours, then discards it. Files aren’t saved or sent to admissions.${config.preview ? ' <strong>Preview: please use sample or fictional documents only.</strong>' : ''}</p>
      <input type="file" id="doc-file" accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp" data-testid="doc-file">
      <p class="small" id="doc-status" aria-live="polite"></p>
      ${docList()}
    </div>`, 'by-category', 'expand categories')}`;
}

// ---------------- one recommendation, directly below the coursework inputs
function recBlock() {
  if (!result) return '';
  const d = result.decision || { status: 'needInput' };
  const reviewLink = result.tracks.core.cta.link;
  let body;
  if (d.status === 'needInput') {
    body = '<p class="muted" data-testid="rec-empty">Enter your prior coursework above, or choose “I don’t have prior coursework”, to see a recommendation.</p>';
  } else if (d.status === 'followUp' && d.ask === 'core') {
    body = `<form class="followup" data-followup-form="core" data-testid="followup">
        <label for="followup-core"><strong>${esc(d.question)}</strong></label>
        <span class="small muted" id="followup-core-hint">${esc(d.hint)}</span>
        <div class="row"><input type="number" id="followup-core" min="0" max="${result.benchmarks.core}" step="1" inputmode="numeric" aria-describedby="followup-core-hint" value="${typeof state.core === 'number' ? state.core : state.followupDraft ?? ''}" placeholder="—">
        <button type="submit" class="btn primary" data-testid="followup-submit">Show my recommendation</button></div>
        <p class="small">Not sure? ${linkHtml(reviewLink, 'Have my prior coursework reviewed', 'small', 'review-cta')}</p>
      </form>`;
  } else if (d.status === 'followUp') {
    body = `<fieldset class="followup" data-testid="followup"><legend><strong>${esc(d.question)}</strong></legend>
        <span class="small muted">${esc(d.hint)}</span>
        <div class="seg">${[['yes', 'Yes'], ['no', 'No'], ['unsure', 'I’m not sure']].map(([k, l]) => `<label><input type="radio" name="liveSkillsDone" id="lsd-${k}" value="${k}" ${state.liveSkillsDone === k ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      </fieldset>`;
  } else if (d.status === 'review') {
    body = `<p data-testid="rec-review">${esc(d.reason)} Admissions can review your coursework and recommend a path.</p><div class="cta">${linkHtml(reviewLink, 'Have my prior coursework reviewed', 'btn primary big', 'review-cta')}</div>`;
  } else {
    body = `<p class="rec-kicker">Our recommendation</p>
      <h3 class="rec-title" data-testid="rec-title">${esc(d.title)}</h3>
      <p class="rec-reason" data-testid="rec-reason">${esc(d.reason)}</p>
      <p class="rec-cost"><span class="small muted">Estimated cost</span> <strong data-testid="rec-cost">${esc(d.costDisplay)}</strong>${d.sarNote ? ` <span class="small muted" data-testid="rec-sar">+ ${esc(d.sarNote)} if you need SAR</span>` : ''}</p>
      <p class="small muted" data-testid="rec-cost-note">${esc(d.costNote)}</p>
      <div class="cta">${linkHtml(d.next.link, d.next.label, 'btn primary big', 'next-step')}</div>`;
    const told = [];
    if (state.coreFromFollowup && typeof state.core === 'number') told.push(`${plural(state.core, 'Core Knowledge hour')}`);
    if (state.liveSkillsDone) told.push({ yes: 'live skills classes completed', no: 'live skills classes not yet completed', unsure: 'not sure about live skills classes' }[state.liveSkillsDone]);
    if (told.length) body += `<p class="small muted told" data-testid="rec-told">You told us: ${esc(told.join('; '))}. <button type="button" class="link" data-change-answers data-testid="change-answers">Change</button></p>`;
  }
  return `<section class="rec-card" id="rec" data-testid="recommendation" data-rec="${esc(d.recommended || d.status)}">${body}</section>`;
}

function docList() {
  const docs = state.docs || [];
  if (!docs.length) return '<div data-testid="doc-list"></div>';
  const lbl = (e) => (e.kind === 'supervision' ? `Supervision: ${e.individualHours ?? 0} individual + ${e.groupHours ?? 0} group hours`
    : e.kind === 'sar' ? 'SAR (Sexuality Attitude Reassessment)'
      : `${esc(e.title || 'Course')}${e.totalAmount ? ` · ${e.totalAmount} ${String(e.totalUnit || '').replace('_', ' ')}` : ''}${e.creditType ? ` · ${({ academic: 'college class', aasect_ce: 'AASECT CE', non_aasect_ce: 'other CE body', other: 'other', unsure: 'not sure' })[e.creditType] || e.creditType}` : ''}${e.delivery === 'synchronous' ? ' · live' : ''}`);
  return `<ul class="doc-list" data-testid="doc-list">${docs.map((d, di) => `<li><strong>${esc(d.fileName)}</strong> <span class="small muted">${esc(d.documentType || '')}</span>
    <ul>${(d.entries || []).map((e, ei) => `<li class="small">${lbl(e)} ${d.added?.[ei] ? '<span class="chip ok">Added</span>' : `<button type="button" class="link" data-add-doc="${di}:${ei}">Add to my estimate</button>`}</li>`).join('') || '<li class="small muted">Nothing we could use automatically. Admissions can review it with you.</li>'}</ul></li>`).join('')}</ul>`;
}

const hrsRange = (a, b2) => (a === b2 ? plural(a, 'hour') : `${a}–${b2} hours`);
const moneyRange = (a, b2) => (a === b2 ? a : `${a}–${b2}`);
const ELIGIBILITY_NOTE = 'This is an estimate, not a credit decision. NWIOI reviews your transcripts and certificates, and AASECT decides which hours count, including topic coverage.';

// Savings headline. Rendered twice: inline below the prior coursework fields (phones) and at the top
// of the result (wider screens); CSS shows one. `px` keeps the test ids distinct.
function savingsSummary(px) {
  if (!result) return '';
  const pr = result.prior, ps = pr.programSavings, src = pr.sources;
  if (ps) {
    const hours = ps.exact ? plural(ps.hoursMin, 'hour') : `0–${ps.hoursMax} hours`;
    const dollars = ps.dollarsMin ? moneyRange(ps.dollarsMin, ps.dollarsMax) : null;
    const gapCore = pr.afterCore?.gapCore ?? ps.baselineHours;
    return `<div class="savings-tiles">
        <div class="tile" data-testid="${px}tile-hours"><span class="tile-label">Hours you could avoid repeating</span><strong data-testid="${px}save-hours">${hours}</strong></div>
        <div class="tile" data-testid="${px}tile-dollars"><span class="tile-label">Coursework spending you could avoid</span><strong data-testid="${px}save-dollars">${esc(dollars || 'Ask admissions')}</strong></div>
      </div>
      ${ps.exact ? '' : `<p class="small" data-testid="${px}savings-range">Your savings depend on how much of your prior coursework counts toward the ${gapCore} Core Knowledge hours you’d still need after the 99-hour program. <button type="button" class="link" data-open-categories data-testid="${px}narrow-link">Enter your Core Knowledge hours</button> to narrow the estimate.</p>`}
      <p class="small muted" data-testid="${px}savings-basis">Compared with the ${ps.baselineHours} hours${ps.baselineCost ? ` (${esc(ps.baselineCost)} at ${esc(ps.rate)} per hour)` : ''} you’d still need after NWIOI’s 99-hour program. Program tuition doesn’t change.</p>
      ${ps.overlapHours ? `<p class="small muted" data-testid="${px}savings-overlap">${plural(ps.overlapHours, 'hour')} of your coursework repeat${ps.overlapHours === 1 ? 's' : ''} what the program already teaches, so ${ps.overlapHours === 1 ? 'it doesn’t' : 'they don’t'} lower the cost.</p>` : ''}
      ${ps.pendingHours ? `<p class="small" data-testid="${px}pending">If your ${plural(ps.pendingHours, 'unsure hour')} qualif${ps.pendingHours === 1 ? 'ies' : 'y'}: up to ${plural(ps.pendingUpTo, 'more hour')}${ps.pendingDollars ? ` (${esc(ps.pendingDollars)})` : ''} could be avoided.</p>` : ''}`;
  }
  if (pr.unsure || src?.state === 'unsure' || (src?.ce?.pending && !src?.total)) return `<p data-testid="${px}result-body">We’ll review your ${src?.ce?.pending ? `${plural(src.ce.pending, 'unsure hour')} of ` : ''}prior coursework with you. Until it’s confirmed, the estimate gives no credit for it.</p>`;
  return `<p class="muted" data-testid="${px}result-body">Enter your prior coursework above to see what it could save.</p>`;
}

// ---------------- the education estimate (directly below the inputs)
function resultBlock() {
  if (!result) return '';
  const pr = result.prior, ps = pr.programSavings, core = result.tracks.core, b = result.benchmarks, v = result.investment, c = v.core, lv = result.live;
  const src = pr.sources;
  const ed = result.tracks.core;
  // Headline: hours avoided and coursework spending avoided, against the post-program baseline.
  const parts = [];
  if (src?.college?.hours) parts.push(`${src.college.hours} from college classes${src.college.unit === 'credits' ? ` (${src.college.amount} semester credit${src.college.amount === 1 ? '' : 's'} × 15)` : ''}`);
  if (src?.ce?.aasectHours) parts.push(`${src.ce.aasectHours} from AASECT-approved CE`);
  if (src?.ce?.otherHours) parts.push(`${src.ce.otherHours} from other certifying-body CE (half of ${src.ce.otherCredits} credits)`);
  const counted = src?.total ? `<p class="small" data-testid="counted-hours"><strong>Your prior coursework counts as about ${plural(src.total, 'hour')}</strong>${parts.length > 1 ? `: ${parts.join(' + ')}` : parts.length ? ` (${parts[0]})` : ''}.${typeof state.core === 'number' && typeof state.skills === 'number' ? ' Your Detailed Review category totals are used for the estimate instead, so nothing is counted twice.' : ''}</p>` : '';
  const covers = `<p class="small" data-testid="program-covers"><strong>The 99-hour program covers 99 of the ${b.education} education hours:</strong> ${esc(ed.included.slice(0, 3).join(', ').replace(/asynchronous/g, 'self-paced'))}${ed.durationMonths ? `, over ${ed.durationMonths} months` : ''}. Its 30 live hours are skills training classes.</p>`;
  const sar = v.sar;
  const sarVal = sar.status === 'notNeeded' ? '$0 (completed)' : sar.status === 'needed' ? esc(sar.display || 'Ask admissions') : `Possibly ${esc(sar.display || '')}`;
  const sarQ = `<fieldset class="sar-q"><legend class="small">Have you attended an AASECT-approved Sexuality Attitude Reassessment (SAR)?</legend>
      <div class="seg">${[['yes', 'Yes'], ['no', 'No'], ['unsure', 'I’m not sure']].map(([k, l]) => `<label><input type="radio" name="sar" id="sar-${k}" value="${k}" ${state.sar === k ? 'checked' : ''}> ${l}</label>`).join('')}</div></fieldset>`;
  const sarRow = `<th scope="row">SAR${sarQ}</th><td data-testid="est-sar">${sarVal}</td>`;
  const remRange = ps ? hrsRange(ps.remainingMin, ps.remainingMax) : c ? hrsRange(c.additionalMin, c.additionalMax) : '';
  const table = c ? `<table class="math est-table" data-testid="est-table"><tbody>
      <tr><th scope="row">Program tuition</th><td data-testid="est-tuition">${esc(c.tuitionDisplay)}</td></tr>
      <tr><th scope="row">Remaining coursework: ${remRange} at ${esc(pr.planningRate)} per hour</th><td data-testid="est-remaining">${moneyRange(c.additionalCostMin, c.additionalCostMax)}</td></tr>
      <tr class="sar-row">${sarRow}</tr>
      <tr class="total"><th scope="row">Estimated total</th><td data-testid="est-total">${moneyRange(c.totalMinDisplay, c.totalMaxDisplay)}${sar.status === 'optional' || sar.status === 'unanswered' ? ` <span class="small muted">+ ${esc(sar.display || '')} if you need SAR</span>` : ''}</td></tr>
    </tbody></table>
    ${sar.status === 'optional' || sar.status === 'unanswered' ? `<p class="small muted" data-testid="sar-condition">SAR: ${esc(sar.condition || '')}</p>` : ''}` : `<p data-testid="est-tuition">${esc(core.price.confirmText || 'Ask admissions')}</p>`;
  // Live classes: prior gap, what the program covers, what's left.
  const liveRow = (k, label) => {
    const x = lv[k];
    const yours = x.entered === null ? 'Not entered' : `${x.prior ?? 0}${x.entered !== x.prior && x.entered !== null ? ` (you entered ${x.entered})` : ''}`;
    const gap = x.priorGap === null ? 'Unknown' : plural(x.priorGap, 'hour');
    const covers = x.programUnconfirmed ? 'To be confirmed' : plural(x.programCovers ?? 0, 'hour');
    const left = x.afterProgram === null ? 'Unknown' : plural(x.afterProgram, 'hour');
    return `<tr data-testid="live-row-${k}"><th scope="row">${esc(label)}</th><td data-label="Required">${x.required}</td><td data-label="Your live hours">${yours}</td><td data-label="Gap before program">${gap}</td><td data-label="Program covers">${covers}</td><td data-label="Still needed"><strong>${left}</strong></td></tr>`;
  };
  const unresolved = lv.unresolved.length ? `<div class="notice warn live-unresolved" data-testid="live-unresolved"><strong>Live classes still to arrange:</strong> ${lv.unresolved.map((u) => `${u.hours === null ? 'up to ' + u.required : u.hours} live ${u.key === 'core' ? 'Core Knowledge' : 'skills'} class hours${u.programUnconfirmed ? ' (we’re confirming whether the program includes live Core Knowledge classes)' : ''}`).join('; ')}. These may come from another provider; their cost is unknown until confirmed and isn’t in the total.</div>` : '';
  const live = `<h3 class="sub-h">Live class requirements</h3>
    <div class="table-wrap"><table class="req-table live-table" data-testid="live-table"><thead><tr><th scope="col">Category</th><th scope="col">Required</th><th scope="col">Your live hours</th><th scope="col">Gap before program</th><th scope="col">Program covers</th><th scope="col">Still needed</th></tr></thead>
      <tbody>${liveRow('core', 'Core Knowledge')}${liveRow('skills', b.trainingLabel)}</tbody></table></div>
    ${unresolved}
    ${(pr.liveIssues || []).map((i) => `<p class="small notice" data-testid="live-issue">${esc(i.message)}</p>`).join('')}`;
  const cw = result.tracks.alaCarte.coursework;
  const individual = det('individual', 'Individual courses', `
    ${cw.state === 'known' ? `<p class="small" data-testid="individual-estimate">Without the program, you’d still need about <strong>${plural(cw.remaining, 'hour')}</strong> (${cw.remainingCore} Core Knowledge, ${cw.remainingSkills} skills training)${cw.cost ? `, about ${esc(cw.cost.display)} at ${esc(cw.cost.rate)} per hour` : ''}, plus ${plural(lv.skills.priorGap ?? b.skillsLiveMin, 'live skills class hour')} from another provider${lv.individualLiveAvailable ? '' : ', since individual NWIOI courses don’t currently include live classes'}.</p>` : '<p class="small">Add hours by category in Detailed Review to see what you’d need through individual courses.</p>'}
    <p class="small"><button type="button" class="link" data-mode="ala" data-testid="ala-action">Build an individual-course estimate</button>${result.library ? ` · ${linkHtml(result.library, 'Browse NWIOI courses', 'small', 'library-link')}` : ' · Ask admissions which individual courses are currently available.'}</p>`, 'individual-more');
  const pay = core.paymentOptions?.length || result.scholarship ? det('pay-more', 'Payment plans and scholarships', paymentOptions() || equityBlock(), 'pay-more') : '';
  const reqs = det('reqs-more', `What AASECT requires for ${esc(result.pathName)}`, requirementsGuide(pathCfg()), 'reqs-more');
  return `<div class="result" id="result" data-testid="quick-result">
    <h3 class="sub-h">With the 99-hour program</h3>
    ${savingsSummary('')}
    ${counted}
    ${covers}
    ${table}
    ${live}
    <p class="small muted" data-testid="eligibility-note">${esc(ELIGIBILITY_NOTE)}</p>
    <div class="secondary-disclosures">${pay}${individual}${reqs}</div>
    <p class="small muted" data-testid="price-note">${result.preview ? 'Preview: prices and terms are provisional until NWIOI confirms them. ' : ''}Taxes and processing fees, if any, aren’t included.</p>
  </div>`;
}

// ---------------- Add NWIOI supervision (directly under the recommendation; never changes it)
function supervisionBlock() {
  if (!result) return '';
  const s = result.supervision, o = result.offering;
  const types = s.supervisorTypes.length ? s.supervisorTypes.join(' or an ') : 'AASECT-certified supervisor';
  const toggle = o
    ? `<label class="include-sup sup-toggle" data-testid="sup-toggle"><input type="checkbox" data-include-sup ${state.includeSupervision ? 'checked' : ''}> <span>Add NWIOI supervision <strong data-testid="offering-total">${esc(o.full.totalDisplay)}</strong></span></label>`
    : `<p data-testid="supervision-note">NWIOI supervision for ${esc(result.pathName)} is priced with admissions. ${linkHtml(result.booking, 'Ask about NWIOI supervision', '', 'supervision-inquiry')}</p>`;
  return `<section class="card supervision-card" id="supervision" data-testid="r-supervision" aria-labelledby="sup-h">
    <h2 id="sup-h" class="step-h">Add NWIOI supervision</h2>
    ${toggle}
    <div id="sup-pkg" aria-live="polite">${supPackage()}</div>
    <p class="small muted" data-testid="sup-requirement">AASECT also requires <strong>${s.required} supervision hours</strong> (at least ${s.individualMin} individual, up to ${s.groupMax} group) with an ${esc(types)}. You can use NWIOI or a qualified independent supervisor; your coursework recommendation stays the same.</p>
    ${det('sup-hours', 'Already completed some supervision?', `
      <div class="grid2">
        <div class="field"><label for="sup-ind">Individual hours completed</label><input type="number" id="sup-ind" data-sup="supInd" min="0" step="1" inputmode="numeric" value="${state.supInd ?? ''}" placeholder="—"></div>
        <div class="field"><label for="sup-grp">Group hours completed</label><input type="number" id="sup-grp" data-sup="supGrp" min="0" step="1" inputmode="numeric" value="${state.supGrp ?? ''}" placeholder="—"></div>
      </div>
      <div id="sup-dyn">${supDynamic()}</div>`, 'sup-hours')}
  </section>`;
}
function supPackage() {
  const o = result.offering, v = result.investment, d = result.decision;
  if (!o || !state.includeSupervision) return '';
  return `<div class="offer-card" data-testid="offering-full">
      <p class="small">${o.full.individualHours} individual hours and ${o.full.groupHours} group hours in ${o.full.groupSessions} ${o.full.groupSessionHours}-hour sessions. Program payment discounts don’t apply to supervision.</p>
      ${v.combined ? `<p class="combined" data-testid="combined"><span class="small muted">Combined estimate</span> <strong data-testid="combined-total">${moneyRange(v.combined.totalMinDisplay, v.combined.totalMaxDisplay)}</strong><br><span class="small muted" data-testid="combined-note">${esc(d.title)} (${esc(d.costDisplay)}) + NWIOI supervision (${esc(v.combined.supervisionDisplay)})${d.sarNote ? `, plus ${esc(d.sarNote)} if you need SAR` : ''}.</span></p>`
        : '<p class="small" data-testid="combined-pending">Your combined estimate appears once we have a coursework recommendation.</p>'}
    </div>`;
}
function supDynamic() {
  const s = result.supervision;
  const known = s.enteredIndividual !== null || s.enteredGroup !== null;
  const table = known ? `<div class="table-wrap"><table class="req-table" data-testid="sup-table"><thead><tr><th scope="col">Supervision</th><th scope="col">Entered</th><th scope="col">Credited</th><th scope="col">Not credited</th></tr></thead><tbody>
      <tr><th scope="row">Individual</th><td>${s.enteredIndividual ?? 0}</td><td>${s.creditedIndividual ?? 0}</td><td>${s.excludedIndividual ? `${s.excludedIndividual} (beyond the ${s.required} required)` : '0'}</td></tr>
      <tr><th scope="row">Group</th><td>${s.enteredGroup ?? 0}</td><td>${s.creditedGroup ?? 0}</td><td>${s.groupNotCounted ? `${s.groupNotCounted} (over the ${s.groupMax}-hour group limit)` : '0'}</td></tr>
    </tbody></table></div>
    <p data-testid="sup-remaining"><strong>Still needed: ${plural(s.remaining, 'hour')}</strong>${s.remaining ? `: at least ${plural(s.remainingIndividual, 'individual hour')}${s.remainingGroupAllowed ? `, and up to ${plural(s.remainingGroupAllowed, 'hour')} that can be group` : ''}` : ''}.</p>` : '';
  return `${table}<ul class="small" data-testid="sup-conditions">${s.conditions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
}

function optionsSection() {
  if (!state.path || !deciding()) return '';
  return decidingComparison();
}

// ------------------------------------------------------------------ individual-course builder (behind a link)
function alaFlow(p) {
  const b = p.benchmarks;
  return `
  <section class="card flow" id="ala-flow" aria-labelledby="ala-h">
    <h2 id="ala-h">Build an individual-course estimate</h2>
    <p class="small">Choose the individual courses you still need, and add SAR if you need one. Your estimate updates as you go. Supervision is available separately and isn’t included.</p>
    <div id="ala-courses">${result ? alaCourses() : ''}</div>
    <div id="ala-result" class="result-box" aria-live="polite">${result ? alaResult() : ''}</div>
    <p class="small"><button type="button" class="link" data-mode="">Close the builder</button></p>
  </section>`;
}

function alaCourses() {
  const t = result.tracks.alaCarte;
  const s = t.selection, sug = t.suggestion, u = t.units, cw = t.coursework;
  const eduHint = (v) => (v !== null ? `Estimated remaining from your prior coursework: ${v}` : 'How many would you buy?');
  const num = (id, key, label, max, hint) => `<div class="field"><label for="${id}">${esc(label)}</label>
      <input type="number" id="${id}" data-ala="${key}" min="0" ${max ? `max="${max}"` : ''} step="1" inputmode="numeric" value="${s[key] ?? ''}" placeholder="Choose">
      <span class="small muted">${hint}</span></div>`;
  return `<h3 class="small-h">Coursework</h3>
    ${cw.state === 'known' ? `<p class="small" data-testid="ala-courses-estimate">Estimated coursework still needed, based on your answers: about <strong>${plural(cw.remaining, 'hour')}</strong>${cw.cost ? `. Estimated cost if purchased at ${esc(cw.cost.rate)} per hour: ${esc(cw.cost.display)}` : ''}. Planning estimate.</p>`
      : '<p class="small muted">Add your hours by category above to see what you may still need.</p>'}
    <div class="grid2">
      ${num('ala-core', 'coreCeus', 'Core Knowledge CEUs', result.benchmarks.core, eduHint(sug.coreCeus))}
      ${num('ala-skills', 'skillsCeus', `${u.trainingLabel} CEUs`, result.benchmarks.skills, eduHint(sug.skillsCeus))}
    </div>`;
}

function alaResult() {
  const t = result.tracks.alaCarte;
  const s = t.selection, u = t.units;
  const num = (id, key, label, hint) => `<div class="field"><label for="${id}">${esc(label)}</label>
      <input type="number" id="${id}" data-ala="${key}" min="0" step="1" inputmode="numeric" value="${s[key] ?? ''}" placeholder="Choose">
      <span class="small muted">${hint}</span></div>`;
  const p = t.price;
  return `
    ${t.sarOffer ? `<label class="small sar-offer" style="font-weight:400"><input type="checkbox" data-ala="sar" ${s.sar ? 'checked' : ''}> ${esc(t.sarOffer)} (optional)</label>` : ''}
    <div class="ala-total">
      <span class="small" data-testid="ala-total-label">${t.fewerThanNeeded ? 'Your selected items' : 'Estimated cost with NWIOI'}</span>
      <strong data-testid="price-alaCarte">${esc(known(p) ? p.display : p.confirmText)}${known(p) && p.complete === false ? ' <span class="small muted">so far</span>' : ''}</strong>
      ${p.draft ? '<span class="chip warn">Draft pricing · preview only</span>' : ''}
    </div>
    ${t.fewerThanNeeded ? `<p class="small" data-testid="fewer-note">You’ve selected fewer CEUs than the about ${t.coursework.remaining} you may still need.</p>` : ''}
    ${t.basedOn ? `<p class="small muted" data-testid="based-on">${esc(t.basedOn)}</p>` : ''}
    ${t.items.length ? det('ala-included', 'See what’s included', itemList(t.items, 'ala-items'), 'ala-included') : ''}
    ${t.notes?.length ? `<ul class="small notes" data-testid="ala-notes">${t.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    <p class="planning small">${esc(PLANNING_COPY)}</p>`;
}

function flowSection() {
  if (!state.path || deciding() || state.mode !== 'ala') return '';
  return alaFlow(pathCfg());
}

// ------------------------------------------------------------------ live estimate bar
// Hidden near the top; slides in once the option rows (which show the price) scroll away,
// and hides again only when they're back in view (no flicker on small scrolls).
let lastBarValue = null;
let rowsVisible = true;
function renderBar() {
  const d = result?.decision;
  const active = state.path && !deciding() && d?.status === 'recommend';
  $bar.classList.toggle('is-shown', Boolean(active) && !rowsVisible);
  $bar.setAttribute('aria-hidden', String(!(active && !rowsVisible)));
  if (!active) { $bar.innerHTML = ''; lastBarValue = null; return; }
  const combined = result.investment.combined;
  const value = combined ? moneyRange(combined.totalMinDisplay, combined.totalMaxDisplay) : d.costDisplay;
  const sub = combined ? `${d.title} + NWIOI supervision` : 'Estimated cost';
  const changed = lastBarValue !== null && lastBarValue !== value + sub;
  lastBarValue = value + sub;
  $bar.innerHTML = `<div class="wrap estimate-inner">
      <div class="estimate-text" aria-live="polite" aria-atomic="true">
        <span class="estimate-label">Recommended · <strong>${esc(d.title)}</strong></span>
        <span class="estimate-value" data-testid="bar-price">${esc(value)}</span>
        <span class="estimate-sub" data-testid="bar-sub">${esc(sub)}</span>
      </div>
    </div>`;
  if (changed) {
    const el = $bar.querySelector('.estimate-value');
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }
}

let ticking = false;
function updateBarVisibility() {
  ticking = false;
  const rows = $main.querySelector('#rec');
  let next = rowsVisible;
  if (!rows) next = true;
  else {
    const r = rows.getBoundingClientRect();
    const barH = $bar.offsetHeight || 90;
    if (rowsVisible && r.bottom < barH + 20) next = false;
    else if (!rowsVisible && r.top > barH) next = true;
  }
  if (next !== rowsVisible) { rowsVisible = next; renderBar(); }
}
function watchRows() {
  const rows = $main.querySelector('#rec');
  if (!rows) rowsVisible = true;
  else { const r = rows.getBoundingClientRect(); if (r.bottom < ($bar.offsetHeight || 90) + 20) rowsVisible = false; else if (r.top > ($bar.offsetHeight || 90)) rowsVisible = true; }
  renderBar();
}
const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(updateBarVisibility); } };
// Hide the floating bar while the student is typing or the on-screen keyboard is open,
// so it never sits over a form control.
const isField = (el) => el && el.matches?.('input:not([type=radio]):not([type=checkbox]), select, textarea');
const keyboardOpen = () => Boolean(window.visualViewport && window.visualViewport.height < window.innerHeight * 0.75);
function syncTyping() { document.body.classList.toggle('typing', isField(document.activeElement) || keyboardOpen()); }
document.addEventListener('focusin', syncTyping);
document.addEventListener('focusout', () => setTimeout(syncTyping, 0));
window.visualViewport?.addEventListener('resize', syncTyping);
window.addEventListener('scroll', onScroll, { passive: true });
window.addEventListener('resize', onScroll);

// ------------------------------------------------------------------ rendering
function withFocus(fn) {
  const id = document.activeElement?.id;
  fn();
  if (id) { const el = document.getElementById(id); if (el && el !== document.activeElement) el.focus(); }
}
const lastLive = {};
function flashChanged(selector) {
  const el = $main.querySelector(selector);
  if (!el) return;
  if (lastLive[selector] !== undefined && lastLive[selector] !== el.textContent) el.classList.add('flash');
  lastLive[selector] = el.textContent;
}

function renderResult() {
  withFocus(() => {
    const rec = $main.querySelector('#rec-wrap');
    // Keep the follow-up form steady while the student is typing in it.
    if (rec && document.activeElement?.id !== 'followup-core') rec.innerHTML = recBlock();
    const q = $main.querySelector('#result-wrap');
    if (q) q.innerHTML = resultBlock();
    const sup = $main.querySelector('#supervision-wrap');
    if (sup && !sup.firstElementChild) sup.innerHTML = state.path && !deciding() ? supervisionBlock() : '';
    else {
      const pkg = $main.querySelector('#sup-pkg');
      if (pkg && result) pkg.innerHTML = supPackage();
      const dyn = $main.querySelector('#sup-dyn');
      if (dyn && result) dyn.innerHTML = supDynamic();
    }
    const opts = $main.querySelector('#options');
    if (opts) opts.innerHTML = optionsSection();
    for (const k of ['core', 'skills']) {
      const el = $main.querySelector(`[data-testid="live-issue-${k}"]`);
      if (el) el.textContent = result?.prior?.liveIssues?.find((x) => x.key === k)?.message || '';
    }
    const ac = $main.querySelector('#ala-courses');
    if (ac && result) ac.innerHTML = alaCourses();
    const ar = $main.querySelector('#ala-result');
    if (ar && result) ar.innerHTML = alaResult();
    for (const sel of ['[data-testid="rec-cost"]', '[data-testid="combined-total"]', '[data-testid="price-alaCarte"]']) flashChanged(sel);
  });
  watchRows();
}

function renderPrior() {
  const scrollY = window.scrollY;
  withFocus(() => {
    const q = $main.querySelector('#prior-q');
    if (q) q.innerHTML = priorQuestion(pathCfg());
    const d = $main.querySelector('#detailed-wrap');
    if (d) d.innerHTML = detailedReview(pathCfg());
  });
  window.scrollTo(0, scrollY);
}

const startOverBtn = (where) => `<button type="button" class="btn start-over" data-start-over data-testid="start-over${where}">↺ Start over</button>`;
function render() {
  const p = state.path && !deciding() ? pathCfg() : null;
  $main.innerHTML = `
  <section class="intro hero">
    <h1 data-testid="question">How much time and money could your previous education save you?</h1>
    <p class="lede" data-testid="tagline">Enter the coursework you’ve already completed. We’ll recommend NWIOI’s 99-hour program or individual courses, with an estimated cost and a next step.</p>
    ${config.preview ? '<p class="notice warn small">Preview: a review copy. Prices and wording may change before it goes live.</p>' : ''}
  </section>
  <section class="card start">
    <div class="between start-row"><span></span>${startOverBtn('')}</div>
    ${credentialPicker()}
  </section>
  <div id="options">${optionsSection()}</div>
  ${p ? `<section class="card learned" aria-label="Your prior coursework">
    <div class="prior-q" id="prior-q">${priorQuestion(p)}</div>
    <div id="rec-wrap" aria-live="polite">${recBlock()}</div>
  </section>
  <div id="supervision-wrap">${supervisionBlock()}</div>
  <section class="card details-card">${det('est-details', 'See estimate details', `<div id="result-wrap">${resultBlock()}</div><div id="detailed-wrap">${detailedReview(p)}</div>`, 'est-details')}</section>` : ''}
  <div id="flow">${flowSection()}</div>
  ${state.path ? `<div class="cta bottom-reset">${startOverBtn('-bottom')}</div>` : ''}
  <p class="small muted footnote">NWIOI provides training. AASECT makes certification decisions.</p>`;
  $main.setAttribute('aria-busy', 'false');
  watchRows();
}

// Start over: clears every input, uploaded-document reference, estimate and the saved answers.
function startOver() {
  clearTimeout(timer);
  controller?.abort();
  seq++;
  state = fresh();
  result = null;
  for (const k of Object.keys(openState)) delete openState[k];
  for (const k of Object.keys(lastLive)) delete lastLive[k];
  try { sessionStorage.removeItem(STORE_KEY); } catch { /* storage unavailable */ }
  lastBarValue = null;
  render();
  window.scrollTo({ top: 0, behavior: 'auto' });
  const status = document.createElement('p');
  status.className = 'sr-only'; status.setAttribute('role', 'status'); status.textContent = 'The estimator has been reset.';
  $main.prepend(status);
  $main.querySelector('input[name="path"]')?.focus();
}

function syncQuestion(key) {
  const fs = $main.querySelector(`[data-q="${key}"]`);
  if (!fs) return;
  const v = state[key];
  const answered = v !== null && v !== undefined, unsure = v === 'unsure';
  const n = typeof v === 'number' ? v : 0;
  fs.classList.toggle('unanswered', !answered);
  fs.classList.toggle('is-unsure', unsure);
  const range = fs.querySelector('[data-range]'), num = fs.querySelector('[data-num]');
  if (document.activeElement !== range) range.value = unsure ? 0 : n;
  if (document.activeElement !== num) num.value = answered && !unsure ? n : '';
  range.setAttribute('aria-valuetext', statusText(v));
  fs.querySelector('.q-status strong').textContent = statusText(v);
  fs.querySelector('[data-zero]').setAttribute('aria-pressed', String(answered && !unsure && n === 0));
  fs.querySelector('[data-unsure]').setAttribute('aria-pressed', String(unsure));
}

// ------------------------------------------------------------------ estimate
let timer = null, controller = null, seq = 0;
function requestEstimate(immediate = false) {
  save();
  clearTimeout(timer);
  if (!state.path || deciding()) { result = null; renderResult(); return; }
  timer = setTimeout(async () => {
    controller?.abort();
    controller = new AbortController();
    const mine = ++seq;
    try {
      const res = await fetch('/api/track-estimate', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ path: state.path, prior: state.prior, core: state.core, skills: state.skills, liveCore: state.liveCore, liveSkills: state.liveSkills, supervisionIndividual: state.supInd, supervisionGroup: state.supGrp, includeSupervision: state.includeSupervision, liveSkillsDone: state.liveSkillsDone, sar: state.sar, additional: state.additional, alaCarte: state.alaCarte, tuitionOverride: TUITION_OVERRIDE }),
      });
      const body = await res.json();
      if (mine !== seq) return;
      if (!res.ok) throw new Error(body.error || 'Unavailable');
      result = body;
      renderResult();
    } catch (err) {
      if (err.name === 'AbortError') return;
      const w = $main.querySelector('#result-wrap');
      if (w) w.innerHTML = `<div class="card"><p>We couldn’t load the estimate right now.</p><div class="cta">${linkHtml(config.links.scheduling, 'Ask admissions', 'btn primary big', 'primary-cta')}</div></div>`;
    }
  }, immediate ? 0 : 120);
}

function setHours(key, value) {
  if (key === 'core') state.coreFromFollowup = false;
  const max = maxFor(key);
  if (value === 'unsure' || value === null) state[key] = value;
  else state[key] = Math.max(0, Math.min(max, Math.round(Number(value))));
  if (key === 'core' || key === 'skills') {
    state.additional = freshAdditional();
    state.alaCarte[key === 'core' ? 'coreCeus' : 'skillsCeus'] = null;
  }
  if (key === 'supervision') { state.alaCarte.individualHours = null; state.alaCarte.groupSessions = null; }
  syncQuestion(key);
  requestEstimate();
}

function openMode(mode) {
  state.mode = mode || null;
  save();
  const flow = $main.querySelector('#flow');
  flow.innerHTML = flowSection();
  renderResult();
  requestEstimate(true);
  const sec = flow.querySelector('.flow');
  if (sec) {
    // Land the heading just below where the estimate bar sits; focus the heading, not an
    // input (focusing an input on phones scrolls it under the bar).
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = sec.getBoundingClientRect().top + window.scrollY - (($bar.offsetHeight || 96) + 12);
    const h = sec.querySelector('h2');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    window.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
  } else {
    $main.querySelector('[data-testid="ala-action"]')?.focus();
  }
}

// ------------------------------------------------------------------ events
const numOrNull = (v) => (v === '' || v === null || v === undefined ? null : Math.max(0, Number(v)));

$main.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.dataset.range) setHours(t.dataset.range, t.value);
  else if (t.dataset.num) { if (t.value !== '') setHours(t.dataset.num, t.value); }
  else if (t.dataset.prior) {
    state.prior[t.dataset.prior] = numOrNull(t.value);
    state.notice = null;
    if (t.dataset.prior === 'academic' && state.prior.academicUnit === 'credits') {
      const out = $main.querySelector('[data-testid="credits-out"]');
      const txt = state.prior.academic > 0 ? `= ${Math.round(state.prior.academic * 15 * 100) / 100} class hours` : '';
      if (out) out.textContent = txt;
      else if (txt) document.getElementById('prior-academic-hint')?.insertAdjacentHTML('beforeend', ` <strong data-testid="credits-out">${txt}</strong>`);
    }
    requestEstimate();
  } else if (t.dataset.sup) {
    state[t.dataset.sup] = numOrNull(t.value) === null ? null : Math.round(numOrNull(t.value));
    requestEstimate();
  } else if (t.dataset.live) {
    state[t.dataset.live] = t.value === '' ? null : Math.max(0, Math.round(Number(t.value)));
    requestEstimate();
  } else if (t.dataset.ala && t.type === 'number') {
    state.alaCarte[t.dataset.ala] = t.value === '' ? null : Math.max(0, Math.round(Number(t.value)));
    requestEstimate();
  }
});

async function uploadDocument(file) {
  const status = $main.querySelector('#doc-status');
  if (status) status.textContent = `Reviewing ${file.name}…`;
  const fd = new FormData();
  fd.append('path', state.path);
  fd.append('file', file);
  try {
    const res = await fetch('/api/documents', { method: 'POST', body: fd });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'We couldn’t review this document.');
    state.docs = [...(state.docs || []), { fileName: body.fileName || file.name, documentType: body.documentType || '', entries: body.entries || [], added: {} }];
    save();
    renderPrior();
    const st = $main.querySelector('#doc-status');
    if (st) st.textContent = `${file.name} reviewed. Choose what to add to your estimate.`;
  } catch (err) {
    if (status) status.textContent = `${err.message} You can enter the details yourself.`;
  }
}

// Add a detected item to the estimate. Categories are used only when the document stated them;
// otherwise hours go into the Quick Estimate source totals (unassigned), so nothing is counted twice.
function addDocEntry(di, ei) {
  const d = state.docs[di];
  const e = d?.entries?.[ei];
  if (!e || d.added?.[ei]) return;
  const add = (k, v) => { state.prior[k] = (state.prior[k] || 0) + v; };
  if (e.kind === 'supervision') {
    state.supInd = (state.supInd || 0) + (Number(e.individualHours) || 0);
    state.supGrp = (state.supGrp || 0) + (Number(e.groupHours) || 0);
  } else if (e.kind === 'sar') {
    state.sar = 'yes';
  } else {
    const amt = Number(e.totalAmount) || 0;
    const unit = e.totalUnit;
    const allocs = (e.allocations || []).filter((x) => (x.requirement === 'core' || x.requirement === 'training') && Number(x.hours) > 0);
    if (e.creditType === 'academic' && (unit === 'semester_credits' || unit === 'clock_hours')) {
      const hours = unit === 'semester_credits' ? amt * 15 : amt;
      if (state.prior.academicUnit === 'credits' && state.prior.academic) { state.prior.academic *= 15; }
      state.prior.academicUnit = 'hours';
      add('academic', hours);
    } else if (e.creditType === 'aasect_ce') add('aasect', amt);
    else if (e.creditType === 'non_aasect_ce') add('other', amt);
    else add('uncertain', amt || allocs.reduce((sum, x) => sum + Number(x.hours), 0));
    for (const x of allocs) {
      const key = x.requirement === 'core' ? 'core' : 'skills';
      state[key] = Math.min(maxFor(key), (typeof state[key] === 'number' ? state[key] : 0) + Number(x.hours));
      if (e.delivery === 'synchronous') {
        const lk = key === 'core' ? 'liveCore' : 'liveSkills';
        state[lk] = (state[lk] || 0) + Number(x.hours);
      }
    }
  }
  state.prior.unsure = false;
  d.added = { ...(d.added || {}), [ei]: true };
  renderPrior();
  const sup = $main.querySelector('#supervision-wrap');
  if (sup && result && e.kind === 'supervision') { openState['sup-hours'] = true; sup.innerHTML = supervisionBlock(); }
  requestEstimate(true);
}

$main.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.name === 'path') {
    if (state.path !== t.value) switchTrack(t.value);
    if (hasCategories()) openState['by-category'] = true;
    result = null;
    render();
    $main.querySelector(`input[name="path"][value="${t.value}"]`)?.focus();
    requestEstimate(true);
  } else if (t.name === 'academicUnit') {
    // Convert rather than clear: 1 semester credit = 15 class hours.
    const from = state.prior.academicUnit, v = state.prior.academic;
    state.prior.academicUnit = t.value;
    if (typeof v === 'number' && from !== t.value) state.prior.academic = Math.round((t.value === 'credits' ? v / 15 : v * 15) * 100) / 100;
    renderPrior();
    $main.querySelector(`input[name="academicUnit"][value="${t.value}"]`)?.focus();
    requestEstimate(true);
  } else if (t.name === 'liveSkillsDone') {
    state.liveSkillsDone = t.value;
    requestEstimate(true);
  } else if (t.name === 'sar') {
    state.sar = t.value;
    state.alaCarte.sar = null;
    requestEstimate(true);
  } else if ('includeSup' in t.dataset) {
    state.includeSupervision = t.checked;
    requestEstimate(true);
  } else if (t.id === 'doc-file' && t.files?.[0]) {
    uploadDocument(t.files[0]);
    t.value = '';
  } else if (t.dataset.num && t.value === '') setHours(t.dataset.num, null);
  else if (t.dataset.ala === 'sar') { state.alaCarte.sar = t.checked; requestEstimate(true); }
});

$main.addEventListener('submit', (ev) => {
  const f = ev.target.closest('[data-followup-form]');
  if (!f) return;
  ev.preventDefault();
  const v = f.querySelector('#followup-core').value;
  if (v === '') { f.querySelector('#followup-core').focus(); return; }
  state.core = Math.max(0, Math.min(maxFor('core'), Math.round(Number(v))));
  state.coreFromFollowup = true;
  document.activeElement?.blur();
  const wrap = $main.querySelector('#rec-wrap');
  wrap.setAttribute('tabindex', '-1');
  wrap.focus({ preventScroll: true });
  renderPrior();
  requestEstimate(true);
});

$main.addEventListener('toggle', (ev) => {
  if (ev.target.matches?.('details')) openState[ev.target.id] = ev.target.open;
}, true);

$main.addEventListener('click', (ev) => {
  const t = ev.target.closest('button');
  if (!t) return;
  if ('startOver' in t.dataset) startOver();
  else if ('mode' in t.dataset) openMode(t.dataset.mode);
  else if ('openCategories' in t.dataset) {
    const ed = $main.querySelector('#est-details');
    if (ed) { ed.open = true; openState['est-details'] = true; }
    const d = $main.querySelector('#by-category');
    if (d) { d.open = true; openState['by-category'] = true; d.scrollIntoView({ block: 'start' }); (d.querySelector('#core-num') || d.querySelector('input[type=number]'))?.focus({ preventScroll: true }); }
  } else if ('changeAnswers' in t.dataset) {
    state.liveSkillsDone = null;
    if (state.coreFromFollowup) { state.followupDraft = state.core; state.core = null; state.coreFromFollowup = false; }
    renderPrior();
    requestEstimate(true);
    setTimeout(() => $main.querySelector('#followup-core, #rec input')?.focus(), 400);
  } else if ('priorNone' in t.dataset) {
    const had = ['academic', 'aasect', 'other', 'uncertain'].some((k) => state.prior[k] > 0);
    state.prior = { ...freshPrior(), academicUnit: state.prior.academicUnit, academic: 0, aasect: 0, other: 0, uncertain: 0 };
    state.notice = had ? 'We set your prior coursework to 0 and cleared the numbers you had entered.' : null;
    renderPrior();
    requestEstimate(true);
  } else if (t.dataset.transfer) {
    const tr = state.pendingTransfer;
    if (tr && t.dataset.transfer === 'use') for (const k of TRACK_KEYS) state[k] = tr.values[k] ?? null;
    if (tr && t.dataset.transfer === 'use' && typeof state.skills === 'number') state.skills = Math.min(state.skills, maxFor('skills'));
    state.pendingTransfer = null;
    if (hasCategories()) openState['by-category'] = true;
    render();
    requestEstimate(true);
  } else if (t.dataset.addDoc) {
    const [di, ei] = t.dataset.addDoc.split(':').map(Number);
    addDocEntry(di, ei);
  } else if (t.dataset.zero) setHours(t.dataset.zero, 0);
  else if (t.dataset.unsure) setHours(t.dataset.unsure, state[t.dataset.unsure] === 'unsure' ? null : 'unsure');
});

(async () => {
  try {
    config = await (await fetch('/api/config')).json();
    load();
    if (state.path && state.path !== 'deciding' && !config.paths.some((x) => x.path === state.path && x.enabled)) state = fresh();
    if (hasCategories()) openState['by-category'] = true;
    render();
    if (state.path) requestEstimate(true);
  } catch {
    $main.innerHTML = '<div class="card"><p>The track finder could not load. Please try again later.</p></div>';
  }
})();
