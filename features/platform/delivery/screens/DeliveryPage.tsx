import { PlatformWorkflowNav } from '@/features/platform/components/PlatformWorkflowNav';
import { PlatformPageLinks } from '@/features/platform/components/PlatformPageLinks';
import { PlatformErrorState, PlatformMetricGrid, PlatformPage, PlatformToolbar, platformButton, platformHref, queryValue } from '@/features/platform/components/PlatformPrimitives';
import DeliveryOperationsClient from '@/features/platform/delivery/components/DeliveryOperationsClient';
import { parsePageParam } from '@/features/platform/lib/pageParams';
import { platformProjections } from '@/features/platform/lib/platformProjections';
import { storeClock } from '@/features/platform/lib/format';

const PATH = '/dashboard/platform/delivery';

// parsePageParam also returns 1 for invalid input. Only keep an explicitly valid page.
function retryPage(value: string) {
  const page = parsePageParam(value);
  return page > 1 || /^0{0,5}1$/.test(value.trim()) ? String(page) : undefined;
}

export async function DeliveryPage({searchParams}: {searchParams?: Promise<Record<string,string|string[]|undefined>> | Record<string,string|string[]|undefined>} = {}) {
  const params = searchParams ? await searchParams : {};
  const q = queryValue(params, 'q').trim();
  let data: Awaited<ReturnType<typeof platformProjections.delivery>> = null;
  let loadError: string | null = null;
  // Each queue's search, view, sort and page run on the server.
  try {
    data = await platformProjections.delivery({
      search: q, routeView: queryValue(params, 'routes'), routePage: parsePageParam(params.routePage),
      readyPage: parsePageParam(params.readyPage), slotPage: parsePageParam(params.slotPage),
      slotView: queryValue(params, 'slots'), slotSort: queryValue(params, 'slotSort'),
    });
  } catch (error) { loadError = error instanceof Error ? error.message : 'Unable to load delivery.'; }
  const summary = data?.summary;
  // pageArgs slices after trimming. A trailing space or split surrogate at
  // that boundary cannot survive URL serialization and the next read's trim.
  const retrySearch = q.slice(0, 100);
  const canRetry = new URLSearchParams({ q: retrySearch }).get('q')?.trim() === retrySearch;
  const retryChoice = (key: string, choices: string[]) => {
    const value = queryValue(params, key);
    return choices.includes(value) ? value : undefined;
  };

  return (
    <PlatformPage
      title="Delivery"
      description="Group packed orders into routes, assign a driver, record each stop and set slot capacity."
      actions={<PlatformWorkflowNav current="delivery" />}
    >
      {summary ? <PlatformMetricGrid metrics={[
        { label: 'Ready to route', value: summary.readyToRoute, note: 'Packed delivery orders without a route', tone: summary.readyToRoute ? 'warning' : 'default' },
        { label: 'Open routes', value: summary.openRoutes, note: `${summary.inProgress} on the road · ${summary.drivers} drivers` },
        { label: 'Open order capacity', value: summary.openCapacity, note: 'Across open upcoming slots' },
        { label: 'Busy slots', value: summary.highPressureSlots, note: 'At least 80% booked', tone: summary.highPressureSlots ? 'warning' : 'default' },
      ]} /> : null}
      {(loadError || !data) && !canRetry ? (
        <PlatformErrorState title="Delivery could not be loaded" description="This search can’t be retried exactly. Shorten the search and try again." />
      ) : loadError || !data ? (
        <div className="space-y-3">
          <PlatformErrorState description={loadError || 'Delivery could not be loaded.'} />
          <a className={platformButton('secondary', 'sm')} href={platformHref(PATH, {
            q: retrySearch,
            routes: retryChoice('routes', ['open', 'planning', 'in_progress', 'completed', 'all']),
            slots: retryChoice('slots', ['all', 'open', 'closed', 'pressure']),
            slotSort: retryChoice('slotSort', ['date', 'pressure', 'capacity']),
            readyPage: retryPage(queryValue(params, 'readyPage')),
            routePage: retryPage(queryValue(params, 'routePage')),
            slotPage: retryPage(queryValue(params, 'slotPage')),
          })}>Retry</a>
        </div>
      ) : <>
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs [&>form]:border-b-0">
          <PlatformToolbar path={PATH} search={q} searchPlaceholder="Order number, customer email, driver, or slot date/time"
            preserve={{ routes: queryValue(params, 'routes'), slots: queryValue(params, 'slots'), slotSort: queryValue(params, 'slotSort') }} />
        </div>
        <DeliveryOperationsClient
          key={JSON.stringify(params)}
          slots={data.deliverySlots}
          routes={data.deliveryRoutes}
          readyOrders={data.readyOrders}
          drivers={data.drivers}
          driversTruncated={data.driversTruncated}
          timezone={data.timezone}
          clock={storeClock(data.timezone)}
          search={q}
          routeView={data.routeView}
          routeViewCounts={data.routeViewCounts}
          slotView={data.slotView}
          slotSort={data.slotSort}
          readyTotal={data.readyPagination.collections.readyOrders?.total ?? data.readyOrders.length}
          slotTotal={data.slotPagination.collections.deliverySlots?.total ?? data.deliverySlots.length}
          params={params}
          readyPager={<PlatformPageLinks pagination={data.readyPagination} path={PATH} searchParams={params} pageParam="readyPage" />}
          slotPager={<PlatformPageLinks pagination={data.slotPagination} path={PATH} searchParams={params} pageParam="slotPage" />}
          routePager={<PlatformPageLinks pagination={data.pagination} path={PATH} searchParams={params} pageParam="routePage" />}
        />
      </>}
    </PlatformPage>
  );
}

export default DeliveryPage;
