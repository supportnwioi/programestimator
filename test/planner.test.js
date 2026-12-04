// AASECT Certification Investment Planner: engine tests (fictional inputs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { plannerConfig, PLANNER_SETTINGS } from '../src/planner.js';
import { plan, education, supervision, sar } from '../public/planner-engine.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const load = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, 'config/rulesets', fs.readdirSync(path.join(ROOT, 'config/rulesets')).find((f) => f.startsWith(p))), 'utf8'));
const cfg = plannerConfig(['sexuality_educator', 'sexuality_counselor', 'sex_therapist'].map(load));
const P = (k) => cfg.paths.find((x) => x.path === k);
const rates = { individualRate: 175, groupRate: 75 };
const run = (k, input) => plan(P(k), cfg, input);

test('pricing is the finalized NWIOI pricing, and nothing internal reaches the browser', () => {
  const pr = cfg.pricing;
  assert.equal(pr.ceuRateWithTax, 37.8);
  assert.equal(Math.round(pr.ceuRate * (1 + pr.taxRate) * 100) / 100, 37.8, '$35 + 8% tax');
  assert.deepEqual([pr.core.ceus, pr.core.liveHours, pr.core.asyncHours, pr.core.tuitionWithTax], [99, 30, 69, 4327.2]);
  const json = JSON.stringify(cfg);
  for (const leak of ['585', 'coordination', 'compensation', 'revenue', 'RatePerHour', 'RatePerSession', '"internal"']) assert.ok(!json.includes(leak), `config contains ${leak}`);
  assert.equal(PLANNER_SETTINGS.links.bookCall, 'https://calendar.app.google/Ev9VQzLrNqJphaKt5');
});

test('pathway requirements come from the verified AASECT rulesets and differ by pathway', () => {
  const e = P('sexuality_educator').supervision, c = P('sexuality_counselor').supervision, t = P('sex_therapist').supervision;
  assert.deepEqual([e.total, e.individualMin, e.groupMax, e.primaryMin, e.minMonths, e.maxPerMonth], [25, 5, 20, 5, 9, null]);
  assert.deepEqual([c.total, c.individualMin, c.groupMax, c.primaryMin, c.minMonths, c.maxPerMonth], [30, 15, 15, null, 12, 6]);
  assert.deepEqual([t.total, t.individualMin, t.groupMax, t.primaryMin, t.minMonths, t.maxPerMonth], [50, 25, 25, 20, 18, 6]);
  assert.deepEqual([t.exception.total, t.exception.individualMin, t.exception.groupMax], [25, 12.5, 12.5]);
  assert.equal(e.exception, null); assert.equal(c.exception, null);
  assert.equal(c.supervisorTypes.length, 2, 'Counselors may use either supervisor type');
  for (const p of cfg.paths) {
    assert.deepEqual([p.core.total, p.core.live, p.skills.total, p.skills.live, p.sar.hours, p.credit.semesterCreditHours, p.credit.nonAasectMultiplier], [90, 15, 60, 30, 14, 15, 0.5]);
    assert.ok(p.sources[0].url.startsWith('https://www.aasect.org/'));
    assert.ok(p.review.length >= 5, 'requirements needing individual review are listed');
  }
  assert.ok(P('sex_therapist').review.some((x) => /couples counseling/.test(x)));
  assert.equal(cfg.checkedAt, '2026-12-04');
});

test('zero prior education and zero supervision, all three pathways', () => {
  for (const k of ['sexuality_educator', 'sexuality_counselor', 'sex_therapist']) {
    const r = run(k, { includeSupervision: true, supervision: rates });
    const e = r.education;
    assert.deepEqual([e.eligible, e.remaining, e.remainingCore, e.remainingSkills, e.remainingLive, e.savings], [0, 150, 90, 60, 45, 0], k);
    assert.equal(e.recommendation, 'core', `${k}: the whole Core is useful`);
    assert.equal(e.investment, 4327.2 + 51 * 37.8);
  }
  const sup = (k) => run(k, { includeSupervision: true, supervision: rates }).supervision;
  assert.deepEqual([sup('sex_therapist').remainingIndividual, sup('sex_therapist').remainingGroup, sup('sex_therapist').total], [25, 25, 25 * 175 + 25 * 75]);
  assert.deepEqual([sup('sexuality_counselor').remainingIndividual, sup('sexuality_counselor').remainingGroup], [15, 15]);
  assert.deepEqual([sup('sexuality_educator').remainingIndividual, sup('sexuality_educator').remainingGroup, sup('sexuality_educator').remainingPrimary], [5, 20, 5]);
});

