# Emecho Website

Responsive customer website and administrator console for Emecho's vehicle-service network.

## Run locally

Serve this directory over HTTP (for example, on port `8765`) and run the shared API from `fastify-backend` on port `3000`. The website keeps its OpenStreetMap-based garage search on-page.

The customer experience supports nearby service discovery, customer registration/sign-in, authenticated service requests, and request tracking. `admin.html` provides a sign-in protected network operations dashboard; admin access is enforced by the API, not by hiding the page.

## API configuration

Both website scripts default to `http://127.0.0.1:3000`. Before loading `js/emecho.js` and `js/emecho-admin.js`, deployments can set `window.EMECHO_API_URL` to the HTTPS API origin. Add the website's exact HTTPS origin to the API's `EMECHO_WEB_ORIGINS` allowlist.

Customer and administrator bearer tokens are held in browser session storage and cleared on sign-out. The admin console accepts an administrator email or username, identifies superusers after sign-in, and lets an administrator designate an existing admin account as superuser. Do not place administrator bootstrap secrets in website files. See the backend README for first-superuser setup and deployment limitations.
