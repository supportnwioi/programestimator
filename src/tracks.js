// Track finder: two NWIOI tiers per credential.
// Tier I · Core Program: fixed package tuition (99 CEUs + supervision + SAR).
//   Prior education doesn't change it; it changes how much additional
//   coursework the student may still need, priced at the planning rate.
// Tier II · À La Carte: individual courses, supervision and SAR, shown as one
//   total with a quantities-only breakdown (no unit prices sent to the browser).
// Separate from the detailed engine (src/engine.js).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './store.js';
import { usableLink } from './links.js';

export const DEFAULT_CATALOG = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/tracks.json'), 'utf8'));

const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const money2 = (n) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cents = (n) => Math.round(n * 100) / 100;
const req = (ruleset, k) => ruleset.requirements.find((r) => r.key === k);

export function benchmarks(ruleset) {
  const core = req(ruleset, 'core'), training = req(ruleset, 'training'), sup = req(ruleset, 'supervision');
  return {
    core: core.totalHours,
    skills: training.totalHours,
    education: core.totalHours + training.totalHours,
    supervision: sup.totalHours,
    minMonths: sup.minMonths,
    semesterCreditClockHours: ruleset.creditRules.academicSemesterCreditClockHours,
    nonAasectCeMultiplier: ruleset.creditRules.nonAasectCeMultiplier,
    trainingLabel: training.longLabel,
    coreLabel: 'Core Knowledge Areas (CKAs)',
    coreLiveMin: core.synchronousMin, skillsLiveMin: training.synchronousMin, sarHours: req(ruleset, 'sar')?.hours ?? 14,
  };
}

// Checks each credential's Core Program against its AASECT ruleset.
export function validateCatalog(catalog, rulesetsByPath) {
  const errors = [];
  for (const [cred, tiers] of Object.entries(catalog.credentials || {})) {
    const r = rulesetsByPath[cred];
    if (!r) { errors.push(`${cred}: no active ruleset`); continue; }
    const b = benchmarks(r);
    const c = tiers.core;
    if (!c) { errors.push(`${cred}: missing core`); continue; }
    if (!(c.tuition > 0)) errors.push(`${cred}: Core tuition missing`);
    if (!(c.ceus > 0 && c.ceus <= b.education)) errors.push(`${cred}: Core CEUs must be between 1 and ${b.education}`);
    if (c.kind === 'comprehensive' && c.includesSar !== true) errors.push(`${cred}: the comprehensive Core must include SAR`);
    const m = c.curriculumMapping;
    if (m) {
      if (m.core + m.skills !== c.ceus) errors.push(`${cred}: curriculum mapping ${m.core} + ${m.skills} ≠ ${c.ceus} CEUs`);
      if (m.core > b.core) errors.push(`${cred}: mapped core knowledge ${m.core} exceeds ${b.core}`);
      if (m.skills > b.skills) errors.push(`${cred}: mapped skills training ${m.skills} exceeds ${b.skills}`);
    }
    if (c.includesSupervision) {
      const s = c.supervision || {};
      if (s.individualHours + s.groupHours !== b.supervision) errors.push(`${cred}: supervision package is ${s.individualHours + s.groupHours} hours; target is ${b.supervision}`);
      if (s.groupSessions * s.groupSessionHours !== s.groupHours) errors.push(`${cred}: ${s.groupSessions} × ${s.groupSessionHours}-hour group sessions ≠ ${s.groupHours} group hours`);
      if (s.individualHours < req(r, 'supervision').individualMin) errors.push(`${cred}: individual supervision below the AASECT minimum of ${req(r, 'supervision').individualMin}`);
      if (c.minMonths !== b.minMonths) errors.push(`${cred}: minimum supervision period ${c.minMonths} months; AASECT requires ${b.minMonths}`);
    }
    if (c.education && c.education.coreKnowledge + c.education.skillsAsync + c.education.skillsLive !== c.ceus) errors.push(`${cred}: education breakdown doesn't add up to ${c.ceus} hours`);
    if (c.education && c.education.skillsLive > b.skills) errors.push(`${cred}: live skills hours exceed ${b.skills}`);
    if (tiers.alaCarte?.supervision) errors.push(`${cred}: supervision rates must not be stored in the public catalog`);
    for (const st of [c.status, tiers.alaCarte?.ceuRate?.status, tiers.alaCarte?.sar?.status].filter(Boolean)) {
      if (!['draft', 'approved'].includes(st)) errors.push(`${cred}: status must be "draft" or "approved" (found "${st}")`);
    }
  }
  for (const o of catalog.paymentOptions?.options || []) {
    if (!(o.discount >= 0 && o.discount < 0.5)) errors.push(`paymentOptions ${o.key}: discount must be between 0 and 0.5`);
    if (!(Number.isInteger(o.months) && o.months >= 1)) errors.push(`paymentOptions ${o.key}: months must be a whole number of at least 1`);
  }
  const eq = catalog.equityScholarship;
  if (eq && !(eq.discount >= 0 && eq.discount < 0.5 && Number.isInteger(eq.months) && eq.months >= 1)) errors.push('equityScholarship: discount must be between 0 and 0.5 and months a whole number');
  return errors;
}

