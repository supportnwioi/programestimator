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
  assert.deepEqual([t.exception.total, t.exception.individualMin, t.exception.groupMax, t.exception.primaryMin, t.exception.primaryReview], [25, 12.5, 12.5, null, 20]);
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
    assert.deepEqual([e.eligible, e.remaining, e.remainingCore, e.remainingSkills, e.remainingLive, e.savingsHours], [0, 150, 90, 60, 45, 0], k);
    assert.equal(e.recommendation, 'core', `${k}: the whole Core is useful`);
    assert.deepEqual([e.investment, e.unpricedHours, e.core.after], [4327.2, 51, 51], 'Core tuition priced; hours after the Core reported, not priced');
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
  assert.equal(part.savingsHours, 80);
  assert.ok(!('savings' in part) && !('baseline' in part), 'no dollar savings for education');
  const noLive = education(t, cfg.pricing, { core: 90, skills: 60 });
  assert.deepEqual([noLive.remainingCore, noLive.remainingSkills, noLive.remaining], [15, 30, 45], 'live minimums still apply when hours are complete');
  const full = education(t, cfg.pricing, { core: 90, coreLive: 15, skills: 60, skillsLive: 30 });
  assert.deepEqual([full.remaining, full.eligible, full.savingsHours, full.recommendation, full.investment], [0, 150, 150, 'none', 0]);
  const over = education(t, cfg.pricing, { core: 200, coreLive: 300, skills: 10, skillsLive: 40 });
  assert.deepEqual([over.counted.core, over.counted.coreLive, over.counted.skillsLive], [90, 90, 10], 'capped at the requirement and at the category');
  assert.equal(over.notes.length, 3);
});

test('academic, AASECT-approved and non-AASECT education entered together; non-AASECT skills held for review', () => {
  const c = P('sexuality_counselor');
  const d = education(c, cfg.pricing, { mode: 'detailed', detail: { unit: 'credits', academicCore: 2, aasectCore: 20, otherCore: 20, aasectSkills: 10, otherSkills: 7 } });
  assert.deepEqual([d.sources.academic, d.sources.aasect, d.sources.otherCoreEntered, d.sources.otherCoreCounted, d.sources.otherSkillsPending], [30, 30, 20, 10, 7]);
  assert.deepEqual([d.counted.core, d.counted.skills, d.pendingSkills], [60, 10, 7], 'CKA: 2 credits × 15 + 20 + 20 × ½; skills: AASECT 10 only, 7 non-AASECT held');
  assert.ok(d.review.some((x) => x.key === 'skills-nonaasect' && /7 non-AASECT skills training hours are held for review/.test(x.text)));
  const hoursUnit = education(c, cfg.pricing, { mode: 'detailed', detail: { unit: 'hours', academicCore: 30, aasectCore: 20, otherCore: 20 } });
  assert.equal(hoursUnit.counted.core, 60);
  const sliders = education(c, cfg.pricing, { mode: 'simple', core: 5, detail: { academicCore: 80 } });
  assert.equal(sliders.counted.core, 5, 'simple mode ignores detailed entries, so nothing is counted twice');
});

test('review flags: outside skills training (stricter for live Therapist training), topics, duplicates, pathway-specific', () => {
  const t = education(P('sex_therapist'), cfg.pricing, { core: 30, skills: 20, skillsLive: 10 });
  const keys = t.review.map((x) => x.key);
  assert.deepEqual(keys, ['skills-outside', 'topics', 'duplicates', 'couples']);
  assert.match(t.review[0].text, /30 live hours must come from an academic or comprehensive sex therapy program or AASECT-approved sex therapy training/);
  const verified = education(P('sex_therapist'), cfg.pricing, { core: 30, skills: 20, skillsVerified: true });
  assert.ok(!verified.review.some((x) => x.key === 'skills-outside'), 'no flag once verified');
  const c = education(P('sexuality_counselor'), cfg.pricing, { skills: 20 });
  assert.match(c.review.find((x) => x.key === 'skills-outside').text, /30 of the 60 hours must be specifically in sexuality counseling/);
  assert.deepEqual(education(P('sexuality_educator'), cfg.pricing, {}).review, [], 'nothing to review with no prior hours');
});

