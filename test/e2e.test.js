// End-to-end: drives the real UI in Chromium against a fresh server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nwioi-e2e-'));
const PORT = 3200 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SCREENSHOTS;
const sample = (f) => path.join(ROOT, 'samples', f);

// Main server (public): real links (test values); only the Educator Core Program is approved.
// Second server (preview): shipped defaults (draft catalog, placeholder links) with NWIOI_PREVIEW=1.
const LINKS = { schedulingUrl: 'https://calendar.nwioi-test.org/admissions', contactUrl: 'mailto:admissions@nwioi-test.org' };
const ENROLL_EDU = 'https://nwioi-test.org/enroll/educator';
const DATA2 = fs.mkdtempSync(path.join(os.tmpdir(), 'nwioi-e2e-preview-'));
const PORT2 = PORT + 1;
const BASE2 = `http://localhost:${PORT2}`;
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify(LINKS));
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/tracks.json'), 'utf8'));
Object.assign(catalog.credentials.sexuality_educator.core, { status: 'approved', links: { enroll: ENROLL_EDU, supervisors: '', sampleWeekend: '' } });
fs.writeFileSync(path.join(DATA, 'tracks.json'), JSON.stringify(catalog));

let server, server2, browser;
function startServer(port, dataDir, extra = {}) {
  const env = { ...process.env, PORT: String(port), NWIOI_DATA_DIR: dataDir, ...extra };
  delete env.NWIOI_PREVIEW;
  Object.assign(env, extra);
  delete env.ANTHROPIC_API_KEY; // offline extractor for deterministic tests
  const proc = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'pipe' });
  return new Promise((res, rej) => { proc.stdout.on('data', (d) => String(d).includes('running') && res(proc)); proc.on('exit', rej); });
}
test.before(async () => {
  [server, server2] = await Promise.all([startServer(PORT, DATA), startServer(PORT2, DATA2, { NWIOI_PREVIEW: '1' })]);
  browser = await chromium.launch();
});
test.after(async () => { await browser?.close(); server?.kill(); server2?.kill(); });

// The detailed estimator is internal: sign in as admin first.
async function newPage(url = `${BASE}/detailed`, opts = {}) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, ...opts });
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => { throw e; });
  if (url.endsWith('/detailed')) await page.request.post(`${BASE}/api/admin/login`, { data: { password: 'nwioi-demo-admin', name: 'E2E' } });
  await page.goto(url);
  return page;
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
const answer = (page, key, value) => page.check(`input[data-answer="${key}"][value="${value}"]`);

