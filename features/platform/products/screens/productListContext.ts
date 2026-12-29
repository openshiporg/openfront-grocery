import { queryValue, type PlatformSearchParams } from '@/features/platform/components/PlatformPrimitives';
import { parsePageParam } from '@/features/platform/lib/pageParams';

// Only known list settings travel to the editor. A search page has no meaning
// without its search text, which stays on the directory URL.
export function productListContext(params: PlatformSearchParams) {
  const query = new URLSearchParams();
  const filter = queryValue(params, 'filter');
  if (['draft', 'published', 'archived'].includes(filter)) query.set('filter', filter);
  if (queryValue(params, 'sort') === 'title') query.set('sort', 'title');
  const page = parsePageParam(params.page);
  if (page > 1 && !queryValue(params, 'q').trim()) query.set('page', String(page));
  return query.size ? '?' + query : '';
}