test('Core tuition is the confirmed $4,327.20; remaining coursework is reported in hours, never priced', () => {
  for (const k of ['sexuality_educator', 'sexuality_counselor', 'sex_therapist']) {
    const e = education(P(k), cfg.pricing, {});
    assert.deepEqual([e.core.tuition, e.remaining, e.core.after, e.investment, e.unpricedHours], [4327.2, 150, 51, 4327.2, 51], k);
    for (const gone of ['cost', 'difference', 'individual']) assert.ok(!(gone in e) && !(gone in e.core), `no ${gone}`);
  }
  const mid = education(P('sexuality_counselor'), cfg.pricing, { core: 60, coreLive: 15 });
  assert.deepEqual([mid.recommendation, mid.remaining, mid.core.after, mid.investment, mid.unpricedHours], ['core', 90, 0, 4327.2, 0]);
  const ind = education(P('sexuality_counselor'), cfg.pricing, { core: 90, coreLive: 15 });
  assert.deepEqual([ind.recommendation, ind.investment, ind.unpricedHours], ['individual', null, 60], 'individual courses: not priced');
  const none = education(P('sex_therapist'), cfg.pricing, { core: 90, coreLive: 15, skills: 60, skillsLive: 30 });
  assert.deepEqual([none.recommendation, none.investment, none.unpricedHours], ['none', 0, 0], 'no gaps: nothing to buy');
  assert.equal(JSON.stringify(cfg.pricing).includes('alaCarte'), false);
});

test('missing live hours: complete totals still leave live minimums in each category', () => {
  for (const k of ['sexuality_educator', 'sexuality_counselor', 'sex_therapist']) {
    const e = education(P(k), cfg.pricing, { core: 90, skills: 60 });
    assert.deepEqual([e.remainingCore, e.remainingSkills, e.remainingCoreLive, e.remainingSkillsLive, e.recommendation], [15, 30, 15, 30, 'individual'], k);
    assert.equal(e.core.useful, 30, 'the Core only fills the 30 live skills hours (its Core Knowledge is self-paced)');
  }
});

