'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Minus, Plus } from 'lucide-react';
import type { GroceryProduct } from '../../types';
import { useMarketBasket } from '../market/MarketBasket';
import { formatMoney, formatUnit, UrbanProductArtwork } from './UrbanPrimitives';

/** Rigel quick-add tile: soft grey card, photo, name, price per unit and a one-tap add. */
export default function UrbanProductCard({ product, catalogQuery = '', eager = false }: { product: GroceryProduct; catalogQuery?: string; featured?: boolean; eager?: boolean }) {
  const detailHref = `/products/${product.handle}${catalogQuery}`;
  const { cart, busy, change } = useMarketBasket();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const quantity = cart?.items.find((item) => item.product.id === product.id)?.quantity ?? 0;
  const hasSavings = typeof product.compareAtPrice === 'number' && product.compareAtPrice > product.price;
  const measured = Boolean(product.pricingMethod && ['weight', 'volume'].includes(product.pricingMethod));
  const unit = formatUnit(product.unit) || 'each';
  const note = product.variantLabel || (measured ? `Per ${unit === 'lb' ? 'Pound' : unit}` : '');
  async function update(delta: number) {
    setError(''); setMessage('');
    try { await change(product.id, delta); setMessage(`${product.name}: cart updated.`); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update your cart. Try again.'); }
  }
  return <article className="rg-tile group min-w-0 transition-shadow duration-[var(--sf-dur-fast)] hover:shadow-[var(--sf-shadow-2)]">
    <Link prefetch={false} href={detailHref} tabIndex={-1} aria-hidden="true" className="relative block aspect-[1/0.92] overflow-hidden rounded-t-[var(--sf-radius-lg)]">
      <UrbanProductArtwork product={product} eager={eager} className="transition-transform duration-[var(--sf-dur-slow)] ease-[var(--sf-ease-out)] group-hover:scale-[1.03]" />
    </Link>
    <div className="flex flex-1 flex-col px-2 pb-2 pt-1 sm:px-2.5 sm:pb-2.5">
      <Link prefetch={false} href={detailHref} className="flex min-h-11 items-center after:absolute after:inset-0 after:rounded-[var(--sf-radius-lg)] after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-[var(--sf-focus)] focus-visible:after:[outline-style:solid]">
        <h3 className="line-clamp-2 text-sm font-medium leading-5 tracking-normal text-[var(--sf-ink)] sm:text-base">
          {product.name}{note ? <span className="text-[var(--sf-ink-muted)]"> ({note})</span> : null}
        </h3>
      </Link>
      {product.organicCertified ? <p className="mt-0.5 text-xs text-[var(--sf-ink-muted)]">Organic</p> : null}
      {!product.inStock ? <p className="mt-0.5 text-[0.75rem] font-medium text-[var(--sf-ink-muted)]">Out of stock</p> : null}
      <div className="mt-auto flex flex-wrap items-end justify-between gap-x-1 gap-y-1.5 pt-2">
        <p className="min-w-0 leading-tight">
          <span className="whitespace-nowrap text-[0.9375rem] font-semibold tabular-nums text-[var(--sf-accent-hover)] sm:text-lg">{formatMoney(product.price)}</span>
          <span className="text-xs text-[var(--sf-ink-muted)]"> /{unit === 'each' ? 'ea' : unit}</span>
          {hasSavings ? <span className="block text-xs text-[var(--sf-ink-muted)]"><span className="whitespace-nowrap">Save {formatMoney(product.compareAtPrice! - product.price)}</span> <span className="sf-was whitespace-nowrap">{formatMoney(product.compareAtPrice)}</span></span> : null}
        </p>
        {quantity > 0 ? (
          <div className="relative z-10 ml-auto flex h-9 shrink-0 items-center rounded-full bg-[var(--sf-accent)] text-[var(--sf-accent-ink)]" role="group" aria-label={`${product.name} in cart`}>
            <button type="button" aria-label={quantity === 1 ? `Remove ${product.name} from cart` : `Remove one ${product.name} from cart`} disabled={busy} onClick={() => void update(-1)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-[var(--sf-accent-hover)] disabled:opacity-60"><Minus className="h-3.5 w-3.5" aria-hidden="true" /></button>
            <span className="min-w-4 text-center text-xs font-semibold tabular-nums" aria-label={`${quantity} in cart`}>{quantity}</span>
            <button type="button" aria-label={`Add one ${product.name} to cart`} disabled={busy || !product.inStock || quantity >= product.stockQuantity} onClick={() => void update(1)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-[var(--sf-accent-hover)] disabled:opacity-60"><Plus className="h-3.5 w-3.5" aria-hidden="true" /></button>
          </div>
        ) : product.inStock ? (
          <button
            type="button"
            disabled={busy}
            aria-label={`Add ${product.name} to cart`}
            onClick={() => void update(1)}
            className="relative z-10 -m-1 grid h-11 w-11 shrink-0 place-items-center rounded-full disabled:opacity-60"
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--sf-accent)] text-[var(--sf-accent-ink)] transition-colors hover:bg-[var(--sf-accent-hover)] active:scale-90">
              <Plus className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
            </span>
          </button>
        ) : null}
      </div>
      <p role="status" className="sr-only">{message}</p>
      {error ? <p role="alert" className="relative z-10 mt-1.5 text-xs leading-5 text-[var(--sf-danger)]">{error}</p> : null}
    </div>
  </article>;
}