const visible = (status, preview) => status === 'approved' || (preview && status === 'draft');

// unanswered (null) / unsure / hours are three distinct states.
function parseHours(v, max) {
  if (v === 'unsure') return { state: 'unsure' };
  if (v === null || v === undefined || v === '') return { state: 'unanswered' };
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return { state: 'unanswered' };
  return { state: 'hours', hours: Math.min(Math.round(n), max) };
}
const answered = (a) => a.state !== 'unanswered';
const qty = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v)));
const dollars = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v) * 100) / 100);

/**
 * A payment plan in whole cents: total = tuition × (1 − discount), rounded to the cent;
 * monthly = total ÷ months rounded to the cent; the final payment absorbs the rounding so
 * the payments add up to the exact total. No fees.
 */
export function paymentPlan(tuition, discount, months) {
  const totalCents = Math.round(tuition * 100 * (1 - discount));
  const monthlyCents = Math.round(totalCents / months);
  const finalCents = totalCents - monthlyCents * (months - 1);
  return { total: totalCents / 100, monthly: monthlyCents / 100, final: finalCents / 100, months, discount };
}

function planText(plans, preview) {
  return (plans || []).filter((p) => visible(p.status, preview) && p.monthly > 0 && p.months > 0 && p.total > 0)
    .map((p) => ({ text: `${money(p.monthly)}/month for ${p.months} months (${money(p.total)} total)`, draft: p.status !== 'approved' }));
}

/**
 * What prior education may cover alongside Core, and what may still be needed.
 * With a confirmed curriculum mapping, each category is calculated on its own and
 * prior hours that overlap NWIOI's curriculum count once. Without one, the gap is
 * education benchmark − Core CEUs (e.g. 150 − 99 = 51): a rough planning estimate.
 */
/**
 * Prior learning from where it was earned. College coursework: class hours, or semester credits
 * × 15 (3 credits = 45 clock hours). Continuing education: AASECT-approved credits hour for hour,
 * other professional CE bodies at half value, unsure credits left pending review. Category unknown.
 */
export function priorSources(b, rules, college = {}, ce = {}) {
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));
  const ca = ['yes', 'no', 'unsure'].includes(college.answer) ? college.answer : null;
  const ea = ['yes', 'no', 'unsure'].includes(ce.answer) ? ce.answer : null;
  const unit = college.unit === 'credits' ? 'credits' : 'hours';
  const amount = num(college.amount);
  const collegeHours = ca === 'yes' && amount !== null ? (unit === 'credits' ? amount * rules.academicSemesterCreditClockHours : amount) : ca === 'no' ? 0 : null;
  const aasect = num(ce.aasect), other = num(ce.other), pending = num(ce.unsure);
  const ceEntered = ea === 'yes' && [aasect, other, pending].some((x) => x !== null);
  const ceHours = ea === 'yes' ? (ceEntered ? (aasect ?? 0) * rules.aasectCeMultiplier + (other ?? 0) * rules.nonAasectCeMultiplier : null) : ea === 'no' ? 0 : null;
  const parts = [collegeHours, ceHours].filter((x) => x !== null);
  const anyHours = parts.length > 0;
  const rawTotal = parts.reduce((a, x) => a + x, 0);
  let state;
  if (ca === null && ea === null) state = 'unanswered';
  else if (anyHours && rawTotal > 0) state = 'hours';
  else if ((ca === 'unsure' || ea === 'unsure') || (pending ?? 0) > 0) state = 'unsure';
  else if (ca === 'no' && ea === 'no') state = 'zero';
  else if (ca === 'no' && ea === null) state = 'zero';
  else if (ea === 'no' && ca === null) state = 'zero';
  else state = 'incomplete';
  return {
    state, total: Math.min(Math.round(rawTotal), b.education),
    college: { answer: ca, unit, amount, hours: collegeHours === null ? null : Math.round(collegeHours) },
    ce: { answer: ea, aasectCredits: aasect, otherCredits: other, aasectHours: aasect === null ? null : Math.round(aasect * rules.aasectCeMultiplier), otherHours: other === null ? null : Math.round(other * rules.nonAasectCeMultiplier * 10) / 10, pending: pending ?? 0, hours: ceHours === null ? null : Math.round(ceHours) },
  };
}