test('the full Core is suggested only when it fits the remaining needs', () => {
  const rec = (k, edu) => education(P(k), cfg.pricing, edu);
  assert.equal(rec('sexuality_counselor', { core: 60 }).recommendation, 'core', 'needs 30 CKA + 60 skills: 90 of 99 useful');
  const ckaDone = rec('sexuality_counselor', { core: 90, coreLive: 15 });
  assert.deepEqual([ckaDone.recommendation, ckaDone.core.useful, ckaDone.investment, ckaDone.unpricedHours], ['individual', 60, null, 60], 'only skills left: individualized');
  const liveOnly = rec('sex_therapist', { core: 90, skills: 60 });
  assert.deepEqual([liveOnly.recommendation, liveOnly.unpricedHours], ['individual', 45], 'only live hours left');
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
  assert.deepEqual([ex.exceptionApplied, ex.required, ex.remainingIndividual, ex.remainingGroup, ex.remainingPrimary], [true, 25, 12.5, 12.5, 0]);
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
  assert.deepEqual([r.summary.education, r.summary.educationUnpricedHours, r.summary.supervision, r.summary.sar, r.summary.total], [null, 70, 2500, 650, 3150], 'individual coursework isn’t priced or added');
  const core = run('sexuality_counselor', { education: {}, includeSupervision: false, sar: {} });
  assert.deepEqual([core.summary.education, core.summary.educationUnpricedHours, core.summary.total], [4327.2, 51, 4327.2 + 650]);
  assert.deepEqual([r.summary.savingsEducationHours, r.summary.savingsSupervision, 'savingsTotal' in r.summary, 'savingsEducation' in r.summary], [80, 1000, false, false], 'education savings in hours; no mixed total');
  const ex = run('sexuality_counselor', { education: { core: 60 }, includeSupervision: false, supervision: { ...rates } });
  assert.deepEqual([ex.summary.supervision, ex.summary.savingsSupervision], [null, 0]);
  assert.equal(ex.summary.total, 4327.2 + 650);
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

test('supervision: whole group sessions vs individual hours, including paid extra hours', () => {
  const sp = P('sexuality_counselor');
  // One flexible hour left: a $150 individual hour beats a $200 two-hour group session.
  const one = supervision(sp, { individual: 15, group: 14, individualRate: 150, groupRate: 200, groupMode: 'session', sessionHours: 2 });
  assert.deepEqual([one.remaining, one.remainingIndividual, one.remainingGroup, one.sessions, one.total], [1, 1, 0, null, 150]);
  // Partial session: 3 flexible hours, 2-hour sessions at $200 vs $150/hour individual.
  const three = supervision(sp, { individual: 15, group: 12, individualRate: 150, groupRate: 200, groupMode: 'session', sessionHours: 2 });
  assert.deepEqual([three.remainingGroup, three.sessions, three.extraSessionHours, three.remainingIndividual, three.total], [2, 1, 0, 1, 350], '1 session + 1 individual hour ($350) beats 2 sessions ($400, with 1 extra paid hour)');
  // When the second session is cheap enough, the extra paid hour is worth it.
  const cheap = supervision(sp, { individual: 15, group: 12, individualRate: 150, groupRate: 120, groupMode: 'session', sessionHours: 2 });
  assert.deepEqual([cheap.remainingGroup, cheap.sessions, cheap.extraSessionHours, cheap.remainingIndividual, cheap.total], [3, 2, 1, 0, 240]);
});

test('supervision: per-session optimizer picks the cheapest whole-session count', () => {
  const sp = P('sexuality_counselor');
  for (const [flex, ind, sess, len] of [[3, 150, 200, 2], [5, 175, 150, 2], [1, 150, 200, 2], [7, 100, 250, 3], [15, 175, 150, 2]]) {
    const r = supervision(sp, { individual: 15, group: 15 - flex, individualRate: ind, groupRate: sess, groupMode: 'session', sessionHours: len });
    let best = flex * ind;
    for (let k = 1; k <= Math.ceil(flex / len); k++) best = Math.min(best, k * sess + Math.max(0, flex - k * len) * ind);
    assert.equal(r.total, best, `${flex} h, $${ind}/h vs $${sess}/${len}-h session`);
    assert.ok(r.remainingIndividual >= 0 && r.remainingGroup <= flex);
  }
});

test('Therapist experience exception: unconfirmed primary-supervisor hours excluded from the estimate and flagged', () => {
  const ex = supervision(P('sex_therapist'), { individualRate: 175, groupRate: 75, exception: true });
  assert.deepEqual([ex.exceptionPrimaryUnconfirmed, ex.exceptionPrimaryReference, ex.primaryMin, ex.remainingPrimary], [true, 20, 0, 0]);
  assert.deepEqual([ex.required, ex.individualMin, ex.groupMax, ex.remainingIndividual, ex.remainingGroup, ex.total], [25, 12.5, 12.5, 12.5, 12.5, 12.5 * 175 + 12.5 * 75], 'other exception rules still apply');
  const done = supervision(P('sex_therapist'), { individualRate: 175, groupRate: 75, exception: true, individual: 12.5, group: 12.5 });
  assert.deepEqual([done.remaining, done.total], [0, 0], 'no extra primary hours added to the cost');
  assert.equal(supervision(P('sex_therapist'), { individualRate: 175, groupRate: 75 }).exceptionPrimaryUnconfirmed, false);
});

test('supervision reports which rate inputs its figures depend on', () => {
  const s = (i) => supervision(P('sexuality_counselor'), { individualRate: 175, groupRate: 75, ...i }).ratesUsed;
  assert.deepEqual(s({}), ['individualRate', 'groupRate']);
  assert.deepEqual(s({ groupMode: 'session', sessionHours: 2 }), ['individualRate', 'groupRate', 'sessionHours']);
  assert.deepEqual(s({ group: 15 }), ['individualRate'], 'group cap reached: group rate not used');
  assert.deepEqual(s({ individual: 15, group: 15 }), ['individualRate']);
  const arr = supervision(P('sexuality_educator'), { individualRate: 175, groupRate: 75, useArrangement: true, arrangement: cfg.supervision.educatorArrangement }).ratesUsed;
  assert.deepEqual(arr, ['individualRate'], 'arrangement price: only the individual baseline');
});
