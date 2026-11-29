import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { getAuthenticatedUser } from '@/features/dashboard/actions';
import { getPlatformNavItemsWithBasePath } from '@/features/platform/lib/navigation';

const workflowSteps = [
  { key: 'orders', label: 'Orders', href: '/dashboard/platform/orders' },
  { key: 'fulfillment', label: 'Pick & pack', href: '/dashboard/platform/fulfillment' },
  { key: 'delivery', label: 'Delivery', href: '/dashboard/platform/delivery' },
  { key: 'pickup', label: 'Pickup', href: '/dashboard/platform/pickup' },
] as const;

/** In-page switcher across the order → pick → hand-off flow. The dashboard sidebar stays the primary navigation. */
export async function PlatformWorkflowNav({ current }: { current: (typeof workflowSteps)[number]['key'] }) {
  // Show only the steps this role can open: a link the role's capability refuses would land on "Page not found".
  const response = await getAuthenticatedUser();
  const role = response.success ? (response.data as any)?.authenticatedItem?.role : null;
  const allowed = role ? new Set(getPlatformNavItemsWithBasePath('/dashboard', role).map((item) => item.href)) : null;
  const steps = workflowSteps.filter((step) => step.key === current || !allowed || allowed.has(step.href));
  if (steps.length < 2) return null;
  return (
    <nav aria-label="Order flow" className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border bg-muted/40 p-0.5 [scrollbar-width:none]">
      {steps.map((step, index) => {
        const active = step.key === current;
        return (
          <span key={step.key} className="flex items-center">
            {index === 0 ? null : step.key === 'pickup' && steps[index - 1].key === 'delivery' ? <span className="mx-1 text-xs text-muted-foreground/60" aria-hidden="true">/</span> : <ChevronRight className="mx-0.5 size-3 shrink-0 text-muted-foreground/60" aria-hidden="true" />}
            <Link
              href={step.href}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex h-11 items-center whitespace-nowrap rounded-md px-2.5 text-xs font-medium outline-none md:h-7 transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${active ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {step.label}
            </Link>
          </span>
        );
      })}
    </nav>
  );
}
