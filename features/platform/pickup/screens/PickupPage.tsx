import Link from 'next/link';
import { PlatformWorkflowNav } from '@/features/platform/components/PlatformWorkflowNav';
import { PlatformPageLinks, type PlatformPagination } from '@/features/platform/components/PlatformPageLinks';
import { PlatformErrorState, PlatformMetricGrid, PlatformPage, PlatformToolbar, platformButton, platformHref, queryValue } from '@/features/platform/components/PlatformPrimitives';
import PickupOperationsClient from '@/features/platform/pickup/components/PickupOperationsClient';
import { parsePageParam } from '@/features/platform/lib/pageParams';
import { platformProjections } from '@/features/platform/lib/platformProjections';
import { storeClock } from '@/features/platform/lib/format';
import { getStore } from '@/features/storefront/lib/data/store';

const PATH = '/dashboard/platform/pickup';

function pickupRetryHref(params: Record<string, string | string[] | undefined>, search: string) {
  // pageArgs trims, then takes 100 UTF-16 units. Re-entry must not trim a
  // significant final space or replace a split surrogate with U+FFFD.
  const q = search.slice(0, 100);
  if (new URLSearchParams({ q }).get('q')?.trim() !== q) return undefined;

  const slots = queryValue(params, 'slots');
  const sort = queryValue(params, 'slotSort');
  const page = (key: string) => {
    const raw = queryValue(params, key).trim();
    const value = parsePageParam(raw);
    // The parser also returns 1 for missing and invalid input.
    return value > 1 || /^0{0,5}1$/.test(raw) ? String(value) : undefined;
  };
  return platformHref(PATH, {
    q,
    slots: ['all', 'open', 'closed', 'pressure'].includes(slots) ? slots : undefined,
    slotSort: ['date', 'pressure', 'capacity'].includes(sort) ? sort : undefined,
    arrivalPage: page('arrivalPage'),
    stagedPage: page('stagedPage'),
    slotPage: page('slotPage'),
  });
}

function queuePager(pagination: PlatformPagination, pageParam: 'arrivalPage' | 'stagedPage' | 'slotPage',
  collection: string, rows: number, params: Record<string, string | string[] | undefined>) {
  const { page } = pagination;
  const counts = pagination.collections[collection];
  // Rows and counts are read separately. Keep any returned rows, even past the reported end.
  if (counts && page > counts.totalPages && rows) return null;
  if (counts && !rows && (counts.total > 0 || page > counts.totalPages)) {
    const { q, slots, slotSort, arrivalPage, stagedPage, slotPage } = params;
    const href = platformHref(PATH, { q, slots, slotSort, arrivalPage, stagedPage, slotPage }, { [pageParam]: '1' });
    return (
      <div className="flex items-center gap-3 border-t px-4 py-3 text-sm">
        {counts.total === 0 ? <span>0 matching</span> : null}
        {page === 1 ? (
          <a href={href} className={platformButton('secondary', 'sm')}>Reload page</a>
        ) : (
          <Link href={href} scroll={false} className={platformButton('secondary', 'sm')}>Go to page 1</Link>
        )}
      </div>
    );
  }
  return <PlatformPageLinks pagination={pagination} path={PATH} searchParams={params} pageParam={pageParam} />;
}

export async function PickupPage({searchParams}: {searchParams?: Promise<Record<string,string|string[]|undefined>> | Record<string,string|string[]|undefined>} = {}) {
  const params = searchParams ? await searchParams : {};
  const q = queryValue(params, 'q').trim();
  let data: Awaited<ReturnType<typeof platformProjections.pickup>> = null;
  let loadError: string | null = null;
  // Each queue's search, filter, sort and page run on the server.
  try {
    data = await platformProjections.pickup({
      search: q, arrivalPage: parsePageParam(params.arrivalPage), stagedPage: parsePageParam(params.stagedPage), slotPage: parsePageParam(params.slotPage),
      slotView: queryValue(params, 'slots'), slotSort: queryValue(params, 'slotSort'),
    });
  } catch (error) { loadError = error instanceof Error ? error.message : 'Unable to load pickup.'; }
  // The pickup projection does not carry the Store timezone; the public store settings do.
  const timezone = await getStore().then((store) => store.timezone || null).catch(() => null);
  const summary = data?.summary;
  const retryHref = loadError || !data ? pickupRetryHref(params, q) : undefined;

  return (
    <PlatformPage
      title="Pickup & curbside"
      breadcrumb="Pickup"
      description="Hand off to arrived customers first, then watch staged orders, slot capacity and parking."
      actions={<PlatformWorkflowNav current="pickup" />}
    >
      {summary ? <PlatformMetricGrid metrics={[
        { label: 'Customers waiting', value: summary.waiting, note: 'Checked in for curbside handoff', tone: summary.waiting ? 'critical' : 'default' },
        { label: 'Ready for pickup', value: summary.staged, note: 'Packed and staged as ready' },
        { label: 'Open order capacity', value: summary.openCapacity, note: `Across open slots · ${summary.highPressureSlots} busy`, tone: summary.highPressureSlots ? 'warning' : 'default' },
        { label: 'Parking spots in use', value: `${summary.parkingInUse}/${summary.parkingSpots}`, note: 'Occupied or closed', tone: summary.parkingSpots && summary.parkingInUse === summary.parkingSpots ? 'warning' : 'default' },
      ]} /> : null}
      {loadError || !data ? (
        <PlatformErrorState
          description={retryHref ? (loadError || 'Pickup could not be loaded.') : 'This search can’t be retried exactly. Shorten the search and try again.'}
          retryHref={retryHref}
        />
      ) : <>
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs [&>form]:border-b-0">
          <PlatformToolbar path={PATH} search={q} searchPlaceholder="Order number, customer email, spot, vehicle, or slot date/time"
            preserve={{ slots: queryValue(params, 'slots'), slotSort: queryValue(params, 'slotSort') }} />
        </div>
        <PickupOperationsClient
          slots={data.pickupSlots}
          clock={timezone ? storeClock(timezone) : null}
          parkingSpots={data.parkingSpots}
          occupiedSpotIds={data.occupiedSpotIds}
          waitingOrders={data.arrivals}
          readyOrders={data.stagedOrders}
          waitingTotal={data.pagination.collections.arrivals?.total ?? data.arrivals.length}
          readyTotal={data.stagedPagination.collections.staged?.total ?? data.stagedOrders.length}
          slotTotal={data.slotPagination.collections.pickupSlots?.total ?? data.pickupSlots.length}
          search={q}
          slotView={data.slotView}
          slotSort={data.slotSort}
          params={params}
          arrivalPager={queuePager(data.pagination, 'arrivalPage', 'arrivals', data.arrivals.length, params)}
          stagedPager={queuePager(data.stagedPagination, 'stagedPage', 'staged', data.stagedOrders.length, params)}
          slotPager={queuePager(data.slotPagination, 'slotPage', 'pickupSlots', data.pickupSlots.length, params)}
        />
      </>}
    </PlatformPage>
  );
}

export default PickupPage;
