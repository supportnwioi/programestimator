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



// ---------------------------------------------------------------- estimator v3 (default page). Fictional QA inputs only.
const text = (page, sel) => page.textContent(sel);
const squash = (t) => (t || '').replace(/\s+/g, ' ').trim();
const itext = (page, sel) => page.innerText(sel);
const KEY = 'nwioi-finder-v8';
async function settled(page) { await page.waitForLoadState('networkidle'); await page.waitForTimeout(300); await page.waitForLoadState('networkidle'); }
async function choose(page, cred) { await page.check(`input[name="path"][value="${cred}"]`); if (cred !== 'deciding') await page.waitForSelector('[data-testid="recommendation"]'); }
async function openDetails(page) { if (!(await page.evaluate(() => document.getElementById('est-details')?.open))) await page.click('#est-details > summary'); }
async function prior(page, { academic, unit, aasect, other, uncertain } = {}) {
  if (unit) await page.check(`input[name="academicUnit"][value="${unit}"]`);
  if (academic !== undefined) await page.fill('#prior-academic', String(academic));
  if (aasect !== undefined) await page.fill('#prior-aasect', String(aasect));
  if (other !== undefined) await page.fill('#prior-other', String(other));
  if (uncertain !== undefined) {
    if (!(await page.evaluate(() => document.getElementById('not-sure')?.open))) await page.click('#not-sure summary');
    await page.fill('#prior-uncertain', String(uncertain));
  }
}
async function openDetailed(page) { await openDetails(page); if (!(await page.evaluate(() => document.getElementById('by-category')?.open))) await page.click('#by-category summary'); }
async function hours(page, k, v) { if (v === 0) await page.click(`[data-zero="${k}"]`); else await page.fill(`#${k}-num`, String(v)); }
async function categories(page, core, skills, liveCore, liveSkills) {
  await openDetailed(page);
  if (core !== undefined) await hours(page, 'core', core);
  if (skills !== undefined) await hours(page, 'skills', skills);
  if (liveCore !== undefined) await page.fill('#live-core', String(liveCore));
  if (liveSkills !== undefined) await page.fill('#live-skills', String(liveSkills));
}
async function supervision(page, ind, grp) {
  await page.waitForSelector('#sup-hours');
  if (!(await page.evaluate(() => document.getElementById('sup-hours').open))) await page.click('#sup-hours summary');
  if (ind !== undefined) await page.fill('#sup-ind', String(ind));
  if (grp !== undefined) await page.fill('#sup-grp', String(grp));
}
const sar = async (page, v) => { await page.waitForSelector('[data-testid="est-table"]', { state: 'attached' }); await openDetails(page); await page.check(`input[name="sar"][value="${v}"]`); };

test('v3: one question; credential cards with one-line descriptions; result directly below inputs', async () => {
  const page = await newPage(BASE2);
  assert.match(await text(page, 'h1'), /How much time and money could your previous education save you\?/);
  assert.match(await text(page, '[data-testid="tagline"]'), /NWIOI’s 99-hour program/);
  for (const k of ['sex_therapist', 'sexuality_counselor', 'sexuality_educator']) assert.ok((await text(page, `[data-testid="summary-${k}"]`)).length > 30, k);
  await choose(page, 'sex_therapist');
  for (const id of ['#prior-academic', '#prior-aasect', '#prior-other']) assert.ok(await page.isVisible(id), id);
  assert.equal(await page.isVisible('#prior-uncertain'), false, 'uncertain coursework sits in “Not sure what counts?”');
  await page.click('#not-sure summary');
  assert.ok(await page.isVisible('#prior-uncertain'));
  assert.ok(await page.isVisible('[data-testid="academic-link"]'));
  const xs = await page.evaluate(() => ['#prior-academic', '#prior-aasect', '#prior-other'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().left)));
  assert.equal(new Set(xs).size, 1, `number fields aligned: ${xs}`);
  const pq = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { none: r('[data-testid="prior-none"]').top, first: r('#prior-academic').top, unit: r('input[name="academicUnit"]').top, inp: r('#prior-academic').top }; });
  assert.ok(pq.none < pq.first, 'no-coursework shortcut near the top');
  assert.ok(Math.abs(pq.unit - pq.inp) < 30, 'unit selector beside the college input');
  assert.equal(await page.isVisible('#core-num'), false, 'Detailed Review collapsed');
  // Result follows the inputs and leads with savings; no recommendation engine or side-by-side comparison.
  await settled(page);
  const order = await page.evaluate(() => ['#prior-q', '[data-testid="recommendation"]', '[data-testid="r-supervision"]', '#est-details'].map((s) => document.querySelector(s)?.getBoundingClientRect().top));
  assert.ok(order[0] < order[1] && order[1] < order[2] && order[2] < order[3], 'inputs → recommendation → supervision → details');
  assert.equal(await page.locator('[data-testid="rec-path"], [data-testid="compare-table"], [data-testid="r-pathway"]').count(), 0);
  const main = await page.textContent('main');
  assert.doesNotMatch(main, /À La Carte|synchronous|link coming soon|clinical hours|caseload/i);
  await page.close();
});

