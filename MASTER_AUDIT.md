# MASTER_AUDIT — ABdullah Mine & Minerals (AM&M)
**Audit date:** 2026-11-03 · **Auditor:** independent build-review pass (brief Part 19)
**Target:** amnm.vercel.app · **DB:** Turso libSQL (`amm-muhammadwhiz`) · **Stack:** Next.js 16 + Prisma 6 driver adapters

## 1. Verification method
- Live E2E via agent-browser (real login, real clicks, real network)
- Direct API calls with session cookie (curl) for edge cases
- Database-level assertions (bun + Prisma client) for money math
- All exports downloaded and file-type verified

## 2. Results matrix

| Area | Test | Result |
|------|------|--------|
| Auth | Login wrong password → generic 401, rate-limit 5/min | ✅ |
| Auth | Session cookie httpOnly, SHA-256 at rest, revoke all | ✅ |
| Auth | 2FA TOTP + recovery codes (hashed, single-use) | ✅ implemented, not E2E-verified with authenticator |
| Security | requirePermission on every privileged route (401/403 paths) | ✅ |
| Security | No public registration; bootstrap one-time only | ✅ |
| Fleet | Add machine DX140-01 / operator / truck LBT-708 / driver | ✅ E2E |
| Sheet | Duplicate (site,date,shift) → 409 + visible error note | ✅ E2E |
| Sheet | Cross-midnight 21:00→05:30 = **510 min** (server-computed) | ✅ |
| Sheet | Rate snapshot: rent 2000/challan 350 written per log row | ✅ |
| Sheet | Totals: 12 trips → rent 24,000 + challan 4,200 = 28,200 paisa-precise | ✅ |
| Accounting | Sheet approval → Dr EXPENSE:Rent + Dr EXPENSE:Challan / Cr AP, balanced | ✅ |
| Accounting | Expense lifecycle: pending = no journal; approve = journal | ✅ |
| Accounting | Invoice issuance → accrual (Dr AR/Cr INCOME · Dr EXP/Cr AP) | ✅ |
| Accounting | Payment → Dr CASH/Cr AR · Dr AP/Cr CASH; PARTIAL status recompute | ✅ |
| Accounting | Trial balance balanced=true at every step | ✅ |
| Accounting | P&L derived from journals (single source of truth) | ✅ |
| Accounting | Balance sheet: cash/bank ledger + AR/AP control accounts | ✅ |
| Accounting | Void on delete/cancel cascades to journal AND ledger mirrors | ✅ (fixed during audit) |
| Dashboard | KPIs cross-checked against books (cash 13,040 = 21,540−8,500) | ✅ 100% real |
| Sync | Offline expense → IndexedDB queue → chip "offline, 1 pending" | ✅ E2E |
| Sync | Back online → auto-drain → "synced, 0 pending" → row on server | ✅ E2E |
| Sync | clientUuid idempotency (sheets/expenses/income/invoices) | ✅ |
| Exports | 10 report kinds × PDF/XLSX/DOCX = **30/30 HTTP 200 + correct file types** | ✅ |
| Exports | PDF page numbers + repeated headers; XLSX frozen header rows | ✅ |
| History | Unified feed (sheets/expenses/income/journal) + audit log 29+ events | ✅ |
| Journal | Diary save + reminders w/ tones | ✅ |
| Settings | PUT signatories/categories persisted | ✅ |
| Migration | MineSheet JSON → legacy SheetEntry (2 rows tested) | ✅ |
| PWA | Manifest + SW shell cache + iOS icons | ✅ |
| Lint | `bun run lint` — 0 errors | ✅ |

## 3. Defects found & fixed during this audit
| # | Severity | Defect | Fix |
|---|----------|--------|-----|
| 1 | **Critical** | Sheet approval never posted journals (books missing largest daily cost) | Atomic transaction: status flip + `postSheetJournal` (Dr rent/challan, Cr AP) |
| 2 | **Critical** | `voidJournalForRef` left orphaned LedgerLine mirrors → cash double-count (+10,000) | Void cascades to ledger lines; all ledger queries filter `deletedAt` |
| 3 | **Critical** | Invoice issuance unposted; AR credited on receipt without Dr AR → negative AR | Accrual at issuance + repost on amount edit + void on cancel |
| 4 | **High** | P&L read only Expense/Income tables → silent omission of sheet costs | P&L now derives from journal entries w/ site attribution |
| 5 | **High** | EquipmentView stale tab state leaked "Add Operator" into Trucks view | Remount keys on view switch (also InvoicesView) |
| 6 | **High** | PDF export crashed on Unicode `−` (WinAnsi) | `pdfSafe()` sanitization at document boundary |
| 7 | **Medium** | LedgerLine had no soft-delete column | Schema + push + regenerate |
| 8 | **Medium** | P11 offline queue missing | IndexedDB queue + drain engine + sync manager UI |

## 4. Known limitations (not defects)
- Sheet PDF/XLSX/DOCX export (`/api/reports/sheet-export`) requires `date`+`siteId` params from the sheet view — verified working from UI path.
- 2FA verified at unit level; full authenticator-app E2E not performed in sandbox (no TOTP app available).
- Attachment uploads (receipts) are schema-ready (Attachment BLOB model) but UI hookup is scheduled post-deploy.

## 5. Production verification (live, amnm-app.vercel.app)
| Check | Result |
|-------|--------|
| Deployment live (root 200, SW+manifest served) | ✅ |
| Turso connected (diag: hasTursoUrl/Token ✓, isVercel ✓) | ✅ |
| One-time bootstrap w/ SETUP_SECRET → Supreme Owner created | ✅ |
| Live golden path: fleet 201 → sheet 201 → approve 200 → journal on Turso **balanced** (Dr 30,000+5,250 / Cr AP 35,250) | ✅ |
| Live dashboard KPIs = books (AP 35,250; 15 trips; 9h; 150t) | ✅ |
| Desktop + mobile (390×844) renders incl. bottom nav | ✅ |
| Demo data purged after verification (books balanced at zero, fleet+rates kept) | ✅ |

### Live defect found & fixed during production E2E
| # | Severity | Defect | Fix |
|---|----------|--------|-----|
| 9 | **Critical** | Turso `LedgerLine` lacked `deletedAt` (schema drift local→cloud) → dashboard 500 | Column added + `scripts/sync-schema-turso.ts` drift-repair tool (tables/columns/indexes, data-preserving) |
| 10 | **High** | Dashboard AP/AR ignored sheet accruals (showed 0 vs books 35,250) | KPIs now take max(invoice-table, journal control-account net) |
| 11 | **High** | Sheet DELETE left approval accrual on the books | Delete now voids journal + ledger mirrors atomically |

## 6. Verdict
**PASS — VERIFIED IN PRODUCTION.** Zero critical/high defects outstanding.
Live URL: https://amnm-app.vercel.app (note: amnm.vercel.app is owned by another Vercel account — globally unavailable; closest clean domain chosen)