async function addGrid(page, reqLabel, hoursByArea, { creditType = 'aasect_ce', delivery = 'synchronous', title } = {}) {
  await page.click('button[data-action="add-grid"]');
  if (title) await page.fill('#ed-title', title);
  await page.selectOption('#ed-greq', { label: reqLabel });
  await page.selectOption('#ed-ct', creditType);
  await page.selectOption('#ed-del', delivery);
  for (const [a, h] of Object.entries(hoursByArea)) await page.fill(`[data-grid="${a}"]`, String(h));
  await page.click('#ed-form button[type=submit]');
}
async function addSupervision(page, name, ind, grp, qualifies = 'yes') {
  await page.click('button[data-action="add-supervision"]');
  await page.fill('#ed-sn', name);
  await page.fill('#ed-si', String(ind));
  await page.fill('#ed-sg', String(grp));
  await page.check(`#ed-form input[data-e="qualifies"][value="${qualifies}"]`);
  await page.click('#ed-form button[type=submit]');
}
async function upload(page, files) {
  await page.setInputFiles('#file-input', files.map(sample));
  await page.waitForFunction((n) => document.querySelectorAll('#doc-list .entry .chip.ok, #doc-list .entry .chip.warn').length >= n, files.length);
}
async function results(page) {
  await page.click('button[data-action="estimate"]');
  await page.waitForSelector('[data-testid="range"]');
  return {
    range: await page.textContent('[data-testid="range"]'),
    items: await page.$$eval('[data-testid="checklist"] > li > strong', (els) => els.map((e) => e.textContent)),
    text: await page.textContent('main'),
  };
}
const latestEstimate = () => fs.readFileSync(path.join(DATA, 'estimates.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);

test('Sex Therapist — mixed upload + manual entry, follow-ups, duplicate, share without documents', async () => {
  const page = await newPage();
  await page.click('button[data-path="sex_therapist"]');
  await page.click('button[data-method="both"]');
  // Privacy link sits next to the upload option.
  const privacy = page.locator('#up-h + a[href="/privacy"]');
  assert.equal(await privacy.textContent(), 'Privacy and data retention');
  await upload(page, ['syllabus-HSX620.pdf', 'transcript-northwest-university.pdf']);
  await shot(page, '1-st-intake-uploads');

  // Same course entered manually (also on the transcript): should be flagged and counted once.
  await page.click('button[data-action="add-course"]');
  await page.fill('#ed-title', 'HSX 610 Human Sexual Anatomy');
  await page.fill('#ed-prov', 'Northwest University');
  await page.fill('#ed-amt', '3');
  await page.selectOption('[data-alloc] [data-f="area"]', 'G');
  await page.fill('[data-alloc] [data-f="hours"]', '20');
  await page.click('#ed-form button[type=submit]');

  // Remaining core hours by area (manual grid) — overall total met, but area Q left short.
  await addGrid(page, 'Core knowledge', { A: 6, C: 5, E: 5, F: 5, I: 8, M: 5, N: 4, O: 4, P: 4, Q: 1 }, { title: 'CE workshops (my totals)' });
  await addGrid(page, 'Sex therapy training', { A: 12, B: 10, C: 4, D: 6, E: 6, F: 6 }, { title: 'Sex therapy training CE' });
  await addSupervision(page, 'Dr. Jordan Lee', 20, 15);
  await answer(page, 'sarCompleted', 'no');
  await answer(page, 'hasCouplesTraining', 'yes');
  await answer(page, 'tenYearsSexTherapy', 'no');
  await answer(page, 'hasClinicalDegree', 'yes');
  await answer(page, 'hasLicense', 'yes');
  await answer(page, 'aasectMember', 'unsure');
  assert.equal(await page.locator('input[data-answer="clinicalHoursUnderContract"]').count(), 0, 'no clinical-hours question');
  await page.click('button[data-action="to-review"]');

  // Review: follow-up questions for topics without stated hours.
  const fus = await page.$$eval('.followup p strong', (els) => els.map((e) => e.textContent));
  assert.ok(fus.includes('About how many hours of instruction in this course were spent on “Substance use and sexuality”?'), fus.join('\n'));
  await page.fill('[data-fu-input]:near(:text("Substance use and sexuality"))', '3');
  await page.click('.followup:has-text("Substance use and sexuality") button[data-action="fu-save"]');
  await page.click('.followup:has-text("Human Sexual Anatomy and Health") button[data-action="fu-save"]').catch(() => {});
  // Answer anatomy (transcript) with a number and mark the others "not sure".
  await page.fill('.followup:has-text("Human Sexual Anatomy and Health") input', '10');
  await page.click('.followup:has-text("Human Sexual Anatomy and Health") button[data-action="fu-save"]');
  while (await page.locator('.followup button[data-action="fu-unsure"]').count()) await page.locator('.followup button[data-action="fu-unsure"]').first().click();
  assert.match(await page.textContent('main'), /likely duplicate/);
  assert.match(await page.textContent('main'), /Possible duplicate of/);
  assert.match(await page.textContent('main'), /Self-reported/);
  assert.match(await page.textContent('main'), /From document: syllabus-HSX620\.pdf/);
  assert.match(await page.textContent('main'), /Entered manually/);
  await shot(page, '2-st-review');

  const r = await results(page);
  await shot(page, '3-st-results');
  const est = latestEstimate();
  const core = est.calc.requirements.core;
  // Syllabus 31 stated + 3 self-reported L, transcript anatomy 10 (manual duplicate dropped), grid 47.
  assert.equal(core.areas.find((a) => a.key === 'G').counted, 19, 'G: syllabus 9 + transcript 10; manual duplicate not counted');
  assert.equal(core.areas.find((a) => a.key === 'L').counted, 3);
  assert.equal(core.counted, 91, 'overall 90 met');
  assert.equal(core.areas.find((a) => a.key === 'D').shortfall, 3, 'transcript HSX 615 hours marked not sure');
  assert.equal(core.areas.find((a) => a.key === 'Q').shortfall, 2);
  assert.ok(est.calc.duplicates.length === 1);
  assert.deepEqual(r.items, est.public.checklist.map((c) => c.text));
  assert.equal(r.items[0], 'Core knowledge — 5 hours, all in 2 Core Knowledge Areas where the minimum has not yet been met');
  assert.equal(r.items[1], 'Sex therapy training — 16 hours');
  assert.equal(r.items[2], 'Supervision — 15 hours');
  assert.equal(r.items[3], 'SAR — Appears outstanding');
  assert.match(r.text, /Also required for AASECT certification: .*300 hours of clinical treatment/s);
  assert.match(r.text, /AASECT membership/);
  // Private pricing is never shown to the student.
  for (const leak of ['$35', '$185', '35/', 'per hour', 'per CE hour', '$650']) assert.ok(!r.text.includes(leak), `leaked ${leak}`);
  const expected = est.price.amount;
  assert.equal(r.range, `$${Math.max(0, expected - 500).toLocaleString('en-US')}–$${(expected + 500).toLocaleString('en-US')}`);

  // Booking a call needs no sharing: link goes straight to the configured calendar.
  assert.equal(await page.getAttribute('[data-testid="schedule"]', 'href'), LINKS.schedulingUrl);
  assert.equal(await page.getAttribute('[data-testid="ask"]', 'href'), LINKS.contactUrl);
  // Schedule CTA follows the checklist and explanatory copy.
  const order = await page.evaluate(() => {
    const ck = document.querySelector('[data-testid="checklist"]'), copy = [...document.querySelectorAll('p')].find((p) => p.textContent.startsWith('NWIOI considers')), cta = document.querySelector('[data-testid="schedule"]');
    const pos = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    return Boolean(pos(ck, copy) && pos(copy, cta) && copy.nextElementSibling.contains(cta));
  });
  assert.ok(order, 'Schedule button sits directly after the checklist and copy');
  assert.equal(fs.existsSync(path.join(DATA, 'shares')), false, 'nothing shared just by viewing the estimate');

  // Share estimate + intake, but not documents.
  await page.check('#share-estimate');
  await page.fill('#sh-name', 'Sample Student');
  await page.fill('#sh-email', 'student@example.com');
  assert.equal(await page.isChecked('#share-docs'), false);
  await page.click('#share-form button[type=submit]');
  await page.waitForSelector('text=Shared with admissions (no documents shared)');
  const shareDir = fs.readdirSync(path.join(DATA, 'shares'));
  const rec = JSON.parse(fs.readFileSync(path.join(DATA, 'shares', shareDir[0], 'share.json')));
  assert.equal(rec.consent.documents, false);
  assert.equal(rec.files.length, 0);
  assert.equal(fs.readdirSync(path.join(DATA, 'shares', shareDir[0])).length, 1, 'only share.json, no documents stored');
  assert.ok(rec.intake.entries.some((e) => e.source.type === 'document' && e.source.fileName === 'syllabus-HSX620.pdf'));
  await page.close();
});

test('Sexuality Counselor — manual only, with "not sure" answers and a domain cap', async () => {
  const page = await newPage();
  await page.click('button[data-path="sexuality_counselor"]');
  await page.click('button[data-method="manual"]');
  assert.equal(await page.locator('#file-input').count(), 0, 'no upload needed');
  // 30 hours in area A (capped at 20), 3+ everywhere else except D, which is "not sure".
  await addGrid(page, 'Core knowledge', { A: 30, B: 5, C: 5, E: 5, F: 5, G: 5, H: 5, I: 5, J: 5, K: 5, L: 5, M: 5, N: 5, O: 5, P: 5, Q: 5 }, { delivery: 'asynchronous' });
  // A course whose topic hours are unknown.
  await page.click('button[data-action="add-course"]');
  await page.fill('#ed-title', 'Gender and Sexuality Seminar');
  await page.selectOption('[data-alloc] [data-f="area"]', 'D');
  await page.check('[data-alloc] [data-f="unsure"]');
  await page.click('#ed-form button[type=submit]');
  await addGrid(page, 'Sexuality counseling skills training', { A: 20, B: 15, C: 10, D: 5, E: 5, F: 5 }, { delivery: 'synchronous' });
  await addSupervision(page, 'Supervisor A', 5, 20);
  await addSupervision(page, 'Supervisor B', 4, 0, 'unsure');
  await answer(page, 'sarCompleted', 'unsure');
  await answer(page, 'licensedPsychotherapist', 'yes');
  await answer(page, 'hasDegreeAndExperience', 'yes');
  await answer(page, 'aasectMember', 'yes');
  assert.equal(await page.locator('[data-answer="counselingHours"], [data-answer-unsure="counselingHours"]').count(), 0, 'no counseling-hours question');
  await page.click('button[data-action="to-review"]');
  const r = await results(page);
  await shot(page, '4-sc-results');
  const est = latestEstimate();
  const core = est.calc.requirements.core;
  assert.equal(core.areas.find((a) => a.key === 'A').counted, 20, 'cap applied');
  assert.equal(core.areas.find((a) => a.key === 'A').excessOverCap, 10);
  assert.equal(core.counted, 95);
  assert.equal(core.remaining, 15, 'overall met; D short 3; 15 synchronous needed — counted once');
  assert.equal(r.items[0], 'Core knowledge — 15 hours, including 3 hours in a Core Knowledge Area where the minimum has not yet been met');
  assert.match(r.text, /At least 15 hours of these must be synchronous/);
  assert.equal(est.calc.requirements.training.remaining, 0);
  assert.equal(r.items[1], 'Sexuality counseling skills training — appears complete');
  assert.equal(r.items[2], 'Supervision — 10 hours', '5 ind + 15 counted group (cap) = 20; individual 10 short');
  assert.equal(r.items[3], 'SAR — Needs admissions review');
  assert.match(r.text, /not eligible for Sexuality Counselor certification/);
  assert.match(r.text, /Items admissions will review/);
  assert.match(r.text, /Gender and Sexuality Seminar: hours spent on/);
  assert.match(r.text, /Supervisor B: 4 hours — supervisor certification\/contract not confirmed/);
  assert.equal(est.price.lines.find((l) => l.key === 'sar'), undefined, 'SAR under review is not priced');
  await page.close();
});

test('Sexuality Educator — upload only; share documents with separate permission; $0 floor', async () => {
  const page = await newPage();
  await page.click('button[data-path="sexuality_educator"]');
  await page.click('button[data-method="upload"]');
  await upload(page, ['sar-certificate.txt', 'ce-certificate-sensate-focus.txt']);
  await answer(page, 'hasDegree', 'yes');
  await answer(page, 'aasectMember', 'yes');
  await page.click('button[data-action="to-review"]');
  assert.match(await page.textContent('main'), /Offline demo extractor/);
  let r = await results(page);
  assert.equal(r.items.at(-1), 'SAR — Appears complete');
  assert.match(r.items[0], /^Core knowledge — 90 hours/);

  // Now a nearly complete educator: only 1 supervision hour left (tracked, never priced) -> $0 floor.
  await page.click('button[data-action="go"][data-step="review"]');
  await addGrid(page, 'Core knowledge', Object.fromEntries('ABCDEFGHIJKLMNOPQ'.split('').map((a) => [a, 6])));
  await addGrid(page, 'Sexuality education skills training', { A: 12, B: 12, C: 12, D: 12, E: 12 });
  await addSupervision(page, 'Educator Supervisor', 5, 19);
  r = await results(page);
  await shot(page, '5-se-results-floor');
  assert.equal(r.range, '$0–$500', 'supervision is tracked but not priced');
  assert.deepEqual(r.items, ['Core knowledge — appears complete', 'Sexuality education skills training — appears complete', 'Supervision — 1 hour', 'SAR — Appears complete']);

  // Share documents only with the separate checkbox.
  await page.check('#share-estimate');
  await page.fill('#sh-name', 'Educator Student');
  await page.fill('#sh-email', 'edu@example.com');
  await page.check('#share-docs');
  await page.click('#share-form button[type=submit]');
  await page.waitForSelector('text=including 2 documents');
  const dirs = fs.readdirSync(path.join(DATA, 'shares'));
  const recs = dirs.map((d) => JSON.parse(fs.readFileSync(path.join(DATA, 'shares', d, 'share.json'))));
  const rec = recs.find((x) => x.contact.email === 'edu@example.com');
  assert.equal(rec.consent.documents, true);
  assert.deepEqual(rec.files.map((f) => f.name).sort(), ['ce-certificate-sensate-focus.txt', 'sar-certificate.txt']);
  await page.close();
});

test('Admin: pricing changes affect new estimates and are recorded; settings are private', async () => {
  const anon = await fetch(`${BASE}/api/admin/settings`);
  assert.equal(anon.status, 401);
  const cfg = await (await fetch(`${BASE}/api/config`)).json();
  assert.ok(!JSON.stringify(cfg).match(/educationRate|supervisionRate|sarPrice|priceRangeBuffer/));
  const page = await newPage(`${BASE}/admin`);
  await page.fill('#pw', 'nwioi-demo-admin');
  await page.fill('#nm', 'E2E Admin');
  await page.click('#login button');
  await page.waitForSelector('#settings');
  await page.fill('#sp', '900');
  await page.fill('#bf', '250');
  await page.click('#settings button[type=submit]');
  await page.waitForSelector('text=Saved.');
  await shot(page, '6-admin-pricing');
  const body = { path: 'sex_therapist', intake: { entries: [], answers: { sarCompleted: 'no' } } };
  const anonRes = await (await fetch(`${BASE}/api/estimate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  assert.equal(anonRes.range, null, 'itemized retail pricing is internal only');
  const res = await (await page.request.post(`${BASE}/api/estimate`, { data: body })).json();
  const est = latestEstimate();
  assert.equal(est.pricing.sarPrice, 900);
  assert.equal(est.pricing.priceRangeBuffer, 250);
  assert.equal(est.rulesetVersion, '2026.T.1');
  const amount = 150 * 35 + 900; // education + SAR; supervision is never priced
  assert.equal(est.price.amount, amount);
  assert.equal(res.range.low, amount - 250);
  await page.click('button[data-tab="rulesets"]');
  await page.waitForSelector('text=Requirements rulesets');
  await shot(page, '7-admin-rulesets');
  await page.click('button[data-tab="shares"]');
  await page.waitForSelector('text=Sample Student');
  assert.match(await page.textContent('main'), /No \(student did not give permission\)/);
  await page.close();
});



// ---------------------------------------------------------------- AASECT Certification Investment Planner (default page)
// Fictional inputs only.
const txt = (page, sel) => page.textContent(sel);
const sq = (t) => (t || '').replace(/\s+/g, ' ').trim();
async function pick(page, k) { await page.check(`input[name="path"][value="${k}"]`); await page.waitForSelector('[data-testid="sum-total"]'); }
async function setNum(page, id, v) { await page.fill(`#${id}-num`, String(v)); }
const val = (page, id) => txt(page, `[data-testid="${id}"]`);

test('planner: name, message, no account or email, three pathways', async () => {
  const page = await newPage(BASE2);
  assert.equal(await txt(page, 'h1'), 'AASECT Certification Investment Planner');
  assert.match(await txt(page, '.subtitle'), /Your Education\. Your Pathway\. Your Savings\./);
  assert.match(await txt(page, '.lede'), /You’ve already invested in your education/);
  assert.deepEqual(await page.$$eval('input[name="path"]', (els) => els.map((e) => e.value)), ['sexuality_educator', 'sexuality_counselor', 'sex_therapist']);
  assert.equal(await page.locator('input[type="email"], input[name*="mail" i]').count(), 0, 'no email field');
  await pick(page, 'sex_therapist');
  const body = await page.textContent('body');
  for (const gone of ['À La Carte', 'Tier', 'payment plan', 'Equity Scholarship', 'coordination', 'program fee', '$150', '4,500']) assert.ok(!body.includes(gone), `page shows ${gone}`);
  await page.close();
});

test('planner: zero prior education → the Core may fit; numbers update instantly without a submit button', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sexuality_counselor');
  assert.equal(await page.locator('button[type="submit"], input[type="submit"]').count(), 0);
  assert.equal(await val(page, 'rec'), 'Our 99-CEU Core may be a good fit for your remaining educational needs.');
  assert.equal(await val(page, 'sum-edu'), '$4,327.20');
  assert.equal(await val(page, 'sum-sar'), '$650');
  assert.equal(await val(page, 'sum-total'), '$4,977.20');
  assert.match(sq(await val(page, 'edu-unpriced')), /doesn’t include 51 hours of individual coursework still needed after the Core\. Book a Free Admissions Call/);
  assert.match(sq(await val(page, 'sum-sup')), /Not included/);
  assert.match(await val(page, 'sup-excluded'), /isn’t included in this total\. AASECT still requires it/);
  await setNum(page, 'core', 90); await setNum(page, 'coreLive', 15);
  assert.equal(await val(page, 'rem-core'), '0 hours', 'updates on input');
  assert.match(await val(page, 'rec'), /You may not need a full certification education program/);
  assert.equal(await val(page, 'edu-savings'), '90 hours');
  assert.match(sq(await val(page, 'sum-edu')), /Not priced/);
  await page.close();
});

test('planner: sliders, live hours capped by category, remaining live hours and progress bar', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sex_therapist');
  await page.locator('#core').fill('60');
  await page.locator('#skills').fill('20');
  await setNum(page, 'coreLive', 70);
  assert.equal(await page.inputValue('#coreLive-num'), '60', 'live can’t exceed the category');
  await setNum(page, 'skillsLive', 5);
  assert.deepEqual([await val(page, 'rem-core'), await val(page, 'rem-skills'), sq(await val(page, 'rem-live'))], ['30 hours', '40 hours', '25 hours']);
  assert.match(sq(await page.innerText('.edu-progress')), /80 hours potentially complete 70 hours remaining of 150/);
  const w = await page.$eval('.edu-progress .pbar-seg.done', (el) => el.style.width);
  assert.equal(Math.round(parseFloat(w)), 53);
  await page.close();
});

test('planner: academic, AASECT and non-AASECT education together; units; switching back to sliders', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sexuality_counselor');
  await page.click('#detail summary');
  await page.check('input[name="unit"][value="credits"]');
  await page.fill('[data-detail="academicCore"]', '2');
  await page.fill('[data-detail="aasectCore"]', '20');
  await page.fill('[data-detail="otherCore"]', '20');
  assert.equal(await page.inputValue('#core-num'), '60', '30 + 20 + 10');
  assert.equal(await page.isDisabled('#core'), true, 'slider follows the detailed entry');
  assert.equal(await val(page, 'rem-core'), '30 hours');
  await page.click('[data-mode="simple"]');
  assert.equal(await page.isDisabled('#core'), false);
  await page.close();
});

test('planner: supervision optional; group limits; primary supervisor; individual cheaper; rates editable', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sex_therapist');
  assert.equal(await page.isVisible('#supInd'), false, 'optional and collapsed');
  await page.check('[data-include-sup]');
  assert.match(await txt(page, '#sup-body'), /You are not required to purchase supervision through NWIOI for the Counselor or Therapist pathways/);
  assert.match(await txt(page, '#sup-body'), /planning assumptions, not NWIOI prices/);
  assert.deepEqual([await val(page, 'sup-ind'), await val(page, 'sup-grp'), await val(page, 'sup-prim'), await val(page, 'sup-total')], ['25', '25', '20', '$6,250']);
  await setNum(page, 'supGrp', 50);
  assert.deepEqual([await val(page, 'sup-ind'), await val(page, 'sup-grp')], ['25', '0'], 'group never replaces individual');
  await setNum(page, 'supGrp', 0); await setNum(page, 'supInd', 25);
  assert.equal(await val(page, 'sup-prim'), '20', 'primary hours still needed');
  await setNum(page, 'supPrim', 20);
  assert.equal(await val(page, 'sup-prim'), '0');
  await page.fill('[data-rate="individualRate"]', '60');
  assert.deepEqual([await val(page, 'sup-ind'), await val(page, 'sup-grp'), await val(page, 'sup-savings')], ['25', '0', '$0'], 'individual cheaper → all individual');
  assert.match(await val(page, 'sup-explain'), /Individual hours cost the same or less than group/);
  assert.match(await txt(page, '#sup-body'), /most economical arrangement isn’t necessarily the best professional or educational fit/);
  await page.check('[data-sup-flag="exception"]');
  assert.match(await txt(page, '#sup-body'), /10\+ years/);
  await page.close();
});

test('planner: group rate per session with an editable session length; Educator arrangement', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sexuality_educator');
  await page.check('[data-include-sup]');
  assert.equal(await val(page, 'sup-total'), '$2,375');
  await page.check('input[name="groupMode"][value="session"]');
  await page.fill('[data-rate="groupRate"]', '150');
  await page.fill('[data-rate="sessionHours"]', '2');
  assert.match(sq(await val(page, 'sup-grp')), /20 \(10 sessions\)/);
  assert.equal(await val(page, 'sup-total'), '$2,375');
  await page.check('[data-arrangement]');
  assert.equal(await val(page, 'sup-total'), '$2,250');
  await setNum(page, 'supGrp', 4);
  assert.equal(await page.isDisabled('[data-arrangement]'), true, 'full arrangement only before supervision starts');
  assert.ok(!(await page.textContent('#sup-body')).includes('not required to purchase supervision through NWIOI'), 'Educator keeps its own arrangement wording');
  await page.close();
});

test('planner: SAR completed and not completed; summary savings by category', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sexuality_counselor');
  await setNum(page, 'core', 60); await setNum(page, 'coreLive', 10); await setNum(page, 'skills', 20); await setNum(page, 'skillsLive', 5);
  await page.check('[data-include-sup]');
  await setNum(page, 'supInd', 5); await setNum(page, 'supGrp', 5);
  await page.fill('[data-sar-budget]', '500');
  assert.equal(await val(page, 'sum-sar'), '$500');
  await page.check('[data-sar-done]');
  assert.equal(await val(page, 'sum-sar'), '$0');
  assert.equal(await page.isVisible('[data-sar-budget]'), false);
  assert.deepEqual([sq(await val(page, 'sum-edu')), await val(page, 'sum-sup'), await val(page, 'sum-total')], ['Not priced', '$2,500', '$2,500']);
  assert.deepEqual([await val(page, 'sum-save-edu'), await val(page, 'sum-save-sup')], ['80 hours', '$1,000']);
  assert.equal(await page.locator('[data-testid="sum-save-total"]').count(), 0, 'no mixed hours/dollars total');
  assert.ok(!(await page.textContent('main')).includes('replacement value'), 'no dollar replacement value');
  await page.close();
});

