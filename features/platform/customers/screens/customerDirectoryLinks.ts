import { queryValue, type PlatformSearchParams } from '@/features/platform/components/PlatformPrimitives';
import { parsePageParam } from '@/features/platform/lib/pageParams';

// Never put the directory search or a caller-provided return URL into a customer link.
// A page number only identifies a slice of the original result set.
export function customerDirectoryLinks(params: PlatformSearchParams, fromList: boolean) {
  const query = new URLSearchParams();
  const filter = queryValue(params, 'filter');
  const sort = queryValue(params, 'sort');
  if (['with_orders', 'without_orders', 'hidden'].includes(filter)) query.set('filter', filter);
  if (['name', 'oldest'].includes(sort)) query.set('sort', sort);
  const searched = Boolean(queryValue(params, 'q').trim()) || (!fromList && queryValue(params, 'searched') === '1');
  const page = parsePageParam(params.page);
  if (!searched && page > 1) query.set('page', String(page));
  const path = '/dashboard/platform/customers';
  const directory = query.size ? path + '?' + query : path;
  if (searched) query.set('searched', '1');
  const detail = (id: string) => path + '/' + encodeURIComponent(id) + (query.size ? '?' + query : '');
  return { directory, detail, searched };
}
