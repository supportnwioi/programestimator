// Track finder, one short flow:
//   "Build on the training you've already done." → credential → one rough
//   prior-hours estimate (category breakdown optional) → result right below →
//   Core Program and À La Carte as two short rows, with the full comparison and
//   the À La Carte builder behind secondary links.
// All pricing comes from POST /api/track-estimate (server-side catalog).
const $main = document.getElementById('finder');
const $bar = document.getElementById('price-bar');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PLANNING_COPY = 'This is a planning estimate. We’ll review your prior training and coursework options together and confirm your NWIOI tuition before you enroll.';
const STORE_KEY = 'nwioi-finder-v7';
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
// mode: null | 'ala' (À La Carte builder open)
const freshCollege = () => ({ answer: null, unit: null, amount: null });
const freshCe = () => ({ answer: null, amount: null, approval: null, aasect: null, other: null, unsure: null });
const freshPrior = () => ({ academicUnit: 'hours', academic: null, aasect: null, other: null, uncertain: null, unsure: false });
const fresh = () => ({ path: null, mode: null, prior: freshPrior(), core: null, skills: null, liveCore: null, liveSkills: null, supInd: null, supGrp: null, supPlan: null, includeSupervision: false, sar: null, docs: [], additional: freshAdditional(), alaCarte: freshAla() });
let state = fresh();

