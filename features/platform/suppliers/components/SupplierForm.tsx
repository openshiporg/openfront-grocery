'use client';

import { useActionState } from 'react';
import { PlatformCheckboxRow, PlatformField } from '@/features/platform/components/PlatformForm';
import { platformButton, platformCheckbox, platformInput } from '@/features/platform/components/platformStyles';
import { saveSupplierAction, type SupplierFormState } from '../actions';

type Supplier = { id: string; name: string; contactName?: string | null; email?: string | null; phone?: string | null; deliveryDays?: string[] | null };

const initial: SupplierFormState = { ok: false, error: null, message: null };
const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']] as const;

/** Add (no `supplier`) or edit a supplier's contact details and delivery days; the outcome stays in the form. */
export function SupplierForm({ supplier }: { supplier?: Supplier }) {
  const [state, action, pending] = useActionState(saveSupplierAction, initial);
  const values = state.values;
  const days = new Set((values?.deliveryDays ?? supplier?.deliveryDays ?? []).map((day) => day.toLowerCase()));
  // A successful add clears the form for the next supplier.
  const formKey = !supplier && state.ok ? state.message : 'form';
  return (
    <form key={formKey} action={action} className="grid gap-3 sm:grid-cols-2" aria-busy={pending}>
      {supplier ? <input type="hidden" name="id" value={supplier.id} /> : null}
      <PlatformField label="Supplier name"><input name="name" required maxLength={120} className={platformInput} defaultValue={values?.name ?? supplier?.name ?? ''} disabled={pending} /></PlatformField>
      <PlatformField label="Contact name"><input name="contactName" maxLength={120} autoComplete="off" className={platformInput} defaultValue={values?.contactName ?? supplier?.contactName ?? ''} disabled={pending} /></PlatformField>
      <PlatformField label="Email"><input name="email" type="email" required maxLength={254} autoComplete="off" className={platformInput} defaultValue={values?.email ?? supplier?.email ?? ''} disabled={pending} /></PlatformField>
      <PlatformField label="Phone"><input name="phone" type="tel" maxLength={40} autoComplete="off" className={platformInput} defaultValue={values?.phone ?? supplier?.phone ?? ''} disabled={pending} /></PlatformField>
      <fieldset className="grid gap-1.5 sm:col-span-2">
        <legend className="mb-1.5 text-xs font-medium text-foreground/80">Delivery days</legend>
        <div className="flex flex-wrap gap-2">
          {DAYS.map(([value, label]) => (
            <PlatformCheckboxRow key={value}><input type="checkbox" name="deliveryDays" value={value} className={platformCheckbox} defaultChecked={days.has(value)} disabled={pending} /><span>{label}</span></PlatformCheckboxRow>
          ))}
        </div>
      </fieldset>
      {state.error ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive sm:col-span-2">{state.error}</p> : null}
      {state.ok && state.message ? <p role="status" className="rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm text-emerald-700 sm:col-span-2 dark:text-emerald-400">{state.message}</p> : null}
      <div className="sm:col-span-2"><button type="submit" className={platformButton('primary', 'md')} disabled={pending}>{pending ? 'Saving…' : supplier ? 'Save supplier' : 'Add supplier'}</button></div>
    </form>
  );
}