test('planner: switching pathways keeps Core Knowledge, resets pathway-specific answers', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sexuality_counselor');
  await setNum(page, 'core', 40); await setNum(page, 'skills', 30);
  await page.check('[data-include-sup]'); await setNum(page, 'supInd', 10);
  await pick(page, 'sex_therapist');
  assert.equal(await page.inputValue('#core-num'), '40');
  assert.equal(await page.inputValue('#skills-num'), '0', 'skills training differs by pathway');
  assert.equal(await page.inputValue('#supInd-num'), '0');
  assert.match(await txt(page, '#sup-body'), /50 hours/);
  await page.close();
});

test('planner: CTAs use the verified admissions links; results without personal information; start over clears saved answers', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sexuality_educator');
  assert.equal(await page.getAttribute('[data-testid="cta-book"]', 'href'), 'https://calendar.app.google/Ev9VQzLrNqJphaKt5');
  assert.equal(await txt(page, '[data-testid="cta-book"]'), 'Book a Free Admissions Call');
  assert.equal(await txt(page, '[data-testid="cta-offerings"]'), 'Explore NWIOI’s Educational Offerings');
  assert.equal(await page.getAttribute('[data-testid="cta-review"]', 'href'), 'https://student.nwioi.com/inquire');
  for (const line of ['Don’t pay twice for education you’ve already completed.', 'Don’t commit to a full program before understanding what you actually need.', 'Your education. Your supervisor. Your certification journey.']) assert.ok((await page.textContent('main')).includes(line), line);
  await setNum(page, 'core', 20);
  await page.reload(); await page.waitForSelector('[data-testid="sum-total"]');
  assert.equal(await page.inputValue('#core-num'), '20', 'kept in this browser tab');
  await page.click('[data-testid="start-over"]');
  assert.equal(await page.locator('input[name="path"]:checked').count(), 0);
  await page.reload(); await page.waitForSelector('input[name="path"]');
  assert.equal(await page.locator('input[name="path"]:checked').count(), 0, 'nothing restored after start over');
  await page.close();
});

