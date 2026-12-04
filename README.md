# NWIOI Program Cost Estimator: proof of concept

This tool gives prospective students a preliminary NWIOI price range, based on the AASECT education, supervision, and SAR they still appear to need. It credits graduate and postgraduate coursework, CE, supervision, and SAR the student has already completed. NWIOI admissions confirms the final price.

## Run it

```bash
npm install
npm start                       # http://localhost:3000   admin: http://localhost:3000/admin
```

| Environment variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Turns on AI document review (Claude, `claude-opus-5-5`, with structured output). Without it, a clearly labeled **offline demo extractor** is used. The estimator works fully without uploads. |
| `NWIOI_ADMIN_PASSWORD` | Admin password. The default is `nwioi-demo-admin` for the proof of concept only. |
| `NWIOI_DATA_DIR` | Where settings, rulesets, estimates, and shares are stored. Default: `./data`. |
| `PORT` | Default `3000`. |

### Deploy on Cloudflare (Workers + Containers)

The Node server runs in a [Cloudflare Container](https://developers.cloudflare.com/containers/). A small Worker (`worker/index.js`) receives every request and forwards it to one container instance. The Worker is named `programestimator` in `wrangler.jsonc`, and the image comes from the `Dockerfile`. Containers require the Workers Paid plan.

1. Set the admin password as a secret: run `npx wrangler secret put NWIOI_ADMIN_PASSWORD`, or add it in the dashboard under the Worker's **Settings → Variables and Secrets**. If no secret is set, the server picks a random password and prints it to the container logs. You can also set `ANTHROPIC_API_KEY` to turn on AI document review.
2. Deploy, using either method:
   - **From the dashboard:** connect this repository to the Worker under **Settings → Builds**, with deploy command `npx wrangler deploy`. Each push to the production branch then builds and deploys.
   - **From a computer with Docker running:** run `npm install`, then `npx wrangler deploy`.
3. The first deploy takes several minutes while Cloudflare provisions the container. Until then, the Worker returns "starting up".

The container's disk is ephemeral, and it sleeps after 30 minutes of inactivity. When it sleeps or is redeployed, admin settings, estimates and shares reset. That is fine for testing. For production, move storage to D1/R2.

Behind an HTTP proxy, set `NODE_USE_ENV_PROXY=1` so that **Check AASECT for published changes** can reach aasect.org.

```bash
npm test                        # engine, extraction, and ruleset-lifecycle unit tests
node --test test/e2e.test.js    # full browser flow for all three paths (Playwright/Chromium)
```

`samples/` holds test documents: a syllabus PDF with one topic whose hours aren't stated, a transcript PDF, a CE certificate, a SAR certificate, and a supervision log.

## How it is built

| Piece | File |
|---|---|
| AASECT rules, as structured config (one file per path, with source URL, version, content hash, and review date) | `config/rulesets/*.json` |
| Snapshot of each official page's text when it was verified (used for change diffs) | `config/source-snapshots/*.txt` |
| Rules engine: totals, per-area minimums and caps, synchronous and sexuality-specific minimums, couples-counseling rule, supervision rules, SAR | `src/engine.js` |
| Private price calculation and public estimate (range and checklist) | `src/estimate.js` |
| Document review: Claude when configured, offline extractor otherwise | `src/extract.js` |
| Change detection, draft, validation, approval | `src/rulesetAdmin.js`, `src/sourceText.js` |
| Duplicate detection, shared by the browser and the server | `public/shared/dedupe.js` |
| Track finder (default page) | `public/index.html` + `finder.js`; logic in `src/tracks.js`; catalog in `config/tracks.json`; link safety in `src/links.js` |
| Detailed course-by-course estimator / admin UI / privacy placeholder | `public/detailed.html` + `detailed.js` (internal, admin sign-in, at `/detailed`), `public/admin.html` + `admin.js`, `public/privacy.html` |

AI is used only to summarize documents, extract course details and **explicitly stated** hours, and suggest areas. If the model returns hours that the document doesn't state, they are discarded and the student gets a follow-up question. All counting and pricing is done in application code.

## AASECT Certification Investment Planner (default page, `investment-planner` branch)

The default page is a free, independent planning tool: **AASECT Certification Investment Planner**, with the subtitle "Your Education. Your Pathway. Your Savings." It needs no account or email address, and everything is calculated in the browser as the visitor moves a slider.

- `public/planner-engine.js` is the calculation engine: pure functions shared by the browser and the unit tests.
- `public/planner.js` and `public/planner.css` are the page.
- `src/planner.js` builds each pathway's requirements from the verified rulesets. It's served at `/api/planner-config`, together with the public prices and links in `config/planner.json`.
- Sections: pathway, previous education (sliders, with optional detailed entry by source), optional supervision (sliders, the student's own rates, an optimizer), SAR, a summary with savings, and calls to action. On phones, a compact sticky summary shows the remaining investment.
- Requirements, sources, verification date, rules and items that need individual review are documented in `docs/planner-requirements-and-sources.md`.
- The previous estimator UI is preserved on the branch `archive/estimator-v4-recommendation`. The internal detailed estimator (`/detailed`) and admin pages are unchanged.

## Version 4 preview: one recommendation

After a student enters their prior coursework, the page shows **one recommendation**: NWIOI's 99-hour Core Program or individual courses (à la carte). It gives one short reason, an estimated cost and one next step ("Apply to the program" or "Plan my courses with admissions").

- **How it decides** (`decision` in `src/tracks.js`). Program cost = tuition + remaining Core Knowledge hours × $35. Individual cost = remaining hours × $35. Individual NWIOI courses don't include live skills classes, so the comparison adds any live skills hours still needed at the same $35/hour, as a stand-in for an outside provider. Ties go to the program. Live hours can't exceed the coursework entered. Supervision plays no part.
- **When the inputs are too rough**, the card asks one follow-up at a time: "About how many of those hours were on Core Knowledge topics?", then, if it still matters, "Have you already completed 30 hours of live skills training classes?". "Not sure" or unsure-only coursework leads to an offer of a prior-coursework review. A "You told us … Change" line lets students revise their answers.
- **Add NWIOI supervision** sits directly underneath. For the Educator it's a checkbox with the confirmed $2,250 package, and checking it shows the combined estimate (recommended coursework + supervision). Therapist and Counselor get an admissions inquiry. Completed supervision hours sit in a disclosure.
- **See estimate details** (collapsed) holds the savings, the cost breakdown with the SAR question, live-class requirements, payment plans, individual courses, AASECT requirements and Detailed Review.

## Version 3 preview: "How much could my previous education save me?"

The default page is built around one question: if a student enrolls in NWIOI's 99-hour program, how much time and money could their prior coursework save?

1. **Credential and prior coursework.** Each credential card has a one-line description. "I'm still deciding" opens a comparison table. Students enter college classes (class hours or semester credits; switching units converts the value, 1 credit = 15 hours), AASECT-approved CE (1:1), CE from other certifying bodies (half value) and coursework they're unsure about (held pending, not counted). Blank means "not entered"; "I don't have any prior coursework" sets 0 and says so if it clears values. SAR is answered here. Category and live-class hours sit under an optional **Detailed Review**; when both category totals are entered they replace the quick total, so nothing is counted twice.
2. **Result directly below.** Leads with hours and coursework dollars avoided, measured against the 51 hours ($1,785 at $35) still needed after the program. Category hours give an exact figure; unassigned hours give a 0–N range on the same baseline; unsure hours give a conditional line. Then: program tuition (fixed), remaining coursework, SAR ($0 completed / price / "possibly" + condition), estimated total, and a live-class table (required, entered, gap, program covers, still needed). Live hours above their category total are flagged and capped. Unconfirmed live Core Knowledge stays unresolved and its external cost is excluded. One **Apply to the program** action, plus **Have my prior training reviewed**. Payment plans and scholarship (price basis named), individual courses and the AASECT guide are secondary disclosures.
3. **Optional NWIOI supervision.** Individual and group inputs, a table of entered / credited / not-credited hours against AASECT caps, the remaining hours and AASECT's conditions. Educator: $2,250 package with an "Add to my estimate" toggle that shows a combined figure (the education estimate is unchanged). Therapist and Counselor: admissions inquiry. Internal rates are never sent to the browser.

Switching credentials keeps common answers (prior sources, Core Knowledge, SAR). Skills, live skills and supervision are stored per credential and are only carried over after the student confirms. Both Start Over buttons clear the estimate and the saved session.

## Version 2 preview (estimator-v2 branch)

- **Philosophy first:** “Your education should count.” Students get credit for qualifying education they've already completed and paid for, add only what they need through Individual CE Courses, and choose NWIOI or independent supervision. This is repeated in the results.
- **Two levels:**
  - **Quick Estimate:** academic coursework (class hours or semester credits), AASECT-approved CE, CE from another certifying body and other education with uncertain approval, all entered together, plus SAR.
  - **Detailed Review (collapsed):** category hours, live hours, and transcript and certificate upload. It uses `/api/documents`, and detected items can be added with one click, without double counting.
- **Credit rules (verified against AASECT's text):**
  - Academic coursework counts 1 clock hour = 1 AASECT CE hour (3 semester credits = 45 hours).
  - AASECT-sponsored or approved CE counts 1:1.
  - CE from other *certifying bodies* (APA, NCHEC, ACCME…) counts at half value.
  - Anything else is held for review, never assumed.
- **Start Over** clears inputs, document references, recommendations, pathways, optional purchases, payment views and the saved session.
- **Sexuality Educator Core Education Program:** $3,915 provisional (`config/tracks.json`, or preview-only `?educatorTuition=NNNN`).
  - Nine months; 39 asynchronous Core Knowledge hours; 30 asynchronous and 30 live Educator Skills hours in six monthly five-hour workshops.
  - SAR is $650 separately, and supervision is separate.
  - Internal live-instruction cost ($150 per instructor hour, $4,500 per cohort) stays server-side.
- **Recommendations never use supervision.** They use remaining category requirements, live-hour needs and availability (`alaCarte.liveSkillsAvailable`), and relative cost, with Core compared at its pay-in-full price. Possible outcomes: Core Education Program, Individual CE Courses, “No additional education needed”, or “either could fit” (curriculum review).
- **Optional supervision calculator:**
  - Individual and group hours completed are entered separately and checked against AASECT limits; group hours over the cap don't count.
  - **Educator offering:** 5 individual + 20 group hours (10 two-hour sessions) for $2,250. Partial needs are priced from internal unit rates and shown as totals only, with group hours rounded to 2-hour sessions and extra hours disclosed. Individual and group hours aren't interchangeable.
  - Counselor and Therapist supervision stays unpriced.
  - Supervision is never added automatically. A checkbox adds it to a separate combined estimate, and education discounts don't apply to it.
- **Results:**
  1. Educational progress.
  2. Recommended educational pathway.
  3. Additional coursework.
  4. SAR.
  5. Remaining supervision requirements.
  6. Optional NWIOI supervision.
  7. Estimated investment and payment plans.

## Track finder & tuition (default page)

Headline **“Your education should count.”**, tagline **“Save time. Save money. Build on what you already know.”** The estimator helps professionals avoid paying again for qualifying education they've already completed.

**Offerings** (`config/tracks.json`):
- **Sexuality Educator, comprehensive Core Program ($6,950):**
  - 39 Core Knowledge CEUs, 30 asynchronous and 30 live Sexuality Education Skills Training CEUs.
  - 25 supervision hours (5 individual + 20 group, through the existing Educator partnership).
  - SAR.
- **Sexuality Counselor and Sex Therapist, Education Core ($3,465):**
  - 39 Core Knowledge CEUs, 30 asynchronous and 30 live Skills Training CEUs (99 education hours).
  - Additional CEUs are $35 per hour, and SAR is $650 separately when needed.
  - Supervision is available separately, is **never priced** in the estimator, and isn't part of tuition or payment plans.
- **À La Carte:** individual courses at $35 per hour, plus SAR if needed. Supervision is separate and unpriced.

**Core payment options** (`paymentOptions`, package tuition only; additional CEUs and SAR are billed separately):

| Credential | Core tuition | Pay in full (5% off) | 12 monthly (2% off) | 18 monthly (standard) | Equity Scholarship (5% off, up to 24 monthly) |
|---|---:|---:|---:|---:|---:|
| Sex Therapist | $3,465 | $3,291.75 | $3,395.70 ($282.98/mo) | $3,465.00 ($192.50/mo) | $3,291.75 ($137.16/mo) |
| Sexuality Counselor | $3,465 | $3,291.75 | $3,395.70 ($282.98/mo) | $3,465.00 ($192.50/mo) | $3,291.75 ($137.16/mo) |
| Sexuality Educator | $6,950 | $6,602.50 | $6,811.00 ($567.58/mo) | $6,950.00 ($386.11/mo) | $6,602.50 ($275.10/mo) |

There is no tax or processing-fee logic in the estimator, and installment fees are $0.

**Results:**
- **Savings:** estimated educational hours saved and potential tuition savings (hours × $35, compared with buying all 150 hours). This is informational only; totals already use the reduced remaining hours, so savings are never deducted twice.
- **Potentially qualifying prior education,** labeled as estimated eligibility, not confirmed acceptance.
- **Remaining educational requirements** by category, both with the Core and with individual courses. Overlap is counted once, and extra hours in one category never fill another.
- **Remaining live (synchronous) training:** 15 Core Knowledge and 30 skills hours. The Core provides 30 live skills hours; how many of its 39 Core Knowledge hours are live is still to confirm (`curriculumMapping.live.core`).
- **Estimated Educational Investment:** Core tuition + additional CEUs ($35/hour, a range from best case to the full gap) + SAR if needed, next to the À La Carte total.
  - For Counselor and Therapist, the investment is labeled as excluding supervision and other external certification expenses.
  - **Recommended pathway (Counselor and Therapist):**
    - Individual courses, when prior hours that would be paid for again inside the Education Core outweigh its pay-in-full discount.
    - Education Core, when no such overlap is possible.
    - Otherwise, no single pick: “a curriculum review will show which path saves more”.
- **Supervision:** hours required, completed and outstanding, with no prices. Counselor and Therapist see the separate-supervision statement; Educator sees what's included.
- **Calls to action:**
  - **Review my prior training** (student.nwioi.com/inquire).
  - **Book a free admissions call** (the admissions calendar, `calendarUrl`).
  - **Ask about the Equity Scholarship.**

Monthly amounts are rounded to the cent, and the final payment absorbs the rounding so the payments add up to the exact total. There are no installment fees, and the payment options apply to Core tuition only.

**Equity Scholarship** (`equityScholarship`) sits in a collapsed section under the payment options:
- Up to two seats per calendar year across all three Core tracks.
- Recipients get 5% off and can spread the total over 24 months with no fees.
- The scholarship can't be combined with another tuition discount: one discount per enrollment.
- The CTA is “Ask about the Equity Scholarship”, which goes to the admissions inquiry link. The existing scholarship application form is a secondary link.
- A remaining-seat count appears only if `verifiedSeats` is filled in from an admissions record, with `remaining`, `asOf` and `source`. The calculator never reserves or decrements seats.
- “Tuition and payment amounts are estimates. NWIOI will confirm your final tuition and payment schedule with you.” sits beside the options.

**Page order:**
1. Headline and credential picker.
2. **AASECT education requirements guide** for the chosen credential:
   - 90 hours of Core Knowledge Areas, at least 15 live.
   - 60 hours of the credential’s skills training, at least 30 live.
   - A note on the 14-hour SAR, separate from the 150 coursework hours.
   - **See the full education requirements** expands to:
     - the per-area minimum (3 hours) and cap (20 hours), with both area lists;
     - the time-sensitive CKAs;
     - the Therapist couples-counseling provision (16 hours);
     - the Counselor and Educator rule that at least 30 skills hours be field-specific;
     - links to AASECT’s Core Knowledge Areas page and the credential’s official requirements page.
   - All of this comes from the verified rulesets in `config/rulesets/`.
3. **Where prior learning came from** (worded so first-time visitors can answer from memory):
   - **College classes:** “Did you take any college or university classes that covered human sexuality?” (Yes / No / I’m not sure).
     - Helper: “Think about classes you took at an accredited school, even if only part of a class covered sexuality. A rough estimate is fine.”
     - The **AASECT degree requirements** link sits on its own line.
     - If yes: “How would you like to enter your coursework?”
       - **Class hours:** “About how many class hours covered sexuality?”, with the 6-hours example.
       - **Semester credits:** “About how many semester credits were for classes focused on sexuality?”. Only this view shows the 3 credits = 45 clock hours example and the tip to use Class hours for part of a class.
   - **Continuing education:** “Have you earned continuing education (CE) credits from training on sexuality?” (Yes / No / I’m not sure).
     - If yes: “About how many CE credits did you earn?” plus “Who approved these credits?” (AASECT / Another professional CE body / Not sure / Some of each).
     - The calculation is unchanged: AASECT counts hour for hour, another body counts at half value, and “not sure” is held for review. “Some of each” shows the split boxes.
   - **Enter hours by category, if you know them** (collapsed): Core Knowledge, skills training and live hours.
4. **“Here’s what may count toward your education requirements”**, directly below the questions:
   - **Payoff first:** “Your prior training could save you up to 25 hours and $875 in additional coursework.”
     - Two side-by-side tiles show the hours (with “about N full days”) and the hours × the $35 planning rate.
     - Then: “These hours haven’t been reviewed yet. If they count toward your credential and cover coursework you’d otherwise need to take, you could save up to $875… Admissions will help you confirm which hours count.”
     - The tiles use the same preliminary hour count shown in the result, and appear only once there are hours. The $35 planning rate is approved, so the dollar figures show publicly.
   - The hours that may count toward the 150, with college, CE and pending lines.
   - The required planning note: NWIOI helps review transcripts and CE certificates; AASECT makes the final determination.
   - Then **Inquire About Training**.
   - **Two remaining-coursework figures, labeled separately** (shown once both category hours are entered):
     - **What you may still need after Core** (shown under the Core offer and in the result), from hour totals only:
       - **Mappings:** Sexuality Educator uses the working split of **39 Core Knowledge + 60 Sexuality Education Skills Training**, which leaves 51 Core Knowledge hours. Therapist and Counselor are pending until their course lists are mapped, so they show the 51-hour gap without a category split.
       - **It's a range, not a promise.** The best case is that prior hours fill what Core leaves open. The upper end is always the full remaining gap, because self-reported hours may repeat topics or not qualify until the coursework is reviewed. For example, a rough total of 106 hours still shows 0–51.
       - It always ends with: “Your prior coursework may cover some of these hours. You can complete any remaining coursework through NWIOI or another provider whose training meets the requirements.”
       - **Example:** an Educator with 20 prior Core Knowledge hours gets “Up to 20 of your prior hours could reduce the coursework you still need: estimated 31–51 hours remaining”, with an estimated cost of $1,085–$1,785 if purchased at $35 per hour.
       - Educator skills hours never reduce the gap, because Core covers all 60.
       - A curriculum review confirms how much prior coursework actually fills the gap.
       - If the mapping gains `live: {core, skills}`, Core’s live hours are shown too.
     - **À La Carte only (without Core), based on your answers:** (90 − core hours) + (60 − skills hours). For example, 60 + 29 gives 61 hours, or $2,135. The À La Carte row labels it **Estimated coursework still needed**, with the cost as “Estimated cost if purchased at $35 per hour”.
   - Hours with an unknown category stay **unassigned**. A rough total never makes a category complete, and never gives a remaining-CEU or cost estimate or says how much can be skipped. Those appear only once both category hours are entered.
   - “I’m not sure” offers the transcript and CE review directly.
5. **Core Program** and **À La Carte** as two compact rows, with the comparison and builder behind secondary links.

The sticky estimate bar only slides in once the rows have scrolled away.

**Styling** follows nwioi.com and is scoped to the finder page:
- Colors: dark brown band (#482117), gold/tan square buttons (#D3A468), olive accent (#3D4C28).
- Fonts: Libre Baskerville headings, standing in for the site’s Bookmania, and Manrope text, both from Google Fonts.
- Mobile: tap targets are 44px or more, and body text is 16px or more.

No email, uploads or clinical-hour questions are asked.

**Prior-training result** (`priorCoverage` in `src/tracks.js`). The details are under “How we worked this out”:
1. **What you may already have covered.** Overlap is counted once.
2. **What NWIOI includes:** 99 CEUs, plus supervision and SAR.
3. **What you may still need.** This shows the remaining CEUs, a box for how many to take with NWIOI, an optional box for the expected cost of coursework with other institutes (“Other providers set their own prices”), and the **additional NWIOI coursework** cost at the planning rate ($35/CEU, draft). It ends with **NWIOI tuition** plus that, giving the **Estimated combined cost** and the planning sentence.

- **With a curriculum mapping** (`core.curriculumMapping: {core, skills}`, adding to 99), core and skills gaps are calculated separately and extra hours in one never fill the other.
- **Without one** (the current state for all three credentials), the gap is 150 − 99 = 51 hours. It's labeled **Rough planning estimate**, with a note that admissions reviews topics and live hours.
- If either education answer is unknown, the summary stays unresolved, and no additional or combined cost is guessed.

**À La Carte** shows one estimated NWIOI total for courses (and SAR, only when ticked), with an expandable **See what’s included** list of quantities only. Supervision is never priced or included.

**Recommendation:** see “Recommended pathway” under Results above. Educators are recommended the comprehensive Core Program once they've answered.

**Next steps:**
- **Review my prior training** (primary): https://student.nwioi.com/inquire (`schedulingUrl`, Admin → Links).
- **Book a free admissions call:** the admissions calendar (`calendarUrl`, default https://calendar.app.google/Ev9VQzLrNqJphaKt5). It also appears in the pinned bar.
- **Ask about the Equity Scholarship:** the inquiry page. The Equity Scholarship details sit under the Core payment options.
- **Secondary:** **Explore the NWIOI course library**, with “Additional NWIOI courses depend on current availability.”

**Configuration.** Everything is in `config/tracks.json`, editable under Admin → **Tracks & tuition** and validated against the AASECT rulesets when saved (99-hour education breakdown, supervision package only where included, no supervision rates in the catalog; supervision adds up to the credential target, mapping adds to 99). Only `"approved"` items show prices and links publicly. Drafts are visible to signed-in admins, or to everyone with `NWIOI_PREVIEW=1`, always labeled.

No email, transcripts, course inventory or clinical/client-contact hours are asked for. The detailed course-by-course estimator at `/detailed` is internal: it requires admin sign-in.

Local preview with draft tuition visible:

```bash
NWIOI_PREVIEW=1 npm start
```

## AASECT requirements used (verified 2026-11-19)

Each path was checked against its official page, and each page shows a requirements version:

| Path | Version | Source |
|---|---|---|
| Sex Therapist | 2026.T.1 | https://www.aasect.org/aasect-requirements-sex-therapist-certification |
| Sexuality Counselor | 2026.C.1 | https://www.aasect.org/sexuality-counselor-requirements |
| Sexuality Educator | 2026.E.1 | https://www.aasect.org/certification/aasect-requirements-sexuality-educator-certification |

The same core knowledge rules apply to all three paths: 90 hours, at least 15 of them synchronous, at least 3 hours in each of the 17 Core Knowledge Areas, and no more than 20 hours counted in any one area. The other requirements differ by path:

| Requirement | Sex Therapist | Sexuality Counselor | Sexuality Educator |
|---|---|---|---|
| Skills training | 60 h (30 synchronous), 6 content areas, min 3 h / max 20 h each, plus a 16-hour couples counseling rule | 60 h (30 synchronous, 30 specific to sexuality counseling), 6 areas | 60 h (30 synchronous, 30 specific to sexuality education), 5 areas |
| SAR | 14 h, AASECT sponsored or approved | 14 h | 14 h |
| Supervision | 50 h (at least 25 individual), over 18 months; 25 h for applicants with 10+ years of experience | 30 h (group no more than 50%), over 12 months | 25 h (at least 5 individual, up to 20 group), over 9 months |

Credit conversion: 1 semester credit = 15 clock hours. Non-AASECT CE counts at half value.

## Counting decisions to confirm with NWIOI

- **One hour, counted once.** An additional hour can close an area shortfall, the overall gap, the synchronous gap, and the sexuality-specific gap at the same time. So the hours needed are the **largest** of those gaps, not their sum.
- **Area caps.** Hours above the 20-hour cap don't count toward the total. Within a capped area, the engine keeps the hours that also meet other minimums (couples, synchronous, sexuality-specific) first.
- **Not counted until confirmed.** These are left out of the price and listed for admissions review:
  - topic hours the student marks "not sure", or never answers;
  - hours not assigned to an area;
  - supervision not confirmed as being with an AASECT certified supervisor under contract;
  - training with no academic credit or CE;
  - a SAR or eligibility answer marked "not sure".
- **Uncertain credit type.** When the credit type is unknown, hours count at the non-AASECT (half) value.
- **Quarter credits.** AASECT publishes no quarter-credit conversion, so these are flagged for admissions.
- **Assumption about NWIOI's offerings.** The engine assumes NWIOI can provide synchronous, sexuality-specific education. If NWIOI doesn't offer a requirement for a path, it is shown as "outside NWIOI" and not priced. This is set per path under Admin → Pricing.
- **Not modeled.** The primary-supervisor sub-minimum and the optional 5 extra supervision hours that can count toward training are shown only as notes.
- **Outside NWIOI.** These are flagged from the intake answers and never priced:
  - degree and license;
  - clinical or professional hours;
  - AASECT membership;
  - application materials.

## Admin

- **Pricing & links:** education rate per CE hour, SAR price, range buffer, scheduling URL, contact link, and which requirements NWIOI provides per path. The sample rates are $35 and $185. The **$650 SAR price is a placeholder**, so set the real one. Every estimate records the ruleset version and the pricing used.
- **Requirements rulesets:** **Check AASECT for published changes** fetches each source, then compares the content hash and version label and shows a line diff. From there, an admin can create a draft, edit its JSON (it's validated), and approve it. Approval requires confirming the draft was checked against the official source. Only approved rulesets affect new estimates. A path can be offered to students only when its ruleset is verified and approved.
- **Shared with admissions:** the student's contact details, intake entries, document source details, and any corrections they made. Uploaded files appear only if the student gave separate permission.
- **Estimates:** the itemized internal calculation. This is never shown to students.

## Privacy behavior in this proof of concept

- **Uploads:** files are processed in memory and not stored.
- **Sharing:** documents are saved only when a student shares their estimate and also checks the separate document box.
- **Booking:** students can book an admissions call without sharing anything.
- **Policy page:** `/privacy` is a placeholder. The privacy policy and retention decisions are for a later phase.

## Before production

- Replace the file storage, the in-memory admin sessions, and the shared admin password with a real database and real authentication.
- Set real scheduling and contact links and a real SAR price.
- Have NWIOI sign off on the three initial rulesets. They are marked "pending NWIOI sign-off".
- Run the AI document review with a real API key against a sample of real transcripts and syllabi.
