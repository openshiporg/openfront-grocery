-- Align live with schema.prisma (card #381). Additive / loosening only; no rows touched.
-- The four unique indexes (DeliverySlot/PickupSlot window, Notification/SubstitutionPreference user)
-- already exist from 20261108150000_invariants_stock_slots_coupons; they are now declared in the schema.
-- PaymentRefund.requestedBy: provider-origin refunds (payment webhook) have no human requester and the
-- code creates them without one, so the column must accept NULL. The FK stays ON DELETE RESTRICT.
ALTER TABLE "PaymentRefund" ALTER COLUMN "requestedBy" DROP NOT NULL;
