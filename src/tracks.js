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
    const so = tiers.supervisionOffering;
    if (so) {
      const sr = req(r, 'supervision');
      if (so.individualHours + so.groupHours !== b.supervision) errors.push(`${cred}: supervision offering is ${so.individualHours + so.groupHours} hours; AASECT requires ${b.supervision}`);
      if (so.individualHours < sr.individualMin) errors.push(`${cred}: supervision offering has fewer individual hours than AASECT's ${sr.individualMin}`);
      if (sr.groupMax !== undefined && so.groupHours > sr.groupMax) errors.push(`${cred}: supervision offering exceeds AASECT's ${sr.groupMax} group hours`);
      if (so.groupSessions * so.groupSessionHours !== so.groupHours) errors.push(`${cred}: ${so.groupSessions} × ${so.groupSessionHours}-hour sessions ≠ ${so.groupHours} group hours`);
      if (so.internal && so.individualHours * so.internal.individualRatePerHour + so.groupSessions * so.internal.groupRatePerSessionPerStudent !== so.total) errors.push(`${cred}: supervision offering total doesn't match its internal pricing`);
    }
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
  // With category totals entered, eligible prior hours fill what the program leaves open first:
  // an exact figure, conditional on topic coverage and live hours (not a range).
  const cat = (total, covered, prior) => {
    const gap = total - covered;
    const remaining = Math.max(0, gap - prior);
    return { gap, best: remaining, worst: remaining };
  };
  if (m && ck.state === 'hours' && sk.state === 'hours') {
    const c1 = cat(b.core, m.core, ck.hours), c2 = cat(b.skills, m.skills, sk.hours);
    return { ...out, basis: 'categories', min: c1.best + c2.best, max: c1.worst + c2.worst,
      minCore: c1.best, maxCore: c1.worst, minSkills: c2.best, maxSkills: c2.worst, upTo: (c1.worst - c1.best) + (c2.worst - c2.best) };
  }
  // The program covers all skills training, so Core Knowledge hours alone give an exact figure.
  if (m && ck.state === 'hours' && b.skills - m.skills <= 0) {
    const c1 = cat(b.core, m.core, ck.hours);
    return { ...out, basis: 'categories', min: c1.best, max: c1.worst, minCore: c1.best, maxCore: c1.worst, minSkills: 0, maxSkills: 0, upTo: 0 };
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
  // Quick Estimate: academic coursework, AASECT CE, other certifying-body CE and uncertain
  // education can all be entered at once (no single approval type to choose).
  if (input.prior && typeof input.prior === 'object') {
    const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));
    const pr0 = input.prior, acad = n(pr0.academic), aasect = n(pr0.aasect), other = n(pr0.other), unc = n(pr0.uncertain);
    const any = [acad, aasect, other, unc].some((x) => x !== null);
    if (pr0.unsure === true && !any) input = { ...input, college: { answer: 'unsure' }, ce: { answer: 'unsure' } };
    else if (any) {
      input = { ...input,
        college: { answer: acad > 0 ? 'yes' : 'no', unit: pr0.academicUnit === 'credits' ? 'credits' : 'hours', amount: acad },
        ce: { answer: (aasect || 0) + (other || 0) + (unc || 0) > 0 ? 'yes' : 'no', aasect, other, unsure: unc } };
    }
  }
  const hasSources = Boolean(input.college?.answer || input.ce?.answer);
  const sources = hasSources ? priorSources(b, ruleset.creditRules, input.college, input.ce) : null;
  const tot = sources
    ? (sources.state === 'hours' ? { state: 'hours', hours: sources.total } : sources.state === 'zero' ? { state: 'hours', hours: 0 } : sources.state === 'unsure' ? { state: 'unsure' } : { state: 'unanswered' })
    : parseHours(input.total, b.education);
  // Live (synchronous) hours are a subset of their category. Blank, zero and unknown stay distinct.
  // A live figure larger than its category total is capped to that total and reported; a live figure
  // without a category total isn't counted until the total is entered.
  const liveIssues = [];
  const liveIn = {};
  for (const [k, parent, lbl] of [['core', ck, 'Core Knowledge'], ['skills', sk, b.trainingLabel]]) {
    const raw = parseHours(k === 'core' ? input.liveCore : input.liveSkills, k === 'core' ? b.core : b.skills);
    if (raw.state !== 'hours') { liveIn[k] = raw; continue; }
    if (parent.state !== 'hours') {
      liveIn[k] = { state: 'unanswered', entered: raw.hours };
      if (raw.hours > 0) liveIssues.push({ key: k, entered: raw.hours, message: `You entered ${raw.hours} live ${lbl} hours but no total ${lbl} hours. Live classes are part of the total, so enter the total first. We haven’t counted these live hours yet.` });
    } else if (raw.hours > parent.hours) {
      liveIn[k] = { state: 'hours', hours: parent.hours, entered: raw.hours };
      liveIssues.push({ key: k, entered: raw.hours, credited: parent.hours, message: `You entered ${raw.hours} live ${lbl} hours but only ${parent.hours} total ${lbl} hours. Live classes are part of the total, so we’ve counted ${parent.hours} live hours. Please check both numbers.` });
    } else liveIn[k] = { ...raw, entered: raw.hours };
  }
  const supReqR = req(ruleset, 'supervision');
  // Keep the hours the student entered (not capped); credited and excluded hours are worked out below.
  const supInd = parseHours(input.supervisionIndividual, 10000);
  const supGrp = parseHours(input.supervisionGroup, 10000);
  const sup = supInd.state === 'hours' || supGrp.state === 'hours'
    ? { state: 'hours', hours: Math.min(b.supervision, (supInd.hours || 0) + Math.min(supGrp.hours || 0, supReqR.groupMax ?? b.supervision)) }
    : parseHours(input.supervision, b.supervision);
  const supPlan = ['nwioi', 'independent', 'unsure'].includes(input.supervisionPlan) ? input.supervisionPlan : null;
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
  // Preview-only price comparison: ?educatorTuition=NNNN (never honored publicly).
  const override = preview && Number.isFinite(Number(input.tuitionOverride)) && Number(input.tuitionOverride) > 0 && Number(input.tuitionOverride) < 50000 ? Math.round(Number(input.tuitionOverride)) : null;
  const c = override && cred === 'sexuality_educator' ? { ...tiers.core, tuition: override } : tiers.core;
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
  const wk = c.workshops;
  const edItems = [
    `${ed.coreKnowledge} ${ed.coreKnowledgeAsync ? 'asynchronous ' : ''}Core Knowledge hours`,
    ...(ed.skillsAsync !== null && ed.skillsAsync !== undefined ? [`${ed.skillsAsync} asynchronous ${label} hours`, `${ed.skillsLive} live ${label} hours${wk ? ` (${wk.count} ${wk.cadence} ${wk.hours}-hour workshops)` : ''}`] : []),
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
      : `${c.ceus} education hours${c.durationMonths ? ` over ${c.durationMonths} months` : ''}. SAR and supervision available separately`,
    durationMonths: c.durationMonths || null, workshops: wk || null, overridden: Boolean(override),
    included: comprehensive
      ? [...edItems, `Supervision: ${c.supervision.description} (over at least ${c.minMonths} months)`, 'SAR included', ...c.highlights]
      : [...edItems, `${c.ceus} education hours in total`, `SAR available separately${sarPrice ? ` (${money(sarPrice)})` : ''}`, 'Supervision optional and separate', ...c.highlights],
    supervisionNote: comprehensive ? null : c.supervisionNote,
    cta: { label: 'Review my prior training', link: booking },
    enrollAction: { label: 'Apply to the program', link: usableLink(links.enroll, preview) || usableLink(c.links?.enroll, preview) || booking },
    secondary: { label: 'Explore the NWIOI course library', link: library },
    enroll: enrollLink,
    extraLinks: [['Meet your supervisors', c.links?.supervisors], ['See a sample training weekend', c.links?.sampleWeekend]]
      .map(([lbl, u]) => ({ label: lbl, link: usableLink(u, preview) })).filter((x) => x.link),
  };

  // ---- Prior training: what may count, mapped by category and counted once.
  const cov = priorCoverage(b, c, ck, sk, tot);
  const cat0 = ck.state === 'hours' && sk.state === 'hours';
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
  // What prior coursework saves when enrolling in the 99-hour program: hours it removes from the
  // coursework still needed after the program, and what those hours would have cost. Base tuition
  // never changes. Exact with category totals; a 0-to-max range for unassigned totals.
  prior.liveIssues = liveIssues;
  {
    const gapT = ac.gapTotal;
    let pS = null;
    if (ac.basis === 'categories') {
      const avoided = gapT - ac.min;
      pS = { exact: true, hoursMin: avoided, hoursMax: avoided, remainingMin: ac.min, remainingMax: ac.min, overlapHours: Math.max(0, (cat0 ? ck.hours + sk.hours : 0) - avoided) };
    } else if (tot.state === 'hours' && tot.hours === 0 && ck.state !== 'hours' && sk.state !== 'hours') {
      pS = { exact: true, hoursMin: 0, hoursMax: 0, remainingMin: gapT, remainingMax: gapT, overlapHours: 0 };
    } else if (ac.basis === 'total') {
      pS = { exact: false, hoursMin: 0, hoursMax: ac.upTo, remainingMin: ac.min, remainingMax: ac.max, overlapHours: null };
    }
    if (pS) {
      pS.baselineHours = gapT;
      pS.rate = rateNum !== null ? money(rateNum) : null;
      pS.baselineCost = rateNum !== null ? money(gapT * rateNum) : null;
      pS.dollarsMin = rateNum !== null ? money(pS.hoursMin * rateNum) : null;
      pS.dollarsMax = rateNum !== null ? money(pS.hoursMax * rateNum) : null;
      const pending = sources?.ce?.pending || 0;
      pS.pendingHours = pending;
      pS.pendingUpTo = pending ? Math.min(pending, pS.remainingMax) : 0;
      pS.pendingDollars = pending && rateNum !== null ? money(Math.min(pending, pS.remainingMax) * rateNum) : null;
    }
    prior.programSavings = pS;
  }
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

  // ---- SAR: included in a comprehensive Core; otherwise $650 separately, only when needed.
  const sarInfo = comprehensive
    ? { status: 'included' }
    : { status: sar === 'yes' ? 'notNeeded' : sar === 'no' ? 'needed' : sar === 'unsure' ? 'optional' : 'unanswered', price: sarPrice, display: sarPrice !== null ? money(sarPrice) : null,
      condition: 'Applies only if you haven’t already attended an AASECT-sponsored or AASECT-approved SAR (at least 14 hours).' };
  const sarCost = !comprehensive && sar === 'no' && sarPrice !== null ? sarPrice : 0;

  // ---- Live (synchronous) training still required.
  const liveCoreCore = c.curriculumMapping?.live?.core ?? null, liveSkillsCore = c.curriculumMapping?.live?.skills ?? ed.skillsLive ?? null;
  const priorLiveCore = liveIn.core.state === 'hours' ? liveIn.core.hours : 0, priorLiveSkills = liveIn.skills.state === 'hours' ? liveIn.skills.hours : 0;
  const live = {
    core: { required: b.coreLiveMin, prior: liveIn.core.state === 'hours' ? liveIn.core.hours : null, coreProvides: liveCoreCore,
      remainingWithCore: liveCoreCore === null ? null : Math.max(0, b.coreLiveMin - liveCoreCore - priorLiveCore), remainingWithout: Math.max(0, b.coreLiveMin - priorLiveCore) },
    skills: { required: b.skillsLiveMin, prior: liveIn.skills.state === 'hours' ? liveIn.skills.hours : null, coreProvides: liveSkillsCore,
      remainingWithCore: liveSkillsCore === null ? null : Math.max(0, b.skillsLiveMin - liveSkillsCore - priorLiveSkills), remainingWithout: Math.max(0, b.skillsLiveMin - priorLiveSkills) },
    individualLiveAvailable: Boolean(m.liveSkillsAvailable),
  };
  // Live gaps with the program: prior-training gap first, then what the program's live classes cover.
  // null means unknown (live hours not entered, or the program's live hours not yet confirmed).
  for (const [k, provides] of [['core', liveCoreCore], ['skills', liveSkillsCore]]) {
    const x = live[k];
    const known = liveIn[k].state === 'hours';
    x.entered = liveIn[k].entered ?? null;
    x.priorGap = known ? Math.max(0, x.required - liveIn[k].hours) : null;
    if (provides !== null && provides >= x.required) x.afterProgram = 0;
    else if (provides === null) x.afterProgram = x.priorGap === 0 ? 0 : null;
    else x.afterProgram = x.priorGap === null ? null : Math.max(0, x.priorGap - provides);
    x.programCovers = provides === null ? null : Math.min(provides, x.priorGap ?? x.required);
    x.programUnconfirmed = provides === null;
  }
  live.unresolved = ['core', 'skills'].filter((k) => live[k].afterProgram !== 0).map((k) => ({ key: k, hours: live[k].afterProgram, required: live[k].required, programUnconfirmed: live[k].programUnconfirmed }));

  // ---- Estimated Educational Investment (education only; supervision is never part of it).
  const r = rateNum;
  const corePath = cVisible && r !== null ? {
    tuition: c.tuition, tuitionDisplay: money(c.tuition),
    additionalMin: ac.min, additionalMax: ac.max, additionalCostMin: money(ac.min * r), additionalCostMax: money(ac.max * r),
    sar: sarInfo,
    totalMin: c.tuition + ac.min * r + sarCost, totalMax: c.tuition + ac.max * r + sarCost,
    totalMinDisplay: money(c.tuition + ac.min * r + sarCost), totalMaxDisplay: money(c.tuition + ac.max * r + sarCost),
    payInFullTotalMin: corePrice.payInFull ? money2(corePrice.payInFull.amount + ac.min * r + sarCost) : null,
  } : null;
  const sarA = sar === 'no' && sarPrice !== null ? sarPrice : 0;
  const alaPath = coursework.state === 'known' && coursework.cost ? {
    hours: coursework.remaining, remainingCore: coursework.remainingCore, remainingSkills: coursework.remainingSkills,
    courseCost: coursework.cost.amount, courseCostDisplay: coursework.cost.display,
    sar: { status: sarInfo.status === 'included' ? (sar === 'yes' ? 'notNeeded' : sar === 'no' ? 'needed' : 'optional') : sarInfo.status, price: sarPrice, display: sarPrice !== null ? money(sarPrice) : null },
    total: coursework.cost.amount + sarA, totalDisplay: money(coursework.cost.amount + sarA),
  } : null;

  // ---- Recommended educational pathway. Supervision plays no part. Based on remaining qualifying
  // requirements by category, live-training needs and availability, and relative educational cost.
  // Core tuition is compared at its pay-in-full price (the lowest available to everyone).
  const cat = ck.state === 'hours' && sk.state === 'hours';
  let recommended = null, overlapRange = null, overlap = null;
  const reasons = [];
  let indMin = null, indMax = null;
  if (cat) { indMin = indMax = (b.core - ck.hours) + (b.skills - sk.hours); }
  else if (tot.state === 'hours' && ck.state !== 'hours' && sk.state !== 'hours') { indMin = Math.max(0, b.education - tot.hours); indMax = tot.hours === 0 ? b.education : b.education; }
  if (cVisible && r !== null && indMin !== null) {
    const coreBase = corePrice.payInFull ? corePrice.payInFull.amount : c.tuition;
    const coreMin = coreBase + ac.min * r, coreMax = coreBase + ac.max * r;
    const indCostMin = indMin * r, indCostMax = indMax * r;
    const liveGap = live.skills.remainingWithout;
    const liveUnavailable = !live.individualLiveAvailable && liveGap > 0;
    const coveredCore = c.curriculumMapping?.core ?? 39, coveredSkills = c.curriculumMapping?.skills ?? 60;
    if (cat) overlapRange = [Math.max(0, ck.hours - (b.core - coveredCore)) + Math.min(sk.hours, coveredSkills), Math.min(ck.hours, coveredCore) + Math.min(sk.hours, coveredSkills)];
    else overlapRange = [Math.max(0, tot.hours - cov.gapBeforePrior), Math.min(tot.hours, c.ceus)];
    overlap = overlapRange[0];
    const fmt = (x) => money(x);
    if (indMax === 0) {
      recommended = 'none';
      reasons.push('Your prior education may already meet the Core Knowledge and skills training hour requirements, so we don’t recommend buying more education.');
      if (live.core.remainingWithout > 0 || live.skills.remainingWithout > 0) reasons.push('Check your live (synchronous) hours: AASECT requires at least 15 live Core Knowledge hours and 30 live skills training hours.');
    } else if (indCostMax <= coreMin) {
      // Individual courses cost less however the overlap works out.
      if (liveUnavailable && liveGap >= (liveSkillsCore ?? 0) && liveSkillsCore && coreMin - indCostMax < liveGap * r) {
        recommended = 'core';
        reasons.push(`You still need ${plural(liveGap, 'live skills training hour')}. The ${coreName} includes ${liveSkillsCore} live hours${wk ? ` (${wk.count} ${wk.cadence} ${wk.hours}-hour workshops)` : ''}, which individual NWIOI CE courses don’t currently offer. Individual courses would cost about ${fmt(coreMin - indCostMax)} less, but you’d need to find the live training elsewhere.`);
      } else {
        recommended = 'alaCarte';
        reasons.push(`Individual CE courses cover what you still need for about ${indCostMin === indCostMax ? fmt(indCostMin) : `${fmt(indCostMin)}–${fmt(indCostMax)}`}, less than the ${coreName}${overlapRange[0] > 0 ? `, and you wouldn’t pay again for about ${plural(overlapRange[0], 'hour')} you’ve already completed` : ''}.`);
        if (liveUnavailable) reasons.push(`You’ll still need ${plural(liveGap, 'live skills training hour')}. Individual NWIOI CE courses don’t currently include live hours, so plan to complete them with another provider or ask admissions.`);
      }
    } else if (indCostMin > coreMax) {
      recommended = 'core';
      reasons.push(`The ${coreName} costs less than buying what you still need as individual courses${liveSkillsCore ? `, and it includes ${liveSkillsCore} live skills training hours` : ''}.`);
    } else if (liveUnavailable && liveSkillsCore) {
      recommended = 'core';
      reasons.push(`The costs are close. The ${coreName} includes the ${liveSkillsCore} live skills training hours you still need${wk ? ` through ${wk.count} ${wk.cadence} workshops` : ''}, which individual NWIOI CE courses don’t currently offer.`);
    } else {
      reasons.push(`Either path could cost less. It depends on whether your prior topics match what the ${coreName} teaches (between ${overlapRange[0]} and ${plural(overlapRange[1], 'hour')} could overlap). A curriculum review will show which path saves more.`);
    }
    reasons.push('Based on your answers. Admissions will review your prior training to confirm which topics and live hours count.');
  }
  const ready = recommended !== null || reasons.length > 0;
  const notes = [];
  if (sar === 'yes') notes.push('You said you’ve completed a SAR, so it isn’t added to your estimate. Admissions can confirm it meets the requirement.');

  // ---- Supervision: an AASECT requirement, not a required NWIOI purchase. Individual and group hours
  // are tracked separately against AASECT's limits (they aren't interchangeable in NWIOI's offering).
  const supReq = supReqR;
  const groupMax = supReq.groupMax ?? (b.supervision - supReq.individualMin);
  const ind = supInd.state === 'hours' ? supInd.hours : 0, grp = supGrp.state === 'hours' ? supGrp.hours : 0;
  const knownSplit = supInd.state === 'hours' || supGrp.state === 'hours';
  const countedGroup = Math.min(grp, groupMax);
  const completedCounted = Math.min(b.supervision, ind + countedGroup);
  const remainingTotal = Math.max(0, b.supervision - completedCounted);
  const remIndMin = Math.max(0, supReq.individualMin - ind);
  const flex = Math.max(0, remainingTotal - remIndMin);
  const groupAllowed = Math.min(flex, groupMax - countedGroup);
  const mustBeIndividual = Math.min(remainingTotal, remIndMin + (flex - groupAllowed));
  const creditedInd = Math.min(ind, b.supervision);
  const conditions = [
    'This is an hours estimate only.',
    `Supervision must span at least ${b.minMonths} months${supReq.maxHoursPerMonth ? `, with no more than ${supReq.maxHoursPerMonth} hours counted per month` : ''}.`,
    'Hours count only after you and your supervisor sign an AASECT supervision contract.',
    `Your supervisor must be an ${(tiers.trackInfo?.supervisorTypes || [ruleset.terms?.supervisorTitle]).join(' or an ')}.`,
  ];
  if (supReq.primarySupervisorIndividualMin) conditions.push(`At least ${supReq.primarySupervisorIndividualMin} of your individual hours must be with your primary supervisor.`);
  else if (cred === 'sexuality_educator') conditions.push(`The ${supReq.individualMin} individual hours must be with your primary supervisor.`);
  if (supReq.alternative) conditions.push(`Exception to check with admissions: ${supReq.alternative.label} may reduce the requirement to ${supReq.alternative.totalHours} hours.`);
  const supervision = {
    required: b.supervision, individualMin: supReq.individualMin, groupMax, minMonths: b.minMonths,
    enteredIndividual: supInd.state === 'hours' ? ind : null, enteredGroup: supGrp.state === 'hours' ? grp : null,
    creditedIndividual: supInd.state === 'hours' ? creditedInd : null, creditedGroup: supGrp.state === 'hours' ? countedGroup : null,
    excludedIndividual: Math.max(0, ind - creditedInd),
    conditions, supervisorTypes: tiers.trackInfo?.supervisorTypes || [],
    completedIndividual: supInd.state === 'hours' ? ind : null, completedGroup: supGrp.state === 'hours' ? grp : null,
    groupNotCounted: Math.max(0, grp - groupMax),
    completed: knownSplit ? completedCounted : (sup.state === 'hours' ? sup.hours : null), state: knownSplit ? 'hours' : sup.state,
    remaining: knownSplit ? remainingTotal : (sup.state === 'hours' ? Math.max(0, b.supervision - sup.hours) : null),
    remainingIndividual: knownSplit ? mustBeIndividual : null, remainingGroupAllowed: knownSplit ? groupAllowed : null,
    plan: supPlan, included: comprehensive, packageDescription: comprehensive ? c.supervision.description : null,
    note: c.supervisionNote || null,
    rules: (supReq.countingNotes || []).slice(0, 4),
  };
  // NWIOI's optional offering (Educator only for now). Only totals and quantities leave the server.
  const so = tiers.supervisionOffering;
  let offering = null;
  if (so && visible(so.status, preview)) {
    const unitInd = so.internal.individualRatePerHour, unitSession = so.internal.groupRatePerSessionPerStudent;
    const full = { individualHours: so.individualHours, groupHours: so.groupHours, groupSessions: so.groupSessions, groupSessionHours: so.groupSessionHours, total: so.total, totalDisplay: money(so.total), description: so.description };
    let partial = null;
    if (false && knownSplit) {
      const buyInd = mustBeIndividual;
      const buyGroupHours = groupAllowed;
      const sessions = Math.ceil(buyGroupHours / so.groupSessionHours);
      const total = buyInd * unitInd + sessions * unitSession;
      partial = { individualHours: buyInd, groupHours: buyGroupHours, groupSessions: sessions, groupSessionHours: so.groupSessionHours,
        extraGroupHours: sessions * so.groupSessionHours - buyGroupHours, total, totalDisplay: money(total), isFull: buyInd === so.individualHours && sessions === so.groupSessions };
    }
    offering = { available: true, full, partial, discountsApply: Boolean(so.discountsApply), needed: knownSplit ? remainingTotal > 0 : null };
  }
  const includeSupervision = input.includeSupervision === true && Boolean(offering);
  const supervisionCost = includeSupervision ? offering.full.total : 0;

  // ---- One recommendation: the 99-hour program or individual courses. Coursework only; supervision
  // plays no part. Individual NWIOI courses don't include live skills classes, so the comparison adds
  // the live skills hours still needed at the same planning rate as a stand-in for an outside provider.
  // When the answer depends on details we don't have, ask one follow-up (Core Knowledge hours first,
  // then live skills classes) or offer a review.
  const decision = (() => {
    const pendingOnly = (sources?.ce?.pending || 0) > 0 && tot.state !== 'hours' && ck.state !== 'hours';
    if (!cVisible || rateNum === null) return { status: 'review', reason: 'Admissions can compare the program and individual courses for you.' };
    const T = ck.state === 'hours' && sk.state === 'hours' ? ck.hours + sk.hours : tot.state === 'hours' ? tot.hours : ck.state === 'hours' ? ck.hours + (sk.state === 'hours' ? sk.hours : 0) : null;
    if (T === null) return pendingOnly || tot.state === 'unsure' ? { status: 'review', reason: 'We need to know which of your coursework counts before we can recommend a path.' } : { status: 'needInput' };
    const r = rateNum, gapCore = b.core - (c.curriculumMapping?.core ?? 39);
    const kRange = ck.state === 'hours' ? [ck.hours, ck.hours] : [Math.max(0, T - b.skills), Math.min(b.core, T)];
    const skillsAt = (K) => (sk.state === 'hours' ? sk.hours : Math.min(b.skills, Math.max(0, T - K)));
    const indHours = (K) => Math.max(0, b.core - K) + Math.max(0, b.skills - skillsAt(K));
    const coreCost = (K) => c.tuition + r * Math.max(0, gapCore - K);
    const progLive = liveSkillsCore ?? 0, need = b.skillsLiveMin;
    let liveRange;
    const done = input.liveSkillsDone;
    if (liveIn.skills.state === 'hours') liveRange = [Math.max(0, need - liveIn.skills.hours), Math.max(0, need - liveIn.skills.hours)];
    else if (done === 'yes') liveRange = [0, 0];
    else if (done === 'no') liveRange = [need, need];
    else {
      // Live classes are part of the coursework entered, so they can't exceed it.
      const maxDone = sk.state === 'hours' ? sk.hours : Math.min(T, b.skills);
      liveRange = [Math.max(0, need - maxDone), need];
    }
    const pick = (K, L) => (coreCost(K) <= indHours(K) * r + L * r ? 'core' : 'alaCarte');
    const ks = [...new Set(kRange)], ls = [...new Set(liveRange)];
    const at = (K, L) => pick(K, L);
    const all = new Set(ks.flatMap((K) => ls.map((L) => at(K, L))));
    if (all.size > 1) {
      const kMatters = ls.some((L) => new Set(ks.map((K) => at(K, L))).size > 1);
      if (kMatters) return { status: 'followUp', ask: 'core', question: 'About how many of those hours were on Core Knowledge topics?', hint: `Core Knowledge covers human sexuality topics such as anatomy, development, relationships and sexual health. Up to ${b.core} hours.` };
      if (done !== 'unsure') return { status: 'followUp', ask: 'liveSkills', question: `Have you already completed ${need} hours of live skills training classes?`, hint: 'Live means in person or live online, not self-paced.' };
      return { status: 'review', reason: 'Whether your live skills classes count decides which path costs less.' };
    }
    const rec = [...all][0];
    const K0 = kRange[0], K1 = kRange[1], L = liveRange[1];
    const sarAdd = sarCost;
    const sarNote = sarInfo.status === 'optional' || sarInfo.status === 'unanswered' ? sarInfo.display : null;
    if (rec === 'core') {
      const lo = coreCost(K1) + sarAdd, hi = coreCost(K0) + sarAdd;
      const reason = progLive && L > 0
        ? `It includes the ${plural(Math.min(progLive, L), 'live skills class hour')} you still need${wk ? ` (${wk.count} ${wk.cadence} ${wk.hours}-hour workshops)` : ''}, which individual NWIOI courses don’t currently offer.`
        : `It covers 99 of the hours you still need for less than buying them as individual courses.`;
      return { status: 'recommend', recommended: 'core', title: `NWIOI’s 99-hour ${coreName}`, reason,
        costMin: lo, costMax: hi, costDisplay: lo === hi ? money(lo) : `${money(lo)}–${money(hi)}`, sarNote, costNote: (gapCore - K1 > 0 || K0 !== K1) ? `Program tuition ${money(c.tuition)} plus remaining Core Knowledge coursework at ${money(r)} per hour.` : `Program tuition.`,
        next: { label: 'Apply to the program', link: core.enrollAction.link } };
    }
    const hrs = indHours(K0), cost = hrs * r + sarAdd;
    const liveLeft = L;
    const reason = hrs === 0
      ? `Your prior coursework may already cover the education hours${liveLeft ? `; you’d still need ${plural(liveLeft, 'live skills class hour')}, which you can take with another provider instead of the full program` : ''}.`
      : `About ${plural(hrs, 'hour')} of individual courses cost less than the 99-hour program (${money(coreCost(K0) + sarAdd)})${liveLeft ? ', even allowing for live skills classes elsewhere' : ''}.`;
    return { status: 'recommend', recommended: 'alaCarte', title: 'Individual courses (à la carte)', reason,
      costMin: cost, costMax: cost, costDisplay: hrs === 0 ? '$0 in NWIOI courses' : money(cost), sarNote,
      costNote: liveLeft ? `${hrs ? `${plural(hrs, 'course hour')} at ${money(r)} per hour. ` : ''}Not included: ${plural(liveLeft, 'live skills class hour')} from another provider${liveRange[0] !== liveRange[1] ? ', if you haven’t completed them' : ''}.` : hrs ? `${plural(hrs, 'course hour')} at ${money(r)} per hour.` : 'Admissions can confirm whether your coursework covers every requirement.',
      liveOutside: liveLeft, next: { label: 'Plan my courses with admissions', link: booking } };
  })();

  const recTotalMin = recommended === 'alaCarte' && alaPath ? alaPath.total : recommended === 'none' ? sarCost : corePath ? corePath.totalMin : null;
  const recTotalMax = recommended === 'alaCarte' && alaPath ? alaPath.total : recommended === 'none' ? sarCost : corePath ? corePath.totalMax : null;
  const investment = {
    title: 'Estimated Educational Investment',
    excludes: 'Education only. Supervision, AASECT application and certification fees, and other external expenses aren’t included.',
    core: corePath, alaCarte: alaPath, recommended, sar: sarInfo,
    combined: includeSupervision && decision.status === 'recommend'
      ? { supervision: supervisionCost, supervisionDisplay: money(supervisionCost), totalMin: decision.costMin + supervisionCost, totalMax: decision.costMax + supervisionCost,
        totalMinDisplay: money(decision.costMin + supervisionCost), totalMaxDisplay: money(decision.costMax + supervisionCost), basis: decision.recommended }
      : null,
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
    tracks: { core, alaCarte }, prior, savings: null, investment, live, supervision, offering, overlap, overlapRange, philosophy: catalog.philosophy || null,
    examples: { core: catalog.coreKnowledgeExample, skills: tiers.skillsExample },
    scholarship, booking, calendar: usableLink(links.calendar, preview) || booking, library, contact: usableLink(links.contact, preview),
    trackInfo: tiers.trackInfo || null, supervisionInquiry: Boolean(tiers.supervisionInquiry), decision,
  };
}
