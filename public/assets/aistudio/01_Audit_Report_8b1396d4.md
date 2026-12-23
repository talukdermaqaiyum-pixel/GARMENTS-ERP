# Audit Report

**Short verdict:** idea ar formula er base bhalo, kintu ei obosthay build e dile builder confuse hobe. File gulo ek onnoke contradict kore.

## A. Critical conflict

| # | Problem | Fix |
|---|---|---|
| 1 | PRD/TRD/Prompt bole Supabase; implementation_plan bole Firebase Firestore + Google Sign-In | Supabase (3 ta file eki; relational data, RLS, audit trigger shohoj) |
| 2 | Prompt: Web + Android. Plan: shudhu Android, React web portal bad | Web + Android dutoi |
| 3 | Android: Kotlin/Flutter/"mobile-first web" tin rokom | Kotlin + Jetpack Compose |
| 4 | Default shift: PRD 8h, Prompt 10h | Base 8h + 2h OT = 10h planned, configurable |
| 5 | Learning curve: PRD 100% Day 5+, TRD/Prompt Day 4+ | 40/60/80/100 (Day 4+), style wise editable |
| 6 | Mockup e Stopwatch "Production Study" screen ache, rule e strictly NO | Screen bad |
| 7 | Login e "Select Role" dropdown: je keu Management select korte pare | Role server theke asbe |
| 8 | Planner ke mockup e IE/Production/QC edit deya, TRD er biruddhe | Notun permission matrix |

## B. Formula / logic vul

- Dashboard: Gross 72.5%, Net 70.8%. Net kokhono Gross er niche hoy na. NPT 8.5% hole Net hobe ~79.2%.
- Capacity Study: SMV 24, qty 50,000, 32 operator e "7.5 days" vul. 10h, 70% efficiency te ~90 din (60% hole ~105).
- IE screen: SMV "24.00 sec" (minute hobe); SMV 24 kintu Total SMV 480; 480/(20×27) = 88.9%, 94.5% na.
- Output 92,500 / 725,000 pcs per day 4 line e osombhob.
- Line Master: 30 machine e 50 operator; check kora dorkar.
- Shift table: 08:00-17:00 e 30 min break hole net 8h hoy na (8.5h). 60 min break lagbe.
- "ON CONFLICT DO NOTHING" ekai thakle correction chupchap hariye jay. RPC ekhon inserted / duplicate / conflict return kore.
- Target e operator, efficiency te manpower: helper dhora na dhora mismatch. Ekhon dutoi eki "direct manpower".
- PRD bole net capacity te learning curve thakbe, formula te chilo na. Add kora holo.

## C. Ja missing chilo

- PRD er "Reports & KPIs" section e matro ekta bullet (kete geche mone hoy).
- Weekly holiday / holiday calendar, defect ar NPT reason master.
- Acceptance criteria, non-functional requirement, out of scope, database table spec, testing, backup.
- UI: Audit Log, Sync Queue, Conflict resolve, empty/error state.
- Choto: "Engienering" typo; chart e Saturday nei; 2 ta dashboard image hubohu eki.

## D. Legal caution

Bangladesh Labour Act e sadharonoto din e 8h, OT soho 10h, shoptahe sorbocco 60h (bochhor gore 56h). RMG er jonno kokhono extra OT er osthayi onumoti deya hoy. 10h er beshi shift app e rakha holo, kintu warning soho. HR/compliance theke current notification verify korun. [Dhaka Tribune](https://www.dhakatribune.com/business/406720/govt-permits-2-additional-hours-of-overtime-for)

## E. Confirmed decisions (v1.1)

1. Supabase (database) + Firebase (push, Crashlytics).
2. Manpower = operator + helper; SMV te helper er kaj dhora.
3. Email/password ar Google dui login.