const deciding = () => state.path === 'deciding';
const pathCfg = () => config.paths.find((p) => p.path === state.path);
const known = (p) => p && p.amount !== null && p.amount !== undefined;
const maxFor = (key) => pathCfg().benchmarks[key];
const hasCategories = () => state.core !== null || state.skills !== null || state.liveCore !== null || state.liveSkills !== null || (state.docs || []).length > 0;
function load() {
  try {
    const s = JSON.parse(sessionStorage.getItem(STORE_KEY));
    if (s) state = { ...fresh(), ...s, prior: { ...freshPrior(), ...(s.prior || {}) }, docs: Array.isArray(s.docs) ? s.docs : [], additional: { ...freshAdditional(), ...(s.additional || {}) }, alaCarte: { ...freshAla(), ...(s.alaCarte || {}) } };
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
      <span class="pay-name"><strong>${esc(o.label)}</strong>${o.discountPercent ? ` <span class="pay-off">${o.discountPercent}% off</span>` : ' <span class="pay-off muted">standard tuition</span>'}</span>
      <span class="pay-amt">${o.monthly ? `<strong data-testid="pay-${o.key}-monthly">${esc(o.monthlyDisplay)}</strong><span class="small">/month</span>` : `<strong data-testid="pay-${o.key}-total">${esc(o.totalDisplay)}</strong>`}</span>
      <span class="pay-detail small">${o.monthly ? `<span data-testid="pay-${o.key}-total">${esc(o.totalDisplay)}</span> total${o.finalDisplay ? ` · final payment ${esc(o.finalDisplay)}` : ''}` : 'total, paid once'}</span>
    </li>`;
  return `<div class="payments" data-testid="payments">
    <h4 class="pay-h">Payment plans (program tuition only)</h4>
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
    ${pl ? `<p class="small" data-testid="equity-plan"><strong>${s.discountPercent}% off: <span data-testid="equity-total">${esc(pl.totalDisplay)}</span> total</strong>, or ${s.months} monthly payments of <span data-testid="equity-monthly">${esc(pl.monthlyDisplay)}</span>${pl.finalDisplay ? ` (final payment ${esc(pl.finalDisplay)})` : ''}. No added fees.</p>` : ''}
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

function priorQuestion(p) {
  const b = p.benchmarks;
  const pr = state.prior;
  const acadHint = pr.academicUnit === 'credits'
    ? `Semester credits for classes focused on sexuality. AASECT counts 3 semester credits as 45 clock hours.${pr.academic > 0 ? ` <strong data-testid="credits-out">= about ${Math.round(pr.academic * 15)} clock hours</strong>` : ''}`
    : 'Class hours that covered sexuality. If only part of a course did, enter your estimate of that part.';
  const pf = (id, key, label, hint) => `<div class="field prior-field"><label for="${id}">${label}</label>
      <input type="number" id="${id}" data-prior="${key}" min="0" step="${key === 'academic' && pr.academicUnit === 'credits' ? '0.5' : '1'}" inputmode="decimal" value="${pr[key] ?? ''}" placeholder="0">
      <span class="small muted">${hint}</span></div>`;
  return `
  <section class="step" data-testid="quick-estimate" aria-labelledby="quick-h">
    <h2 id="quick-h" class="step-h"><span class="step-n">1</span> Quick Estimate: your previous education</h2>
    <p class="small">Rough numbers are fine. Enter any that apply. You don’t have to choose just one.</p>
    <div class="prior-grid">
      <div class="field prior-field">
        <label for="prior-academic">Academic coursework</label>
        <div class="unit-toggle seg" role="radiogroup" aria-label="Academic coursework units">${[['hours', 'Class hours'], ['credits', 'Semester credits']].map(([k, l]) => `<label><input type="radio" name="academicUnit" value="${k}" ${pr.academicUnit === k ? 'checked' : ''}> ${l}</label>`).join('')}</div>
        <input type="number" id="prior-academic" data-prior="academic" min="0" step="${pr.academicUnit === 'credits' ? '0.5' : '1'}" inputmode="decimal" value="${pr.academic ?? ''}" placeholder="0">
        <span class="small muted">${acadHint} ${linkHtml({ url: ACADEMIC_URL }, 'AASECT degree requirements', '', 'academic-link')}</span>
      </div>
      ${pf('prior-aasect', 'aasect', 'AASECT-approved CE credits', 'Count hour for hour.')}
      ${pf('prior-other', 'other', 'CE credits from another certifying body', 'For example APA, NCHEC or ACCME. AASECT counts these at half value.')}
      ${pf('prior-uncertain', 'uncertain', 'Other education, approval not sure', 'Workshops or trainings you’re not sure qualify. We’ll review them with you; they aren’t counted yet.')}
    </div>
    <p class="small"><button type="button" class="chip-btn" data-prior-unsure aria-pressed="${pr.unsure}">I’m not sure about any of this</button></p>
    ${radioGroup('sar', 'Have you completed an AASECT-approved Sexuality Attitude Reassessment (SAR)?', [['yes', 'Yes'], ['no', 'No'], ['unsure', 'I’m not sure']], state.sar)}
  </section>
  <section class="step" data-testid="sup-q" aria-labelledby="sup-h">
    <h2 id="sup-h" class="step-h"><span class="step-n">2</span> Supervision (optional)</h2>
    <p class="small">Supervision is an AASECT requirement, not a required NWIOI purchase. Tell us what you’ve completed with an ${esc(p.terms.supervisorTitle)}, if anything.</p>
    <div class="grid2">
      <div class="field"><label for="sup-ind">Individual supervision hours completed</label><input type="number" id="sup-ind" data-sup="supInd" min="0" step="1" inputmode="numeric" value="${state.supInd ?? ''}" placeholder="0"></div>
      <div class="field"><label for="sup-grp">Group supervision hours completed</label><input type="number" id="sup-grp" data-sup="supGrp" min="0" step="1" inputmode="numeric" value="${state.supGrp ?? ''}" placeholder="0"></div>
    </div>
    ${radioGroup('supPlan', 'How would you like to complete supervision?', [['nwioi', 'Explore NWIOI’s supervision'], ['independent', 'With an independent supervisor'], ['unsure', 'Not sure yet']], state.supPlan)}
  </section>
  ${det('by-category', '<span class="step-n">3</span> Detailed Review (optional): hours by category, live hours and documents', `
    <p class="small muted">For a more precise estimate. The ${esc(p.pathName)} credential calls for ${b.core} Core Knowledge and ${b.skills} skills training hours, and extra hours in one category don’t count toward the other. When both are filled in, we use these instead of your Quick Estimate total.</p>
    ${hoursQuestion('core', 'Core Knowledge Areas (CKAs)', `Up to ${b.core} hours.`, b.core, 'core knowledge')}
    ${hoursQuestion('skills', b.trainingLabel, `Up to ${b.skills} hours.`, b.skills, 'skills training')}
    <div class="grid2">
      ${numField('live-core', 'data-live="liveCore"', `Live Core Knowledge hours (of ${b.coreLiveMin} required)`, state.liveCore, 'In person or online')}
      ${numField('live-skills', 'data-live="liveSkills"', `Live skills training hours (of ${b.skillsLiveMin} required)`, state.liveSkills, 'In person or online')}
    </div>
    <div class="doc-upload" data-testid="doc-upload">
      <h3 class="sub-h">Transcripts and certificates</h3>
      <p class="small muted">Upload a transcript, syllabus, CE certificate, SAR certificate or supervision log (PDF, Word, text or image). We’ll suggest what to add. Nothing is shared with NWIOI unless you choose to share it later.</p>
      <input type="file" id="doc-file" accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp" data-testid="doc-file">
      <p class="small" id="doc-status" aria-live="polite"></p>
      ${docList()}
    </div>`, 'by-category', 'expand categories')}`;
}

function docList() {
  const docs = state.docs || [];
  if (!docs.length) return '<div data-testid="doc-list"></div>';
  const lbl = (e) => (e.kind === 'supervision' ? `Supervision: ${e.individualHours ?? 0} individual + ${e.groupHours ?? 0} group hours`
    : e.kind === 'sar' ? 'SAR (Sexuality Attitude Reassessment)'
      : `${esc(e.title || 'Course')}${e.totalAmount ? ` · ${e.totalAmount} ${String(e.totalUnit || '').replace('_', ' ')}` : ''}${e.creditType ? ` · ${({ academic: 'academic', aasect_ce: 'AASECT CE', non_aasect_ce: 'other CE body', other: 'other', unsure: 'approval not sure' })[e.creditType] || e.creditType}` : ''}${e.delivery === 'synchronous' ? ' · live' : ''}`);
  return `<ul class="doc-list" data-testid="doc-list">${docs.map((d, di) => `<li><strong>${esc(d.fileName)}</strong> <span class="small muted">${esc(d.documentType || '')}</span>
    <ul>${(d.entries || []).map((e, ei) => `<li class="small">${lbl(e)} ${d.added?.[ei] ? '<span class="chip ok">Added</span>' : `<button type="button" class="link" data-add-doc="${di}:${ei}">Add to my estimate</button>`}</li>`).join('') || '<li class="small muted">Nothing we could use automatically. Admissions can review it with you.</li>'}</ul></li>`).join('')}</ul>`;
}

// What may still be needed after Core, from hour totals. A curriculum review decides how much
// prior coursework actually fills the gap, so rough answers give a range, never a promise.
const hrsRange = (a, b2) => (a === b2 ? plural(a, 'hour') : `${a}–${b2} hours`);
const moneyRange = (a, b2) => (a === b2 ? a : `${a}–${b2}`);
function afterCoreText(ac, b) {
  if (!ac) return '';
  const label = esc(b.trainingLabel);
  const gap = ac.status === 'mapped'
    ? `Core covers ${ac.coveredCore} Core Knowledge and ${ac.coveredSkills} ${label} hours, leaving <strong>${[ac.gapCore ? `${ac.gapCore} Core Knowledge` : '', ac.gapSkills ? `${ac.gapSkills} ${label}` : ''].filter(Boolean).join(' and ') || 'no'} hours</strong> before prior education.`
    : `Core’s 99 hours leave about <strong>${ac.gapTotal} hours</strong> of the ${b.education}. The split between Core Knowledge and skills training is still being confirmed for this credential.`;
  const range = ac.min === ac.max && ac.basis === 'none' ? ''
    : ` ${ac.upTo > 0 ? `Up to ${ac.upTo} of your prior hours could reduce the coursework you still need: ` : ''}estimated <strong data-testid="after-core-range">${hrsRange(ac.min, ac.max)}</strong> remaining${ac.status === 'mapped' && ac.basis === 'categories' && ac.maxSkills === 0 && ac.gapSkills === 0 ? ' (Core Knowledge)' : ''}.`;
  const cost = ac.costMin ? ` <span data-testid="after-core-cost">Estimated cost if purchased at ${esc(ac.rate)} per hour: <strong>${moneyRange(ac.costMin, ac.costMax)}</strong>.</span>` : '';
  const live = '';
  const review = ac.min !== ac.max ? ' A curriculum review will confirm how much your prior coursework fills.' : '';
  const finish = ' <span data-testid="finish-note">Your prior coursework may cover some of these hours. You can complete any remaining coursework through NWIOI or another provider whose training meets the requirements.</span>';
  return `${gap}${range}${cost}${live}${review}${finish}`;
}

function afterCoreBlock() {
  const ac = result.prior.afterCore;
  if (!ac) return '';
  return `<div class="after-core" data-testid="after-core">
    <h4 class="pay-h">What you may still need after Core</h4>
    <p class="small">${afterCoreText(ac, result.benchmarks)}</p>
    ${ac.combinedMin ? `<p class="small muted" data-testid="after-core-total">With Core tuition: ${moneyRange(ac.combinedMin, ac.combinedMax)} estimated in total. Planning estimate.</p>` : ''}
  </div>`;
}

// Payoff: potential time and coursework savings, side by side, from the same hour count.
function savingsBlock(pr) {
  const sv = pr.potentialSavings;
  if (!sv) return '';
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const daysText = pr.days > 0 ? `About ${word(pr.days)} full day${pr.days === 1 ? '' : 's'} of training you may not need to repeat` : 'Training you may not need to repeat';
  return `<div class="savings-block" data-testid="savings-block">
    <p class="savings-lead" data-testid="savings-lead">Your prior training could save you up to ${plural(sv.hours, 'hour')}${sv.display ? ` and ${esc(sv.display)}` : ''} in additional coursework.</p>
    <div class="savings-tiles">
      <div class="tile" data-testid="tile-hours"><span class="tile-label">Estimated educational hours saved</span><strong data-testid="save-hours">${plural(sv.hours, 'hour')}</strong><span>${cap(daysText)}</span></div>
      ${sv.display ? `<div class="tile" data-testid="tile-dollars"><span class="tile-label">Potential tuition savings</span><strong data-testid="save-dollars">${esc(sv.display)}</strong><span>Up to this much in coursework you may not need to buy, at ${esc(sv.rate)} per CEU${sv.draft ? ' <span class="chip warn">Draft rate · preview only</span>' : ''}</span></div>` : ''}
    </div>
    ${sv.display ? `<p class="small" data-testid="savings-sentence">These hours haven’t been reviewed yet. If they count toward your credential and cover coursework you’d otherwise need to take, you could save up to <strong>${esc(sv.display)}</strong> in additional course costs. Admissions will help you confirm which hours count.</p>` : ''}
  </div>`;
}

const ELIGIBILITY_NOTE = 'Estimated eligibility only, not confirmed acceptance. NWIOI reviews your transcripts and certificates, and AASECT makes the final determination about which hours count.';

function resultCtas() {
  const core = result.tracks.core;
  return `<div class="cta result-ctas" data-testid="result-ctas">
    ${linkHtml(core.cta.link, 'Review my prior training', 'btn primary big', 'primary-cta')}
    ${linkHtml(result.calendar, 'Book a free admissions call', 'btn', 'book-call')}
    ${result.scholarship ? linkHtml(result.scholarship.inquiry, 'Ask about the Equity Scholarship', 'btn', 'equity-cta') : ''}
  </div>`;
}

const section = (n, id, title, body, testid) => `<section class="r-sec" id="${id}" data-testid="${testid}" aria-labelledby="${id}-h">
    <h3 id="${id}-h" class="r-h"><span class="r-n">${n}</span>${esc(title)}</h3>${body}</section>`;

const sarText = (sar) => (sar.status === 'included' ? 'Included'
  : sar.status === 'notNeeded' ? 'Not needed (you’ve completed one)'
    : sar.status === 'needed' ? (sar.display || 'Ask admissions')
      : `${sar.display ? `${sar.display} ` : ''}if you need one (not included in the total)`);

// 1. Educational progress
function progressSection() {
  const pr = result.prior, src = pr.sources, b = result.benchmarks, cw = result.tracks.alaCarte.coursework, ac = pr.afterCore;
  const hasCat = pr.basis === 'categories' && pr.state === 'known';
  if (pr.state === 'unresolved' || (src && src.state === 'incomplete' && !hasCat)) {
    const body = pr.unsure || src?.state === 'unsure'
      ? `<p data-testid="result-body">Not sure? That’s common. We can go through your transcripts and certificates with you and show what may count.</p>${src?.ce?.pending ? `<p class="small" data-testid="pending">${plural(src.ce.pending, 'credit')} with an uncertain approval status will be reviewed with you.</p>` : ''}`
      : '<p class="small muted" data-testid="result-body">Add your previous education above to see what may count.</p>';
    return section(1, 'r-progress', 'Educational progress', body, 'r-progress');
  }
  const covered = pr.covered || 0;
  if (covered === 0 && !hasCat) {
    return section(1, 'r-progress', 'Educational progress', `<p data-testid="result-body">${src ? 'You haven’t reported previous education, and that’s fine.' : 'Add your previous education above to see what may count.'} You’ll need ${b.core} Core Knowledge and ${b.skills} skills training hours.</p>`, 'r-progress');
  }
  const lines = [];
  if (src?.college?.hours) lines.push(`<li data-testid="college-line">Academic coursework: about ${plural(src.college.hours, 'hour')}${src.college.unit === 'credits' ? ` (${src.college.amount} semester credits)` : ''}</li>`);
  if (src?.ce?.aasectHours) lines.push(`<li data-testid="ce-aasect-line">AASECT-approved CE: about ${plural(src.ce.aasectHours, 'hour')}</li>`);
  if (src?.ce?.otherCredits) lines.push(`<li data-testid="ce-other-line">CE from another certifying body: ${src.ce.otherCredits} credits, counted at half value (about ${plural(Math.round(src.ce.otherHours), 'hour')})</li>`);
  if (src?.ce?.pending) lines.push(`<li data-testid="pending">${plural(src.ce.pending, 'hour')} of other education pending review (not counted yet)</li>`);
  if (hasCat) {
    lines.push(`<li data-testid="cat-line">Core Knowledge: ${state.core} of ${b.core} hours · ${esc(b.trainingLabel)}: ${state.skills} of ${b.skills} hours</li>`);
    if (pr.unassigned > 0) lines.push(`<li data-testid="unassigned">About ${plural(pr.unassigned, 'more hour')} not yet assigned to a category</li>`);
  }
  const table = hasCat ? `<div class="table-wrap"><table class="req-table" data-testid="req-table">
      <thead><tr><th scope="col">Category</th><th scope="col">Required</th><th scope="col">May qualify</th><th scope="col">Still needed</th></tr></thead>
      <tbody>
        <tr><th scope="row">Core Knowledge</th><td>${b.core}</td><td>${state.core}</td><td>${plural(cw.remainingCore, 'hour')}</td></tr>
        <tr><th scope="row">${esc(b.trainingLabel)}</th><td>${b.skills}</td><td>${state.skills}</td><td>${plural(cw.remainingSkills, 'hour')}</td></tr>
      </tbody></table></div>` : `<p class="small" data-testid="unassigned-note">These hours aren’t assigned to Core Knowledge or ${esc(b.trainingLabel)} yet. <button type="button" class="link" data-open-categories>Use Detailed Review</button> for a category-by-category estimate.</p>`;
  const lv = result.live;
  const liveLine = `<p class="small" data-testid="live-progress">Live (synchronous) hours: ${lv.core.prior ?? 0} of ${lv.core.required} Core Knowledge and ${lv.skills.prior ?? 0} of ${lv.skills.required} skills training entered.</p>`;
  return section(1, 'r-progress', 'Educational progress', `
    ${savingsBlock(pr)}
    <p class="result-big" data-testid="result-body">About <strong>${plural(covered, 'hour')}</strong> of your previous education may count toward the ${b.education} education hours.</p>
    <ul class="small result-lines" data-testid="source-lines">${lines.join('')}</ul>
    ${table}${liveLine}
    <p class="small muted" data-testid="eligibility-note">${esc(ELIGIBILITY_NOTE)}</p>`, 'r-progress');
}

// 2. Recommended educational pathway
function pathwaySection() {
  const rec = result.recommended, core = result.tracks.core;
  const name = rec === 'core' ? core.name : rec === 'alaCarte' ? 'Individual CE Courses' : rec === 'none' ? 'No additional education needed' : null;
  if (!result.reasons?.length) return section(2, 'r-pathway', 'Recommended educational pathway', '<p class="small muted" data-testid="rec-pending">Add your previous education to see which path fits.</p>', 'r-pathway');
  return section(2, 'r-pathway', 'Recommended educational pathway', `
    ${name ? `<p class="rec-path" data-testid="rec-path"><span class="chip ok">Recommended</span> <strong>${esc(name)}</strong></p>` : '<p class="rec-path" data-testid="rec-path-open"><strong>Either path could fit</strong></p>'}
    <ul class="small reasons" data-testid="reasons">${result.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <p class="small muted">${esc(core.name)}: ${esc(core.keyLine)}. ${esc(core.included.slice(0, 3).join(' · '))}.</p>`, 'r-pathway');
}

// 3. Additional coursework, if needed
function courseworkSection() {
  const v = result.investment, core = result.tracks.core, cw = result.tracks.alaCarte.coursework, lv = result.live, b = result.benchmarks;
  if (result.recommended === 'none') return section(3, 'r-coursework', 'Additional coursework', '<p data-testid="coursework-none">None needed based on your answers. Admissions can confirm your topics and live hours.</p>', 'r-coursework');
  const c = v.core, a = v.alaCarte;
  const acx = result.prior.afterCore;
  const coreLine = c ? `<li data-testid="core-line"><strong>With the ${esc(core.name)}:</strong> about ${hrsRange(c.additionalMin, c.additionalMax)} beyond its 99 hours (${moneyRange(c.additionalCostMin, c.additionalCostMax)} as individual CE courses at ${esc(result.prior.planningRate)} per hour). The program leaves ${acx.gapCore ?? acx.gapTotal} ${acx.gapCore !== null ? 'Core Knowledge ' : ''}hours open before prior education${acx.upTo ? `; up to ${acx.upTo} of your prior hours could reduce that, and a curriculum review will confirm how much` : ''}.</li>` : '';
  const alaLine = a ? `<li data-testid="ala-line"><strong>With Individual CE Courses only:</strong> about ${plural(a.hours, 'hour')} (${a.remainingCore} Core Knowledge, ${a.remainingSkills} ${esc(b.trainingLabel.toLowerCase())}), ${esc(a.courseCostDisplay)} at ${esc(result.prior.planningRate)} per hour.</li>`
    : cw.state !== 'known' ? `<li data-testid="ala-line">Individual CE Courses: <button type="button" class="link" data-open-categories>use Detailed Review</button> to see hours by category.</li>` : '';
  const live = `<li data-testid="live-req-skills"><strong>Live skills training:</strong> ${lv.skills.required} hours required. ${lv.skills.coreProvides !== null ? `The ${esc(core.name)} includes ${plural(lv.skills.coreProvides, 'live hour')}${core.workshops ? ` (${core.workshops.count} ${core.workshops.cadence} ${core.workshops.hours}-hour workshops)` : ''}, leaving ${plural(lv.skills.remainingWithCore, 'hour')}.` : ''} Without it: ${plural(lv.skills.remainingWithout, 'live hour')} still needed${lv.individualLiveAvailable ? '' : ' (individual NWIOI CE courses don’t currently include live hours)'}.</li>
    <li data-testid="live-req-core"><strong>Live Core Knowledge:</strong> ${lv.core.required} hours required. ${lv.core.coreProvides === null ? `Ask admissions how many of the ${esc(core.name)}’s Core Knowledge hours are live.` : lv.core.coreProvides === 0 ? `The ${esc(core.name)}’s Core Knowledge hours are asynchronous, so plan for ${plural(lv.core.remainingWithout, 'live hour')} elsewhere.` : `The ${esc(core.name)} includes ${plural(lv.core.coreProvides, 'live hour')}.`}</li>`;
  return section(3, 'r-coursework', 'Additional coursework, if needed', `
    <ul class="small result-lines" data-testid="result-lines">${coreLine}${alaLine}${live}</ul>
    <p class="small"><button type="button" class="link" data-mode="ala" data-testid="ala-action">Customize Individual CE Courses</button> · ${linkHtml(core.secondary.link, core.secondary.label, 'small', 'library-link')}</p>
    <p class="small muted">${esc(result.prior.libraryNote || '')} You can also complete coursework with another provider whose training meets the requirements.</p>`, 'r-coursework');
}

// 4. SAR
function sarSection() {
  const sar = result.investment.sar;
  const body = sar.status === 'notNeeded' ? '<p data-testid="sar-status">You’ve completed a SAR, so nothing is added. Admissions can confirm it meets the requirement.</p>'
    : sar.status === 'needed' ? `<p data-testid="sar-status">You’ll need a SAR: <strong>${esc(sar.display || 'ask admissions')}</strong> through NWIOI, offered separately. It’s included in your educational investment below.</p>`
      : `<p data-testid="sar-status">AASECT requires a 14-hour SAR. NWIOI offers one separately${sar.display ? ` for ${esc(sar.display)}` : ''}. Tell us above if you’ve completed one.</p>`;
  return section(4, 'r-sar', 'SAR (Sexuality Attitude Reassessment)', body, 'r-sar');
}

// 5. Remaining supervision requirements (AASECT, not an NWIOI purchase)
function supervisionReqSection() {
  const s = result.supervision;
  const known = s.completedIndividual !== null || s.completedGroup !== null;
  const status = known
    ? `<ul class="small result-lines" data-testid="sup-remaining">
        <li>Completed: ${plural(s.completedIndividual ?? 0, 'individual hour')} and ${plural(s.completedGroup ?? 0, 'group hour')}${s.groupNotCounted ? ` (${plural(s.groupNotCounted, 'group hour')} over AASECT’s ${s.groupMax}-hour group limit won’t count)` : ''}.</li>
        <li>Still needed: <strong>${plural(s.remaining, 'hour')}</strong>${s.remaining ? `: at least <strong>${plural(s.remainingIndividual, 'individual hour')}</strong>${s.remainingGroupAllowed ? `, and up to ${plural(s.remainingGroupAllowed, 'hour')} that may be group supervision` : ''}` : ''}.</li>
      </ul>`
    : '<p class="small muted" data-testid="sup-remaining">Add the individual and group hours you’ve completed above to see what remains.</p>';
  return section(5, 'r-supervision', 'Remaining supervision requirements', `
    <p class="small" data-testid="sup-requirement">AASECT requires <strong>${s.required} supervision hours</strong> with a certified supervisor: at least ${s.individualMin} individual, up to ${s.groupMax} group, over at least ${s.minMonths} months. This is a certification requirement, and you can meet it with NWIOI or an independent eligible supervisor.</p>
    ${status}`, 'r-supervision');
}

// 6. Optional NWIOI supervision offering
function offeringSection() {
  const o = result.offering, s = result.supervision, core = result.tracks.core;
  if (!o) return section(6, 'r-offering', 'Optional NWIOI supervision', `<p class="small" data-testid="supervision-note">${esc(s.note || 'Ask admissions about NWIOI supervision.')}</p>`, 'r-offering');
  const f = o.full, p = o.partial;
  const indep = s.plan === 'independent';
  const partial = p && o.needed === false ? '<p class="small" data-testid="offering-partial">You’ve completed the supervision hours AASECT requires, so you don’t need NWIOI’s offering.</p>'
    : p && !p.isFull ? `<p class="small" data-testid="offering-partial"><strong>Based on what you still need:</strong> ${plural(p.individualHours, 'individual hour')}${p.groupHours ? ` and ${plural(p.groupHours, 'group hour')} in ${plural(p.groupSessions, `${p.groupSessionHours}-hour session`)}${p.extraGroupHours ? ` (includes ${plural(p.extraGroupHours, 'extra hour')}, since group sessions are ${p.groupSessionHours} hours)` : ''}` : ''}: <strong>${esc(p.totalDisplay)}</strong>.</p>` : '';
  return section(6, 'r-offering', 'Optional NWIOI supervision', `
    <div class="offer-card" data-testid="offering-full">
      <p class="offer-h"><strong>NWIOI ${esc(result.pathName)} supervision</strong> <span class="offer-price" data-testid="offering-total">${esc(f.totalDisplay)}</span></p>
      <p class="small">${f.individualHours} individual hours · ${f.groupHours} group hours in ${f.groupSessions} ${f.groupSessionHours}-hour sessions</p>
      <p class="small muted">${esc(f.description)} Individual and group hours aren’t interchangeable within the offering.</p>
    </div>
    ${partial}
    ${indep ? '<p class="small" data-testid="offering-independent">You’ve chosen to work with an independent supervisor. That’s completely fine, and you can still ask us about NWIOI supervision anytime.</p>' : ''}
    <label class="small include-sup"><input type="checkbox" data-include-sup ${state.includeSupervision && !indep ? 'checked' : ''} ${indep || o.needed === false ? 'disabled' : ''}> Include optional supervision in a combined estimate</label>
    <p class="small muted">${o.discountsApply ? '' : `Payment discounts for the ${esc(core.name)} don’t apply to supervision. `}Supervision is never added to your educational investment automatically.</p>`, 'r-offering');
}

// 7. Estimated investment and payment plans
function investmentSection() {
  const v = result.investment, core = result.tracks.core;
  const c = v.core, a = v.alaCarte, rec = v.recommended;
  const coreCol = c ? `<div class="inv-col${rec === 'core' ? ' is-recommended' : ''}" data-testid="inv-core">
      <h4>${esc(core.name)}</h4>
      <dl class="inv-list">
        <dt>Program tuition</dt><dd data-testid="inv-core-tuition">${esc(c.tuitionDisplay)}</dd>
        <dt>Additional CE courses at ${esc(result.prior.planningRate)} per hour</dt><dd data-testid="inv-core-additional">${hrsRange(c.additionalMin, c.additionalMax)} · ${moneyRange(c.additionalCostMin, c.additionalCostMax)}</dd>
        <dt>SAR</dt><dd data-testid="inv-core-sar">${sarText(c.sar)}</dd>
        <dt class="inv-total">Estimated educational investment</dt><dd class="inv-total" data-testid="inv-core-total">${moneyRange(c.totalMinDisplay, c.totalMaxDisplay)}</dd>
      </dl></div>` : '';
  const alaCol = `<div class="inv-col${rec === 'alaCarte' || rec === 'none' ? ' is-recommended' : ''}" data-testid="inv-ala">
      <h4>Individual CE Courses</h4>
      ${a ? `<dl class="inv-list">
        <dt>Courses at ${esc(result.prior.planningRate)} per hour</dt><dd data-testid="inv-ala-courses">${plural(a.hours, 'hour')} · ${esc(a.courseCostDisplay)}</dd>
        <dt>SAR</dt><dd data-testid="inv-ala-sar">${sarText(a.sar)}</dd>
        <dt class="inv-total">Estimated educational investment</dt><dd class="inv-total" data-testid="inv-ala-total">${esc(a.totalDisplay)}</dd>
      </dl>` : '<p class="small" data-testid="inv-ala-pending">Use <button type="button" class="link" data-open-categories>Detailed Review</button> to compare individual courses by category.</p>'}
    </div>`;
  const combined = v.combined ? `<div class="combined" data-testid="combined"><p><strong>Combined estimate with optional supervision:</strong> <span data-testid="combined-total">${moneyRange(v.combined.totalMinDisplay, v.combined.totalMaxDisplay)}</span></p>
      <p class="small muted">Your educational investment plus ${esc(v.combined.supervisionDisplay)} for NWIOI supervision. Supervision is priced separately and isn’t discounted.</p></div>` : '';
  return section(7, 'r-investment', 'Estimated investment and payment plans', `
    <h4 class="inv-h" id="inv-h">${esc(v.title)}</h4>
    <p class="small" data-testid="investment-excludes">${esc(v.excludes)}</p>
    <div class="inv-grid" data-testid="investment">${coreCol}${alaCol}</div>
    ${result.notes?.length ? `<ul class="small notes" data-testid="notes">${result.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    ${paymentOptions()}
    ${combined}`, 'r-investment');
}

function quickResult() {
  if (!result) return '';
  const note = `<aside class="planning-note" data-testid="planning-note"><strong>This is a planning estimate.</strong> ${esc(PLANNING_NOTE)}</aside>`;
  const ph = result.philosophy;
  return `<div class="quick-result results" data-testid="quick-result">
    <p class="result-h" data-testid="result-h">Your estimate</p>
    ${ph ? `<p class="philosophy-results" data-testid="philosophy-results">${esc(ph.results)}</p>` : ''}
    ${progressSection()}${pathwaySection()}${courseworkSection()}${sarSection()}${supervisionReqSection()}${offeringSection()}${investmentSection()}
    ${note}
    ${resultCtas()}
    <p class="small"><button type="button" class="btn start-over-inline" data-start-over data-testid="start-over-bottom">Start over</button></p>
  </div>`;
}

// ------------------------------------------------------------------ the two options, as short rows
function optionsSection() {
  if (!state.path || !deciding()) return '';
  return `<section class="card" data-testid="deciding">
      <h2>Not sure which credential fits?</h2>
      <p>Sex therapist, sexuality counselor and sexuality educator credentials have different training and supervision requirements. In a free admissions call, we’ll talk about your background and goals, explain how each credential works, and help you choose a direction.</p>
      <div class="cta">${linkHtml(config.links.calendar || config.links.scheduling, 'Talk through my options', 'btn primary big', 'primary-cta')}</div>
    </section>`;
}

function compareDetails() {
  const core = result.tracks.core;
  const comp = core.kind === 'comprehensive';
  const sar = result.investment?.sar;
  const rows = [
    ['Education', `${esc(core.included.slice(0, 3).join(', '))} (99 hours)`, 'The courses you still need, at $35 per hour'],
    ['Supervision', comp ? esc((core.included.find((x) => x.startsWith('Supervision')) || '').replace(/^Supervision: /, '')) : 'Available separately (not included in tuition)', 'Available separately'],
    ['SAR', comp ? 'Included' : `Available separately${sar?.display ? ` (${esc(sar.display)})` : ''}`, `Available separately${sar?.display ? ` (${esc(sar.display)})` : ''}`],
    ['Price', `Package tuition${known(core.price) ? `: ${esc(core.price.display)}` : ''}`, 'Based on what you choose'],
    ['Payment options', (core.paymentOptions || []).length ? core.paymentOptions.map((o) => `${esc(o.label)}${o.discountPercent ? ` (${o.discountPercent}% off)` : ''}`).join(', ') : 'Ask admissions', 'Pay as you buy'],
    ['Good fit if', comp ? 'You want a complete, guided path with supervision' : 'You still need most of the coursework the Education Core covers', 'Your prior training already covers much of what Core teaches'],
  ];
  return det('compare', '<span id="compare-h">Compare full details</span>', `
    <div class="table-wrap"><table class="compare-table" data-testid="compare-table">
      <thead><tr><th scope="col"><span class="sr-only">Detail</span></th><th scope="col">${esc(core.name)} <span class="tier">Tier I</span></th><th scope="col">À La Carte <span class="tier">Tier II</span></th></tr></thead>
      <tbody>${rows.map(([h, a, b]) => `<tr><th scope="row">${h}</th><td>${a}</td><td>${b}</td></tr>`).join('')}</tbody>
    </table></div>
    ${core.extraLinks?.length ? `<p class="small">${core.extraLinks.map((x) => linkHtml(x.link, x.label, 'small')).join(' · ')}</p>` : ''}
    ${core.enroll ? `<p class="small">${linkHtml(core.enroll, `Ready to enroll? Start your ${core.name} enrollment`, 'small', 'enroll')}</p>` : ''}`, '', 'compare');
}

// ------------------------------------------------------------------ À La Carte builder (behind a link)
function alaFlow(p) {
  const b = p.benchmarks;
  return `
  <section class="card flow" id="ala-flow" aria-labelledby="ala-h">
    <h2 id="ala-h">Build your À La Carte estimate</h2>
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
  const active = state.path && !deciding() && result;
  $bar.classList.toggle('is-shown', Boolean(active) && !rowsVisible);
  $bar.setAttribute('aria-hidden', String(!(active && !rowsVisible)));
  if (!active) { $bar.innerHTML = ''; lastBarValue = null; return; }
  const ala = result.tracks.alaCarte, core = result.tracks.core;
  const useAla = state.mode === 'ala';
  const t = useAla ? ala : core;
  const label = useAla ? (ala.fewerThanNeeded ? 'Your selected items' : 'Estimated cost with NWIOI') : 'Package tuition';
  const value = known(t.price) ? t.price.display + (t.price.complete === false ? '+' : '') : t.price.confirmText;
  const parts = [];
  if (!useAla && core.price.payInFull) parts.push(`Pay in full: ${core.price.payInFull.display} (${core.price.payInFull.percent}% off)`);
  if (!useAla && result.prior.covered > 0) parts.push(`${result.prior.covered} prior hours may count`);
  if (useAla && !known(ala.price)) parts.push('Your estimate updates as you choose');
  const sub = parts.join(' · ') || 'Planning estimate';
  const name = useAla ? 'À La Carte' : core.name;
  const changed = lastBarValue !== null && lastBarValue !== name + value + sub;
  lastBarValue = name + value + sub;
  $bar.innerHTML = `<div class="wrap estimate-inner">
      <div class="estimate-text" aria-live="polite" aria-atomic="true">
        <span class="estimate-label">${esc(label)} · <strong>${esc(name)}</strong>${t.price.draft ? ' <span class="chip draft-chip">Draft</span>' : ''}</span>
        <span class="estimate-value ${known(t.price) ? '' : 'confirm-value'}" data-testid="bar-price">${esc(value)}</span>
        <span class="estimate-sub" data-testid="bar-sub">${esc(sub)}</span>
      </div>
      <span class="bar-cta">${linkHtml(config.links.calendar || config.links.scheduling, 'Book a free admissions call', 'btn bar-btn', 'bar-book')}</span>
    </div>`;
  if (changed) {
    const el = $bar.querySelector('.estimate-value');
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }
}

let ticking = false;
function updateBarVisibility() {
  ticking = false;
  const rows = $main.querySelector('#r-investment');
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
  const rows = $main.querySelector('#r-investment');
  if (!rows) rowsVisible = true;
  else { const r = rows.getBoundingClientRect(); if (r.bottom < ($bar.offsetHeight || 90) + 20) rowsVisible = false; else if (r.top > ($bar.offsetHeight || 90)) rowsVisible = true; }
  renderBar();
}
const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(updateBarVisibility); } };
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
    const q = $main.querySelector('#quick-result-wrap');
    if (q) q.innerHTML = quickResult();
    const opts = $main.querySelector('#options');
    if (opts) opts.innerHTML = optionsSection();
    const ac = $main.querySelector('#ala-courses');
    if (ac && result) ac.innerHTML = alaCourses();
    const ar = $main.querySelector('#ala-result');
    if (ar && result) ar.innerHTML = alaResult();
    for (const sel of ['[data-testid="save-hours"]', '[data-testid="save-dollars"]', '[data-testid="result-body"] strong', '[data-testid="combined-cost"]', '[data-testid="price-alaCarte"]', '[data-testid="ala-coursework-cost"]']) flashChanged(sel);
  });
  watchRows();
}

