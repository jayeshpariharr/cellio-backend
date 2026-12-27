# Cellio Backend (`cellio-backend`)

Shared authoritative modular monolith API powering:
- Consumer Website (`local-electronics-prototype`)
- Business Website (`cellio-business`)
- Consumer Mobile App (`cellio-consumer-app`)
- Business Mobile App (`cellio-business-app`)
- Internal Operations Admin (`cellio-admin`)

> **Public Repo Safety Notice:** Contains zero real credentials, zero customer PII, and zero confidential merchant records. Configure `CELLIO_JWT_SECRET` and `DATABASE_URL` exclusively via environment variables.

## Run Locally (Zero External Dependencies)
```bash
node src/server.js
# Listening on http://localhost:4000/api/v1/health
```

## Run Integration Tests
```bash
node --test tests/backend.test.js
```

## Production Database Migration
Apply `db/migrations/001_initial_schema.sql` to PostgreSQL 15+ and bind the production repository adapter (`pg`).
See `contracts/openapi.yaml` and `contracts/types.d.ts` for versioned API contracts.

## Authoritative Guarantees
- **Prices & Wholesale Slabs:** Server computes totals from canonical DB slabs; client-supplied totals are ignored.
- **Stock & Reservations:** Atomic check + idempotency key; last sold unit auto-marks listing unavailable.
- **Public Projection:** Strips `purchaseCost`, margins, full `imei1`/`imei2`, supplier identity, and private contacts.
- **C2B Anti-Bypass:** KYB-gated bidding + contact-leak blocker (`hasContactLeak()`).
- **Repair Integrity:** Single spare-part deduction, duplicate-invoice guard, water-damage `0`-day warranty default.
- **RBAC & Tenant Isolation:** 15 roles × 13 capabilities; cross-tenant access returns `403`; admin routes strictly gated.
- **Immutable Audit Trail:** Append-only audit events recorded for every commercial & administrative mutation.