test('planner: desktop and phones — no horizontal scroll; sticky summary on phones never covers a focused field', async () => {
  for (const opts of [{ viewport: { width: 1440, height: 900 } }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }]) {
    const page = await browser.newPage(opts);
    page.on('pageerror', (e) => { throw e; });
    await page.goto(BASE2);
    for (const k of ['sexuality_educator', 'sexuality_counselor', 'sex_therapist']) {
      await pick(page, k);
      await page.check('[data-include-sup]');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, `${opts.viewport.width}px ${k}`);
    }
    const phone = opts.viewport.width < 900;
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 400); });
    await page.waitForTimeout(300);
    assert.equal(await page.isVisible('[data-testid="bar-total"]'), phone, 'sticky summary only on phones');
    for (const id of ['#core-num', '#supInd-num', '[data-rate="individualRate"]', '[data-sar-budget]']) {
      await page.focus(id); await page.waitForTimeout(300);
      const covered = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return Boolean(t && t.closest('#summary-bar')); }, id);
      assert.equal(covered, false, `${opts.viewport.width}px: ${id} covered`);
    }
    await page.close();
  }
});

test('planner: supervision sliders can’t go beyond what AASECT counts', async () => {
  const page = await newPage(BASE2);
  const limits = { sexuality_educator: [25, 20], sexuality_counselor: [30, 15], sex_therapist: [50, 25] };
  for (const [k, [total, groupMax]] of Object.entries(limits)) {
    await pick(page, k);
    if (!(await page.isChecked('[data-include-sup]'))) await page.check('[data-include-sup]');
    assert.deepEqual([await page.getAttribute('#supInd', 'max'), await page.getAttribute('#supGrp', 'max')], [String(total), String(groupMax)], k);
    await setNum(page, 'supGrp', 99);
    assert.equal(await page.inputValue('#supGrp-num'), String(groupMax), `${k}: group capped at ${groupMax}`);
  }
  // Educator wording: the 5 individual hours are with the primary supervisor.
  await pick(page, 'sexuality_educator');
  await page.check('[data-include-sup]');
  assert.match(await txt(page, '[data-testid="sup-rule"]'), /at least 5 individual hours with your primary supervisor, and no more than 20 group hours count/);
  await setNum(page, 'supInd', 4);
  assert.equal(await page.getAttribute('#supPrim', 'max'), '4', 'primary hours follow individual hours');
  assert.equal(await txt(page, '[data-suffix="primary"]'), 'of 4');
  await setNum(page, 'supPrim', 9);
  assert.equal(await page.inputValue('#supPrim-num'), '4');
  // Therapist 10-year exception lowers the limits.
  await pick(page, 'sex_therapist');
  await page.check('[data-include-sup]');
  await setNum(page, 'supGrp', 25);
  await page.check('[data-sup-flag="exception"]');
  assert.deepEqual([await page.getAttribute('#supInd', 'max'), await page.getAttribute('#supGrp', 'max'), await page.inputValue('#supGrp-num')], ['25', '12.5', '12.5']);
  assert.match(await txt(page, '[data-testid="sup-rule"]'), /25 hours.*no more than 12\.5 group hours count/);
  await page.close();
});