function render() {
  const p = state.path && !deciding() ? pathCfg() : null;
  const ph = config.philosophy || {};
  $main.innerHTML = `
  <section class="intro hero">
    <h1>${esc(ph.title || 'Your education should count.')}</h1>
    <p class="lede-strong" data-testid="tagline">${esc(ph.tagline || 'Save time. Save money. Build on what you already know.')}</p>
    <p class="lede philosophy" data-testid="philosophy">${esc(ph.body || '')}</p>
    ${config.preview ? '<p class="notice warn small">Preview mode: this is a review copy. Prices and wording may change before it goes live.</p>' : ''}
  </section>
  <section class="card start">
    <div class="between start-row">
      <div class="picker">${radioGroup('path', 'Which credential are you working toward?', [...config.paths.filter((x) => x.enabled).map((x) => [x.path, x.pathName]), ['deciding', 'I’m still deciding']], state.path)}</div>
      <button type="button" class="btn start-over" data-start-over data-testid="start-over">↺ Start over</button>
    </div>
  </section>
  ${p ? `<section class="card learned" aria-labelledby="learned-h">
    <h2 id="learned-h" class="sr-only">Your previous education</h2>
    ${requirementsGuide(p)}
    <div class="prior-q" id="prior-q">${priorQuestion(p)}</div>
    <div id="quick-result-wrap" aria-live="polite">${quickResult()}</div>
  </section>` : ''}
  <div id="options">${optionsSection()}</div>
  <div id="flow">${flowSection()}</div>
  <p class="small muted footnote">NWIOI provides training. AASECT makes certification decisions.</p>`;
  $main.setAttribute('aria-busy', 'false');
  watchRows();
}

