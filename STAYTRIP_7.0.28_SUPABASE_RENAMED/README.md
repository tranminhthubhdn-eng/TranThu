# StayTrip 7.0.26 — Maintenance and test-isolation update

StayTrip is a multilingual marketplace MVP for property, accommodation, travel tickets, travel companies, tours and cruises. This maintenance update preserves existing application workflows and user interface. It changes only when the native image-processing module is loaded, so backend modules and non-image tests can be imported without initializing the native image dependency.

## Run locally

Requirements: Node.js 22.9.0 or newer.

```sh
npm ci
cp .env.example .env
npm start
```

For a local-only Docker smoke check (binds to loopback, not public network):

```sh
docker build -t global-home:7.0.26 .
docker run --name global-home -p 127.0.0.1:3000:3000 --env-file .env -e NODE_ENV=development global-home:7.0.26
```

This is not a production deployment recipe. For production, use the included Compose and Caddy templates, configure the real HTTPS origin and trusted proxy, and persist the database and uploaded images.

## Approved categories (7.0.26)

The shared category source is `public/categories.js`. Its ten categories are: Rental rooms; Apartments & homes; Hotels; Restaurants; Offices & commercial spaces; Resorts & villas; Homestays; Train & flight tickets; Travel companies; Tours & cruises. The same resolver is used by Web and the React Native app for iOS/Android. Ten category image assets are stored in `public/category-assets/`. Legacy apartment, house, hostel, commercial-space, resort and villa listing types are mapped into the closest current category. Archived land listings remain readable/searchable as old records but are not exposed as a current category.

## Localization

Web and native clients share `public/i18n.js`. The locale picker includes 26 complete UI dictionaries. The automatic translation provider remains separately configured and consent-gated; complete UI dictionaries do not mean external listing/chat translation is enabled.

Run `npm run i18n:audit` for the locale audit and `npm test` for the full automated test suite.

## Environment and deployment

Copy `.env.example` to `.env` and replace every production placeholder with unique values. `PUBLIC_DOMAIN` is used by Caddy; `PUBLIC_ORIGIN` is the exact public HTTPS origin validated by the application. In production, configure `EMAIL_WEBHOOK_URL` and `EMAIL_WEBHOOK_SECRET` for registration/verification email delivery, and set `TRUST_PROXY=true` only when deployed behind the trusted reverse proxy. Never commit `.env` or real credentials.

## Maintenance update

- Preserved existing UI, routes, product functions and integrations.
- Synchronized release version 7.0.26 across backend health response, package metadata, Expo metadata and version-pinned tests.
- Changed `sharp` loading to occur only when actual image processing is requested. This prevents a missing native image module from blocking imports and non-image API tests; image upload still requires the real `sharp` dependency.
- Retained public API rate limits, image validation, metadata stripping, owner-only media controls and existing image pipeline behavior.

## Verification limitations

The source tree passes JavaScript syntax checks and the 26-locale structural audit. After restoring the ten approved categories, the full test command reports 139 passed, 0 failed and 4 explicitly skipped tests. The skipped tests exercise the real `sharp` image pipeline (WebP re-encoding, metadata removal, corrupt/MIME-mismatch/animated input, EXIF orientation and maximum dimensions). The HTTP smoke test ran, but its valid image-upload integration subsection was explicitly bypassed because the real `sharp` package is unavailable. No fake native module was used. Backup and isolated restore drill passed against a temporary test database.

`mobile/package-lock.json` is still absent; the configuration audit reports this outstanding reproducible-install issue. Offline lockfile generation failed because Expo metadata is not cached, and no lockfile has been fabricated. No Expo Doctor run, iOS/Android build, physical-device QA, production deployment, live provider verification, independent penetration test, native-speaker review or country-specific legal review is claimed. This is not a production release certification.