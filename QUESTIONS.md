# Questions and assumptions

No answers were available, so each question has the assumption I built on. The first five would change the design most.

| # | Question for the council | Assumed for now |
|---|---|---|
| 1 | How did last month's double payment happen? Re-sent copy, re-issued number, two clerks, or two systems? | A re-sent or re-issued invoice. |
| 2 | May invoices (supplier bank details, sole traders' names and addresses) be sent to a cloud AI service? What do your data protection officer and IT security require, and where must data stay? | Not yet. Made-up invoices only. A live pilot needs a paid service with a data processing agreement. |
| 3 | What is the payment system, and can we read its history of paid invoices and its supplier list? | No access. The tool keeps its own register and imports and exports CSV. |
| 4 | Do you raise purchase orders, and should invoices be matched to them and to goods received? | No matching. The PO number is captured only. |
| 5 | Who may approve, up to what amount, and must a second person approve some? | One clerk approves. £10,000 and over gets a warning, not a second approver. |
| 6 | Which is worse for you, a missed error or an unnecessary warning? How many warnings per 100 invoices can the team absorb? | A missed error is much worse. |
| 7 | How many invoices a week, what share are scans, photos or handwritten, and how many pages? | Hundreds, mostly PDFs, under 3 MB each. |
| 8 | Are all invoices in pounds and English? How should VAT, reverse charge and CIS deductions be treated? | Mostly UK, GBP, day-first dates. CIS and VAT rate rules are not checked. |
| 9 | How are changes to supplier bank details verified today? | By phone on a number already held. The tool blocks and says so. |
| 10 | Are there regular identical charges (rent, leases, subscriptions)? | Some. They will raise a "same amount" warning. |
| 11 | What audit record and retention period do you need? | Approval time, warnings, edits and override reason. Retention not addressed. |
| 12 | What accessibility standard and browsers must it support? | Public sector accessibility rules (WCAG 2.2 AA) would apply. Not audited. |
| 13 | How will we know it worked? | Fewer keying errors and no duplicate payments, without slower processing. Needs a baseline. |

Also assumed: the customer is a UK council; "safe to approve" means "no rule found a problem", and a person still decides.
