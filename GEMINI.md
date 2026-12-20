# Workspace Rules — Farmstay Operations PWA

## Stack & Target
- **Stack:** React, Vite, TypeScript, Tailwind CSS, Supabase (Auth, Postgres, RLS, Edge Functions).
- **Target:** Mobile-first internal PWA (`375px–430px` primary viewport) configured with `"display": "standalone"`, safe-area insets, and `<meta name="robots" content="noindex, nofollow" />`.
- **UI:** Always read and follow `DESIGN.md` before creating or modifying any component.

## Non-Negotiable Guardrails
- **Shared Database:** This Supabase project also powers our live public customer website. **NEVER alter, drop, rename, or modify the existing `properties` table.**
- **Security & Roles:** Enforce access control (`booking_manager` vs `ceo`) at the database level with Supabase Row Level Security (RLS)—never rely on frontend hiding alone.
- **No Public Signups:** Internal tool only; do not build public registration screens.
- **Secrets:** Never place third-party OAuth credentials or private keys in frontend code. Use `import.meta.env.VITE_*` for public Supabase config and Supabase Edge Functions for private API calls.
- **Data Integrity:** Always handle atomic sequences (like booking IDs) in Postgres, never on the client.

## Workflow & Code Standards
- Only implement what is requested in the current prompt—do not scaffold future phases early.
- Keep components modular (`src/components/`, `src/pages/`, `src/lib/`, `src/types/`).
- Output every database schema or policy change as a reviewable SQL file in `supabase/migrations/`.