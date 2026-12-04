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



// ---------------------------------------------------------------- estimator v2 (default page)
const text = (page, sel) => page.textContent(sel);
const squash = (t) => (t || '').replace(/\s+/g, ' ').trim();
async function choose(page, cred) { await page.check(`input[name="path"][value="${cred}"]`); if (cred !== 'deciding') await page.waitForSelector('[data-testid="r-investment"]'); }
async function settled(page) { await page.waitForLoadState('networkidle'); await page.waitForTimeout(250); await page.waitForLoadState('networkidle'); }
async function prior(page, { academic, unit, aasect, other, uncertain } = {}) {
  if (unit) await page.check(`input[name="academicUnit"][value="${unit}"]`);
  if (academic !== undefined) await page.fill('#prior-academic', String(academic));
  if (aasect !== undefined) await page.fill('#prior-aasect', String(aasect));
  if (other !== undefined) await page.fill('#prior-other', String(other));
  if (uncertain !== undefined) await page.fill('#prior-uncertain', String(uncertain));
}
async function openDetailed(page) { if (!(await page.evaluate(() => document.getElementById('by-category')?.open))) await page.click('#by-category summary'); }
async function hours(page, k, v) { if (v === 0) await page.click(`[data-zero="${k}"]`); else await page.fill(`#${k}-num`, String(v)); }
async function categories(page, core, skills, liveCore, liveSkills) {
  await openDetailed(page);
  await hours(page, 'core', core); await hours(page, 'skills', skills);
  if (liveCore !== undefined) await page.fill('#live-core', String(liveCore));
  if (liveSkills !== undefined) await page.fill('#live-skills', String(liveSkills));
}
async function supervision(page, ind, grp, plan) {
  if (ind !== undefined) await page.fill('#sup-ind', String(ind));
  if (grp !== undefined) await page.fill('#sup-grp', String(grp));
  if (plan) await page.check(`input[name="supPlan"][value="${plan}"]`);
}
const PHILOSOPHY = 'Our 99-hour Core Education Programs are designed to complement the education you’ve already completed.';

test('v2: philosophy up front, credential, requirements guide, Quick Estimate, optional supervision and Detailed Review', async () => {
  const page = await newPage(BASE2);
  assert.equal(await text(page, 'h1'), 'Your education should count.');
  assert.equal(await text(page, '[data-testid="tagline"]'), 'Save time. Save money. Build on what you already know.');
  assert.match(await text(page, '[data-testid="philosophy"]'), new RegExp(PHILOSOPHY));
  assert.match(await text(page, '[data-testid="philosophy"]'), /choose NWIOI’s supervision or an independent eligible supervisor/);
  assert.equal(await text(page, '[data-testid="start-over"]'), '↺ Start over');
  await choose(page, 'sex_therapist');
  assert.ok(await page.isVisible('[data-testid="guide"]'));
  assert.match(squash(await text(page, '[data-testid="quick-estimate"]')), /Quick Estimate: your previous education.*You don’t have to choose just one/);
  for (const id of ['#prior-academic', '#prior-aasect', '#prior-other', '#prior-uncertain', '#sup-ind', '#sup-grp']) assert.ok(await page.isVisible(id), id);
  assert.equal(await page.isVisible('#core-range'), false, 'Detailed Review collapsed');
  assert.match(squash(await text(page, '#by-category summary')), /Detailed Review \(optional\)/);
  assert.match(await text(page, '[data-testid="philosophy-results"]'), /You’re never locked in/);
  for (const n of ['r-progress', 'r-pathway', 'r-coursework', 'r-sar', 'r-supervision', 'r-offering', 'r-investment']) assert.equal(await page.locator(`[data-testid="${n}"]`).count(), 1, n);
  const main = await page.textContent('main');
  assert.doesNotMatch(main, /clinical hours|client-contact|caseload|email/i);
  await page.close();
});