/**
 * What may still be needed after Core, from hour totals only. Self-reported hours may repeat
 * topics or not qualify, so nothing is guaranteed until the coursework is reviewed:
 *   best case  – prior hours fill requirements Core leaves open;
 *   upper end  – always the full remaining-hours gap.
 * With a curriculum mapping, each category is handled on its own (extra hours in one category
 * never reduce another's gap); without one, the 51-hour gap isn't split.
 */
export function afterCore(b, core, ck, sk, tot) {
  const m = core.curriculumMapping || null;
  const gapTotal = b.education - core.ceus;
  const out = { status: m ? 'mapped' : 'pending', gapTotal, gapCore: m ? b.core - m.core : null, gapSkills: m ? b.skills - m.skills : null,
    coveredCore: m ? m.core : null, coveredSkills: m ? m.skills : null, live: m?.live || null };
  const cat = (total, covered, prior) => {
    const gap = total - covered;
    return { gap, best: Math.max(0, gap - prior), worst: gap };
  };
  if (m && ck.state === 'hours' && sk.state === 'hours') {
    const c1 = cat(b.core, m.core, ck.hours), c2 = cat(b.skills, m.skills, sk.hours);
    return { ...out, basis: 'categories', min: c1.best + c2.best, max: c1.worst + c2.worst,
      minCore: c1.best, maxCore: c1.worst, minSkills: c2.best, maxSkills: c2.worst, upTo: (c1.worst - c1.best) + (c2.worst - c2.best) };
  }
  const prior = ck.state === 'hours' && sk.state === 'hours' ? ck.hours + sk.hours
    : Math.max(tot.state === 'hours' ? tot.hours : 0, (ck.state === 'hours' ? ck.hours : 0) + (sk.state === 'hours' ? sk.hours : 0));
  if (prior > 0) {
    const max = gapTotal;
    const min = Math.max(0, gapTotal - prior);
    return { ...out, basis: ck.state === 'hours' && sk.state === 'hours' ? 'categories' : 'total', min, max, upTo: Math.min(prior, gapTotal) };
  }
  return { ...out, basis: 'none', min: gapTotal, max: gapTotal, upTo: 0 };
}

export function priorCoverage(b, core, ck, sk, total = { state: 'unanswered' }) {
  const mapping = core.curriculumMapping || null;
  const gap = b.education - core.ceus;
  const base = { nwioiCeus: core.ceus, mappingKnown: Boolean(mapping), gapBeforePrior: gap, gapCore: mapping ? b.core - mapping.core : null, gapSkills: mapping ? b.skills - mapping.skills : null, rough: !mapping, basis: 'categories' };
  // One self-reported total (no category split): hours that may count overall, and
  // the arithmetic gap beyond Core. Always a rough planning estimate.
  // A rough total never assigns hours to a category, declares one complete, or says how much
  // can be skipped: no remaining-CEU or cost estimate from it.
  if (!(ck.state === 'hours' && sk.state === 'hours') && total.state === 'hours') {
    const assigned = (ck.state === 'hours' ? ck.hours : 0) + (sk.state === 'hours' ? sk.hours : 0);
    return { ...base, basis: 'total', rough: true, state: 'rough', covered: Math.max(total.hours, assigned), reported: total.hours,
      knownCore: ck.state === 'hours' ? ck.hours : null, knownSkills: sk.state === 'hours' ? sk.hours : null, remaining: null, remainingCore: null, remainingSkills: null };
  }
  if (ck.state !== 'hours' || sk.state !== 'hours') {
    if (total.state === 'unsure' && ck.state !== 'hours' && sk.state !== 'hours') return { ...base, basis: 'total', state: 'unresolved', knownCore: null, knownSkills: null, unsure: true };
    return { ...base, state: 'unresolved', knownCore: ck.state === 'hours' ? ck.hours : null, knownSkills: sk.state === 'hours' ? sk.hours : null, unsure: [ck, sk].some((a) => a.state === 'unsure') };
  }
  const reported = ck.hours + sk.hours;
  if (mapping) {
    const coreGap = Math.max(0, b.core - mapping.core - ck.hours);
    const skillsGap = Math.max(0, b.skills - mapping.skills - sk.hours);
    const counted = (b.core - mapping.core - coreGap) + (b.skills - mapping.skills - skillsGap);
    return { ...base, state: 'known', covered: reported, reported, counted, overlap: reported - counted, remaining: coreGap + skillsGap, remainingCore: coreGap, remainingSkills: skillsGap };
  }
  const counted = Math.min(gap, reported);
  return { ...base, state: 'known', covered: reported, reported, counted, overlap: reported - counted, remaining: gap - counted, remainingCore: null, remainingSkills: null };
}

