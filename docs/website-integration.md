# Linking the Program Estimator from the new www.nwioi.com

These are recommendations for `supportnwioi/nwioi-website` (Astro, Cloudflare Pages). Nothing in that repository has been changed.

- **Estimator:** `https://tuition.nwioi.com` (live now at `https://nwioi-tuition.pages.dev` until the DNS record below is added).
- **Primary button:** **Explore My Certification Pathway**
- **Supporting copy:** *You've already invested in your education. Discover how your previous training may count toward AASECT certification and estimate your remaining investment.*
- **Rule:** keep every **Schedule Free Admissions Call** button. The estimator is a second, complementary path.

## 1. One shared link constant

`src/content/site.ts`, next to `studentInquiry`:

```ts
export const certificationPathway = 'https://tuition.nwioi.com';
```

## 2. Main navigation

`primaryNav` → **AASECT Certification** dropdown, directly after **Compare Certification Tracks**:

```ts
{ label: 'Explore My Certification Pathway', href: certificationPathway },
```

The mobile menu reuses `primaryNav`, so it gets the link too. I'd leave the two gold header buttons (Get AASECT Certified, CME Opportunities) as they are.

## 3. Admissions callout: add the estimator alongside, not instead

`src/components/AdmissionsCallout.astro` appears at the bottom of most certification pages. Add an optional second button, so pages can show both paths:

```astro
interface Props { /* …existing… */ pathway?: boolean }
const { /* …existing… */ pathway = false } = Astro.props;
…
<div class="admissions-actions">
  <a class="button outline" href={href}>Schedule Free Admissions Call</a>
  {pathway && <a class="button gold" href={certificationPathway}>Explore My Certification Pathway</a>}
</div>
```

Then pass `pathway` where it helps (pages below).

## 4. Page-by-page placements

| Page | Where | What |
|---|---|---|
| **Home** (`index.astro`) | “Understanding AASECT Certification Requirements” section, next to **Access Our AASECT Requirements Tracker** | Gold **Explore My Certification Pathway** button plus the supporting copy |
| **AASECT Certification overview** (`aasect-certification.astro`) | “A Higher Standard of Sexuality Training” section, next to **Compare Certification Tracks** | Gold button plus the supporting copy, the best single spot |
| | “Need help deciding which path is for you?” callout (`choose-track`) | `<AdmissionsCallout … pathway>`: both buttons |
| | “Understanding the AASECT Certification Process”, near **Access Our Requirements Tracker** | Text link: “Explore my certification pathway ›” |
| **Compare Certification Tracks** (`compare-certification-tracks.astro`) | Under each tier's **Tuition Information** heading | Text link: “Estimate your remaining investment ›” |
| | “Need help deciding…” callout (`compare-decision`) | `pathway` on the callout |
| **Understanding AASECT Requirements** (`understanding-aasect-requirements.astro`) | Intro, after “Know Exactly What You Need for AASECT Certification” | Gold button plus the supporting copy |
| **Why Certify with NWIOI** (`why-certify-with-nwioi.astro`) | Bottom `AdmissionsCallout` | `pathway` on the callout |
| **Application** (`nwioi-application.astro`) | Under **Continue to the NWIOI inquiry form** | “Not ready to apply? Explore My Certification Pathway” |
| **Individual tracks** (`nwioi-educators.astro` and any track page) | Near tuition or next steps | Gold button |

Open the link in the same tab. The estimator has its own **Back to nwioi.com** bar, logo link and footer links, so visitors can always return.

## 5. Fix before linking prominently: the tuition copy doesn't match

`src/content/track-comparison.ts` still describes the old three-tier offer:
- Tier I $10,950, Tier II $9,500, SAR add-on $850+.
- 50 supervision hours for everyone.
- “Tier III: Flexible”.

The estimator shows the approved two-tier offer:
- **Sexuality Educator Core Program** (99 education hours + 25 supervision hours + SAR) at **$6,950**.
- **Education Core** for Sexuality Counselor and Sex Therapist (99 education hours) at **$3,465**, with additional CEUs at $35/hour, SAR at $650 and supervision separately (never priced).
- Pay in full 5% off, 12 months 2% off, 18 months standard, on package tuition.
- The Equity Scholarship.
- **À La Carte**.

Visitors who click through from the Compare page will see different numbers. Reconcile that copy first. `docs/website-copy-recommendations.md` has suggested wording.

## 6. Consistency already handled in the estimator

- **Look:** same palette (ink, olive, gold, rule, brown, blue), Baskervville + Manrope, 2px gold buttons, the #176889 focus ring, and the NWIOI logo.
- **Name:** “Northwest Institute on Intimacy” (corrected from “of”).
- **Admissions:** **Inquire About Training** and **Ask about the Equity Scholarship** go to `https://student.nwioi.com/inquire`, the same destination as the site's `studentInquiry`.
