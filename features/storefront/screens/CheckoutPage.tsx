import { Metadata } from 'next';

import { retrieveCart } from '@/features/storefront/lib/data/cart';
import { getStore } from '@/features/storefront/lib/data/store';
import { getUser } from '@/features/storefront/lib/data/user';
import { getSavedAddresses } from '@/features/storefront/lib/data/addresses';
import { getCheckoutFulfillmentWindows } from '@/features/storefront/lib/data/delivery';
import { listPaymentProviders } from '@/features/storefront/lib/data/payment';
import { storefrontMetadata } from '@/features/storefront/lib/metadata';
import UrbanCheckout from '@/features/storefront/modules/urban/UrbanCheckout';
import { UrbanContainer, UrbanPageHeader, UrbanPageShell } from '@/features/storefront/modules/urban/UrbanPrimitives';

export const metadata: Metadata = storefrontMetadata({
  title: 'Checkout',
  description: 'Complete your grocery order.',
});

export async function CheckoutPage() {
  // Materialize/read availability once before the remaining independent reads.
  // The maintained runtime intentionally uses a one-connection pool, so two
  // concurrent rolling-availability transactions would be avoidable pressure.
  const fulfillment = await getCheckoutFulfillmentWindows();
  const [cart, user, paymentProviders, store] = await Promise.all([
    retrieveCart({ throwOnError: true }),
    getUser(),
    listPaymentProviders(),
    getStore(),
  ]);
  const savedAddresses = user ? (await getSavedAddresses()).addresses : [];

  return (
    <UrbanPageShell>
      <UrbanContainer className="space-y-6 py-7 sm:space-y-8 sm:py-10">
        <UrbanPageHeader
          breadcrumb={[{ label: 'Home', href: '/' }, { label: 'Cart', href: '/cart' }, { label: 'Checkout' }]}
          title="Checkout"
          description="Pick a delivery or pickup time, confirm your details, then review the estimate before you pay."
        />
        <UrbanCheckout
          storeAddress={store.address}
          timezone={store.timezone}
          deliveryOffered={Boolean(store.deliveryPostalPrefixes?.length)}
          cart={cart}
          user={user}
          savedAddresses={savedAddresses}
          paymentProviders={paymentProviders}
          deliveryWindows={fulfillment.deliveryWindows}
          pickupWindows={fulfillment.pickupWindows}
        />
      </UrbanContainer>
    </UrbanPageShell>
  );
}
