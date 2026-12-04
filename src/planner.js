// Builds the public planner configuration from the verified AASECT rulesets and config/planner.json.
// Only requirements, public prices and links leave the server.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PLANNER_SETTINGS = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/planner.json'), 'utf8'));

const req = (r, key) => r.requirements.find((x) => x.key === key);

// Requirements that a planning tool can't check reliably; shown as "needs individual review".
function reviewItems(r) {
  const core = req(r, 'core'), tr = req(r, 'training'), sup = req(r, 'supervision');
  const items = [
    `At least ${core.areaMin} hours in each of the 17 Core Knowledge Areas, with no more than ${core.areaMax} hours counted in any one area. CKAs G, H, K and L must be reasonably current.`,
    `At least ${tr.areaMin} hours in each skills training content area, with no more than ${tr.areaMax} in any one area.`,
    'Whether each course counts, and how much of it, is decided by AASECT reviewers.',
  ];
  if (tr.specificMin) items.push(`At least ${tr.specificMin} of the ${tr.totalHours} skills training hours must be specifically in ${tr.specificLabel}.`);
  if (r.path === 'sex_therapist') {
    items.push('The 30 live skills hours must come from an academic sex therapy program, a comprehensive sex therapy program or AASECT-approved sex therapy training.');
    items.push('Therapists without documented graduate or postgraduate couples counseling training need 16 hours of couples counseling training within the 60 hours.');
  }
  items.push(`Supervision counts only after a signed AASECT supervision contract${sup.maxHoursPerMonth ? `, with no more than ${sup.maxHoursPerMonth} hours counted per month` : ''}, over at least ${sup.minMonths} months.`);
  items.push('Up to 5 extra supervision hours may count toward skills training instead of supervision; the planner doesn’t apply this.');
  return items;
}

export function pathConfig(r) {
  const core = req(r, 'core'), tr = req(r, 'training'), sup = req(r, 'supervision'), sarR = req(r, 'sar');
  const alt = sup.alternative;
  const primaryMin = sup.primarySupervisorIndividualMin ?? (r.path === 'sexuality_educator' ? sup.individualMin : null);
  return {
    path: r.path, name: r.pathName, credential: r.credential, version: r.version, verifiedAt: r.verifiedAt,
    sources: (r.sources || []).map((s) => ({ title: s.title, url: s.url, retrievedAt: s.retrievedAt })),
    core: { total: core.totalHours, live: core.synchronousMin },
    skills: { total: tr.totalHours, live: tr.synchronousMin, label: tr.label.charAt(0).toUpperCase() + tr.label.slice(1), specificMin: tr.specificMin ?? null, specificLabel: tr.specificLabel ?? null },
    credit: { semesterCreditHours: r.creditRules.academicSemesterCreditClockHours, nonAasectMultiplier: r.creditRules.nonAasectCeMultiplier },
    supervision: {
      total: sup.totalHours, individualMin: sup.individualMin, groupMax: sup.groupMax, primaryMin,
      minMonths: sup.minMonths, maxPerMonth: sup.maxHoursPerMonth ?? null,
      supervisorTypes: r.path === 'sexuality_counselor'
        ? ['AASECT Certified Sexuality Counselor Supervisor', 'AASECT Certified Sex Therapist Supervisor']
        : [r.terms.supervisorTitle],
      exception: alt ? {
        label: alt.label, note: alt.note, total: alt.totalHours, individualMin: alt.individualMin, groupMax: alt.groupMax,
        // AASECT doesn't say whether primary-supervisor hours are required under the exception, so none are
        // included in the estimate; the requirement is flagged for review (standard requirement shown for reference).
        primaryMin: null, primaryReview: primaryMin || null, minMonths: sup.minMonths,
      } : null,
    },
    sar: { hours: sarR.hours },
    review: reviewItems(r),
  };
}

export function plannerConfig(rulesets, { preview = false } = {}) {
  const s = PLANNER_SETTINGS;
  return {
    preview,
    checkedAt: s.requirementsCheckedAt, checkedLabel: s.requirementsCheckedLabel,
    paths: rulesets.map(pathConfig),
    pricing: s.pricing, sar: s.sar, supervision: s.supervision, links: s.links,
  };
}