test('partially and fully completed education; live hours are part of the totals; no double counting', () => {
  const t = P('sex_therapist');
  const part = education(t, cfg.pricing, { core: 60, coreLive: 10, skills: 20, skillsLive: 5 });
  assert.deepEqual([part.remainingCore, part.remainingSkills, part.remainingCoreLive, part.remainingSkillsLive, part.remaining, part.eligible], [30, 40, 5, 25, 70, 80]);
  assert.equal(part.savings, 80 * 37.8);
  const noLive = education(t, cfg.pricing, { core: 90, skills: 60 });
  assert.deepEqual([noLive.remainingCore, noLive.remainingSkills, noLive.remaining], [15, 30, 45], 'live minimums still apply when hours are complete');
  const full = education(t, cfg.pricing, { core: 90, coreLive: 15, skills: 60, skillsLive: 30 });
  assert.deepEqual([full.remaining, full.eligible, full.savings, full.recommendation, full.investment], [0, 150, 5670, 'none', 0]);
  const over = education(t, cfg.pricing, { core: 200, coreLive: 300, skills: 10, skillsLive: 40 });
  assert.deepEqual([over.counted.core, over.counted.coreLive, over.counted.skillsLive], [90, 90, 10], 'capped at the requirement and at the category');
  assert.equal(over.notes.length, 3);
});

test('academic, AASECT-approved and non-AASECT education entered together', () => {
  const c = P('sexuality_counselor');
  const d = education(c, cfg.pricing, { mode: 'detailed', detail: { unit: 'credits', academicCore: 2, aasectCore: 20, otherCore: 20, aasectSkills: 10, otherSkills: 7 } });
  assert.deepEqual([d.sources.academic, d.sources.aasect, d.sources.otherEntered, d.sources.otherCounted], [30, 30, 27, 13.5]);
  assert.deepEqual([d.counted.core, d.counted.skills], [60, 13.5], '2 credits × 15 + 20 + 20 × ½; 10 + 7 × ½');
  const hoursUnit = education(c, cfg.pricing, { mode: 'detailed', detail: { unit: 'hours', academicCore: 30, aasectCore: 20, otherCore: 20 } });
  assert.equal(hoursUnit.counted.core, 60);
  const sliders = education(c, cfg.pricing, { mode: 'simple', core: 5, detail: { academicCore: 80 } });
  assert.equal(sliders.counted.core, 5, 'simple mode ignores detailed entries, so nothing is counted twice');
});

test('the full Core is suggested only when it fits the remaining needs', () => {
  const rec = (k, edu) => education(P(k), cfg.pricing, edu);
  assert.equal(rec('sexuality_counselor', { core: 60 }).recommendation, 'core', 'needs 30 CKA + 60 skills: 90 of 99 useful');
  const ckaDone = rec('sexuality_counselor', { core: 90, coreLive: 15 });
  assert.deepEqual([ckaDone.recommendation, ckaDone.core.useful, ckaDone.investment], ['individual', 60, 2268], 'only skills left: individualized');
  const liveOnly = rec('sex_therapist', { core: 90, skills: 60 });
  assert.deepEqual([liveOnly.recommendation, liveOnly.investment], ['individual', 1701], 'only live hours left');
  assert.equal(rec('sexuality_educator', { core: 90, coreLive: 15, skills: 60, skillsLive: 30 }).recommendation, 'none');
  for (const k of ['sexuality_educator', 'sexuality_counselor', 'sex_therapist'])
    for (const c0 of [0, 20, 40, 60, 80, 90]) for (const s0 of [0, 15, 30, 45, 60]) {
      const e = rec(k, { core: c0, coreLive: Math.min(c0, 15), skills: s0, skillsLive: Math.min(s0, 30) });
      if (e.recommendation === 'core') assert.ok(e.core.useful >= cfg.pricing.core.fitMinUsefulCeus, `${k} ${c0}/${s0}: Core suggested with only ${e.core.useful} useful CEUs`);
    }
});

test('supervision: group limits, required individual and primary-supervisor hours', () => {
  const s = (k, i) => supervision(P(k), { ...rates, ...i });
  const g = s('sex_therapist', { group: 50 });
  assert.deepEqual([g.completed.groupCounted, g.completed.groupExcess, g.remaining, g.remainingIndividual, g.remainingGroup], [25, 25, 25, 25, 0], 'group never replaces individual');
  assert.deepEqual([s('sexuality_counselor', { group: 30 }).remainingIndividual, s('sexuality_educator', { group: 25 }).remainingIndividual], [15, 5]);
  const prim = s('sex_therapist', { individual: 25, group: 25, primary: 0 });
  assert.deepEqual([prim.remaining, prim.remainingPrimary, prim.remainingIndividual], [20, 20, 20], 'primary-supervisor hours still needed after 50 total');
  const prim2 = s('sex_therapist', { individual: 30, primary: 25 });
  assert.deepEqual([prim2.remainingPrimary, prim2.remainingIndividual, prim2.remainingGroup], [0, 0, 20]);
  assert.equal(s('sex_therapist', { individual: 10, primary: 40 }).completed.primary, 10, 'primary hours can’t exceed individual hours');
  assert.equal(s('sexuality_counselor', { primary: 10 }).primaryMin, 0, 'no primary-hours rule for Counselors');
  const done = s('sexuality_counselor', { individual: 15, group: 15 });
  assert.deepEqual([done.remaining, done.total, done.savings], [0, 0, 0]);
});