test('v3: still deciding shows a credential comparison', async () => {
  const page = await newPage(BASE2);
  await page.check('input[name="path"][value="deciding"]');
  await page.waitForSelector('[data-testid="deciding-table"]');
  const t = squash(await text(page, '[data-testid="deciding-table"]'));
  assert.match(t, /Sex Therapist.*Sexuality Counselor.*Sexuality Educator/);
  assert.match(t, /50 hours over at least 18 months/);
  assert.match(t, /\$3,915, 9 months/);
  await page.close();
});

test('v3: exact savings — Educator with 20 Core Knowledge hours avoids 20 hours and $700', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_educator');
  await categories(page, 20, 0);
  await sar(page, 'no');
  await settled(page);
  assert.equal(await text(page, '[data-testid="save-hours"]'), '20 hours');
  assert.equal(await text(page, '[data-testid="save-dollars"]'), '$700');
  assert.match(squash(await text(page, '[data-testid="savings-basis"]')), /51 hours \(\$1,785 at \$35 per hour\).*Program tuition doesn’t change/);
  assert.equal(await text(page, '[data-testid="est-tuition"]'), '$3,915');
  assert.equal(await text(page, '[data-testid="est-remaining"]'), '$1,085');
  assert.equal(await text(page, '[data-testid="est-sar"]'), '$650');
  assert.equal(squash(await text(page, '[data-testid="est-total"]')), '$5,650');
  assert.match(squash(await text(page, '[data-testid="program-covers"]')), /9 months.*30 live hours are skills training/);
  assert.match(squash(await text(page, '[data-testid="program-covers"]')), /6 monthly 5-hour workshops/);
  await page.close();
});

test('v3: mixed sources 30 + 20 + 20 (half) = 60 hours; semester credits; unsure coursework pending', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_counselor');
  await prior(page, { academic: 30, aasect: 20, other: 20 });
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="counted-hours"]')), /about 60 hours: 30 from college classes \+ 20 from AASECT-approved CE \+ 10 from other certifying-body CE \(half of 20 credits\)/);
  assert.equal(await text(page, '[data-testid="save-hours"]'), '0–51 hours', 'unassigned hours → range on the same baseline');
  assert.match(squash(await text(page, '[data-testid="savings-range"]')), /Your savings depend on how much of your prior coursework counts toward the 51 Core Knowledge hours you’d still need after the 99-hour program\. Enter your Core Knowledge hours to narrow the estimate/);
  await openDetails(page);
  await page.click('[data-testid="narrow-link"]');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'core-num', 'link opens Detailed Review at Core Knowledge');
  // Unit switch converts instead of clearing: 30 hours → 2 credits.
  await page.check('input[name="academicUnit"][value="credits"]');
  await settled(page);
  assert.equal(await page.inputValue('#prior-academic'), '2');
  assert.match(await text(page, '[data-testid="credits-out"]'), /= 30 class hours/);
  await page.check('input[name="academicUnit"][value="hours"]');
  assert.equal(await page.inputValue('#prior-academic'), '30');
  await prior(page, { uncertain: 7 });
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="pending"]')), /If your 7 unsure hours qualify/);
  assert.equal(await page.inputValue('#prior-aasect'), '20', 'marking something uncertain keeps other values');
  // Detailed Review replaces the quick total.
  await categories(page, 51, 0);
  await settled(page);
  assert.equal(await text(page, '[data-testid="save-hours"]'), '51 hours');
  assert.match(await text(page, '[data-testid="counted-hours"]'), /nothing is counted twice/);
  await page.close();
});