test('v2: no previous education — all three pathways; switching pathways updates tuition and supervision', async () => {
  const page = await newPage(BASE2);
  const want = {
    sex_therapist: { tuition: '$3,465', core: '$5,900', ala: '$5,900', rec: 'Core Education Program', offering: false },
    sexuality_counselor: { tuition: '$3,465', core: '$5,900', ala: '$5,900', rec: 'Core Education Program', offering: false },
    sexuality_educator: { tuition: '$3,915', core: '$6,350', ala: '$5,900', rec: 'Core Education Program', offering: true },
  };
  for (const [cred, w] of Object.entries(want)) {
    await choose(page, cred);
    await prior(page, { academic: 0, aasect: 0, other: 0, uncertain: 0 });
    await categories(page, 0, 0);
    await page.check('input[name="sar"][value="no"]');
    await settled(page);
    assert.equal(await text(page, '[data-testid="inv-core-tuition"]'), w.tuition, cred);
    assert.equal(await text(page, '[data-testid="inv-core-total"]'), w.core, cred);
    assert.equal(await text(page, '[data-testid="inv-ala-total"]'), w.ala, cred);
    assert.match(squash(await text(page, '[data-testid="rec-path"]')), new RegExp(`Recommended ${w.rec}`), cred);
    assert.equal(await page.locator('[data-testid="offering-full"]').count(), w.offering ? 1 : 0, cred);
    if (!w.offering) assert.match(squash(await text(page, '[data-testid="supervision-note"]')), /Supervision is available separately/);
    assert.match(squash(await text(page, '[data-testid="investment-excludes"]')), /Education only\. Supervision, AASECT application and certification fees/);
  }
  assert.match(squash(await text(page, '[data-testid="reasons"]')), /includes 30 live hours \(6 monthly 5-hour workshops\), which individual NWIOI CE courses don’t currently offer/);
  assert.match(squash(await text(page, '[data-testid="r-pathway"]')), /99 education hours over 9 months/);
  await page.close();
});

test('v2: mixed AASECT and non-AASECT credits entered together; uncertain education held for review', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_counselor');
  await prior(page, { unit: 'credits', academic: 3, aasect: 10, other: 20, uncertain: 6 });
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="credits-out"]')), /= about 45 clock hours/);
  assert.match(squash(await text(page, '[data-testid="result-body"]')), /About 65 hours of your previous education may count/);
  assert.match(squash(await text(page, '[data-testid="college-line"]')), /about 45 hours \(3 semester credits\)/);
  assert.match(squash(await text(page, '[data-testid="ce-aasect-line"]')), /about 10 hours/);
  assert.match(squash(await text(page, '[data-testid="ce-other-line"]')), /20 credits, counted at half value \(about 10 hours\)/);
  assert.match(squash(await text(page, '[data-testid="pending"]')), /6 hours of other education pending review \(not counted yet\)/);
  assert.match(squash(await text(page, '[data-testid="eligibility-note"]')), /Estimated eligibility only, not confirmed acceptance/);
  assert.equal(await text(page, '[data-testid="save-hours"]'), '65 hours');
  await page.close();
});

test('v2: significant graduate education → Individual CE Courses; all requirements complete → no education recommended', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sex_therapist');
  await categories(page, 70, 45, undefined, 20);
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="rec-path"]')), /Recommended Individual CE Courses/);
  assert.equal(await text(page, '[data-testid="inv-ala-total"]'), '$1,225');
  assert.match(squash(await text(page, '[data-testid="req-table"]')), /Core Knowledge\s*90\s*70\s*20 hours/);
  assert.match(squash(await text(page, '[data-testid="reasons"]')), /You’ll still need 10 live skills training hours/);
  await categories(page, 90, 60, 15, 30);
  await page.check('input[name="sar"][value="yes"]');
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="rec-path"]')), /Recommended No additional education needed/);
  assert.match(squash(await text(page, '[data-testid="coursework-none"]')), /None needed based on your answers/);
  assert.match(squash(await text(page, '[data-testid="reasons"]')), /we don’t recommend buying more education/);
  assert.match(squash(await text(page, '[data-testid="sar-status"]')), /You’ve completed a SAR, so nothing is added/);
  await page.close();
});

