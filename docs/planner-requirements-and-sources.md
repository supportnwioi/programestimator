# AASECT Certification Investment Planner: requirements, sources and review items

## Sources checked

On **December 4, 2026**, all three official AASECT pages were fetched. Their requirements text matched the stored rulesets exactly: same content hash and same requirements version.

| Pathway | Source | Requirements version |
|---|---|---|
| Sexuality Educator | https://www.aasect.org/certification/aasect-requirements-sexuality-educator-certification | 2026.E.1 |
| Sexuality Counselor | https://www.aasect.org/sexuality-counselor-requirements | 2026.C.1 |
| Sex Therapist | https://www.aasect.org/aasect-requirements-sex-therapist-certification | 2026.T.1 |

The rulesets are in `config/rulesets/`, and snapshots of the page text are in `config/source-snapshots/`. The admin page can re-check the sources at any time (Admin → Requirements → Check for changes).

## Requirements the planner calculates

| | Educator | Counselor | Therapist |
|---|---|---|---|
| Core Knowledge | 90 h, 15 live | 90 h, 15 live | 90 h, 15 live |
| Skills training | 60 h, 30 live | 60 h, 30 live | 60 h, 30 live |
| Supervision total | 25 h | 30 h | 50 h |
| Individual minimum | 5 (with the primary supervisor) | 15 | 25 (20 with the primary supervisor) |
| Group maximum | 20 | 15 (50%) | 25 |
| Minimum duration | 9 months | 12 months, ≤6 h/month | 18 months, ≤6 h/month |
| Experience exception | none | none | 10+ years of sex therapy practice (avg 20 h/week): 25 h, 50% individual, 18 months still apply |
| SAR | 14 h, AASECT-approved | 14 h | 14 h |

Credit rules, the same for all three pathways:
- Core Knowledge and pathway-specific skills training are tracked separately. Each has its own live minimum: 15 for Core Knowledge, 30 for skills. Live hours are part of each total, never added to it.
- Core Knowledge: academic coursework counts 1:1 (one semester credit = 15 hours), AASECT-approved CE counts 1:1, and CE from other certifying bodies counts at half value. AASECT states the half-value rule in its Core Knowledge section.
- Skills training: academic and AASECT-approved hours are counted. Non-AASECT skills hours are **held for review and not counted**, because AASECT doesn't say how they apply. Any skills training from outside providers is flagged for review unless the student marks it verified. The Therapist flag is stricter: the 30 live hours must come from an academic or comprehensive sex therapy program, or AASECT-approved sex therapy training.
- Review flags appear as they apply: topic coverage across the 17 CKAs, possible duplicate hours between Core Knowledge and skills, pathway-specific requirements (30 specific hours for Counselor and Educator, 16 couples counseling hours for Therapists).
- The page says plainly: NWIOI provides continuing education; AASECT decides which hours count and awards certification.

## Requirements that need individual review (not automated)

- At least 3 hours in each of the 17 Core Knowledge Areas, with at most 20 counted in any one area. CKAs G, H, K and L must be current.
- At least 3 hours in each skills content area, with at most 20 in any one area.
- Counselor and Educator: at least 30 of the 60 skills hours must be specifically in sexuality counseling or education.
- Therapist: the 30 live skills hours must come from an academic or comprehensive sex therapy program, or AASECT-approved sex therapy training. Therapists without couples counseling training need 16 hours of it.
- Whether a particular course counts, and how much of it, is decided by AASECT reviewers.
- Supervision counts only under a signed supervision contract, with monthly caps and minimum durations. Supervisor eligibility, the number of supervisors (up to 3 for Educators) and group size and length rules are also not checked.
- Up to 5 extra supervision hours may count toward skills training instead. The planner doesn't apply this.
- Therapist 10-year exception: AASECT doesn't say whether primary-supervisor hours are required under the reduced 25-hour requirement. The planner leaves them **out of the cost estimate** and flags the question for review. It keeps the exception's other rules: 25 hours, at least 12.5 individual, at most 12.5 group, 18 months.
- Degree, license, experience and membership prerequisites are outside the planner.
- The Therapist SAR is 14 hours on the requirements page; an older AASECT page says 10. The planner uses 14.

## Pricing and planning rules (config/planner.json)

- Education: $35 per CEU + 8% education sales tax = **$37.80 per CEU**.
- The 99-CEU Core costs **$4,327.20** including tax: 30 live hours and 69 self-paced hours. No internal fees are shown or sent to the browser.
- The Core's assumed coverage, to be confirmed by NWIOI: 39 Core Knowledge hours (self-paced, none live) and 60 skills hours (30 live).
- The page shows the confirmed **99-CEU Core tuition of $4,327.20, including applicable education sales tax**, and the student's **estimated coursework hours still needed**: in total, by category and live, and after the Core.
- Individual (à la carte) courses aren't priced. Which individual courses a student can take and what they cost are confirmed through **Book a Free Admissions Call**. The summary total includes Core tuition only when the Core is recommended, and says how many hours of individual coursework it doesn't include.
- One recommendation. The Core (described as the structured "easy button") is recommended when at least **75 of its 99 CEUs** would fill requirements the student still has; otherwise individual courses are. With no gaps, the planner says so and recommends no purchase.
- Potential savings from previous education are shown **in hours only** (hours the student may not need to repeat), for now. Supervision savings stay in dollars. They're labeled "using estimated rates" while any rate the calculation uses is a default, and "at your rates" once the student has entered every rate it uses: the individual rate, plus the group rate and session length when group hours are considered. The two aren't added together.
- Supervision: the default rates ($175 individual, $75 group per hour) are planning assumptions the student can edit. The optimizer always keeps individual and primary-supervisor minimums and the group cap.
  - With per-session group pricing, it compares whole sessions, which are paid in full including any extra hours, against individual hours, and picks the cheapest number of sessions. For example, with 1 flexible hour left, a $150 individual hour beats a $200 two-hour session.
  - Savings are compared with doing all remaining supervision individually.
  - Under the Therapist experience exception, primary-supervisor hours are excluded from the estimate and flagged for review until AASECT confirms whether they're required.
- Sexuality Educator arrangement: 5 individual + 20 group hours (ten 2-hour sessions), $2,250. It's offered as a full arrangement only when the student has no completed supervision.
- SAR: $650 default planning budget, editable; $0 when completed.