test('v3: blank vs zero vs none-button with a notice when values are cleared', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sex_therapist');
  await settled(page);
  assert.match(await text(page, '[data-testid="result-body"]'), /Enter your prior coursework/);
  await prior(page, { aasect: 5 });
  await settled(page);
  await page.click('[data-testid="prior-none"]');
  await settled(page);
  for (const id of ['#prior-academic', '#prior-aasect', '#prior-other', '#prior-uncertain']) assert.equal(await page.inputValue(id), '0', id); // uncertain is in the closed disclosure; value still set
  assert.match(await text(page, '[data-testid="input-notice"]'), /cleared the numbers you had entered/);
  assert.equal(await text(page, '[data-testid="save-hours"]'), '0 hours');
  await page.close();
});

test('v3: contradictory live hours are flagged and not counted; Therapist 90/60 with zero live hours shows the live gaps', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_educator');
  await categories(page, 51, 0, undefined, 30);
  await settled(page);
  assert.match(await text(page, '[data-testid="live-issue-skills"]'), /\S/);
  assert.match(squash(await itext(page, '[data-testid="live-row-skills"]')), /30 0 \(you entered 30\)/);
  await page.close();
  const t = await newPage(BASE2);
  await choose(t, 'sex_therapist');
  await categories(t, 90, 60, 0, 0);
  await sar(t, 'yes');
  await settled(t);
  assert.match(squash(await itext(t, '[data-testid="live-row-core"]')), /Core Knowledge 15 0 15 hours To be confirmed Unknown/);
  assert.match(squash(await itext(t, '[data-testid="live-row-skills"]')), /30 0 30 hours 30 hours 0 hours/);
  assert.match(squash(await text(t, '[data-testid="live-unresolved"]')), /live Core Knowledge.*cost is unknown/);
  assert.equal(squash(await text(t, '[data-testid="est-total"]')), '$3,465');
  assert.doesNotMatch(await text(t, '[data-testid="quick-result"]'), /no (additional )?education needed/i);
  await t.close();
});

test('v3: credential switching keeps common answers and asks before moving track-specific hours', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_counselor');
  await prior(page, { aasect: 12 });
  await categories(page, 40, 50, undefined, 30);
  await supervision(page, 10, 5);
  await settled(page);
  await choose(page, 'sex_therapist');
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="transfer-prompt"]')), /50 hours of .* 30 live skills class hours.*haven’t counted them for Sex Therapist/);
  assert.equal(await page.inputValue('#prior-aasect'), '12', 'common prior coursework kept');
  assert.equal(await page.inputValue('#core-num'), '40', 'Core Knowledge is common');
  assert.equal(await page.inputValue('#skills-num'), '', 'skills not silently transferred');
  assert.equal(await page.inputValue('#live-skills'), '');
  await page.click('[data-testid="transfer-use"]');
  await settled(page);
  assert.equal(await page.inputValue('#skills-num'), '50');
  assert.equal(await page.inputValue('#sup-ind'), '10');
  // Going back restores the Counselor answers.
  await choose(page, 'sexuality_counselor');
  await settled(page);
  assert.equal(await page.locator('[data-testid="transfer-prompt"]').count(), 0);
  assert.equal(await page.inputValue('#live-skills'), '30');
  await page.close();
});