test('supervision: individual cheaper than group, per-session rates, the experience exception', () => {
  const cheapInd = supervision(P('sexuality_counselor'), { individualRate: 60, groupRate: 75 });
  assert.deepEqual([cheapInd.groupCheaper, cheapInd.remainingIndividual, cheapInd.remainingGroup, cheapInd.total, cheapInd.savings], [false, 30, 0, 1800, 0]);
  const equal = supervision(P('sexuality_counselor'), { individualRate: 75, groupRate: 75 });
  assert.equal(equal.remainingGroup, 0, 'same price: individual');
  const sess = supervision(P('sexuality_educator'), { individualRate: 175, groupRate: 150, groupMode: 'session', sessionHours: 2, group: 3 });
  assert.deepEqual([sess.remainingGroup, sess.sessions, sess.groupCost, sess.extraSessionHours, sess.total], [17, 9, 1350, 1, 875 + 1350]);
  const ex = supervision(P('sex_therapist'), { ...rates, exception: true });
  assert.deepEqual([ex.exceptionApplied, ex.required, ex.remainingIndividual, ex.remainingGroup], [true, 25, 12.5, 12.5]);
  assert.equal(supervision(P('sexuality_counselor'), { ...rates, exception: true }).exceptionApplied, false, 'no exception for Counselors');
  assert.equal(supervision(P('sex_therapist'), rates).monthsAtMax, 9, '50 hours at 6 a month');
});

test('Sexuality Educator supervision arrangement', () => {
  const arr = cfg.supervision.educatorArrangement;
  const r = run('sexuality_educator', { includeSupervision: true, supervision: { ...rates, useArrangement: true } }).supervision;
  assert.deepEqual([r.usingArrangement, r.total, r.remainingIndividual, r.remainingGroup, r.savings], [true, 2250, 5, 20, 25 * 175 - 2250]);
  const partial = run('sexuality_educator', { includeSupervision: true, supervision: { ...rates, useArrangement: true, group: 4 } }).supervision;
  assert.deepEqual([partial.arrangementAvailable, partial.usingArrangement], [false, false]);
  assert.equal(run('sexuality_counselor', { includeSupervision: true, supervision: { ...rates, useArrangement: true } }).supervision.usingArrangement, false);
  assert.equal(arr.price, 2250);
});

test('SAR completed and not completed', () => {
  assert.deepEqual(sar({ done: true, budget: 900 }), { done: true, cost: 0 });
  assert.deepEqual(sar({}), { done: false, cost: 650 });
  assert.deepEqual(sar({ budget: 480 }), { done: false, cost: 480 });
  assert.deepEqual(sar({ budget: -50 }), { done: false, cost: 0 });
});

test('summary: totals, savings by category, supervision excluded is shown as not included', () => {
  const r = run('sexuality_counselor', { education: { core: 60, coreLive: 10, skills: 20, skillsLive: 5 }, includeSupervision: true, supervision: { ...rates, individual: 5, group: 5 }, sar: {} });
  assert.deepEqual([r.summary.education, r.summary.supervision, r.summary.sar, r.summary.total], [70 * 37.8, 2500, 650, 70 * 37.8 + 2500 + 650]);
  assert.deepEqual([r.summary.savingsEducation, r.summary.savingsSupervision, r.summary.savingsTotal], [80 * 37.8, 1000, 80 * 37.8 + 1000]);
  const ex = run('sexuality_counselor', { education: { core: 60 }, includeSupervision: false, supervision: { ...rates } });
  assert.deepEqual([ex.summary.supervision, ex.summary.savingsSupervision], [null, 0]);
  assert.equal(ex.summary.total, ex.summary.education + 650);
});

test('invalid and negative input never produces negative or invalid figures', () => {
  const r = run('sex_therapist', { education: { core: -10, skills: 'abc', coreLive: Infinity, skillsLive: NaN }, includeSupervision: true, supervision: { individual: -5, group: -2, primary: 'x', individualRate: -1, groupRate: 'bad', sessionHours: -3 }, sar: { budget: 'x' } });
  const nums = JSON.stringify(r).match(/-?\d+(\.\d+)?/g).map(Number);
  assert.ok(nums.every((x) => x >= 0 && Number.isFinite(x)), 'no negative numbers');
  assert.equal(r.education.remaining, 150);
  assert.ok(Number.isFinite(r.summary.total));
});

test('switching pathways recalculates against each pathway’s rules', () => {
  const input = { education: { core: 50, skills: 30 }, includeSupervision: true, supervision: { ...rates, individual: 10, group: 10 } };
  const t = run('sex_therapist', input).supervision, c = run('sexuality_counselor', input).supervision, e = run('sexuality_educator', input).supervision;
  assert.deepEqual([t.remaining, c.remaining, e.remaining], [30, 10, 5]);
  assert.deepEqual([t.remainingPrimary, c.remainingPrimary, e.remainingPrimary], [20, 0, 5], 'primary hours not entered, so Therapist and Educator still need them');
});