test('planner: confirmed Core tuition and hours still needed; no à la carte prices; admissions call for individual courses; no gaps', async () => {
  const page = await newPage(BASE2);
  for (const k of ['sexuality_educator', 'sexuality_counselor', 'sex_therapist']) {
    await pick(page, k);
    assert.equal(await val(page, 'core-tuition'), '$4,327.20', k);
    assert.match(await txt(page, '[data-testid="routes"]'), /including applicable education sales tax/);
    assert.deepEqual([await val(page, 'hours-needed'), await val(page, 'hours-after-core')], ['150 hours', '51 hours']);
    assert.equal(await txt(page, '[data-testid="edu-book"]'), 'Book a Free Admissions Call');
    assert.equal(await page.getAttribute('[data-testid="edu-book"]', 'href'), 'https://calendar.app.google/Ev9VQzLrNqJphaKt5');
    assert.match(await txt(page, '[data-testid="routes"]'), /which individual courses you can take and what they’ll cost/);
    assert.match(await val(page, 'rec-detail'), /structured “easy button”/);
    const main = await page.textContent('main');
    for (const gone of ['$6,255', '$5,670', '$585', 'Difference', 'Provisional', 'provisional', 'cost-alacarte']) assert.ok(!main.includes(gone), `${k}: page shows ${gone}`);
  }
  await setNum(page, 'core', 90); await setNum(page, 'coreLive', 15);
  assert.equal(await val(page, 'hours-needed'), '60 hours');
  assert.match(await val(page, 'rec'), /individualized educational pathway/);
  assert.ok(!(await page.textContent('main')).includes('$2,268'), 'individual hours not priced');
  await setNum(page, 'skills', 60); await setNum(page, 'skillsLive', 30);
  assert.equal(await val(page, 'rec'), 'No education gaps are estimated from what you entered.');
  assert.equal(await page.locator('[data-testid="routes"]').count(), 0, 'nothing to buy');
  assert.equal(await val(page, 'sum-edu'), '$0');
  assert.match(await val(page, 'aasect-decides'), /NWIOI provides continuing education\. AASECT decides which hours count and awards certification\./);
  await page.close();
});