test('v3: supervision caps, conditions, Educator package toggle; C/T inquiry; internal rates never shown', async () => {
  const page = await newPage(BASE2);
  const cases = { sex_therapist: [50, 25], sexuality_counselor: [30, 15], sexuality_educator: [25, 5] };
  for (const [cred, [grp, left]] of Object.entries(cases)) {
    await choose(page, cred);
    await supervision(page, 0, grp);
    await settled(page);
    assert.match(squash(await text(page, '[data-testid="sup-remaining"]')), new RegExp(`Still needed: ${left} hours`), cred);
  }
  await supervision(page, 0, 100);
  await settled(page);
  assert.match(squash(await itext(page, '[data-testid="sup-table"]')), /Group 100 20 80 \(over the 20-hour group limit\)/);
  assert.match(squash(await text(page, '[data-testid="sup-conditions"]')), /hours estimate only.*9 months.*contract/);
  assert.match(squash(await text(page, '[data-testid="sup-toggle"]')), /\$2,250/);
  await categories(page, 0, 0);
  await sar(page, 'no');
  await settled(page);
  assert.equal(await page.locator('[data-testid="combined"]').count(), 0, 'never auto-added');
  await page.check('[data-include-sup]');
  await settled(page);
  assert.equal(squash(await text(page, '[data-testid="combined-total"]')), '$8,600');
  assert.match(squash(await text(page, '[data-testid="offering-full"]')), /5 individual hours and 20 group hours in 10 2-hour sessions/);
  assert.equal(squash(await text(page, '[data-testid="est-total"]')), '$6,350', 'education estimate unchanged');
  await page.uncheck('[data-include-sup]');
  await settled(page);
  assert.equal(await page.locator('[data-testid="combined"]').count(), 0);
  await choose(page, 'sexuality_counselor');
  await settled(page);
  assert.match(squash(await text(page, '[data-testid="sup-requirement"]')), /Sexuality Counselor Supervisor or an AASECT Certified Sex Therapist Supervisor/);
  assert.equal(await page.locator('[data-testid="supervision-inquiry"]').count(), 1);
  const body = await page.textContent('body');
  for (const leak of ['$150', '4,500', '$4500', 'per instructor']) assert.ok(!body.includes(leak), `page shows ${leak}`);
  await page.close();
});

test('v3: SAR states', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_counselor');
  await categories(page, 0, 0);
  await sar(page, 'yes'); await settled(page);
  assert.match(await text(page, '[data-testid="est-sar"]'), /\$0 \(completed\)/);
  assert.equal(squash(await text(page, '[data-testid="est-total"]')), '$5,250');
  await sar(page, 'no'); await settled(page);
  assert.equal(await text(page, '[data-testid="est-sar"]'), '$650');
  assert.equal(squash(await text(page, '[data-testid="est-total"]')), '$5,900');
  await sar(page, 'unsure'); await settled(page);
  assert.match(await text(page, '[data-testid="est-sar"]'), /Possibly \$650/);
  assert.match(await text(page, '[data-testid="sar-condition"]'), /haven’t already attended .*14 hours/);
  await page.close();
});

test('v3: payment plans and scholarship behind a disclosure, with the price basis named', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_educator');
  await settled(page);
  assert.equal(await page.isVisible('[data-testid="payments"]'), false, 'secondary disclosure');
  await openDetails(page);
  await page.click('#pay-more summary');
  assert.equal(await text(page, '[data-testid="pay-full-total"]'), '$3,719.25');
  assert.match(await text(page, '[data-testid="pay-full-basis"]'), /5% off program tuition \(\$3,915\)/);
  assert.equal(await text(page, '[data-testid="pay-m12-total"]'), '$3,836.70');
  assert.match(squash(await text(page, '[data-testid="pay-m12"]')), /final payment/);
  await page.click('#equity summary');
  assert.equal(await text(page, '[data-testid="equity-total"]'), '$3,719.25');
  assert.match(await text(page, '[data-testid="price-note"]'), /Taxes and processing fees/);
  await page.close();
});

test('v3: both Start Over controls clear the estimate and saved answers, including after reload', async () => {
  for (const which of ['start-over', 'start-over-bottom']) {
    const page = await newPage(BASE2);
    await choose(page, 'sexuality_educator');
    await prior(page, { aasect: 12, other: 8 });
    await sar(page, 'yes');
    await supervision(page, 1, 4);
    await openDetailed(page);
    await page.setInputFiles('#doc-file', sample('ce-certificate-sensate-focus.txt'));
    await page.waitForSelector('[data-add-doc]');
    await settled(page);
    assert.ok(await page.evaluate((k) => sessionStorage.getItem(k), KEY), 'state saved before reset');
    await page.click(`[data-testid="${which}"]`);
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), KEY), null, which);
    assert.equal(await page.locator('[data-testid="quick-result"], [data-testid="doc-list"], #by-category').count(), 0);
    await page.reload();
    await page.waitForSelector('input[name="path"]');
    assert.equal(await page.locator('input[name="path"]:checked').count(), 0, 'nothing restored after reload');
    await choose(page, 'sexuality_educator');
    for (const id of ['#prior-aasect', '#prior-other', '#sup-ind', '#sup-grp']) assert.equal(await page.inputValue(id), '', `${id} empty`);
    await page.close();
  }
});

