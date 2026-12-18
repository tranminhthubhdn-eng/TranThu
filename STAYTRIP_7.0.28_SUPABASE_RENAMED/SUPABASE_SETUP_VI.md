# StayTrip 7.0.28 — Supabase integration package

## Important status
This package adds:
- Public legal HTML pages in `github-pages/` and mirrors them under `public/`.
- A Supabase Postgres schema with RLS policies and a `listing-images` Storage bucket.
- A Supabase Edge Function that removes the authenticated user’s Storage objects and then deletes the Auth user (FK cascades remove linked profile/listings/reports/blocks).
- A React Native Supabase client adapter in `mobile/lib/supabase.js` for sign-up/sign-in, listing reads/writes, image upload, reports, blocks and account deletion.

**It does NOT silently replace the existing StayTrip server/API or migrate existing SQLite records.** The current app screen flow still uses the existing `/api/...` cookie-based backend. The adapter is a tested-in-source integration foundation; wiring every current mobile screen to it and migrating all existing backend capabilities (chat, booking, payments, verification, admin, etc.) is a separate migration. Do not claim production is live until that work and end-to-end tests are complete.

## A. Publish free legal pages with GitHub Pages
1. Create a separate GitHub repository (or use a repository you control). Do not delete/overwrite your existing 7.0.4 repo.
2. Upload the *contents* of the `github-pages/` folder to the repository root (not the folder as a nested folder).
3. GitHub repository > Settings > Pages.
4. Under Build and deployment, choose Deploy from a branch, select `main` and `/ (root)`, Save.
5. Wait for GitHub Pages to show the published URL. Project site URLs usually look like:
   `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPOSITORY/`
6. Test these exact pages in Safari:
   - `.../privacy.html`
   - `.../terms.html`
   - `.../delete-account.html`
7. Replace `[Điền email của bạn vào đây]` in all three HTML files with an email address you actively monitor, commit and wait for Pages to redeploy. Do not submit placeholder email to stores.

## B. Create Supabase project and configure
1. Create a project at https://supabase.com/dashboard and save the database password privately.
2. Open SQL Editor > New query. Paste all of `supabase/schema.sql` and Run.
3. Open Project Settings > API (or Connect). Copy Project URL and the Publishable key. A legacy `anon` key also works. **Never copy the `service_role` or `secret` key into the iPhone app, GitHub, or `.env` committed to source control.**
4. Copy `mobile/.env.example` to `mobile/.env`, then replace both values:
   `EXPO_PUBLIC_SUPABASE_URL=https://...supabase.co`
   `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...`
5. In terminal from `mobile/`, run:
   `npx expo install @supabase/supabase-js @react-native-async-storage/async-storage react-native-url-polyfill`
   Then `npx expo start`.
6. The adapter functions are in `mobile/lib/supabase.js`. The current app still calls the original API; the screen-level migration is not yet complete.

## C. Deploy true account deletion function
1. Install Supabase CLI and sign in on a computer (or use Supabase Dashboard Edge Functions editor).
2. Deploy `supabase/functions/delete-account/index.ts` as function name `delete-account`.
3. Configure Edge Function secrets using Supabase project URL, anon key and service role key as server-side secrets only. The function reads `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` from the function environment.
4. Keep JWT verification enabled. Test with a disposable user account and verify Auth user, profile/listing rows and `listing-images/<user-id>/` objects are removed.
5. Review object deletion pagination if users can store more than 1,000 files in the bucket.

## D. Public URLs to put in mobile/app.json
After GitHub Pages is published, fill:
- `extra.privacyPolicyUrl`: `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPOSITORY/privacy.html`
- `extra.termsOfUseUrl`: `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPOSITORY/terms.html`
- `extra.accountDeletionUrl`: `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPOSITORY/delete-account.html`

The values are intentionally blank until you have the actual GitHub Pages URL. Do not invent a URL.

## E. Production gate checklist
- [ ] Replace placeholder contact email.
- [ ] Publish and test all three legal URLs in Safari without login.
- [ ] Run schema SQL and verify RLS for anon/authenticated test users.
- [ ] Deploy and test Edge Function deletion including Storage objects.
- [ ] Wire existing mobile screens to this adapter or build a compatible server integration.
- [ ] Decide and implement moderation/admin review for reports and listing approval.
- [ ] Migrate existing SQLite data only after a backup and a reviewed mapping.
- [ ] Test signup, email confirmation, login, create listing, image upload, report, block and account deletion end-to-end.
- [ ] Set EAS production environment variables and only then run production builds.

Official references:
- Expo + Supabase: https://docs.expo.dev/guides/using-supabase/
- Supabase Expo quickstart: https://supabase.com/docs/guides/getting-started/quickstarts/expo-react-native
- Supabase RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase user deletion: https://supabase.com/docs/guides/auth/managing-user-data
- GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
