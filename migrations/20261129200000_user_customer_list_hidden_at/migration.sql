-- Staff can take a check or duplicate shopper account off the Customers list without deleting it.
ALTER TABLE "User" ADD COLUMN "customerListHiddenAt" TIMESTAMP(3);