test('v3: document upload — corrected retention wording; suggestions added without double counting', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sex_therapist');
  await openDetailed(page);
  assert.match(squash(await text(page, '[data-testid="doc-upload"]')), /reads the file to suggest hours, then discards it.*sample or fictional documents only/);
  await page.setInputFiles('#doc-file', sample('ce-certificate-sensate-focus.txt'));
  await page.waitForSelector('[data-add-doc]');
  await page.click('[data-add-doc]');
  await settled(page);
  assert.equal(await page.inputValue('#prior-aasect'), '6');
  assert.equal(await page.locator('[data-add-doc]').count(), 0, 'can’t add the same item twice');
  await page.close();
});

test('v3: individual courses stay available as a secondary option', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sex_therapist');
  await categories(page, 15, 10);
  await sar(page, 'no');
  await settled(page);
  await openDetails(page);
  await page.click('#individual summary');
  assert.match(squash(await text(page, '[data-testid="individual-estimate"]')), /about 125 hours/);
  await page.click('[data-testid="ala-action"]');
  await page.waitForSelector('#ala-flow');
  await settled(page);
  assert.equal(await text(page, '[data-testid="price-alaCarte"]'), '$4,375');
  await page.close();
});

test('v3 (public): approved prices, preview-only price override ignored, no preview notice', async () => {
  const page = await newPage(`${BASE}/?educatorTuition=4200`);
  await choose(page, 'sexuality_educator');
  await settled(page);
  assert.equal(await text(page, '[data-testid="est-tuition"]'), '$3,915');
  assert.doesNotMatch(await page.textContent('main'), /Preview|Placeholder/);
  await page.close();
  const prev = await newPage(`${BASE2}/?educatorTuition=4200`);
  await choose(prev, 'sexuality_educator');
  await settled(prev);
  assert.equal(await text(prev, '[data-testid="est-tuition"]'), '$4,200', 'preview can compare prices');
  await prev.close();
});

test('v3: desktop, tablet and phone — all three credentials, no horizontal scroll, tappable controls', async () => {
  for (const opts of [{ viewport: { width: 1440, height: 1000 } }, { ...devices['iPad (gen 7)'] }, { ...devices['iPhone 13'] }]) {
    const page = await browser.newPage(opts);
    page.on('pageerror', (e) => { throw e; });
    await page.goto(BASE2);
    assert.equal(await page.getAttribute('[data-testid="back-home"]', 'href'), 'https://www.nwioi.com');
    for (const cred of ['sex_therapist', 'sexuality_counselor', 'sexuality_educator']) {
      await choose(page, cred);
      await prior(page, { aasect: 10, other: 20 });
      await settled(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, `no horizontal scroll (${cred})`);
    }
    await page.check('[data-include-sup]');
    await settled(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
    await page.click('[data-testid="prior-none"]');
    await settled(page);
    for (const id of ['start-over', 'start-over-bottom', 'next-step']) assert.ok((await page.locator(`[data-testid="${id}"]`).boundingBox()).height >= 40, id);
    await page.close();
  }
});

test('v3.1: wider screens — bar hides while a field is focused', async () => {
  const page = await newPage(BASE2, { viewport: { width: 1100, height: 800 } });
  await choose(page, 'sex_therapist');
  await page.click('[data-testid="prior-none"]');
  await settled(page);
  await openDetails(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(400);
  assert.ok(await page.isVisible('#price-bar'), 'bar shows after the result scrolls away');
  await page.focus('#prior-aasect');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(400);
  assert.equal(await page.isVisible('#price-bar'), false, 'hidden while typing');
  await page.close();
});

test('v3.1: dark-mode devices — page stays light; notices and all text keep readable contrast', async () => {
  for (const width of [390, 320, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, colorScheme: 'dark' });
    page.on('pageerror', (e) => { throw e; });
    await page.goto(BASE2);
    await choose(page, 'sex_therapist');
    await prior(page, { aasect: 20 });
    await categories(page, 30, undefined, 40);
    await settled(page);
    const low = await page.evaluate(() => {
      const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return parse(c); } return [255, 255, 255]; };
      const out = [];
      for (const el of document.querySelectorAll('main *')) {
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
        const a = lum(parse(getComputedStyle(el).color)), b = lum(bgOf(el));
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 3) out.push(`${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 40)}"`);
      }
      return out;
    });
    assert.deepEqual(low, [], `${width}px dark mode: low-contrast text`);
    assert.equal(await page.$eval('.notice.warn', (e) => getComputedStyle(e).backgroundColor), 'rgb(251, 241, 220)', 'preview notice stays light');
    await page.close();
  }
});