// Start over: clears every input, uploaded-document reference, recommendation, selected pathway,
// optional purchase, payment-plan view and the locally saved state.
function startOver() {
  clearTimeout(timer);
  controller?.abort();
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
        body: JSON.stringify({ path: state.path, prior: state.prior, core: state.core, skills: state.skills, liveCore: state.liveCore, liveSkills: state.liveSkills, supervisionIndividual: state.supInd, supervisionGroup: state.supGrp, supervisionPlan: state.supPlan, includeSupervision: state.includeSupervision, sar: state.sar, additional: state.additional, alaCarte: state.alaCarte, tuitionOverride: TUITION_OVERRIDE }),
      });
      const body = await res.json();
      if (mine !== seq) return;
      if (!res.ok) throw new Error(body.error || 'Unavailable');
      result = body;
      renderResult();
    } catch (err) {
      if (err.name === 'AbortError') return;
      const opts = $main.querySelector('#options');
      if (opts) opts.innerHTML = `<div class="card"><p>We couldn’t load tuition right now.</p><div class="cta">${linkHtml(config.links.scheduling, 'Inquire About Training', 'btn primary big', 'primary-cta')}</div></div>`;
    }
  }, immediate ? 0 : 120);
}

function setHours(key, value) {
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
    state.prior.unsure = false;
    $main.querySelector('[data-prior-unsure]')?.setAttribute('aria-pressed', 'false');
    if (t.dataset.prior === 'academic' && state.prior.academicUnit === 'credits') {
      const out = $main.querySelector('[data-testid="credits-out"]');
      const txt = state.prior.academic > 0 ? `= about ${Math.round(state.prior.academic * 15)} clock hours` : '';
      if (out) out.textContent = txt;
      else if (txt) t.parentElement.querySelector('.small.muted')?.insertAdjacentHTML('afterbegin', `<strong data-testid="credits-out">${txt}</strong> `);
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
    const q = $main.querySelector('#prior-q');
    withFocus(() => { q.innerHTML = priorQuestion(pathCfg()); });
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
  const scrollY = window.scrollY;
  const q = $main.querySelector('#prior-q');
  q.innerHTML = priorQuestion(pathCfg());
  window.scrollTo(0, scrollY);
  requestEstimate(true);
}

$main.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.name === 'path') {
    const prev = state.path;
    state.path = t.value;
    if (prev !== t.value) { state.alaCarte = freshAla(); state.additional = freshAdditional(); }
    if (!deciding()) for (const k of ['core', 'skills']) if (typeof state[k] === 'number') state[k] = Math.min(state[k], maxFor(k));
    if (hasCategories()) openState['by-category'] = true;
    result = null;
    render();
    $main.querySelector(`input[name="path"][value="${t.value}"]`)?.focus();
    requestEstimate(true);
  } else if (t.name === 'academicUnit') {
    state.prior.academicUnit = t.value;
    state.prior.academic = null;
    const q = $main.querySelector('#prior-q');
    const scrollY = window.scrollY;
    q.innerHTML = priorQuestion(pathCfg());
    window.scrollTo(0, scrollY);
    $main.querySelector(`input[name="academicUnit"][value="${t.value}"]`)?.focus();
    requestEstimate(true);
  } else if (t.name === 'sar' || t.name === 'supPlan') {
    state[t.name] = t.value;
    if (t.name === 'sar') state.alaCarte.sar = null;
    if (t.name === 'supPlan' && t.value === 'independent') state.includeSupervision = false;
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

$main.addEventListener('toggle', (ev) => {
  if (ev.target.matches?.('details.expand, details.compare, details.equity')) openState[ev.target.id] = ev.target.open;
}, true);

$main.addEventListener('click', (ev) => {
  const t = ev.target.closest('button');
  if (!t) return;
  if ('startOver' in t.dataset) startOver();
  else if ('mode' in t.dataset) openMode(t.dataset.mode);
  else if ('openCategories' in t.dataset) {
    const d = $main.querySelector('#by-category');
    if (d) { d.open = true; openState['by-category'] = true; d.scrollIntoView({ block: 'start' }); d.querySelector('input[type=number]')?.focus({ preventScroll: true }); }
  } else if ('priorUnsure' in t.dataset) {
    state.prior = { ...freshPrior(), academicUnit: state.prior.academicUnit, unsure: !state.prior.unsure };
    const q = $main.querySelector('#prior-q');
    const scrollY = window.scrollY;
    q.innerHTML = priorQuestion(pathCfg());
    window.scrollTo(0, scrollY);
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
