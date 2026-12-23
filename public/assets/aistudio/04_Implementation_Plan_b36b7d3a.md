# Implementation Plan v1.0

One phase at a time; no stubs; stop for approval after each.

| Phase | Deliverable | Done when |
|---|---|---|
| 1 | Supabase schema, email + Google auth, RLS, audit triggers, sync RPCs, formula and RBAC modules, seed data (Lines A-D) | TRD test vectors and RLS tests pass |
| 2 | Web shell, sign-in, dashboard | Numbers equal formula module output |
| 3 | Order master, capacity, Gantt | COT, holiday skip, overbooked and delay flags work |
| 4 | OB, SMV approval, line balancing, learning curve | Unapproved SMV cannot be planned |
| 5 | Reports and Excel/PDF export | Exports match screen |
| 6 | Android app: supervisor, QC, sync queue screens, Firebase push and Crashlytics | Works in airplane mode |
| 7 | Sync hardening, conflict resolution, audit viewer, release | No loss or duplicate in retry tests |

Kotlin formula code must pass the same test vectors as the TypeScript module.

## Risks

- Wrong SMV gives wrong plans: approval and versioning.
- Late floor entry: missing-hour alert.
- Shared devices: per-user login, block logout while entries are pending.
- Long OT: compliance warning above 10 h/day or 60 h/week.