test('v3.2: desktop — recommendation directly below the inputs; SAR inside the cost breakdown; Detailed Review collapsed', async () => {
  const page = await newPage(BASE2, { viewport: { width: 1440, height: 1000 } });
  await choose(page, 'sexuality_counselor');
  await page.click('[data-testid="prior-none"]');
  await settled(page);
  const y = (sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top + scrollY, sel);
  assert.ok(await y('#prior-other') < await y('[data-testid="recommendation"]'));
  await openDetails(page);
  assert.equal(await page.evaluate(() => document.getElementById('by-category').open), false);
  assert.equal(await page.locator('[data-testid="est-table"] input[name="sar"]').count(), 3, 'SAR question in the breakdown');
  await page.check('#sar-yes');
  await settled(page);
  assert.match(await text(page, '[data-testid="est-sar"]'), /\$0 \(completed\)/);
  assert.equal(await page.isChecked('#sar-yes'), true, 'answer kept after the estimate refreshes');
  assert.equal(await page.locator('[data-testid="rec-sar"]').count(), 0, 'recommendation drops the SAR add-on once completed');
  await page.close();
});

// ---------------------------------------------------------------- v4: one recommendation (fictional inputs)
const recText = async (page) => { await settled(page); return squash(await page.innerText('[data-testid="recommendation"]')); };

test('v4: no prior coursework → 99-hour program, with one reason, a cost and one next step', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sex_therapist');
  assert.match(await recText(page), /Enter your prior coursework/);
  await page.click('[data-testid="prior-none"]');
  await settled(page);
  assert.equal(await text(page, '[data-testid="rec-title"]'), 'NWIOI’s 99-hour Core Education Program');
  assert.match(await text(page, '[data-testid="rec-reason"]'), /30 live skills class hours you still need/);
  assert.equal(await text(page, '[data-testid="rec-cost"]'), '$5,250');
  assert.match(await text(page, '[data-testid="rec-sar"]'), /\+ \$650 if you need SAR/);
  assert.equal(await page.locator('[data-testid="recommendation"] a.btn').count(), 1, 'one next step');
  assert.equal(await text(page, '[data-testid="next-step"]'), 'Apply to the program');
  assert.equal(await page.evaluate(() => document.getElementById('est-details').open), false, 'details collapsed');
  await page.close();
});

test('v4: rough coursework → one follow-up at a time; answers can be changed; then individual courses', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_counselor');
  await prior(page, { academic: 30, aasect: 20, other: 20 });
  assert.match(await recText(page), /About how many of those hours were on Core Knowledge topics\?/);
  assert.equal(await page.locator('[data-testid="rec-title"]').count(), 0, 'no recommendation yet');
  assert.match(await recText(page), /Have my prior coursework reviewed/);
  await page.fill('#followup-core', '40');
  await page.click('[data-testid="followup-submit"]');
  assert.match(await recText(page), /Have you already completed 30 hours of live skills training classes\?/);
  await page.check('#lsd-no');
  assert.equal(await (await recText(page), text(page, '[data-testid="rec-title"]')), 'NWIOI’s 99-hour Core Education Program');
  assert.equal(await text(page, '[data-testid="rec-cost"]'), '$3,850');
  assert.match(await text(page, '[data-testid="rec-told"]'), /40 Core Knowledge hours; live skills classes not yet completed/);
  await page.click('[data-testid="change-answers"]');
  await settled(page);
  assert.equal(await page.inputValue('#followup-core'), '40', 'previous answer prefilled');
  await page.click('[data-testid="followup-submit"]');
  await settled(page);
  await page.check('#lsd-yes');
  await recText(page);
  assert.equal(await text(page, '[data-testid="rec-title"]'), 'Individual courses (à la carte)');
  assert.equal(await text(page, '[data-testid="rec-cost"]'), '$3,150');
  assert.match(await text(page, '[data-testid="rec-reason"]'), /cost less than the 99-hour program \(\$3,850\)/);
  assert.equal(await text(page, '[data-testid="next-step"]'), 'Plan my courses with admissions');
  await page.close();
});

