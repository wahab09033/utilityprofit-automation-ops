# Utility Profit Automation Ops

Playwright browser automation failure triage, server-side idempotency retry guard, and embedded PM software verification feed built for Utility Profit (AppFolio, Buildium, RentVine, RentManager, Propertyware, Entrata).

## Features
- **Playwright Failure Triage (`/api/traces`):** Classifies recorded utility portal runs into DOM Selector Drift, Portal API Timeout, and Verified Setups with step traces and resilient Playwright fix diffs.
- **Idempotency & Retry Guard (`/api/idempotency/dispatch`, `/api/idempotency/reset`):** Enforces deterministic move-in keys so network timeouts return `HTTP 409 Conflict` on duplicate retries instead of submitting duplicate utility orders.
- **PM Verification Feed (`/api/pmsync`):** Tracks verified account numbers and proof-of-purchase PDFs pushed back to PM dashboards.
- **Security Controls:** Strict CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, payload size caps, rate limiting, and prototype-pollution rejection.

## Local Run & Tests
```bash
npm test
npm start
```
