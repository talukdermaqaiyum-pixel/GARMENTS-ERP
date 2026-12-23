# UI/UX Specification v1.0

## Design tokens

Sidebar #162238, canvas #F8FAFC, card #FFFFFF, border #E2E8F0, success #10B981, warning #D97706, danger #DC2626. Inter, tabular numerals. Colour is always paired with a label or icon.

Achievement: >=95% green, 85 to <95% amber, <85% red.

## Web screens

| Screen | Content |
|---|---|
| Sign in | Email, password, forgot password, Continue with Google, pending-approval message. No role selector |
| Dashboard | Filters (date, floor, shift); output vs target, net efficiency, DHU, utilization; line chart; shipment risk |
| Planning | Order master; capacity calculator; Gantt with hatched amber COT, today line, red overbooked border |
| IE | Style header, editable OB, pitch diagram, learning curve, Approve SMV |
| Reports | Hourly traffic-light matrix, Pareto, NPT bar, export |
| Settings | Lines, shifts, holidays, masters, users, audit log |

## Android screens

| Screen | Content |
|---|---|
| Home | Line, style, shift, sync banner |
| Hourly entry | Large steppers, operators, helpers, NPT reason pills and minutes, Save |
| QC | Pass/Alter/Reject, defect chips, live DHU and RFT |
| Sync queue | Status per entry, retry, resolve conflict |
| Summary | Hour-wise target vs actual |

## States

Every screen needs loading, empty, error, offline and no-permission states. No stopwatch anywhere.