test('v4: only unsure coursework → offer a prior-coursework review', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sex_therapist');
  await prior(page, { uncertain: 12 });
  assert.match(await recText(page), /Admissions can review your coursework/);
  assert.equal(await text(page, '[data-testid="review-cta"]'), 'Have my prior coursework reviewed');
  await page.close();
});

test('v4: Add NWIOI supervision sits directly under the recommendation and never changes it', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_educator');
  await categories(page, 20, 0);
  await sar(page, 'no');
  const before = await recText(page);
  assert.match(before, /99-hour Core Education Program.*\$5,650/);
  const y = (sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top + scrollY, sel);
  assert.ok(await y('[data-testid="recommendation"]') < await y('#supervision') && await y('#supervision') < await y('#est-details'), 'recommendation → supervision → details');
  assert.match(await text(page, '[data-testid="sup-toggle"]'), /Add NWIOI supervision\s*\$2,250/);
  assert.equal(await page.locator('[data-testid="combined"]').count(), 0, 'not added until selected');
  await page.check('[data-include-sup]');
  await settled(page);
  assert.equal(squash(await text(page, '[data-testid="combined-total"]')), '$7,900');
  assert.match(squash(await text(page, '[data-testid="combined-note"]')), /\(\$5,650\) \+ NWIOI supervision \(\$2,250\)/);
  assert.equal(await recText(page), before, 'recommendation unchanged by supervision');
  await page.uncheck('[data-include-sup]');
  await settled(page);
  assert.equal(await page.locator('[data-testid="combined"]').count(), 0);
  await choose(page, 'sex_therapist');
  await settled(page);
  assert.equal(await page.locator('[data-include-sup]').count(), 0, 'no unconfirmed package price');
  assert.equal(await page.locator('[data-testid="supervision-inquiry"]').count(), 1);
  const body = await page.textContent('body');
  for (const leak of ['$150', '4,500', 'per instructor']) assert.ok(!body.includes(leak), leak);
  await page.close();
});

test('v4: detailed calculations stay behind See estimate details', async () => {
  const page = await newPage(BASE2);
  await choose(page, 'sexuality_counselor');
  await prior(page, { academic: 30, aasect: 20, other: 20 });
  await settled(page);
  for (const id of ['[data-testid="save-hours"]', '[data-testid="est-table"]', '[data-testid="live-table"]', '#by-category']) assert.equal(await page.isVisible(id), false, `${id} hidden`);
  await openDetails(page);
  assert.ok(await page.isVisible('[data-testid="est-table"]'));
  assert.equal(await text(page, '[data-testid="save-dollars"]'), '$0–$1,785');
  await page.close();
});

test('v4: phones — recommendation right below the inputs, supervision under it, nothing covers it', async () => {
  for (const width of [390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 700 }, isMobile: true, hasTouch: true });
    page.on('pageerror', (e) => { throw e; });
    await page.goto(BASE2);
    await choose(page, 'sexuality_educator');
    await page.click('[data-testid="prior-none"]');
    await settled(page);
    const y = (sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top + scrollY, sel);
    assert.ok(await y('#prior-other') < await y('[data-testid="recommendation"]') && await y('[data-testid="recommendation"]') < await y('#supervision'));
    await page.check('[data-include-sup]');
    await settled(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, `${width}: no horizontal scroll`);
    for (const frac of [0.3, 0.6, 1]) {
      await page.evaluate((f) => window.scrollTo(0, document.documentElement.scrollHeight * f), frac);
      await page.waitForTimeout(150);
      assert.equal(await page.isVisible('#price-bar'), false);
    }
    await page.close();
  }
});