test('planner: missing live hours, review flags and verified skills training', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sex_therapist');
  await setNum(page, 'core', 90); await setNum(page, 'skills', 60);
  assert.deepEqual([await val(page, 'rem-core'), await val(page, 'rem-skills')], ['15 hours', '30 hours'], 'live minimums still needed');
  assert.match(await val(page, 'rec'), /individualized educational pathway/);
  for (const k of ['skills-outside', 'topics', 'duplicates', 'couples']) assert.equal(await page.locator(`[data-review="${k}"]`).count(), 1, k);
  assert.match(await txt(page, '[data-review="skills-outside"]'), /sex therapy program or AASECT-approved sex therapy training/);
  await page.check('[data-skills-verified]');
  assert.equal(await page.locator('[data-review="skills-outside"]').count(), 0);
  await page.close();
});

test('planner: mixed credits — non-AASECT counts half for Core Knowledge and is held for review in skills', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sexuality_educator');
  await page.click('#detail summary');
  await page.fill('[data-detail="academicCore"]', '30');
  await page.fill('[data-detail="aasectCore"]', '10');
  await page.fill('[data-detail="otherCore"]', '20');
  await page.fill('[data-detail="aasectSkills"]', '12');
  await page.fill('[data-detail="otherSkills"]', '8');
  assert.deepEqual([await page.inputValue('#core-num'), await page.inputValue('#skills-num')], ['50', '12']);
  assert.match(await txt(page, '[data-review="skills-nonaasect"]'), /8 non-AASECT skills training hours are held for review and not counted/);
  await page.close();
});

