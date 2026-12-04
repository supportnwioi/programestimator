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

test('catalog matches each credential’s AASECT ruleset; Education Core and comprehensive Core structures', () => {
  assert.deepEqual(validateCatalog(DEFAULT_CATALOG, R), []);
  assert.deepEqual(PATHS.map((p) => { const b = benchmarks(R[p]); return [b.core, b.skills, b.supervision, b.minMonths, b.coreLiveMin, b.skillsLiveMin, b.sarHours]; }),
    [[90, 60, 50, 18, 15, 30, 14], [90, 60, 30, 12, 15, 30, 14], [90, 60, 25, 9, 15, 30, 14]]);
  for (const p of PATHS) {
    const c = DEFAULT_CATALOG.credentials[p].core;
    assert.deepEqual([c.ceus, c.education.coreKnowledge, c.education.skillsAsync, c.education.skillsLive], [99, 39, 30, 30]);
    assert.deepEqual([c.curriculumMapping.core, c.curriculumMapping.skills, c.curriculumMapping.live.skills], [39, 60, 30]);
    assert.equal(DEFAULT_CATALOG.credentials[p].alaCarte.supervision, undefined, 'no supervision rates in the catalog');
  }
  assert.deepEqual(['sex_therapist', 'sexuality_counselor'].map((p) => { const c = DEFAULT_CATALOG.credentials[p].core; return [c.kind, c.tuition, c.includesSar, c.includesSupervision]; }), [['education', 3465, false, false], ['education', 3465, false, false]]);
  const e = DEFAULT_CATALOG.credentials.sexuality_educator.core;
  assert.deepEqual([e.kind, e.tuition, e.includesSar, e.includesSupervision, e.supervision.individualHours + e.supervision.groupHours], ['comprehensive', 6950, true, true, 25]);
});

