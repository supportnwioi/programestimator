import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_CATALOG, trackEstimate, validateCatalog, benchmarks, priorCoverage } from '../src/tracks.js';
import { isPlaceholderUrl, usableLink } from '../src/links.js';

const load = (f) => JSON.parse(fs.readFileSync(new URL(`../config/rulesets/${f}`, import.meta.url)));
const R = {
  sex_therapist: load('sex_therapist.2026.T.1.json'),
  sexuality_counselor: load('sexuality_counselor.2026.C.1.json'),
  sexuality_educator: load('sexuality_educator.2026.E.1.json'),
};
const PATHS = Object.keys(R);
const est = (path, input, opts = { preview: true }, catalog = DEFAULT_CATALOG) =>
  trackEstimate(catalog, R[path], { core: null, skills: null, supervision: null, sar: null, supervisionWhere: null, additional: {}, alaCarte: {}, ...input }, opts);
// A full set of answers (recommendation ready).
const full = (o = {}) => ({ core: 0, skills: 0, supervision: 0, sar: 'no', supervisionWhere: 'nwioi', ...o });

test('v2 catalog: Core Education Programs, Educator $3,915 provisional, optional Educator supervision offering', () => {
  assert.deepEqual(validateCatalog(DEFAULT_CATALOG, R), []);
  assert.deepEqual(PATHS.map((p) => { const b = benchmarks(R[p]); return [b.core, b.skills, b.supervision, b.minMonths, b.coreLiveMin, b.skillsLiveMin, b.sarHours]; }),
    [[90, 60, 50, 18, 15, 30, 14], [90, 60, 30, 12, 15, 30, 14], [90, 60, 25, 9, 15, 30, 14]]);
  for (const p of PATHS) {
    const c = DEFAULT_CATALOG.credentials[p].core;
    assert.deepEqual([c.kind, c.ceus, c.education.coreKnowledge, c.education.skillsAsync, c.education.skillsLive, c.includesSar, c.includesSupervision], ['education', 99, 39, 30, 30, false, false], p);
    assert.equal(DEFAULT_CATALOG.credentials[p].alaCarte.supervision, undefined, 'no supervision rates in À La Carte');
  }
  const e = DEFAULT_CATALOG.credentials.sexuality_educator;
  assert.deepEqual([e.core.tuition, e.core.durationMonths, e.core.workshops.count, e.core.workshops.hours, e.core.curriculumMapping.live.core, e.core.curriculumMapping.live.skills], [3915, 9, 6, 5, 0, 30]);
  assert.deepEqual([e.supervisionOffering.individualHours, e.supervisionOffering.groupHours, e.supervisionOffering.groupSessions, e.supervisionOffering.total], [5, 20, 10, 2250]);
  assert.deepEqual(['sex_therapist', 'sexuality_counselor'].map((p) => [DEFAULT_CATALOG.credentials[p].core.tuition, DEFAULT_CATALOG.credentials[p].supervisionOffering]), [[3465, undefined], [3465, undefined]]);
  assert.deepEqual(DEFAULT_CATALOG.tierNames, { core: 'Core Education Program', alaCarte: 'Individual CE Courses', educationCore: 'Core Education Program' });
});

