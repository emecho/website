# Emecho Website

Responsive customer website and administrator console for Emecho's vehicle-service network.

## Run locally

Serve this directory over HTTP (for example, on port `8765`) and run the shared API from `fastify-backend` on port `3000`. The website keeps its OpenStreetMap-based garage search on-page.

The customer experience supports nearby service discovery, customer registration/sign-in, authenticated service requests, request history with timelines, quote/invoice tracking, and in-app messaging with an assigned garage. Messaging becomes available after garage acceptance. The admin console is a multi-page workspace: `admin.html` (overview), `admin-operations.html`, `admin-network.html`, `admin-inventory.html`, and `admin-governance.html`. Pages share the API session and navigation; administrator access is enforced by the API, not by hiding the pages.

For manual local checks, start the API with `npm run dev`. On `localhost`, `127.0.0.1`, or `::1`, the customer site and admin console automatically use their synthetic development roles. Otherwise, sign-in remains required. The bypass is loopback-only and must never be enabled for production.

## API configuration

Both website scripts default to `http://127.0.0.1:3000` only on loopback. On a hosted site they default to the site's HTTPS origin, so production hosting must reverse-proxy `/api`+-+ to the backend. If the API uses a separate host, set `window.EMECHO_API_URL` to its HTTPS origin before loading the scripts. Both clients reject non-HTTPS API endpoints outside loopback. Add the website's exact HTTPS origin to the API's `EMECHO_WEB_ORIGINS` allowlist.

Customer and administrator bearer tokens are held in browser session storage and cleared on sign-out. The admin console accepts an administrator email or username, identifies superusers after sign-in, and lets an administrator designate an existing admin account as superuser. Do not place administrator bootstrap secrets in website files. See the backend README for first-superuser setup and deployment limitations.
