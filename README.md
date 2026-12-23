# Invoice check: Vijay Reddy Challa

## The problem, in my words
The council does not mainly need faster typing. It needs fewer wrong payments. A tool that fills in a form confidently but wrongly is worse than typing, because clerks stop looking. So the job is to read the invoice, then be clear about what has been checked, what has not, and what must not be paid.

## Questions I asked (and the answers), and questions I'd still ask
No answers were available. Questions and the assumption made for each: [QUESTIONS.md](QUESTIONS.md).

## Assumptions I made
UK council, GBP by default, day-first dates, one invoice per file, files under 3 MB, a person always approves, and only made-up data until the council agrees how real invoices may be processed.

## What I built and how to run it
```
cp .env.example .env    # add GEMINI_API_KEY (from Google AI Studio)
npm start               # http://localhost:3000   (Node 20+, nothing to install)
npm test
npm run eval            # live accuracy on the test invoices
```
Without a key the sample invoices still work, using recorded readings.

**Deploy on Vercel:** import the GitHub repo, leave the build settings empty, add `GEMINI_API_KEY` and an `ACCESS_CODE` (so strangers cannot use up your quota), deploy.

**How it works**
1. Two different Gemini models read the file separately and copy values as printed.
2. Plain code (`public/lib/checks.js`) does the sums, dates, duplicates, bank detail changes, document type and agreement between readings.
3. The clerk sees the document beside the fields, with **Stop**, **Needs a look** or **Checks passed**. Warnings must be ticked; a block needs a written reason.

**Design choices**
- *The AI transcribes; code judges.* Text on an invoice cannot switch a rule off.
- *No confidence percentages.* A model's own score is not evidence. The screen says "adds up", "two readings agree" or "not cross-checked".
- *Two readings* cost twice the quota but give a signal where no sum can, such as bank details.
- *Money is held in pence*, avoiding rounding errors.
- *No database or framework.* Small enough to read in full. The price is the first limit below.

**Known limits**
- The approved register lives in one browser. Two clerks do not see each other's approvals, so **this cannot yet stop duplicates across a team**. A real version needs a shared database, sign-in and a uniqueness rule.
- The register can be cleared by the user; it is not an audit trail.
- No sign-in, roles, second approver or rate limiting.
- Duplicate and fraud checks have gaps: see [VERIFICATION.md](VERIFICATION.md).
- **Not for real invoices on the free tier.** Google [may use and human-review unpaid content, and allows only paid services for apps offered to UK users](https://ai.google.dev/gemini-api/terms).
- Uses Google's `generateContent` API, which is supported, though Google recommends its newer Interactions API for new work.
- Accessibility not audited.

## How I checked it works
Automated tests, a browser script and nine invented invoices, some deliberately messy. Full log, including failures: [VERIFICATION.md](VERIFICATION.md). **The live Gemini call has not been run** (tested with faked replies only).

## How I used AI tools
I gave Claude the task brief and it did the building. In that session it wrote the code, tests, test invoices, this README, the questions note and the verification log, recorded the captioned walkthrough, and searched for current model and hosting details. Two Claude models also acted as stand-in readers for the recorded samples.

The design choices and assumptions described here were proposed by Claude, not agreed with a council. I have not run a live Gemini upload.

The product itself is written to call Gemini.

## What I'd do next with more time
1. Run the live evaluation on 50 or more real, permitted, redacted invoices, and measure errors per field and warnings per 100.
2. Shared register with sign-in and audit trail, fed from the payment system's history.
3. Match against the supplier list and purchase orders.
4. Check the PDF's own text layer against the readings.
5. Watch clerks use it, and cut warnings they learn to ignore.

## Demo: [captioned walkthrough](demo-captioned.mp4)
Silent, about 2¼ minutes, using recorded sample readings and no live AI call. There is no live link: the app has not been deployed.