test('v2: supervision — partial individual and group, independent path, optional full offering, never auto-added', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_educator');
  await categories(page, 0, 0);
  await page.check('input[name="sar"][value="no"]');
  await supervision(page, 2, 7, 'nwioi');
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="sup-requirement"]')), /AASECT requires 25 supervision hours.*at least 5 individual, up to 20 group, over at least 9 months\. This is a certification requirement/);
  assert.match(squash(await text(page, '[data-testid="sup-remaining"]')), /Completed: 2 individual hours and 7 group hours\..*Still needed: 16 hours: at least 3 individual hours, and up to 13 hours that may be group supervision/);
  assert.match(squash(await text(page, '[data-testid="offering-full"]')), /\$2,250.*5 individual hours · 20 group hours in 10 2-hour sessions.*aren’t interchangeable/);
  assert.match(squash(await text(page, '[data-testid="offering-partial"]')), /3 individual hours and 13 group hours in 7 2-hour sessions \(includes 1 extra hour, since group sessions are 2 hours\): \$1,500/);
  assert.equal(await page.locator('[data-testid="combined"]').count(), 0, 'not added automatically');
  assert.equal(await text(page, '[data-testid="inv-core-total"]'), '$6,350', 'education only');
  await page.check('[data-include-sup]');
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="combined"]')), /Combined estimate with optional supervision: \$7,850.*plus \$1,500 for NWIOI supervision\. Supervision is priced separately and isn’t discounted/);
  assert.equal(await text(page, '[data-testid="inv-core-total"]'), '$6,350', 'educational investment unchanged');
  // Full offering when nothing is completed.
  await supervision(page, 0, 0);
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="combined"]')), /\$8,600/);
  // Independent supervisor.
  await page.check('input[name="supPlan"][value="independent"]');
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="offering-independent"]')), /independent supervisor/);
  assert.equal(await page.isDisabled('[data-include-sup]'), true);
  assert.equal(await page.locator('[data-testid="combined"]').count(), 0);
  // No internal unit rate or instruction cost anywhere.
  const body = await page.textContent('body');
  for (const leak of ['$150', '4,500', '$4500', 'per instructor']) assert.ok(!body.includes(leak), `page shows ${leak}`);
  await page.close();
});

test('v2: Start Over resets inputs, documents, recommendations, purchases and saved state', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_educator');
  await prior(page, { aasect: 12, other: 8 });
  await page.check('input[name="sar"][value="yes"]');
  await supervision(page, 1, 4, 'nwioi');
  await openDetailed(page);
  await page.setInputFiles('#doc-file', sample('ce-certificate-sensate-focus.txt'));
  await page.waitForSelector('[data-add-doc]');
  await settled(page);
  await page.check('[data-include-sup]');
  await settled(page);
  assert.ok(await page.evaluate(() => sessionStorage.getItem('nwioi-finder-v7')), 'state saved before reset');
  await page.click('[data-testid="start-over"]');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('nwioi-finder-v7')), null, 'saved state cleared');
  assert.equal(await page.locator('input[name="path"]:checked').count(), 0, 'credential cleared');
  assert.equal(await page.locator('[data-testid="quick-result"], [data-testid="doc-list"], #by-category').count(), 0, 'results, documents and review gone');
  await choose(page, 'sexuality_educator');
  for (const id of ['#prior-aasect', '#prior-other', '#sup-ind', '#sup-grp']) assert.equal(await page.inputValue(id), '', `${id} empty`);
  assert.equal(await page.locator('input[name="sar"]:checked, input[name="supPlan"]:checked').count(), 0);
  assert.equal(await page.isChecked('[data-include-sup]'), false);
  await openDetailed(page);
  assert.equal(await page.locator('[data-add-doc], [data-testid="doc-list"] li').count(), 0, 'uploaded document references cleared');
  await page.close();
});

