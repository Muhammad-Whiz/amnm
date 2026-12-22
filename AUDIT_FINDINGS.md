# AUDIT_FINDINGS — raw evidence log (2026-11-03)

## Money math (DB-verified)
```
Sheet NIGHT 2026-11-03: 21:00→05:30 totalMinutes=510 (overnight-safe ✓)
DumperLog snapshot: rentRatePaisa=200000 challanRatePaisa=35000
9 trips → rent 1,800,000 + challan 315,000 = grand 2,115,000 paisa ✓
Journal (DailySheet ref): EXPENSE:Dumper Rent D=24000 | EXPENSE:Dumper Challan D=4200 | AP C=28200 balanced=true ✓
Trial balance after full flow: D=128,660 C=128,660 balanced=true ✓
Balance sheet: cash 21,540 AR 20,000 AP 75,200 ✓
Dashboard cross-check: cash 13,040 = 21,540 − 8,500 (offline-synced expense) ✓
```

## E2E evidence (screenshots /home/z)
```
audit-amnm-01-dashboard.png  — login → app shell, 15 modules
audit-amnm-02-operations.png — daily sheets module
audit-amnm-03-final-dashboard.png — expenses w/ synced offline row (PKR 8,500)
audit-amnm-04-dashboard.png  — KPIs: cash 13,040 / AR 20,000 / 18h / 20 trips / 530t / 250L
audit-amnm-05-accounting.png — accounting module
```

## Export matrix (all HTTP 200)
```
site machines dumpers expenses income-statement trial-balance cashflow suppliers customers comparison
 × pdf xlsx docx = 30/30
site.pdf: PDF document version 1.7 · site.xlsx: Microsoft Excel 2007+ · site.docx: Microsoft Word 2007+
```

## Offline sync E2E
```
1. set offline on → Add Expense "Hilal Filling Station 8,500" → toast "Saved on this device"
2. chip: "Sync status: offline, 1 pending"; manager lists queued expense w/ discard control
3. set offline off → auto drain → chip "synced, 0 pending"
4. server GET /api/finance/expenses → row present, APPROVED (supreme), journal posted
```

## Defect ledger (all closed)
- CRIT sheet-approval-no-journal → fixed (approve route transaction)
- CRIT void-orphan-ledger-mirrors → fixed (cascade + deletedAt filters everywhere)
- CRIT invoice-no-accrual → fixed (issuance/repost/cancel)
- HIGH pnl-source-incomplete → fixed (journal-derived P&L)
- HIGH view-state-leak → fixed (remount keys)
- HIGH pdf-winansi-crash → fixed (pdfSafe boundary)
- MED ledgerline-no-soft-delete → fixed (schema)
- MED p11-offline-missing → fixed (IndexedDB queue + manager)