test('validation catches offerings that don’t fit AASECT or their internal pricing', () => {
  const bad = structuredClone(DEFAULT_CATALOG);
  bad.credentials.sexuality_educator.supervisionOffering.groupHours = 22;
  bad.credentials.sexuality_counselor.core.education.skillsLive = 31;
  bad.credentials.sex_therapist.alaCarte.supervision = { individualRate: 195 };
  const errors = validateCatalog(bad, R).join('\n');
  assert.match(errors, /sexuality_educator: supervision offering is 27 hours; AASECT requires 25/);
  assert.match(errors, /sexuality_educator: supervision offering exceeds AASECT's 20 group hours/);
  assert.match(errors, /sexuality_counselor: education breakdown doesn't add up to 99 hours/);
  assert.match(errors, /sex_therapist: supervision rates must not be stored in the public catalog/);
});

test('tuition and payment plans per credential; preview-only Educator price comparison', () => {
  const want = {
    sex_therapist: ['Core Education Program', '$3,465', ['$3,291.75', '$3,395.70', '$3,465.00'], '$3,291.75'],
    sexuality_counselor: ['Core Education Program', '$3,465', ['$3,291.75', '$3,395.70', '$3,465.00'], '$3,291.75'],
    sexuality_educator: ['Core Education Program', '$3,915', ['$3,719.25', '$3,836.70', '$3,915.00'], '$3,719.25'],
  };
  for (const p of PATHS) {
    const r = est(p, {}, { preview: false });
    assert.deepEqual([r.tracks.core.name, r.tracks.core.price.display, r.tracks.core.paymentOptions.map((o) => o.totalDisplay), r.scholarship.plan.totalDisplay], want[p], p);
    for (const x of [...r.tracks.core.paymentOptions.filter((o) => o.monthly), { ...r.scholarship.plan, months: 24 }]) {
      assert.equal(Math.round(x.monthly * 100) * (x.months - 1) + Math.round(x.final * 100), Math.round(x.total * 100), `${p} ${x.months} payments add up exactly`);
    }
  }
  const e = est('sexuality_educator', {});
  assert.match(e.tracks.core.keyLine, /99 education hours over 9 months\. SAR and supervision available separately/);
  assert.ok(e.tracks.core.included.includes('30 live Sexuality Education Skills Training hours (6 monthly 5-hour workshops)'));
  assert.ok(e.tracks.core.included.includes('39 asynchronous Core Knowledge hours'));
  assert.equal(est('sexuality_educator', { tuitionOverride: 4200 }, { preview: true }).tracks.core.price.display, '$4,200', 'preview can compare prices');
  assert.equal(est('sexuality_educator', { tuitionOverride: 4200 }, { preview: false }).tracks.core.price.display, '$3,915', 'never publicly');
  assert.equal(est('sex_therapist', { tuitionOverride: 4200 }, { preview: true }).tracks.core.price.display, '$3,465', 'Educator only');
});

test('internal costs are never sent to the browser', () => {
  for (const p of PATHS) {
    const json = JSON.stringify(est(p, { supervisionIndividual: 2, supervisionGroup: 7, supervisionPlan: 'nwioi', includeSupervision: true, core: 10, skills: 0 }));
    for (const leak of ['4500', '4,500', 'internal', 'RatePer', 'liveInstructor', '"150', '$150', 'individualRate', 'groupSessionRate']) assert.ok(!json.includes(leak), `${p} leaks ${leak}`);
    assert.doesNotMatch(json, /\$1[89]5(?![.\d])/, `${p} leaks an old supervision rate`);
  }
});

test('Quick Estimate: academic, AASECT CE, other certifying-body CE and uncertain education entered together', () => {
  const r = est('sexuality_counselor', { prior: { academicUnit: 'credits', academic: 3, aasect: 10, other: 20, uncertain: 6 } }).prior;
  assert.deepEqual([r.sources.college.hours, r.sources.ce.aasectHours, r.sources.ce.otherHours, r.sources.ce.pending, r.covered], [45, 10, 10, 6, 65], '45 + 10 + 20/2; uncertain pending, not counted');
  assert.equal(est('sexuality_counselor', { prior: { unsure: true } }).prior.sources.state, 'unsure');
  assert.equal(est('sexuality_counselor', { prior: { academic: 0, aasect: 0 } }).prior.covered, 0);
  const both = est('sexuality_counselor', { prior: { aasect: 40 }, core: 30, skills: 5 }).prior;
  assert.deepEqual([both.basis, both.covered, both.unassigned], ['categories', 35, 5], 'categories override totals; no double counting');
});

test('educational recommendation ignores supervision; no education recommended when requirements are met', () => {
  const rec = (p, i) => est(p, i).recommended;
  for (const p of PATHS) {
    assert.equal(rec(p, { core: 90, skills: 60, liveCore: 15, liveSkills: 30 }), 'none', `${p}: all requirements met`);
    assert.equal(rec(p, { core: 70, skills: 45, liveSkills: 20 }), 'alaCarte', `${p}: significant graduate education`);
    assert.equal(rec(p, { core: 0, skills: 0 }), 'core', `${p}: no previous education`);
    // Supervision answers never change the educational recommendation.
    for (const sup of [{}, { supervisionIndividual: 25, supervisionGroup: 0 }, { supervisionPlan: 'independent' }]) assert.equal(rec(p, { core: 20, skills: 0, ...sup }), rec(p, { core: 20, skills: 0 }), `${p} supervision-independent`);
  }
  const none = est('sex_therapist', { core: 90, skills: 60 });
  assert.match(none.reasons[0], /don’t recommend buying more education/);
  assert.match(none.reasons[1], /Check your live \(synchronous\) hours/);
  // Educator, no prior: individual courses cost slightly less, but the Core's 30 live hours aren't available individually.
  const e = est('sexuality_educator', { core: 0, skills: 0 });
  assert.equal(e.recommended, 'core');
  assert.match(e.reasons[0], /includes 30 live hours \(6 monthly 5-hour workshops\), which individual NWIOI CE courses don’t currently offer/);
});

test('Estimated Educational Investment excludes supervision; savings never deducted twice', () => {
  const none = est('sexuality_counselor', { core: 0, skills: 0, sar: 'no' }).investment;
  assert.equal(none.title, 'Estimated Educational Investment');
  assert.match(none.excludes, /Supervision, AASECT application and certification fees, and other external expenses aren’t included/);
  assert.deepEqual([none.core.totalMinDisplay, none.alaCarte.totalDisplay, none.combined], ['$5,900', '$5,900', null]);
  const ed = est('sexuality_educator', { core: 20, skills: 0, sar: 'no' }).investment;
  assert.deepEqual([ed.core.totalMinDisplay, ed.core.totalMaxDisplay, ed.alaCarte.totalDisplay], ['$5,650', '$5,650', '$5,200'], '20 Core Knowledge hours → exactly 31 remaining');
  const sub = est('sex_therapist', { core: 70, skills: 45, sar: 'yes' });
  assert.equal(sub.investment.alaCarte.total, (150 - 115) * 35, 'total uses remaining hours only');
  assert.equal(sub.prior.potentialSavings.display, '$4,025', 'savings shown separately, not subtracted again');
});

test('supervision calculator: individual and group tracked separately against AASECT limits', () => {
  const t = est('sex_therapist', { supervisionIndividual: 10, supervisionGroup: 30 }).supervision;
  assert.deepEqual([t.required, t.individualMin, t.groupMax, t.completed, t.groupNotCounted, t.remaining, t.remainingIndividual, t.remainingGroupAllowed], [50, 25, 25, 35, 5, 15, 15, 0], 'group capped at 25; the rest must be individual');
  const c = est('sexuality_counselor', { supervisionIndividual: 5, supervisionGroup: 5 }).supervision;
  assert.deepEqual([c.remaining, c.remainingIndividual, c.remainingGroupAllowed], [20, 10, 10]);
  assert.match(c.note, /Supervision is available separately/);
  assert.equal(est('sex_therapist', {}).offering, null, 'Counselor and Therapist supervision stay unpriced');
  const e = est('sexuality_educator', { supervisionIndividual: 5, supervisionGroup: 20 }).supervision;
  assert.equal(e.remaining, 0);
});

test('optional Educator supervision package: full public price only, never auto-added, education unchanged', () => {
  const full = est('sexuality_educator', { supervisionIndividual: 0, supervisionGroup: 0 }).offering;
  assert.deepEqual([full.full.individualHours, full.full.groupHours, full.full.groupSessions, full.full.totalDisplay], [5, 20, 10, '$2,250']);
  assert.equal(full.partial ?? null, null, 'no unconfirmed partial pricing');
  const grpOnly = est('sexuality_educator', { supervisionIndividual: 0, supervisionGroup: 24 });
  assert.equal(grpOnly.supervision.groupNotCounted, 4, 'group hours can’t replace individual hours');
  const base = est('sexuality_educator', { core: 0, skills: 0, supervisionIndividual: 0, supervisionGroup: 0 });
  assert.equal(base.investment.combined, null, 'not added unless the student chooses');
  const inc = est('sexuality_educator', { core: 0, skills: 0, sar: 'no', includeSupervision: true });
  assert.deepEqual([inc.investment.core.totalMinDisplay, inc.investment.combined.supervisionDisplay, inc.investment.combined.totalMinDisplay], ['$6,350', '$2,250', '$8,600']);
  assert.equal(est('sexuality_educator', { core: 0, skills: 0, sar: 'no' }).investment.core.totalMinDisplay, '$6,350', 'education estimate stays fixed');
  assert.equal(inc.tracks.core.paymentOptions[0].totalDisplay, '$3,719.25', 'education discounts never extend to supervision');
  assert.equal(est('sex_therapist', { includeSupervision: true }).investment.combined, null, 'no package price for Therapist');
  assert.equal(est('sex_therapist', {}).supervisionInquiry, true);
  const json = JSON.stringify(inc);
  assert.doesNotMatch(json, /RatePerHour|RatePerSession|liveInstruction|"internal"/, 'internal rates never sent');
});

test('drafts are hidden publicly', () => {
  const cat = structuredClone(DEFAULT_CATALOG);
  cat.credentials.sexuality_counselor.core.status = 'draft';
  const d = est('sexuality_counselor', { core: 10, skills: 0 }, { preview: false }, cat);
  assert.equal(d.tracks.core.price.confirmText, 'Confirm Core Education Program tuition with admissions');
  assert.deepEqual([d.tracks.core.paymentOptions, d.scholarship.plan, d.investment.core], [[], null, null]);
});

test('prior education never changes tuition or payment math', () => {
  for (const p of PATHS) {
    const base = est(p, {});
    const key = JSON.stringify([base.tracks.core.price, base.tracks.core.paymentOptions, base.scholarship.plan]);
    for (const i of [{ core: 90, skills: 60 }, { college: { answer: 'yes', unit: 'credits', amount: 9 }, ce: { answer: 'yes', aasect: 20 } }, { total: 150, sar: 'yes', supervision: 30 }]) {
      const e = est(p, i);
      assert.equal(JSON.stringify([e.tracks.core.price, e.tracks.core.paymentOptions, e.scholarship.plan]), key, p);
    }
  }
});

test('remaining synchronous (live) training', () => {
  const t = est('sex_therapist', { core: 30, skills: 20, liveCore: 10, liveSkills: 12 });
  assert.deepEqual([t.live.core.required, t.live.core.coreProvides, t.live.core.remainingWithCore, t.live.core.remainingWithout], [15, null, null, 5]);
  assert.deepEqual([t.live.skills.required, t.live.skills.coreProvides, t.live.skills.remainingWithCore, t.live.skills.remainingWithout], [30, 30, 0, 18]);
});

test('what may still be needed after Core: by category, best case to full gap, overlap counted once', () => {
  const start = PATHS.map((p) => est(p, {}).prior.afterCore);
  assert.deepEqual(start.map((a) => [a.status, a.gapCore, a.gapSkills, a.min, a.max, a.costMin]), Array(3).fill(['mapped', 51, 0, 51, 51, '$1,785']));
  const e20 = est('sexuality_counselor', { core: 20, skills: 0 }).prior.afterCore;
  assert.deepEqual([e20.min, e20.max, e20.costMin, e20.costMax], [31, 31, '$1,085', '$1,085'], 'category hours give an exact remaining figure');
  assert.deepEqual([est('sex_therapist', { core: 0, skills: 40 }).prior.afterCore.min, est('sex_therapist', { core: 0, skills: 40 }).prior.afterCore.max], [51, 51], 'skills hours never fill the Core Knowledge gap');
  const big = est('sexuality_counselor', { total: 106 }).prior.afterCore;
  assert.deepEqual([big.min, big.max], [0, 51], 'a rough total guarantees no reduction');
  const over = est('sex_therapist', { core: 90, skills: 60 }).prior;
  assert.deepEqual([over.reported, over.counted, over.overlap, over.remaining], [150, 51, 99, 0], 'overlap counted once');
});

test('À La Carte: courses and SAR only; one total; quantities only', () => {
  const r = est('sex_therapist', { core: 15, skills: 10, alaCarte: { sar: true } });
  assert.deepEqual([r.tracks.alaCarte.price.display, r.tracks.alaCarte.items], ['$5,025', ['75 Core Knowledge CEUs', '50 Sex Therapy Skills Training CEUs', 'SAR (Sexuality Attitude Reassessment)']]);
  assert.ok(r.tracks.alaCarte.notes.includes('Supervision is available separately and isn’t included in this estimate.'));
  assert.equal(est('sex_therapist', { core: 15, skills: 10, sar: 'no' }).tracks.alaCarte.price.display, '$4,375', 'SAR only when ticked');
});

test('next steps: Review my prior training, Book a free admissions call, Ask about the Equity Scholarship', () => {
  const links = { booking: 'https://student.nwioi.com/inquire', calendar: 'https://calendar.app.google/Ev9VQzLrNqJphaKt5' };
  const r = est('sex_therapist', { core: 10, skills: 0 }, { preview: false, links });
  assert.deepEqual([r.tracks.core.cta.label, r.tracks.core.cta.link.url], ['Review my prior training', links.booking]);
  assert.equal(r.calendar.url, links.calendar);
  assert.equal(r.tracks.alaCarte.secondary.label, 'Book a free admissions call');
  assert.equal(r.tracks.alaCarte.secondary.link.url, links.calendar);
  assert.equal(r.scholarship.inquiry.url, links.booking);
});

test('unknown answers stay unresolved; no additional or combined cost is guessed', () => {
  const u = est('sex_therapist', { core: 20, skills: 'unsure' }).prior;
  assert.deepEqual([u.state, u.knownCore, u.knownSkills, u.unsure], ['unresolved', 20, null, true]);
  assert.equal(u.additional, undefined);
  assert.equal(u.combined, undefined);
  assert.equal(est('sex_therapist', {}).prior.state, 'unresolved');
});

test('À La Carte coursework: category gaps after prior coursework, at the CEU rate; unknowns unresolved', () => {
  const k = est('sex_therapist', { core: 60, skills: 29 }).tracks.alaCarte.coursework;
  assert.deepEqual([k.state, k.remaining, k.remainingCore, k.remainingSkills, k.cost.display], ['known', 61, 30, 31, '$2,135']);
  const over = est('sex_therapist', { core: 90, skills: 0 }).tracks.alaCarte.coursework;
  assert.deepEqual([over.remainingCore, over.remainingSkills, over.remaining], [0, 60, 60], 'extra core never fills skills');
  const u = est('sex_therapist', { core: 60, skills: 'unsure' }).tracks.alaCarte.coursework;
  assert.deepEqual([u.state, u.remainingCore, u.remainingSkills, u.unsure, u.cost], ['unresolved', 30, null, true, undefined]);
  assert.equal(est('sex_therapist', { core: 60, skills: 29 }, { preview: false }).tracks.alaCarte.coursework.cost.display, '$2,135', 'À La Carte rate approved: shows publicly');
  for (const p of PATHS) assert.equal(est(p, { core: 60, skills: 29 }).tracks.core.price.amount, est(p, {}).tracks.core.price.amount);
  const fewer = est('sex_therapist', { core: 60, skills: 29, alaCarte: { skillsCeus: 10 } }).tracks.alaCarte;
  assert.equal(fewer.fewerThanNeeded, true);
  assert.equal(est('sex_therapist', { core: 60, skills: 29 }).tracks.alaCarte.fewerThanNeeded, false);
  // Supervision is optional: not counted until NWIOI supervision is chosen.
  const noWhere = est('sex_therapist', { core: 60, skills: 29, supervision: 0 }).tracks.alaCarte;
  assert.deepEqual([noWhere.price.display, noWhere.price.complete], ['$2,135', true]);
});

test('where prior learning came from: semester credits × 15; AASECT CE hour for hour; other CE half; unsure CE pending', () => {
  const credits = est('sexuality_counselor', { college: { answer: 'yes', unit: 'credits', amount: 3 } }).prior;
  assert.deepEqual([credits.sources.college.hours, credits.covered, credits.state], [45, 45, 'rough']);
  const ceOnly = est('sexuality_counselor', { college: { answer: 'no' }, ce: { answer: 'yes', aasect: 10, other: 12, unsure: 5 } }).prior;
  assert.deepEqual([ceOnly.sources.ce.hours, ceOnly.sources.ce.otherHours, ceOnly.sources.ce.pending, ceOnly.covered], [16, 6, 5, 16], 'CE works with no college coursework');
  const classHours = est('sexuality_educator', { college: { answer: 'yes', unit: 'hours', amount: 30 }, ce: { answer: 'no' } }).prior;
  assert.equal(classHours.covered, 30);
  assert.equal(est('sex_therapist', { college: { answer: 'unsure' } }).prior.sources.state, 'unsure');
  assert.equal(est('sex_therapist', { college: { answer: 'no' }, ce: { answer: 'no' } }).prior.sources.state, 'zero');
  assert.equal(est('sex_therapist', { college: { answer: 'yes' } }).prior.sources.state, 'incomplete');
  assert.equal(est('sex_therapist', { college: { answer: 'no' }, ce: { answer: 'yes', unsure: 8 } }).prior.sources.state, 'unsure', 'only unsure credits → review');
  const pay = est('sex_therapist', { college: { answer: 'yes', unit: 'hours', amount: 20 }, ce: { answer: 'yes', aasect: 5 } }).prior.potentialSavings;
  assert.deepEqual([pay.hours, pay.display, pay.rate], [25, '$875', '$35'], '20 class hours + 5 AASECT CE');
  assert.equal(est('sex_therapist', { college: { answer: 'yes', unit: 'hours', amount: 20 }, ce: { answer: 'yes', aasect: 5 } }, { preview: false }).prior.potentialSavings.display, '$875', 'approved rate shows publicly');
  assert.equal(est('sex_therapist', { college: { answer: 'no' }, ce: { answer: 'no' } }).prior.potentialSavings, null);
  assert.equal(est('sex_therapist', { core: 60, skills: 29 }).prior.potentialSavings.display, '$3,115', 'category hours use the same count shown');
  const lp = est('sex_therapist', { core: 30, skills: 5, liveCore: 10, liveSkills: 40 }).prior;
  assert.deepEqual([lp.live.core.hours, lp.live.core.min, lp.live.skills.hours, lp.live.skills.min], [10, 15, 5, 30], 'live hours capped at their category total');
  assert.equal(lp.liveIssues.length, 1);
});

test('Equity Scholarship: seat count only from a verified admissions record', () => {
  assert.equal(est('sex_therapist', {}).scholarship.seats, null);
  assert.equal(est('sex_therapist', {}).scholarship.seatsPerYear, null);
  const cat = structuredClone(DEFAULT_CATALOG);
  cat.equityScholarship.verifiedSeats = { remaining: 1 };
  assert.equal(est('sex_therapist', {}, { preview: true }, cat).scholarship.seats, null, 'no source/date → not shown');
  cat.equityScholarship.verifiedSeats = { remaining: 1, year: 2027, asOf: '2027-01-15', source: 'Admissions roster' };
  assert.deepEqual(est('sex_therapist', {}, { preview: true }, cat).scholarship.seats, { remaining: 1, year: 2027, asOf: '2027-01-15' });
  // Asking or calculating never changes the record.
  est('sex_therapist', { core: 10 }, { preview: true }, cat);
  assert.equal(cat.equityScholarship.verifiedSeats.remaining, 1);
});

test('placeholder links are never shown publicly', () => {
  assert.equal(isPlaceholderUrl('https://example.com/nwioi-admissions-calendar'), true);
  assert.equal(usableLink('https://example.com/x', false), null);
  assert.deepEqual(usableLink('https://example.com/x', true), { url: 'https://example.com/x', placeholder: true });
  assert.deepEqual(usableLink('https://forms.wix.com/f/7167298250691576552', false), { url: 'https://forms.wix.com/f/7167298250691576552', placeholder: false });
});

// ---------------- QA regression cases (fictional inputs)
test('QA: savings measured against the 51 hours still needed after the program', () => {
  const e = est('sexuality_educator', { core: 20, skills: 0, sar: 'no' });
  const ps = e.prior.programSavings;
  assert.deepEqual([ps.exact, ps.hoursMin, ps.remainingMin, ps.baselineHours, ps.baselineCost, ps.dollarsMin], [true, 20, 31, 51, '$1,785', '$700']);
  assert.equal(e.investment.core.tuition, 3915, 'tuition fixed');
  const all = est('sex_therapist', { core: 51, skills: 0 }).prior.programSavings;
  assert.deepEqual([all.hoursMin, all.remainingMin], [51, 0], '51 prior + 39 program = 0 Core Knowledge remaining');
  const over = est('sex_therapist', { core: 90, skills: 60 }).prior.programSavings;
  assert.deepEqual([over.hoursMin, over.overlapHours], [51, 99]);
});

test('QA: mixed sources (2 semester credits + 20 AASECT + 20 other CE + 7 unsure) = 60 hours, range, 7 pending', () => {
  const r = est('sexuality_counselor', { prior: { academicUnit: 'credits', academic: 2, aasect: 20, other: 20, uncertain: 7 } }).prior;
  assert.deepEqual([r.sources.college.hours, r.sources.ce.aasectHours, r.sources.ce.otherHours, r.sources.total, r.sources.ce.pending], [30, 20, 10, 60, 7]);
  const ps = r.programSavings;
  assert.deepEqual([ps.exact, ps.hoursMin, ps.hoursMax, ps.pendingHours], [false, 0, 51, 7]);
  const h = est('sexuality_counselor', { prior: { academic: 30, aasect: 20, other: 20 } }).prior.sources;
  assert.equal(h.total, 60, '30 academic + 20 AASECT + 20 other at half value');
});

test('QA: blank vs zero vs unsure', () => {
  const blank = est('sex_therapist', { prior: {} }).prior;
  assert.equal(blank.programSavings, null);
  const zero = est('sex_therapist', { prior: { academic: 0, aasect: 0, other: 0, uncertain: 0 } }).prior;
  assert.deepEqual([zero.programSavings.exact, zero.programSavings.hoursMin], [true, 0]);
  const unsure = est('sex_therapist', { prior: { uncertain: 12 } }).prior;
  assert.equal(unsure.sources.ce.pending, 12);
});

test('QA: live hours above the category total are reconciled, never counted', () => {
  const r = est('sexuality_educator', { core: 51, skills: 0, liveSkills: 30 });
  assert.equal(r.prior.liveIssues.length, 1);
  assert.match(r.prior.liveIssues[0].message, /skills/i);
  assert.deepEqual([r.live.skills.prior, r.live.skills.programCovers, r.live.skills.afterProgram], [0, 30, 0]);
});

test('QA: Therapist 90/60 with zero live hours shows live gaps; unconfirmed live Core Knowledge stays unresolved', () => {
  const r = est('sex_therapist', { core: 90, skills: 60, liveCore: 0, liveSkills: 0, sar: 'yes' });
  assert.deepEqual([r.live.core.priorGap, r.live.skills.priorGap], [15, 30]);
  assert.deepEqual([r.live.skills.programCovers, r.live.skills.afterProgram], [30, 0]);
  assert.equal(r.live.core.programUnconfirmed, true);
  assert.ok(r.live.unresolved.some((u) => u.key === 'core'), 'live Core Knowledge never silently resolved');
  assert.equal(r.investment.core.totalMinDisplay, '$3,465', 'unknown external live cost not added');
});

test('QA: supervision group-only caps and Educator excess', () => {
  const t = est('sex_therapist', { supervisionIndividual: 0, supervisionGroup: 50 }).supervision;
  const c = est('sexuality_counselor', { supervisionIndividual: 0, supervisionGroup: 30 }).supervision;
  const e = est('sexuality_educator', { supervisionIndividual: 0, supervisionGroup: 25 }).supervision;
  assert.deepEqual([t.remaining, c.remaining, e.remaining], [25, 15, 5]);
  const big = est('sexuality_educator', { supervisionIndividual: 0, supervisionGroup: 100 }).supervision;
  assert.deepEqual([big.enteredGroup, big.creditedGroup, big.groupNotCounted], [100, 20, 80]);
  assert.match(t.conditions[0], /hours estimate/);
  assert.deepEqual(c.supervisorTypes.length, 2, 'both eligible Counselor supervisor types');
});

test('QA: SAR states', () => {
  const s = (sar) => est('sexuality_counselor', { core: 0, skills: 0, sar }).investment;
  assert.deepEqual([s('yes').sar.status, s('yes').core.totalMinDisplay], ['notNeeded', '$5,250']);
  assert.deepEqual([s('no').sar.display, s('no').core.totalMinDisplay], ['$650', '$5,900']);
  assert.match(s('unsure').sar.condition, /14 hours/);
});

test('QA: enrollment action and preview Educator price comparison', () => {
  const r = est('sexuality_educator', {}, { preview: true, links: { enroll: 'https://example.test/apply' } });
  assert.deepEqual([r.tracks.core.enrollAction.label, r.tracks.core.enrollAction.link.url], ['Apply to the program', 'https://example.test/apply']);
  assert.equal(est('sexuality_educator', { tuitionOverride: 3200 }, { preview: true }).investment.core.tuition, 3200);
  assert.equal(est('sexuality_educator', { tuitionOverride: 3200 }, { preview: false }).tracks.core.price.amount ?? 3915, 3915);
});

// ---------------- v4: one recommendation (fictional inputs)
test('v4: recommendation — program vs individual courses, follow-ups, review; supervision never changes it', () => {
  const d = (p, i) => est(p, i, { preview: true, links: { booking: 'https://example.test/inquire', enroll: 'https://example.test/apply' } }).decision;
  assert.equal(d('sex_therapist', {}).status, 'needInput');
  const none = d('sex_therapist', { prior: { academic: 0, aasect: 0, other: 0 } });
  assert.deepEqual([none.status, none.recommended, none.costDisplay, none.next.label], ['recommend', 'core', '$5,250', 'Apply to the program']);
  assert.match(none.reason, /30 live skills class hours/);
  const rough = d('sexuality_counselor', { prior: { academic: 30, aasect: 20, other: 20 } });
  assert.deepEqual([rough.status, rough.ask], ['followUp', 'core']);
  const k = d('sexuality_counselor', { prior: { academic: 30, aasect: 20, other: 20 }, core: 40 });
  assert.deepEqual([k.status, k.ask], ['followUp', 'liveSkills']);
  const no = d('sexuality_counselor', { prior: { academic: 30, aasect: 20, other: 20 }, core: 40, liveSkillsDone: 'no' });
  assert.deepEqual([no.recommended, no.costDisplay], ['core', '$3,850']);
  const yes = d('sexuality_counselor', { prior: { academic: 30, aasect: 20, other: 20 }, core: 40, liveSkillsDone: 'yes' });
  assert.deepEqual([yes.recommended, yes.costDisplay, yes.next.label], ['alaCarte', '$3,150', 'Plan my courses with admissions']);
  assert.equal(d('sexuality_counselor', { prior: { academic: 30, aasect: 20, other: 20 }, core: 40, liveSkillsDone: 'unsure' }).status, 'review');
  assert.equal(d('sex_therapist', { prior: { uncertain: 12 } }).status, 'review');
  const ed = d('sexuality_educator', { core: 20, skills: 0, sar: 'no' });
  assert.deepEqual([ed.recommended, ed.costDisplay], ['core', '$5,650']);
  const done = d('sex_therapist', { core: 90, skills: 60, liveSkills: 30, sar: 'yes' });
  assert.deepEqual([done.recommended, done.costDisplay], ['alaCarte', '$0 in NWIOI courses']);
  // Supervision is independent of the coursework recommendation.
  for (const i of [{ core: 20, skills: 0, sar: 'no' }, { prior: { academic: 0, aasect: 0, other: 0 } }]) {
    const a = est('sexuality_educator', i).decision, b = est('sexuality_educator', { ...i, includeSupervision: true, supervisionIndividual: 3, supervisionGroup: 10 });
    assert.deepEqual(b.decision, a);
    assert.equal(b.investment.combined.totalMin, a.costMin + 2250);
  }
});
