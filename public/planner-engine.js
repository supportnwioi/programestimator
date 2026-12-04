// AASECT Certification Investment Planner: calculation engine.
// Pure functions, no DOM. Runs in the browser (instant updates) and in Node (unit tests).
// Requirements come from the verified AASECT rulesets (see src/planner.js); prices from config/planner.json.

export const round2 = (n) => Math.round(n * 100) / 100;
// Non-negative finite number, optionally capped. Blank, negative and invalid input count as 0.
export const hours = (v, max = Infinity) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
};
export const money = (n) => `$${round2(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(round2(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;

// Hours still needed in one category: the total, or the live (synchronous) minimum if that is larger.
// Live hours are part of the total, so the two never add up.
function remainingIn(total, liveMin, have, haveLive) {
  return Math.max(0, total - have, liveMin - haveLive);
}

/**
 * Education.
 * input.mode 'simple': core, coreLive, skills, skillsLive (hours, from sliders).
 * input.mode 'detailed': hours by source and category; AASECT counts academic coursework 1:1
 *   (semester credits × 15), AASECT-approved CE 1:1 and CE from other certifying bodies at half value.
 * Live hours are always entered directly and can't exceed their category.
 */
export function education(path, pricing, input = {}) {
  const C = path.core, S = path.skills;
  const notes = [];
  let enteredCore, enteredSkills, sources = null;
  if (input.mode === 'detailed') {
    const d = input.detail || {};
    const perCredit = d.unit === 'credits' ? path.credit.semesterCreditHours : 1;
    const half = path.credit.nonAasectMultiplier;
    const part = (a, b, c) => round2(hours(a) * perCredit + hours(b) + hours(c) * half);
    enteredCore = part(d.academicCore, d.aasectCore, d.otherCore);
    enteredSkills = part(d.academicSkills, d.aasectSkills, d.otherSkills);
    sources = {
      academic: round2((hours(d.academicCore) + hours(d.academicSkills)) * perCredit),
      aasect: round2(hours(d.aasectCore) + hours(d.aasectSkills)),
      otherEntered: round2(hours(d.otherCore) + hours(d.otherSkills)),
      otherCounted: round2((hours(d.otherCore) + hours(d.otherSkills)) * half),
    };
  } else {
    enteredCore = hours(input.core);
    enteredSkills = hours(input.skills);
  }
  const core = Math.min(C.total, enteredCore), skills = Math.min(S.total, enteredSkills);
  if (enteredCore > C.total) notes.push(`${round2(enteredCore - C.total)} Core Knowledge hours go beyond the ${C.total}-hour requirement, so they don't add more.`);
  if (enteredSkills > S.total) notes.push(`${round2(enteredSkills - S.total)} skills training hours go beyond the ${S.total}-hour requirement, so they don't add more.`);
  const rawCoreLive = hours(input.coreLive), rawSkillsLive = hours(input.skillsLive);
  const coreLive = Math.min(rawCoreLive, core), skillsLive = Math.min(rawSkillsLive, skills);
  if (rawCoreLive > core) notes.push(`Live Core Knowledge hours are part of your Core Knowledge total, so we counted ${coreLive}, not ${rawCoreLive}.`);
  if (rawSkillsLive > skills) notes.push(`Live skills training hours are part of your skills training total, so we counted ${skillsLive}, not ${rawSkillsLive}.`);

  const remCore = remainingIn(C.total, C.live, core, coreLive);
  const remSkills = remainingIn(S.total, S.live, skills, skillsLive);
  const remCoreLive = Math.max(0, C.live - coreLive), remSkillsLive = Math.max(0, S.live - skillsLive);
  const required = C.total + S.total;
  const remaining = round2(remCore + remSkills);
  const eligible = round2(required - remaining);
  const rate = pricing.ceuRateWithTax;

  // The 99-CEU Core: what it would fill, and what would be left after it.
  const cv = pricing.core.covers;
  const remCoreAfter = remainingIn(C.total, C.live, Math.min(C.total, core + cv.core), Math.min(C.total, coreLive + cv.coreLive));
  const remSkillsAfter = remainingIn(S.total, S.live, Math.min(S.total, skills + cv.skills), Math.min(S.total, skillsLive + cv.skillsLive));
  const after = round2(remCoreAfter + remSkillsAfter);
  const useful = round2(remaining - after);
  const coreCost = round2(pricing.core.tuitionWithTax + after * rate);
  const individualCost = round2(remaining * rate);
  const coreFit = remaining > 0 && useful >= pricing.core.fitMinUsefulCeus;

  return {
    entered: { core: enteredCore, skills: enteredSkills, coreLive: rawCoreLive, skillsLive: rawSkillsLive },
    counted: { core, skills, coreLive, skillsLive },
    sources,
    required, eligible, remaining,
    remainingCore: remCore, remainingSkills: remSkills, remainingCoreLive: remCoreLive, remainingSkillsLive: remSkillsLive,
    remainingLive: remCoreLive + remSkillsLive,
    progress: required ? eligible / required : 0,
    savings: round2(eligible * rate),
    baseline: round2(required * rate),
    rate,
    core: { useful, wasted: round2(pricing.core.ceus - useful), after, cost: coreCost, remainingCoreAfter: remCoreAfter, remainingSkillsAfter: remSkillsAfter },
    individual: { cost: individualCost },
    recommendation: coreFit ? 'core' : remaining > 0 ? 'individual' : 'none',
    investment: coreFit ? coreCost : individualCost,
    notes,
  };
}