/**
 * input: { core, skills, supervision: number|'unsure'|null; sar: 'yes'|'no'|'unsure'|null;
 *          supervisionWhere: 'nwioi'|'outside'|'help'|null;
 *          additional: { nwioiCeus, outsideCost } (null = default);
 *          alaCarte: { coreCeus, skillsCeus, sar, individualHours, groupSessions } (null = suggestion) }
 * links: { booking, contact } raw URLs from settings
 */
export function trackEstimate(catalog, ruleset, input, { preview = false, links = {} } = {}) {
  const cred = ruleset.path;
  const tiers = catalog.credentials[cred];
  const names = catalog.tierNames;
  const b = benchmarks(ruleset);
  const ck = parseHours(input.core, b.core);
  const sk = parseHours(input.skills, b.skills);
  const hasSources = Boolean(input.college?.answer || input.ce?.answer);
  const sources = hasSources ? priorSources(b, ruleset.creditRules, input.college, input.ce) : null;
  const tot = sources
    ? (sources.state === 'hours' ? { state: 'hours', hours: sources.total } : sources.state === 'zero' ? { state: 'hours', hours: 0 } : sources.state === 'unsure' ? { state: 'unsure' } : { state: 'unanswered' })
    : parseHours(input.total, b.education);
  const liveIn = { core: parseHours(input.liveCore, b.core), skills: parseHours(input.liveSkills, b.skills) };
  const sup = parseHours(input.supervision, b.supervision);
  const sar = ['yes', 'no', 'unsure'].includes(input.sar) ? input.sar : null;
  const where = ['nwioi', 'outside', 'help'].includes(input.supervisionWhere) ? input.supervisionWhere : null;
  const booking = usableLink(links.booking, preview);
  const library = usableLink(catalog.library?.url, preview);
  const payCfg = catalog.paymentOptions || {};
  const payVisible = visible(payCfg.status, preview);
  const planRate = catalog.planningRate || {};
  const planRateVisible = planRate.perCeu > 0 && visible(planRate.status, preview);

  // ---- Core: Educator = comprehensive Core Program (education + supervision + SAR);
  //      Counselor / Therapist = Education Core (99 education hours only).
  const c = tiers.core;
  const comprehensive = c.kind === 'comprehensive';
  const coreName = comprehensive ? names.core : (names.educationCore || 'Education Core');
  const cVisible = visible(c.status, preview);
  let corePrice = { amount: null, confirmText: `Confirm ${coreName} tuition with admissions` };
  if (cVisible) {
    corePrice = { amount: c.tuition, display: money(c.tuition), label: 'Package tuition', fixed: true, draft: c.status !== 'approved' };
    const full = payVisible && (payCfg.options || []).find((o) => o.months === 1 && o.discount > 0);
    if (full) {
      const due = paymentPlan(c.tuition, full.discount, 1).total;
      corePrice.payInFull = { amount: due, display: money2(due), savings: money2(cents(c.tuition - due)), percent: Math.round(full.discount * 100), draft: payCfg.status !== 'approved' };
    }
  }
  const ed = c.education || { coreKnowledge: c.curriculumMapping?.core, skillsAsync: null, skillsLive: null };
  const label = b.trainingLabel;
  const edItems = [
    `${ed.coreKnowledge} Core Knowledge CEUs`,
    ...(ed.skillsAsync !== null && ed.skillsAsync !== undefined ? [`${ed.skillsAsync} asynchronous ${label} CEUs`, `${ed.skillsLive} live ${label} CEUs`] : []),
  ];
  const sarPrice = tiers.alaCarte?.sar && visible(tiers.alaCarte.sar.status, preview) ? tiers.alaCarte.sar.price : null;
  const enrollLink = cVisible ? usableLink(c.links?.enroll, preview) : null;
  const core = {
    key: 'core', kind: comprehensive ? 'comprehensive' : 'education', name: coreName, price: corePrice,
    paymentPlans: [],
    // Payment options apply to Core tuition only (never to additional CEUs, SAR or supervision).
    // Prior training never changes these.
    paymentOptions: cVisible && payVisible ? (payCfg.options || []).map((o) => {
      const pl = paymentPlan(c.tuition, o.discount, o.months);
      return { key: o.key, label: o.label, months: o.months, discountPercent: Math.round(o.discount * 100),
        total: pl.total, totalDisplay: money2(pl.total), monthly: o.months > 1 ? pl.monthly : null, monthlyDisplay: o.months > 1 ? money2(pl.monthly) : null,
        final: o.months > 1 ? pl.final : null, finalDisplay: o.months > 1 && pl.final !== pl.monthly ? money2(pl.final) : null };
    }) : [],
    paymentDraft: payCfg.status !== 'approved',
    lead: c.lead,
    keyLine: comprehensive
      ? `${c.ceus} education hours, ${c.supervision.individualHours + c.supervision.groupHours} supervision hours, and SAR included`
      : `${c.ceus} education hours. Supervision and SAR available separately`,
    included: comprehensive
      ? [...edItems, `Supervision: ${c.supervision.description} (over at least ${c.minMonths} months)`, 'SAR included', ...c.highlights]
      : [...edItems, `${c.ceus} education hours in total`, 'Supervision available separately', `SAR available separately${sarPrice ? ` (${money(sarPrice)})` : ''}`, ...c.highlights],
    supervisionNote: comprehensive ? null : c.supervisionNote,
    cta: { label: 'Review my prior training', link: booking },
    secondary: { label: 'Explore the NWIOI course library', link: library },
    enroll: enrollLink,
    extraLinks: [['Meet your supervisors', c.links?.supervisors], ['See a sample training weekend', c.links?.sampleWeekend]]
      .map(([lbl, u]) => ({ label: lbl, link: usableLink(u, preview) })).filter((x) => x.link),
  };

  // ---- Prior training: what may count, mapped by category and counted once.
  const cov = priorCoverage(b, c, ck, sk, tot);
  const dayHours = catalog.trainingDay?.hours || 8;
  const rateNum = planRateVisible ? planRate.perCeu : null;
  const ac = afterCore(b, c, ck, sk, tot);
  const prior = { ...cov, planningRate: rateNum !== null ? money(rateNum) : null, libraryNote: catalog.library?.note || null,
    gapCost: rateNum !== null ? money(cov.gapBeforePrior * rateNum) : null,
    afterCore: { ...ac, rate: rateNum !== null ? money(rateNum) : null,
      costMin: rateNum !== null ? money(ac.min * rateNum) : null, costMax: rateNum !== null ? money(ac.max * rateNum) : null,
      combinedMin: rateNum !== null && cVisible ? money(c.tuition + ac.min * rateNum) : null, combinedMax: rateNum !== null && cVisible ? money(c.tuition + ac.max * rateNum) : null },
    days: (cov.state === 'known' || cov.state === 'rough') && cov.covered >= dayHours ? Math.round(cov.covered / dayHours) : 0, dayHours,
    sources,
    // Hours saved and potential tuition savings: the same preliminary hour count × $35, compared
    // with buying all 150 education hours. Informational only — never subtracted from a total,
    // because the totals already use the reduced remaining hours.
    potentialSavings: (cov.state === 'known' || cov.state === 'rough') && cov.covered > 0
      ? { hours: cov.covered, rate: rateNum !== null ? money(rateNum) : null, amount: rateNum !== null ? cov.covered * rateNum : null, display: rateNum !== null ? money(cov.covered * rateNum) : null, draft: rateNum !== null && planRate.status !== 'approved' }
      : null,
    unassigned: cov.basis === 'categories' && cov.state === 'known' && tot.state === 'hours' && tot.hours > cov.covered ? tot.hours - cov.covered : 0,
    live: {
      core: liveIn.core.state === 'hours' ? { hours: liveIn.core.hours, min: b.coreLiveMin } : null,
      skills: liveIn.skills.state === 'hours' ? { hours: liveIn.skills.hours, min: b.skillsLiveMin } : null,
    } };
  if (cov.state === 'known') prior.priorSavings = rateNum !== null && cov.counted > 0 ? { amount: cov.counted * rateNum, display: money(cov.counted * rateNum) } : null;

  // ---- À La Carte: individual courses (and SAR if needed). Supervision is never priced.
  const m = tiers.alaCarte;
  const rate = m.ceuRate.amount;
  const rateVis = visible(m.ceuRate.status, preview), sarVis = visible(m.sar.status, preview);
  const sarOffered = sar !== 'yes';
  const suggestion = {
    coreCeus: ck.state === 'hours' ? b.core - ck.hours : null,
    skillsCeus: sk.state === 'hours' ? b.skills - sk.hours : null,
    sar: sar === 'no',
  };
  const sel = {
    coreCeus: qty(input.alaCarte?.coreCeus) ?? suggestion.coreCeus,
    skillsCeus: qty(input.alaCarte?.skillsCeus) ?? suggestion.skillsCeus,
    // SAR is included only when the visitor ticks it; answering "No" only highlights the offer.
    sar: sarOffered && input.alaCarte?.sar === true,
  };
  if (sel.coreCeus !== null) sel.coreCeus = Math.min(sel.coreCeus, b.core);
  if (sel.skillsCeus !== null) sel.skillsCeus = Math.min(sel.skillsCeus, b.skills);
  const lines = [];
  const missing = [];
  for (const [key, lbl, n] of [['coreCeus', 'Core Knowledge CEUs', sel.coreCeus], ['skillsCeus', `${label} CEUs`, sel.skillsCeus]]) {
    if (n === null) missing.push(key);
    else if (!rateVis) missing.push('ceuRate');
    else if (n > 0) lines.push({ label: `${n} ${lbl}`, amount: n * rate, group: 'education' });
  }
  if (sel.sar) { if (sarVis) lines.push({ label: 'SAR (Sexuality Attitude Reassessment)', amount: m.sar.price, group: 'sar' }); else missing.push('sarPrice'); }
  const total = lines.reduce((sum, l) => sum + l.amount, 0);
  const parts = [lines.some((l) => l.group === 'education') && 'courses', lines.some((l) => l.group === 'sar') && 'SAR'].filter(Boolean);
  const basedOn = parts.length ? `Based on the ${parts.join(' and ')} you’d buy individually from NWIOI through ${names.alaCarte}.` : null;
  const draftAla = [rateVis && m.ceuRate.status !== 'approved', sarVis && sel.sar && m.sar.status !== 'approved'].some(Boolean);
  const alaNotes = ['Supervision is available separately and isn’t included in this estimate.'];
  if (missing.includes('coreCeus')) alaNotes.push(ck.state === 'unsure' ? 'Core knowledge hours still need review. Choose how many core CEUs you expect to buy, or review it with admissions.' : 'Choose how many core knowledge CEUs you expect to buy.');
  if (missing.includes('skillsCeus')) alaNotes.push(sk.state === 'unsure' ? `${label} hours still need review. Choose how many you expect to buy, or review it with admissions.` : `Choose how many ${label.toLowerCase()} CEUs you expect to buy.`);
  if (missing.includes('ceuRate') || missing.includes('sarPrice')) alaNotes.push('Confirm À La Carte pricing with admissions.');
  const alaComplete = !missing.length;
  // Coursework still needed through À La Carte (no package hours): each category's gap after
  // prior coursework, kept separate. Planning estimate.
  let coursework;
  if (ck.state === 'hours' && sk.state === 'hours') {
    const rc = b.core - ck.hours, rs = b.skills - sk.hours, rem = rc + rs;
    coursework = { state: 'known', remaining: rem, remainingCore: rc, remainingSkills: rs,
      cost: rateVis ? { amount: rem * rate, display: money(rem * rate), rate: money(rate), draft: m.ceuRate.status !== 'approved' } : null, basis: 'standalone' };
  } else if (tot.state === 'hours' && tot.hours === 0 && ck.state !== 'hours' && sk.state !== 'hours') {
    coursework = { state: 'known', remaining: b.education, remainingCore: b.core, remainingSkills: b.skills,
      cost: rateVis ? { amount: b.education * rate, display: money(b.education * rate), rate: money(rate), draft: m.ceuRate.status !== 'approved' } : null, basis: 'standalone' };
  } else {
    coursework = { state: 'unresolved', remainingCore: ck.state === 'hours' ? b.core - ck.hours : null, remainingSkills: sk.state === 'hours' ? b.skills - sk.hours : null, unsure: [ck, sk].some((a2) => a2.state === 'unsure') };
  }
  const selectedEdu = (sel.coreCeus ?? 0) + (sel.skillsCeus ?? 0);
  const fewerThanNeeded = coursework.state === 'known' && selectedEdu < coursework.remaining;
  const alaCarte = {
    key: 'alaCarte', name: names.alaCarte,
    price: lines.length || alaComplete
      ? { amount: total, display: money(total), label: 'Estimated cost with NWIOI', fixed: false, draft: draftAla, complete: alaComplete }
      : { amount: null, label: 'Estimated cost with NWIOI', confirmText: missing.includes('ceuRate') ? 'Confirm À La Carte pricing with admissions' : 'Choose what you’d buy to see your estimate' },
    coursework, fewerThanNeeded,
    items: lines.map((l) => l.label), basedOn, notes: alaNotes, selection: sel, suggestion,
    sarOffer: sarOffered ? (sar === 'no' ? 'Add SAR' : 'Add SAR if needed') : null,
    units: { trainingLabel: label },
    included: ['The individual courses you choose', 'SAR if you need one', 'Supervision available separately'],
    cta: { label: 'Explore the NWIOI course library', link: usableLink(m.links?.courses, preview) || library },
    secondary: { label: 'Book a free admissions call', link: usableLink(links.calendar, preview) || booking },
  };

  // ---- SAR: included in the comprehensive Core; $650 separately otherwise, only when needed.
  const sarInfo = comprehensive
    ? { status: 'included' }
    : { status: sar === 'yes' ? 'notNeeded' : sar === 'no' ? 'needed' : 'optional', price: sarPrice, display: sarPrice !== null ? money(sarPrice) : null };
  const sarCost = !comprehensive && sar === 'no' && sarPrice !== null ? sarPrice : 0;

  // ---- Estimated Educational Investment (education only; never supervision).
  const r = rateNum;
  const corePath = cVisible && r !== null ? {
    tuition: c.tuition, tuitionDisplay: money(c.tuition),
    additionalMin: ac.min, additionalMax: ac.max, additionalCostMin: money(ac.min * r), additionalCostMax: money(ac.max * r),
    sar: sarInfo,
    totalMin: c.tuition + ac.min * r + sarCost, totalMax: c.tuition + ac.max * r + sarCost,
    totalMinDisplay: money(c.tuition + ac.min * r + sarCost), totalMaxDisplay: money(c.tuition + ac.max * r + sarCost),
    payInFullTotalMin: corePrice.payInFull ? money2(corePrice.payInFull.amount + ac.min * r + sarCost) : null,
  } : null;
  const alaPath = coursework.state === 'known' && coursework.cost ? {
    hours: coursework.remaining, remainingCore: coursework.remainingCore, remainingSkills: coursework.remainingSkills,
    courseCost: coursework.cost.amount, courseCostDisplay: coursework.cost.display,
    sar: comprehensive ? { status: sar === 'yes' ? 'notNeeded' : sar === 'no' ? 'needed' : 'optional', price: sarPrice, display: sarPrice !== null ? money(sarPrice) : null } : sarInfo,
    total: coursework.cost.amount + (sar === 'no' && sarPrice !== null ? sarPrice : 0),
    totalDisplay: money(coursework.cost.amount + (sar === 'no' && sarPrice !== null ? sarPrice : 0)),
  } : null;

  // Which educational pathway fits. Education Core costs $35/hour like individual courses, so it
  // only makes sense when the student wouldn't be paying again for hours they've already done.
  // Prior hours that overlap Core's own content are "paid twice"; if that outweighs Core's
  // pay-in-full discount, individual courses fit better.
  const pifSavings = corePrice.payInFull ? c.tuition - corePrice.payInFull.amount : 0;
  let recommended = null, overlap = null, overlapRange = null;
  const reasons = [];
  const cat = ck.state === 'hours' && sk.state === 'hours';
  if (!comprehensive && cVisible && r !== null) {
    const coveredCore = c.curriculumMapping?.core ?? 39, coveredSkills = c.curriculumMapping?.skills ?? 60;
    const coreGap = b.core - coveredCore;
    // Hours of prior education that would be "paid again" inside the Education Core.
    // Fewest: prior Core Knowledge fills the gap Core leaves open first. Most: it repeats
    // topics Core already teaches. Skills hours always overlap (Core includes all 60).
    if (cat) overlapRange = [Math.max(0, ck.hours - coreGap) + Math.min(sk.hours, coveredSkills), Math.min(ck.hours, coveredCore) + Math.min(sk.hours, coveredSkills)];
    else if (tot.state === 'hours' && ck.state !== 'hours' && sk.state !== 'hours') overlapRange = [Math.max(0, tot.hours - cov.gapBeforePrior), Math.min(tot.hours, c.ceus)];
    if (overlapRange) {
      overlap = overlapRange[0];
      if (overlapRange[0] * r > pifSavings) {
        recommended = 'alaCarte';
        reasons.push(`Your prior training may already cover at least ${plural(overlapRange[0], 'hour')} of what the ${coreName} includes. Choosing individual courses means you wouldn’t pay again for that education.`);
      } else if (overlapRange[1] * r <= pifSavings) {
        recommended = 'core';
        reasons.push(overlapRange[1] === 0
          ? `Your prior training doesn’t overlap what the ${coreName} teaches. It costs the same $${r} per hour as individual courses and adds payment plans, a ${corePrice.payInFull?.percent ?? 0}% pay-in-full discount, and structured live training.`
          : `At most ${plural(overlapRange[1], 'hour')} of the ${coreName} may overlap your prior training, less than its pay-in-full discount, and it includes structured live training.`);
      } else {
        reasons.push(`Either path could cost less. It depends on whether your prior Core Knowledge topics match what the ${coreName} teaches (between ${overlapRange[0]} and ${plural(overlapRange[1], 'hour')} could overlap). A curriculum review will show which path saves more.`);
      }
      reasons.push('Based on your answers. Admissions will review your prior training to confirm which topics and live hours count.');
    }
  } else if (comprehensive && (answered(tot) || (answered(ck) && answered(sk)))) {
    recommended = 'core';
    reasons.push(`The ${coreName} includes ${c.ceus} education hours, your full supervision package, and SAR at a fixed tuition.`);
    if (sup.state === 'hours' && sup.hours / b.supervision >= catalog.recommendation.modularWhenPriorSupervisionShareAtLeast) reasons.push(`You’ve completed about ${sup.hours} of the ${b.supervision} supervision hours. Ask admissions whether ${names.alaCarte} fits better.`);
  }
  const ready = recommended !== null || reasons.length > 0;
  const notes = [];
  if (sar === 'yes') notes.push(comprehensive ? 'You said you’ve completed a SAR. SAR is included in the Core Program either way, and tuition stays the same.' : 'You said you’ve completed a SAR, so it isn’t added to your estimate. Admissions can confirm it meets the requirement.');

  // ---- Live (synchronous) training still required.
  const liveCoreCore = c.curriculumMapping?.live?.core ?? null, liveSkillsCore = c.curriculumMapping?.live?.skills ?? ed.skillsLive ?? null;
  const priorLiveCore = liveIn.core.state === 'hours' ? liveIn.core.hours : 0, priorLiveSkills = liveIn.skills.state === 'hours' ? liveIn.skills.hours : 0;
  const live = {
    core: { required: b.coreLiveMin, prior: liveIn.core.state === 'hours' ? liveIn.core.hours : null, coreProvides: liveCoreCore,
      remainingWithCore: liveCoreCore === null ? null : Math.max(0, b.coreLiveMin - liveCoreCore - priorLiveCore), remainingWithout: Math.max(0, b.coreLiveMin - priorLiveCore) },
    skills: { required: b.skillsLiveMin, prior: liveIn.skills.state === 'hours' ? liveIn.skills.hours : null, coreProvides: liveSkillsCore,
      remainingWithCore: liveSkillsCore === null ? null : Math.max(0, b.skillsLiveMin - liveSkillsCore - priorLiveSkills), remainingWithout: Math.max(0, b.skillsLiveMin - priorLiveSkills) },
  };

  // ---- Supervision: requirement status only. Never priced.
  const supReq = req(ruleset, 'supervision');
  const supervision = {
    required: b.supervision, individualMin: supReq.individualMin, minMonths: b.minMonths,
    completed: sup.state === 'hours' ? sup.hours : null, state: sup.state,
    remaining: sup.state === 'hours' ? Math.max(0, b.supervision - sup.hours) : null,
    included: comprehensive, packageDescription: comprehensive ? c.supervision.description : null,
    note: comprehensive ? null : c.supervisionNote,
  };

  const investment = {
    title: 'Estimated Educational Investment',
    excludes: comprehensive
      ? 'Includes education, supervision and SAR in the Core Program. Excludes AASECT application and certification fees and other external expenses.'
      : 'Education only. Excludes supervision and other external certification expenses, such as AASECT application and certification fees.',
    core: corePath, alaCarte: alaPath, recommended, sar: sarInfo,
  };

  // Equity Scholarship: its own rate (one tuition discount per enrollment). Seats are shown
  // only from a verified admissions record; nothing here reserves a seat.
  const eq = catalog.equityScholarship;
  let scholarship = null;
  if (eq && visible(eq.status, preview)) {
    const pl = cVisible ? paymentPlan(c.tuition, eq.discount, eq.months) : null;
    const vs = eq.verifiedSeats;
    scholarship = {
      title: eq.title, copy: eq.copy, discountPercent: Math.round(eq.discount * 100), months: eq.months, seatsPerYear: eq.seatsPerYear,
      plan: pl ? { total: pl.total, totalDisplay: money2(pl.total), monthly: pl.monthly, monthlyDisplay: money2(pl.monthly), final: pl.final, finalDisplay: pl.final !== pl.monthly ? money2(pl.final) : null } : null,
      seats: vs && Number.isInteger(vs.remaining) && vs.remaining >= 0 && vs.asOf && vs.source ? { remaining: vs.remaining, year: vs.year ?? null, asOf: vs.asOf } : null,
      inquiry: booking, application: usableLink(eq.applicationUrl, preview), equity: booking,
    };
  }

  return {
    credential: cred, pathName: ruleset.pathName, rulesetVersion: ruleset.version, benchmarks: b,
    recommended, startingPoint: recommended ?? 'core', ready, reasons, notes, preview, tierNames: { ...names, core: coreName },
    tracks: { core, alaCarte }, prior, savings: null, investment, live, supervision, overlap, overlapRange,
    examples: { core: catalog.coreKnowledgeExample, skills: tiers.skillsExample },
    scholarship, booking, calendar: usableLink(links.calendar, preview) || booking, library, contact: usableLink(links.contact, preview),
  };
}
