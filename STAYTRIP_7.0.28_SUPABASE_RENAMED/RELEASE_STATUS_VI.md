# GLOBAL HOME 7.0.28 — Release preparation package

## Completed in this package
- Replaced the three standalone legal HTML pages in `github-pages/` and mirrored them in `public/`.
- Filled app/operator/email/effective date and removed the prior draft notes and email placeholders.
- Updated `mobile/app.json` with the three GitHub Pages URLs.
- Added the supplied villa-and-palm-trees photo as `mobile/assets/home-header.jpg`.
- Updated the native header to use `ImageBackground` with `resizeMode="cover"`, a dark overlay and flex constraints to prevent the brand text and language selector colliding.
- Reworked `supabase/schema.sql` with RLS, owner-scoped listing/image access, reports and profile creation.

## Critical production blockers — do not treat this archive as EAS-production-ready
1. The supplied `Project URL: https://supabase.co` is only the Supabase domain, not a project URL. Obtain the exact URL from Supabase Dashboard > Project Settings > API, e.g. `https://<project-ref>.supabase.co`.
2. The app's `mobile/App.js` still calls the legacy `/api/...` cookie backend for its main screen flows. `mobile/lib/supabase.js` is an adapter, not a full screen-level migration. Do not claim all application features are backed by Supabase.
3. `mobile/app.json` still has the legacy `apiBaseUrl` placeholder. It cannot be replaced with the Supabase project URL because it expects the original REST API contract.
4. The SQL is provided for the Supabase project, but it has not been executed against your project. The account deletion Edge Function must be deployed with server-side secrets, then tested.
5. The 24-hour report handling language is an operational commitment. The schema sets `review_due_at`; it does not create a staffed moderation process or automatically resolve reports.
6. No EAS production build has been run. Configure production environment variables, complete the migration, run end-to-end tests, and review store disclosures first.

## Supabase configuration
- Paste `supabase/schema.sql` into the SQL Editor of the correct Supabase project.
- Set `EXPO_PUBLIC_SUPABASE_URL` to the project-specific URL and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the supplied publishable key in EAS environment variables.
- Never expose `service_role` or secret keys in Expo variables, mobile source, or Git.
- Deploy `supabase/functions/delete-account` with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` as server-side Edge Function secrets.
- Test deletion with a disposable account and verify Auth user, profile, listings, reports, blocks and Storage objects are removed.

## Legal note
As of 15/12/2026, the legal pages refer to the Personal Data Protection Law 91/2025/QH15 and Decree 356/2025/ND-CP, which took effect on 01/01/2026. Decree 13/2023/ND-CP is no longer the current standalone governing decree from that date. Have Vietnamese counsel review the final disclosures against the actual processors, hosting regions, cross-border transfers and app functionality before store submission.