/**
 * Supervision: the least expensive mix of individual and group hours that meets the pathway's
 * AASECT rules. Group hours never replace required individual or primary-supervisor hours, and are
 * used only when they cost less per hour than individual supervision.
 */
export function supervision(path, input = {}) {
  const base = path.supervision;
  const useException = Boolean(input.exception && base.exception);
  const R = useException ? base.exception : base;
  const primaryMin = R.primaryMin ?? 0;
  const indRate = hours(input.individualRate), groupRate = hours(input.groupRate);
  const perSession = input.groupMode === 'session';
  const sessionHours = Math.max(0.5, hours(input.sessionHours) || 1);
  const groupHourly = perSession ? groupRate / sessionHours : groupRate;

  const I0 = hours(input.individual), G0 = hours(input.group);
  const P0 = primaryMin ? Math.min(hours(input.primary), I0) : 0;
  const groupCounted = Math.min(G0, R.groupMax), groupExcess = round2(G0 - groupCounted);
  const remIndividualMin = Math.max(0, R.individualMin - I0);
  const remPrimary = Math.max(0, primaryMin - P0);
  const mustBeIndividual = Math.max(remIndividualMin, remPrimary);
  const remTotal = Math.max(0, R.total - I0 - groupCounted);
  const remaining = round2(Math.max(remTotal, mustBeIndividual));
  const flexible = round2(remaining - mustBeIndividual);
  const groupRoom = round2(R.groupMax - groupCounted);
  const groupCheaper = groupHourly > 0 && groupHourly < indRate;
  const g = groupCheaper ? Math.min(flexible, groupRoom) : 0;
  const i = round2(mustBeIndividual + flexible - g);
  const sessions = perSession && g > 0 ? Math.ceil(round2(g / sessionHours)) : null;
  const groupCost = round2(perSession ? (sessions || 0) * groupRate : g * groupRate);
  const individualCost = round2(i * indRate);
  let total = round2(individualCost + groupCost);
  const allIndividual = round2(remaining * indRate);
  let savings = round2(Math.max(0, allIndividual - total));

  // The Sexuality Educator arrangement offered by NWIOI (only when no supervision is completed yet).
  const arr = input.arrangement || null;
  const arrangementAvailable = Boolean(arr && arr.path === path.path && I0 === 0 && G0 === 0);
  const usingArrangement = arrangementAvailable && input.useArrangement === true;
  if (usingArrangement) { total = arr.price; savings = round2(Math.max(0, allIndividual - total)); }

  return {
    required: R.total, individualMin: R.individualMin, groupMax: R.groupMax, primaryMin, minMonths: R.minMonths ?? base.minMonths, maxPerMonth: base.maxPerMonth ?? null,
    exceptionApplied: useException,
    completed: { individual: I0, group: G0, groupCounted, groupExcess, primary: P0 },
    remaining, remainingIndividual: usingArrangement ? arr.individualHours : i, remainingGroup: usingArrangement ? arr.groupHours : round2(g),
    remainingPrimary: remPrimary,
    groupCheaper, groupHourly: round2(groupHourly), sessions, extraSessionHours: sessions ? round2(sessions * sessionHours - g) : 0,
    individualCost: usingArrangement ? null : individualCost, groupCost: usingArrangement ? null : groupCost,
    total, allIndividual, savings,
    arrangementAvailable, usingArrangement,
    monthsAtMax: base.maxPerMonth && remaining > 0 ? Math.ceil(remaining / base.maxPerMonth) : null,
  };
}

export function sar(input = {}, defaultBudget = 650) {
  if (input.done) return { done: true, cost: 0 };
  const b = input.budget === '' || input.budget === null || input.budget === undefined ? defaultBudget : hours(input.budget);
  return { done: false, cost: round2(b) };
}

export function plan(path, settings, input = {}) {
  const edu = education(path, settings.pricing, input.education || {});
  const sup = supervision(path, { ...(input.supervision || {}), arrangement: settings.supervision.educatorArrangement });
  const includeSupervision = Boolean(input.includeSupervision);
  const s = sar(input.sar || {}, settings.sar.defaultBudget);
  const supCost = includeSupervision ? sup.total : null;
  const supSavings = includeSupervision ? sup.savings : 0;
  return {
    education: edu, supervision: sup, sar: s, includeSupervision,
    summary: {
      education: edu.investment, supervision: supCost, sar: s.cost,
      total: round2(edu.investment + (supCost ?? 0) + s.cost),
      savingsEducation: edu.savings, savingsSupervision: supSavings, savingsTotal: round2(edu.savings + supSavings),
    },
  };
}