test('planner: supervision compares whole group sessions — one hour left, $150 individual beats a $200 session; partial session', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sexuality_counselor');
  await page.check('[data-include-sup]');
  await page.fill('[data-rate="individualRate"]', '150');
  await page.check('input[name="groupMode"][value="session"]');
  await page.fill('[data-rate="groupRate"]', '200');
  await page.fill('[data-rate="sessionHours"]', '2');
  await setNum(page, 'supInd', 15); await setNum(page, 'supGrp', 14);
  assert.deepEqual([await val(page, 'sup-ind'), await val(page, 'sup-grp'), await val(page, 'sup-total')], ['1', '0', '$150']);
  await setNum(page, 'supGrp', 12);
  assert.deepEqual([await val(page, 'sup-ind'), sq(await val(page, 'sup-grp')), await val(page, 'sup-total')], ['1', '2 (1 session)', '$350']);
  await page.fill('[data-rate="groupRate"]', '120');
  assert.deepEqual([await val(page, 'sup-ind'), sq(await val(page, 'sup-grp')), await val(page, 'sup-total')], ['0', '3 (2 sessions)', '$240']);
  assert.match(await val(page, 'sup-explain'), /whole sessions \(2 × \$120\) including 1 hour you’d pay for but not need/);
  await page.close();
});

