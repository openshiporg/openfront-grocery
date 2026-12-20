import type { Metadata } from 'next';
import Link from 'next/link';
import { RigelModeToggle, RigelSlotHeading, RigelSlotList } from '../modules/rigel/RigelFulfillment';
import { notFound } from 'next/navigation';
import { getProductByHandle } from '../lib/data/products';
import { getShoppingLists } from '../lib/data/lists';
import { getUser } from '../lib/data/user';
import { storefrontMetadata } from '../lib/metadata';
import { catalogPageHref, parseCatalogPage } from '../lib/catalogPagination';
import { nutritionFacts } from '../lib/nutritionFacts';
import ProductActions from '../modules/products/components/product-actions';
import { ArrowRight, Leaf } from 'lucide-react';
import { UrbanBreadcrumb, UrbanContainer, UrbanPageShell, UrbanPrice, UrbanProductArtwork, formatMoney, perUnitLabel } from '../modules/urban/UrbanPrimitives';

type Props = { params: Promise<{ slug: string; countryCode?: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> };
function plainDescription(description: unknown): string {
  if (typeof description === 'string') return description;
  if (Array.isArray(description)) return description.map(plainDescription).filter(Boolean).join(' ');
  if (description && typeof description === 'object') {
    const node = description as { text?: unknown; children?: unknown; document?: unknown };
    return plainDescription(node.text || node.children || node.document);
  }
  return '';
}
function siteOrigin() {
  try { return process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).origin : null; } catch { return null; }
}
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { slug } = await props.params;
  const product = await getProductByHandle(slug);
  if (!product) notFound();
  const description = plainDescription(product.description) || `Shop ${product.name}.`;
  const image = product.imageUrl || product.thumbnailUrl;
  const origin = siteOrigin();
  return {
    ...storefrontMetadata({ title: product.name, description, canonical: `/products/${slug}` }),
    // Same shape as E-commerce's product metadata; image URLs are made absolute against the store origin.
    openGraph: {
      title: product.name,
      description,
      ...(origin ? { url: new URL(`/products/${slug}`, origin).toString() } : {}),
      images: image && (origin || /^https?:\/\//.test(image)) ? [new URL(image, origin || undefined).toString()] : [],
    },
  };
}
export async function ProductPage(props: Props) {
  const { slug } = await props.params;
  const [product, user, shoppingLists] = await Promise.all([getProductByHandle(slug), getUser(), getShoppingLists()]);
  if (!product) notFound();
  const query = await props.searchParams;
  const scalar = (key: string) => typeof query?.[key] === 'string' ? query[key] : undefined;
  const shopHref = catalogPageHref('/products', {
    department: scalar('department'), sort: scalar('sort'), search: scalar('search'),
    availability: scalar('availability'), organic: scalar('organic'),
  }, parseCatalogPage(scalar('page')));
  const measured = ['weight', 'volume'].includes(product.pricingMethod || '');
  const hasSavings = typeof product.compareAtPrice === 'number' && product.compareAtPrice > product.price;
  const description = plainDescription(product.description);
  const facts = nutritionFacts(product.nutrition as Record<string, unknown> | null | undefined);
  const nutrition = facts && (facts.rows.length || facts.servingSize) ? facts : null;
  return <UrbanPageShell><UrbanContainer className="space-y-10 py-2 sm:space-y-16 sm:py-8">
    <div className="space-y-2 sm:space-y-5">
      <UrbanBreadcrumb items={[{ label: 'Home', href: '/' }, { label: 'Shop', href: shopHref }, ...(product.department ? [{ label: product.department.name, href: `/departments/${product.department.handle}` }] : []), { label: product.name }]} />
      <section className="grid items-start gap-2 sm:gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-10">
        <div className="relative overflow-hidden rounded-[var(--sf-radius-lg)] bg-[var(--sf-paper-3)] md:sticky md:top-[calc(var(--sf-header-offset)+1rem)]">
          <div className="aspect-[5/4] sm:aspect-square"><UrbanProductArtwork product={product} eager /></div>
          <div className="absolute left-4 top-4 flex flex-wrap gap-2">
            {product.organicCertified ? <span className="inline-flex items-center gap-1 rounded-full bg-[var(--sf-card)] px-3 py-1.5 text-xs font-bold text-[var(--sf-sage)] shadow-[var(--sf-shadow-1)]"><Leaf className="h-3.5 w-3.5" aria-hidden="true" />Organic</span> : null}
            {product.isPerishable ? <span className="inline-flex items-center gap-1 rounded-full bg-[var(--sf-card)] px-3 py-1.5 text-xs font-bold text-[var(--sf-info)] shadow-[var(--sf-shadow-1)]">Perishable</span> : null}
          </div>
        </div>
        <div className="min-w-0">
          {product.department ? <Link prefetch={false} href={`/departments/${product.department.handle}`} className="sf-eyebrow inline-flex min-h-11 items-center hover:underline">{product.department.name}</Link> : null}
          <h1 className="rg-product-title mt-1">{product.name}</h1>
          {description ? <p className="mt-3 whitespace-pre-line leading-6 text-[var(--sf-ink-muted)]">{description}</p> : null}
          {product.variantLabel ? <p className="mt-2 text-[0.9375rem] text-[var(--sf-ink-muted)]">{product.variantLabel}{product.variantOf ? <> · <Link prefetch={false} href={`/products/${product.variantOf.handle}`} className="font-semibold underline underline-offset-4">View {product.variantOf.title}</Link></> : null}</p> : null}

          <div className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <UrbanPrice value={product.price} className="text-[2rem] text-[var(--sf-accent-hover)]" />
            <span className="text-[0.9375rem] text-[var(--sf-ink-muted)]">{perUnitLabel(product.unit)}{measured ? ' · estimated' : ''}</span>
            {hasSavings ? <span className="ml-1 rounded-full bg-[var(--sf-tag)] px-2.5 py-0.5 text-[0.8125rem] font-semibold text-[var(--sf-tag-ink)]">Save {formatMoney(product.compareAtPrice! - product.price)} <span className="sf-was font-normal">{formatMoney(product.compareAtPrice)}</span></span> : null}
          </div>
          <p className={`mt-4 inline-flex items-center gap-1.5 text-sm font-semibold ${product.inStock ? 'text-[var(--sf-sage)]' : 'text-[var(--sf-danger)]'}`}><span aria-hidden="true" className={`h-2 w-2 rounded-full ${product.inStock ? 'bg-[var(--sf-sage)]' : 'bg-[var(--sf-danger)]'}`} />{product.inStock ? 'In stock' : 'Out of stock'}</p>
          {measured ? <p className="sf-note mt-4">Priced by {product.pricingMethod}. Basket quantities request whole units; the final price uses the amount actually picked. A higher total requires your approval before another authorization.</p> : null}

          <ProductActions product={product} lists={shoppingLists} isSignedIn={Boolean(user)} />

          <div className="mt-6 grid gap-3 rounded-[var(--sf-radius-lg)] bg-[var(--sf-card)] p-4 shadow-[var(--sf-shadow-1)] lg:hidden">
            <RigelModeToggle />
            <RigelSlotHeading />
            <RigelSlotList name="product-window" limit={2} compact />
            <Link prefetch={false} href="/fulfillment" className="inline-flex min-h-11 items-center gap-1 text-[0.8125rem] text-[var(--sf-accent-hover)] underline underline-offset-2">All delivery &amp; pickup times <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
          </div>
        </div>
      </section>
    </div>

    <section className={`grid items-start gap-10 border-t border-[var(--sf-rule)] pt-10 lg:gap-16 ${nutrition ? 'lg:grid-cols-[minmax(0,1fr)_22rem]' : ''}`}>
      <div className="min-w-0 space-y-10">
        <div>
          <h2 className="sf-subtitle">Allergens & ingredients</h2>
          {product.allergens?.length ? (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Listed allergens">{product.allergens.map((value) => <li key={value} className="rounded-full bg-[var(--sf-warn-bg)] px-3 py-1.5 text-sm font-semibold capitalize text-[var(--sf-warn)]">{value.replaceAll('_', ' ')}</li>)}</ul>
          ) : <p className="mt-3 text-[0.9375rem] text-[var(--sf-ink-muted)]">No allergens listed. An empty listing does not mean allergen-free.</p>}
          {facts?.ingredients ? <p className="mt-4 max-w-2xl text-[0.9375rem] leading-7 text-[var(--sf-ink-muted)]"><span className="font-semibold text-[var(--sf-ink)]">Ingredients: </span>{facts.ingredients}</p> : null}
          {product.informationSource ? <p className="mt-4 text-xs text-[var(--sf-ink-faint)]">Information source: {product.informationSource}</p> : null}
          <p className="mt-3 max-w-2xl text-xs leading-6 text-[var(--sf-ink-faint)]">Check the product packaging for current ingredients and allergen information. <Link prefetch={false} href="/support" className="inline-flex min-h-11 items-center underline">Contact the store</Link> with product questions.</p>
          {product.sku ? <p className="mt-4 text-xs text-[var(--sf-ink-faint)]">Product code <span className="sf-mono font-medium text-[var(--sf-ink-muted)]">{product.sku}</span></p> : null}
        </div>
      </div>
      {nutrition ? (
        <aside aria-labelledby="nutrition-title" className="sf-nutrition">
          <h3 id="nutrition-title">Nutrition Facts</h3>
          {nutrition.servingsPerContainer ? <p className="pt-1.5 text-sm">{nutrition.servingsPerContainer} servings per container</p> : null}
          {nutrition.servingSize ? <p className="flex justify-between gap-4 py-1.5 text-sm font-bold"><span>Serving size</span><span className="text-right">{nutrition.servingSize}</span></p> : null}
          {nutrition.rows.length ? <dl className="border-t-[4px] border-[var(--sf-ink)]">{nutrition.rows.map((row) => <div key={row.key} data-indent={row.indent ? '' : undefined} data-strong={row.strong ? '' : undefined}><dt>{row.label}</dt><dd className="tabular-nums">{row.value}</dd></div>)}</dl> : null}
          <p className="pt-2 text-xs text-[var(--sf-ink-muted)]">As provided by the store. Check the packaging for full details.</p>
        </aside>
      ) : null}
    </section>
  </UrbanContainer></UrbanPageShell>;
}
