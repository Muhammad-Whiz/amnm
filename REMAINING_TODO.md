# REMAINING TODO — post-deploy hardening
Priority-ordered; nothing here blocks production use.

1. **Receipt attachments UI** — Attachment model (BLOB) ready; wire upload control into Expense editor.
2. **TOTP authenticator E2E** — verify QR enrolment with Google Authenticator/Authy on a real device.
3. **Conflict resolution UX** — server records SyncRecord rows for conflicting writes; surface a resolver view (currently queued errors show in Sync manager).
4. **Multi-user roles** — Role/PermissionOverride models ready; add role editor when Abdullah hires clerks.
5. **Push notifications** — Web Push for reminders on closed PWA (tones already work in-app).
6. **Backups** — scheduled `turso db dump` (weekly) to cold storage.
7. **Turso token rotation** — rotate `TURSO_AUTH_TOKEN` after initial deployment; store only in Vercel env.