test('planner: Therapist exception flags the primary-supervisor allocation; SAR stays separate', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sex_therapist');
  await page.check('[data-include-sup]');
  await page.check('[data-sup-flag="exception"]');
  assert.match(sq(await val(page, 'exception-primary')), /For review: AASECT doesn’t say whether primary-supervisor hours are required under the experience exception.*aren’t included in this estimate/);
  assert.equal(await page.locator('#supPrim').count(), 0, 'no primary slider under the exception');
  assert.equal(await page.locator('[data-testid="sup-prim"]').count(), 0);
  assert.deepEqual([await val(page, 'sup-ind'), await val(page, 'sup-grp'), await val(page, 'sup-total')], ['12.5', '12.5', '$3,125']);
  const before = await val(page, 'sup-total');
  await page.check('[data-sar-done]');
  assert.equal(await val(page, 'sup-total'), before, 'SAR doesn’t change supervision');
  assert.equal(await val(page, 'sum-sar'), '$0');
  await page.close();
});

test('planner: stylesheet is well formed and the tuition/hours panel is styled', async () => {
  const css = fs.readFileSync(path.join(ROOT, 'public/planner.css'), 'utf8');
  assert.equal((css.match(/{/g) || []).length, (css.match(/}/g) || []).length, 'balanced braces in planner.css');
  const page = await newPage(BASE2, { viewport: { width: 390, height: 844 }, isMobile: true });
  await pick(page, 'sexuality_counselor');
  const st = await page.$eval('.need-row', (el) => getComputedStyle(el).display);
  assert.equal(st, 'flex');
  const lbl = await page.$eval('.need-row .small', (el) => getComputedStyle(el).display);
  assert.equal(lbl, 'block');
  await page.close();
});

test('planner: supervision savings say “using estimated rates” until every rate used is entered', async () => {
  const page = await newPage(BASE2);
  await pick(page, 'sexuality_counselor');
  await page.check('[data-include-sup]');
  const basis = async () => [await val(page, 'sup-rate-basis'), sq(await val(page, 'sum-rate-basis'))];
  assert.deepEqual(await basis(), ['using estimated rates', 'using estimated rates'], 'defaults');
  await page.fill('[data-rate="individualRate"]', '160');
  assert.deepEqual(await basis(), ['using estimated rates', 'using estimated rates'], 'group rate still a default');
  await page.fill('[data-rate="groupRate"]', '70');
  assert.deepEqual(await basis(), ['at your rates', 'at your rates']);
  await page.check('input[name="groupMode"][value="session"]');
  assert.equal(await val(page, 'sup-rate-basis'), 'using estimated rates', 'session length now used and still a default');
  await page.fill('[data-rate="sessionHours"]', '2');
  assert.equal(await val(page, 'sup-rate-basis'), 'at your rates');
  await page.fill('[data-rate="individualRate"]', '');
  assert.deepEqual(await basis(), ['using estimated rates', 'using estimated rates'], 'cleared a required rate');
  await page.fill('[data-rate="individualRate"]', '160');
  await page.check('input[name="groupMode"][value="hour"]');
  await setNum(page, 'supGrp', 15);
  await page.fill('[data-rate="groupRate"]', '');
  assert.equal(await val(page, 'sup-rate-basis'), 'at your rates', 'group rate not used once the group cap is reached');
  await page.close();
});