test('v2: Detailed Review — document upload suggestions added without double counting', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sex_therapist');
  await openDetailed(page);
  await page.setInputFiles('#doc-file', sample('ce-certificate-sensate-focus.txt'));
  await page.waitForSelector('[data-add-doc]');
  assert.match(squash(await text(page, '[data-testid="doc-list"]')), /Sensate Focus in Clinical Practice · 6 ce hours · AASECT CE · live/);
  await page.click('[data-add-doc]');
  await settled(page);
  assert.equal(await page.inputValue('#prior-aasect'), '6');
  assert.match(squash(await text(page, '[data-testid="doc-list"]')), /Added/);
  assert.equal(await page.locator('[data-add-doc]').count(), 0, 'can’t add the same item twice');
  await page.setInputFiles('#doc-file', sample('supervision-log.txt'));
  await page.waitForSelector('[data-add-doc]');
  await page.click('[data-add-doc]');
  await settled(page);
  assert.deepEqual([await page.inputValue('#sup-ind'), await page.inputValue('#sup-grp')], ['12', '8']);
  await page.close();
});

test('v2: payment plans (program tuition only), Equity Scholarship, admissions calls to action', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_educator');
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="payments"]')), /Payment plans \(program tuition only\)/);
  assert.equal(await text(page, '[data-testid="pay-full-total"]'), '$3,719.25');
  assert.equal(await text(page, '[data-testid="pay-m12-total"]'), '$3,836.70');
  await page.click('#equity summary');
  assert.equal(await text(page, '[data-testid="equity-total"]'), '$3,719.25');
  assert.deepEqual(await page.$$eval('[data-testid="result-ctas"] a', (els) => els.map((e) => e.textContent.trim())), ['Review my prior training', 'Book a free admissions call', 'Ask about the Equity Scholarship']);
  assert.equal(await page.getAttribute('[data-testid="book-call"]', 'href'), 'https://calendar.app.google/Ev9VQzLrNqJphaKt5');
  await page.close();
});

test('v2: Customize Individual CE Courses (courses and SAR only)', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sex_therapist');
  await categories(page, 15, 10);
  await page.check('input[name="sar"][value="no"]');
  await settled(page);
  await page.click('[data-testid="ala-action"]');
  await page.waitForSelector('#ala-flow');
  await settled(page);
  assert.equal(await text(page, '[data-testid="price-alaCarte"]'), '$4,375');
  await page.check('input[data-ala="sar"]');
  await settled(page);
  assert.equal(await text(page, '[data-testid="price-alaCarte"]'), '$5,025');
  assert.equal(await page.locator('#ala-flow #ala-ind, #ala-flow #ala-grp').count(), 0);
  await page.close();
});

test('v2 (public): approved prices show, preview-only price override ignored, no preview notice', async () => {
  const page = await newPage(`${BASE}/?educatorTuition=4200`);
  await choose(page, 'sexuality_educator');
  await settled(page);
  assert.equal(await text(page, '[data-testid="inv-core-tuition"]'), '$3,915');
  assert.doesNotMatch(await page.textContent('main'), /Preview mode|Placeholder/);
  await page.close();
  const prev = await newPage(`${BASE2}/?educatorTuition=4200`);
  await choose(prev, 'sexuality_educator');
  await settled(prev);
  assert.equal(await text(prev, '[data-testid="inv-core-tuition"]'), '$4,200', 'preview can compare prices');
  await prev.close();
});

test('v2: branding, back to nwioi.com, and mobile layout', async () => {
  for (const opts of [{ viewport: { width: 1366, height: 900 } }, { ...devices['iPad (gen 7)'] }, { ...devices['iPhone 13'] }]) {
    const page = await browser.newPage(opts);
    page.on('pageerror', (e) => { throw e; });
    await page.goto(BASE2);
    assert.equal(await page.getAttribute('[data-testid="back-home"]', 'href'), 'https://www.nwioi.com');
    assert.match(await page.evaluate(() => getComputedStyle(document.querySelector('h1')).fontFamily), /Baskervville/);
    await choose(page, 'sexuality_educator');
    await prior(page, { aasect: 10, other: 20 });
    await supervision(page, 2, 7, 'nwioi');
    await settled(page);
    await page.check('[data-include-sup]');
    await settled(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'no horizontal scroll');
    const box = await page.locator('[data-testid="start-over"]').boundingBox();
    assert.ok(box.height >= 40, 'Start Over is easy to tap');
    await page.close();
  }
});
