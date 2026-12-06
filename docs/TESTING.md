# Testing & Quality Assurance Guide

## Automated Test Suite
Run all unit, billing-engine, SQL verification, and HTTP integration tests:

```bash
npm run db:verify
npm run typecheck
npm run build
npm test
```

## Scenario Coverage Matrix (Section 20)
| Scenario | Automated Test / Verification Method |
| --- | --- |
| **1. Full Lifecycle** (QR -> Order -> Manager -> Kitchen -> Ready -> Bill -> Counter Pay -> PDF -> Close) | `apps/api/tests/api.integration.test.ts` |
| **2. Multi-Table Simultaneous Isolation** | `apps/api/tests/api.integration.test.ts` + concurrency test |
| **3. Multi-Order Running Tab** | `apps/api/tests/api.integration.test.ts` + `packages/shared/tests/billing.test.ts` |
| **4. Partial Counter Payment + Overpayment Prevention** | `apps/api/tests/api.integration.test.ts` |
| **5. Multi-Station Partial Readiness Aggregation** | `packages/shared/tests/billing.test.ts` + `api.integration.test.ts` |
| **6. Reconnect & Idempotency Deduplication** | `api.integration.test.ts` + Customer SSE `onopen` re-sync |
| **7. Cross-Table Order & PDF Access Denial** | `api.integration.test.ts` (`403 CROSS_TABLE_ACCESS_DENIED`) + RLS |
| **8. Mid-Cart Dish Price Change Detection** | `packages/shared/tests/billing.test.ts` + `api.integration.test.ts` (`409`) |
| **9. Responsive Mobile / Tablet / Desktop UI** | Tailwind responsive grids & mobile bottom-sheet cart in `apps/web` |
| **10. Concurrent Ordering Load** | Parallel `Promise.all` burst test in `api.integration.test.ts` |
| **11. Zero Online Payment Gateway Guarantee** | `verify-sql.mjs` + `api.integration.test.ts` + static codebase audit |
| **12. RBAC & Staff Authorization** | `api.integration.test.ts` (`401` & `403 FORBIDDEN_ROLE` for Chef/Manager/Customer) |