test('validation catches packages that don’t fit, and supervision rates in the public catalog', () => {
  const bad = structuredClone(DEFAULT_CATALOG);
  bad.credentials.sexuality_educator.core.supervision.groupHours = 24;
  bad.credentials.sexuality_counselor.core.education.skillsLive = 31;
  bad.credentials.sex_therapist.alaCarte.supervision = { individualRate: 195 };
  const errors = validateCatalog(bad, R).join('\n');
  assert.match(errors, /sexuality_educator: supervision package is 29 hours; target is 25/);
  assert.match(errors, /sexuality_counselor: education breakdown doesn't add up to 99 hours/);
  assert.match(errors, /sex_therapist: supervision rates must not be stored in the public catalog/);
});

test('Education Core $3,465 for Counselor and Therapist; Educator comprehensive Core $6,950; payment options and Equity Scholarship', () => {
  const want = {
    sex_therapist: ['Education Core', '$3,465', ['$3,291.75', '$3,395.70', '$3,465.00'], '$3,291.75'],
    sexuality_counselor: ['Education Core', '$3,465', ['$3,291.75', '$3,395.70', '$3,465.00'], '$3,291.75'],
    sexuality_educator: ['Core Program', '$6,950', ['$6,602.50', '$6,811.00', '$6,950.00'], '$6,602.50'],
  };
  for (const p of PATHS) {
    const r = est(p, {}, { preview: false });
    assert.deepEqual([r.tracks.core.name, r.tracks.core.price.display, r.tracks.core.paymentOptions.map((o) => o.totalDisplay), r.scholarship.plan.totalDisplay], want[p], p);
    for (const x of [...r.tracks.core.paymentOptions.filter((o) => o.monthly), { ...r.scholarship.plan, months: 24 }]) {
      assert.equal(Math.round(x.monthly * 100) * (x.months - 1) + Math.round(x.final * 100), Math.round(x.total * 100), `${p} ${x.months} payments add up exactly`);
    }
  }
  const t = est('sex_therapist', {});
  assert.deepEqual(t.tracks.core.paymentOptions.filter((o) => o.monthly).map((o) => [o.monthlyDisplay, o.finalDisplay]), [['$282.98', '$282.92'], ['$192.50', null]]);
  assert.match(t.tracks.core.keyLine, /99 education hours\. Supervision and SAR available separately/);
  assert.ok(t.tracks.core.included.includes('30 live Sex Therapy Skills Training CEUs'));
  assert.equal(t.tracks.core.supervisionNote, 'NWIOI offers individual and group supervision with qualified supervisors. Supervision is available separately, and your specific needs can be discussed during your admissions consultation.');
  const e = est('sexuality_educator', {});
  assert.match(e.tracks.core.keyLine, /99 education hours, 25 supervision hours, and SAR included/);
  assert.equal(e.tracks.core.supervisionNote, null);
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

test('supervision: completed and outstanding hours tracked, never priced or totaled', () => {
  const t = est('sex_therapist', { supervision: 10, alaCarte: { individualHours: 5, groupSessions: 3 } });
  assert.deepEqual([t.supervision.required, t.supervision.individualMin, t.supervision.completed, t.supervision.remaining, t.supervision.included], [50, 25, 10, 40, false]);
  assert.match(t.supervision.note, /Supervision is available separately/);
  const json = JSON.stringify(t);
  for (const leak of ['195', '"200', '185', 'individualRate', 'groupSessionRate', 'supervisionRate']) assert.ok(!json.includes(leak), `payload leaks ${leak}`);
  assert.ok(!t.tracks.alaCarte.items.some((x) => /supervision/i.test(x)), 'no supervision line items');
  assert.equal(est('sexuality_counselor', { supervision: 40 }).supervision.remaining, 0);
  const e = est('sexuality_educator', { supervision: 5 });
  assert.deepEqual([e.supervision.included, e.supervision.remaining], [true, 20]);
  assert.match(e.supervision.packageDescription, /Five individual hours/);
});

test('Estimated Educational Investment: no, partial and substantial prior education; savings never deducted twice', () => {
  // No prior education: Education Core + 51 hours + SAR = individual courses + SAR.
  const none = est('sexuality_counselor', { core: 0, skills: 0, sar: 'no' }).investment;
  assert.equal(none.title, 'Estimated Educational Investment');
  assert.match(none.excludes, /Excludes supervision and other external certification expenses/);
  assert.deepEqual([none.core.totalMinDisplay, none.core.totalMaxDisplay, none.alaCarte.totalDisplay, none.recommended], ['$5,900', '$5,900', '$5,900', 'core']);
  // Partial: 20 Core Knowledge hours. Core range 31–51 extra hours; À La Carte 130 hours.
  const part = est('sexuality_counselor', { core: 20, skills: 0, sar: 'unsure' });
  assert.deepEqual([part.investment.core.additionalMin, part.investment.core.additionalMax, part.investment.core.totalMinDisplay, part.investment.core.totalMaxDisplay], [31, 51, '$4,550', '$5,250']);
  assert.deepEqual([part.investment.alaCarte.hours, part.investment.alaCarte.totalDisplay, part.investment.sar.status], [130, '$4,550', 'optional']);
  assert.equal(part.recommended, null, 'depends on which topics overlap');
  assert.match(part.reasons[0], /curriculum review will show which path saves more/);
  // Substantial: 70 + 45. Individual courses avoid paying again for overlapping hours.
  const sub = est('sex_therapist', { core: 70, skills: 45, sar: 'yes' });
  assert.deepEqual([sub.recommended, sub.overlapRange, sub.investment.alaCarte.totalDisplay, sub.investment.core.totalMinDisplay], ['alaCarte', [64, 84], '$1,225', '$3,465']);
  // Savings are informational: totals already use the reduced hours, so subtracting savings again would be wrong.
  assert.equal(sub.prior.potentialSavings.display, '$4,025');
  assert.equal(sub.investment.alaCarte.total, (150 - 115) * 35, 'À La Carte total = remaining hours × $35, with no second deduction');
  assert.equal(part.investment.core.totalMin, 3465 + 31 * 35, 'Core total = tuition + remaining hours × $35');
  // Educator: comprehensive Core includes SAR; recommended once answered.
  const ed = est('sexuality_educator', { core: 20, skills: 0, sar: 'no' });
  assert.deepEqual([ed.investment.sar.status, ed.investment.core.totalMinDisplay, ed.recommended], ['included', '$8,035', 'core']);
  assert.match(ed.investment.excludes, /Includes education, supervision and SAR/);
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
  assert.deepEqual([e20.min, e20.max, e20.upTo, e20.costMin, e20.costMax], [31, 51, 20, '$1,085', '$1,785']);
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

test('recommendation from rough totals and categories', () => {
  const rec = (i) => est('sexuality_counselor', i).recommended;
  assert.equal(rec({ total: 0 }), 'core');
  assert.equal(rec({ total: 20 }), null);
  assert.equal(rec({ total: 120 }), 'alaCarte');
  assert.equal(rec({ core: 51, skills: 5 }), 'alaCarte', 'any prior skills hours overlap the Education Core');
  assert.equal(rec({}), null, 'no answers, no recommendation');
});

test('drafts are hidden publicly', () => {
  const cat = structuredClone(DEFAULT_CATALOG);
  cat.credentials.sexuality_counselor.core.status = 'draft';
  const d = est('sexuality_counselor', { core: 10, skills: 0 }, { preview: false }, cat);
  assert.equal(d.tracks.core.price.confirmText, 'Confirm Education Core tuition with admissions');
  assert.deepEqual([d.tracks.core.paymentOptions, d.scholarship.plan, d.investment.core], [[], null, null]);
  assert.ok(!JSON.stringify(d).includes('3,465'));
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
  const live = est('sex_therapist', { core: 30, skills: 5, liveCore: 10, liveSkills: 40 }).prior.live;
  assert.deepEqual([live.core.hours, live.core.min, live.skills.hours, live.skills.min], [10, 15, 40, 30]);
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
