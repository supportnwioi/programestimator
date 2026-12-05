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
 * input.mode 'detailed': hours by source and category. For Core Knowledge, AASECT counts academic
 *   coursework 1:1 (semester credits × 15), AASECT-approved CE 1:1 and CE from other certifying bodies at
 *   half value. AASECT states no half-value rule for skills training, so non-AASECT skills hours are held
 *   for review and not counted.
 * Skills training from outside providers is flagged for review unless the student marks it verified.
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
    enteredSkills = round2(hours(d.academicSkills) * perCredit + hours(d.aasectSkills));
    sources = {
      academic: round2((hours(d.academicCore) + hours(d.academicSkills)) * perCredit),
      aasect: round2(hours(d.aasectCore) + hours(d.aasectSkills)),
      otherCoreEntered: hours(d.otherCore),
      otherCoreCounted: round2(hours(d.otherCore) * half),
      otherSkillsPending: hours(d.otherSkills),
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

  // Items AASECT reviewers decide; shown when they apply to what the student entered.
  const review = [];
  const pendingSkills = sources?.otherSkillsPending || 0;
  if (pendingSkills) review.push({ key: 'skills-nonaasect', text: `${round2(pendingSkills)} non-AASECT skills training hours are held for review and not counted. AASECT’s half-value rule applies to Core Knowledge; it doesn’t say how other skills training counts.` });
  if (skills > 0 && !input.skillsVerified) review.push({ key: 'skills-outside', text: path.path === 'sex_therapist'
    ? 'Skills training from other providers needs review. It must teach sex therapy techniques, and the 30 live hours must come from an academic or comprehensive sex therapy program or AASECT-approved sex therapy training.'
    : `Skills training from other providers needs review. At least ${path.skills.specificMin || 30} of the 60 hours must be specifically in ${path.skills.specificLabel || 'your pathway'}, and 30 must be live.` });
  if (core > 0) review.push({ key: 'topics', text: 'Topic coverage: at least 3 hours in each of the 17 Core Knowledge Areas, no more than 20 counted in any one area, and CKAs G, H, K and L must be current.' });
  if (core > 0 && skills > 0) review.push({ key: 'duplicates', text: 'Possible duplicate hours: the same hour can’t count toward both Core Knowledge and skills training.' });
  if (path.path === 'sex_therapist' && skills > 0) review.push({ key: 'couples', text: 'Without documented graduate or postgraduate couples counseling training, 16 hours of couples counseling training are needed within the 60 skills hours.' });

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
  const coreFit = remaining > 0 && useful >= pricing.core.fitMinUsefulCeus;
  // Individual (à la carte) course availability and prices aren't confirmed, so remaining coursework is
  // reported in hours only; admissions confirms which individual courses a student can take and their cost.

  return {
    entered: { core: enteredCore, skills: enteredSkills, coreLive: rawCoreLive, skillsLive: rawSkillsLive },
    counted: { core, skills, coreLive, skillsLive },
    sources,
    required, eligible, remaining,
    remainingCore: remCore, remainingSkills: remSkills, remainingCoreLive: remCoreLive, remainingSkillsLive: remSkillsLive,
    remainingLive: remCoreLive + remSkillsLive,
    progress: required ? eligible / required : 0,
    // Potential savings are shown in hours only for now: prior hours that may not need repeating.
    savingsHours: eligible,
    rate,
    core: { tuition: pricing.core.tuitionWithTax, useful, wasted: round2(pricing.core.ceus - useful), after, remainingCoreAfter: remCoreAfter, remainingSkillsAfter: remSkillsAfter },
    pendingSkills, review,
    recommendation: coreFit ? 'core' : remaining > 0 ? 'individual' : 'none',
    // Priced education only: Core tuition when the Core is recommended, $0 with no gaps, otherwise not priced.
    investment: coreFit ? pricing.core.tuitionWithTax : remaining > 0 ? null : 0,
    unpricedHours: coreFit ? after : remaining,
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
  // Choose how many group hours to use (never more than the flexible hours or the group cap), comparing
  // the real cost: whole sessions are paid in full, including any extra hours they contain.
  const maxGroup = Math.min(flexible, groupRoom);
  let best = { g: 0, sessions: 0, cost: round2(flexible * indRate) };
  if (groupRate > 0 && maxGroup > 0) {
    if (perSession) {
      const maxSessions = Math.ceil(round2(maxGroup / sessionHours));
      for (let k = 1; k <= maxSessions; k++) {
        const g = Math.min(k * sessionHours, maxGroup);
        const cost = round2(k * groupRate + (flexible - g) * indRate);
        if (cost < best.cost) best = { g, sessions: k, cost };
      }
    } else if (groupRate < indRate) {
      best = { g: maxGroup, sessions: null, cost: round2(maxGroup * groupRate + (flexible - maxGroup) * indRate) };
    }
  }
  const g = round2(best.g);
  const groupCheaper = g > 0;
  const i = round2(mustBeIndividual + flexible - g);
  const sessions = perSession && g > 0 ? best.sessions : null;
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
    exceptionApplied: useException, exceptionPrimaryUnconfirmed: Boolean(useException && R.primaryReview), exceptionPrimaryReference: useException ? R.primaryReview ?? null : null,
    completed: { individual: I0, group: G0, groupCounted, groupExcess, primary: P0 },
    remaining, remainingIndividual: usingArrangement ? arr.individualHours : i, remainingGroup: usingArrangement ? arr.groupHours : round2(g),
    remainingPrimary: remPrimary,
    mustBeIndividual: round2(mustBeIndividual), sessionRate: perSession ? groupRate : null,
    groupCheaper, groupHourly: round2(groupHourly), sessions, extraSessionHours: sessions ? round2(sessions * sessionHours - g) : 0,
    individualCost: usingArrangement ? null : individualCost, groupCost: usingArrangement ? null : groupCost,
    total, allIndividual, savings,
    arrangementAvailable, usingArrangement,
    monthsAtMax: base.maxPerMonth && remaining > 0 ? Math.ceil(remaining / base.maxPerMonth) : null,
    // Which rate inputs the figures depend on: the individual rate is always the comparison baseline;
    // the group rate (and session length, if priced per session) only when group hours were considered.
    ratesUsed: ['individualRate', ...(!usingArrangement && maxGroup > 0 ? ['groupRate', ...(perSession ? ['sessionHours'] : [])] : [])],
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
      education: edu.investment, educationUnpricedHours: edu.unpricedHours, supervision: supCost, sar: s.cost,
      total: round2((edu.investment ?? 0) + (supCost ?? 0) + s.cost),
      savingsEducationHours: edu.savingsHours, savingsSupervision: supSavings,
    },
  };
}
