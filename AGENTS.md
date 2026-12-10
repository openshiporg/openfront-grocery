# Agent rules

NEVER build outbox/texting/email notification machinery or cron/worker services. External events = Openfront Commerce webhooks (features/webhooks) only.

No timers, cron or workers: anything time-based (expiry, timeouts, overdue) is computed on read, on page load, or by a staff button.

## Where things live
- **Models** (Keystone lists): `features/keystone/models/*.ts`, registered in `models/index.ts`. Every record carries a `store`; money is integer cents; stock is lots (`InventoryLot`) with movements in `InventoryMovement`.
- **Mutations** (money, stock and state changes): `features/keystone/mutations/*.ts`, registered in `mutations/index.ts`. Refusals the operator must read use `publicError()` (`features/keystone/lib/publicError.ts`); a plain `Error` is masked as "Unexpected error" in production.
- **Access**: `features/keystone/access.ts` (`requireFreshCapability`, role capabilities); staff roles are manager, order-desk, inventory, dispatcher, floor-staff.
- **Staff screens**: `features/platform/<area>/` (screens, components, actions). Routes in `app/dashboard/(admin)/`. Storefront: `features/storefront`.
- **Main workflows**: checkout (`CheckoutAttempt`, Stripe adapter in `features/integrations`) -> pick/finalize/pack (`features/platform/fulfillment`) -> pickup handoff (`pickup`) or route dispatch (`delivery`) -> refund (`payments/refundActions.ts`); purchasing and receiving (`purchasing`, `inventory`) feed lots.

## Add a feature
Add the model in `features/keystone/models`, the mutation in `mutations`, the screen in `features/platform/<area>`, a test in `tests/`. Keep time-based rules computed on read.

## Run and migrate
`npm run dev` (builds, migrates, serves). Schema change: `npm run migrate:gen`, commit `migrations/`; deploy applies `npm run migrate`. Use the shared scratch database, never a live one.
