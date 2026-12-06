'use server';

import { revalidatePath } from 'next/cache';
import { activeStoreConnection, keystoneClient } from '@/features/platform/lib/platformClient';
import { formatMoney } from '@/features/platform/lib/format';
import { parseMoneyToCents } from '@/features/lib/moneyInput';

export type SupplierFieldState = { ok: boolean; error: string | null; message: string | null; value?: string };

const TERMS: Record<string, string> = { net_30: 'Net 30', net_60: 'Net 60', cod: 'Cash on delivery' };

/** Save a supplier's payment terms; the stored terms stay unchanged unless the save succeeds. */
export async function updateSupplierTermsAction(_previous: SupplierFieldState, formData: FormData): Promise<SupplierFieldState> {
  const supplierId = String(formData.get('supplierId') || '');
  const paymentTerms = String(formData.get('paymentTerms') || '');
  if (!TERMS[paymentTerms]) return { ok: false, error: 'Choose Net 30, Net 60 or Cash on delivery.', message: null, value: paymentTerms };
  const response = await keystoneClient<any>(`mutation($id:ID!,$data:SupplierUpdateInput!){ updateSupplier(where:{id:$id},data:$data){ id paymentTerms } }`, { id: supplierId, data: { paymentTerms } }, { cache: 'no-store' });
  if (!response.success) return { ok: false, error: response.error || 'Payment terms could not be saved.', message: null, value: paymentTerms };
  revalidatePath('/dashboard/platform/suppliers');
  return { ok: true, error: null, message: `Payment terms saved as ${TERMS[response.data?.updateSupplier?.paymentTerms] || TERMS[paymentTerms]}.`, value: paymentTerms };
}

/** Save a supplier's minimum order, entered in currency units and stored as exact cents. */
export async function updateSupplierMinimumAction(_previous: SupplierFieldState, formData: FormData): Promise<SupplierFieldState> {
  const supplierId = String(formData.get('supplierId') || '');
  const currencyCode = String(formData.get('currencyCode') || 'USD');
  const value = String(formData.get('minimumOrder') || '').trim();
  const minimumOrderCents = parseMoneyToCents(value);
  if (minimumOrderCents === null) return { ok: false, error: 'Enter the minimum order as an amount, for example 250 or 250.00.', message: null, value };
  const response = await keystoneClient<any>(`mutation($supplierId:ID!,$minimumOrderCents:Int!){ updateSupplierMinimumOrder(supplierId:$supplierId,minimumOrderCents:$minimumOrderCents){ success id minimumOrderCents } }`, { supplierId, minimumOrderCents }, { cache: 'no-store' });
  if (!response.success || !response.data?.updateSupplierMinimumOrder?.success) return { ok: false, error: response.error || 'The minimum order could not be saved.', message: null, value };
  revalidatePath('/dashboard/platform/suppliers');
  return { ok: true, error: null, message: `Minimum order saved as ${formatMoney(response.data.updateSupplierMinimumOrder.minimumOrderCents, currencyCode)}.`, value };
}

export type SupplierFormValues = { name: string; contactName: string; email: string; phone: string; deliveryDays: string[] };
export type SupplierFormState = { ok: boolean; error: string | null; message: string | null; values?: SupplierFormValues };

const DELIVERY_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/**
 * Add or edit a supplier's contact details and delivery days through the Supplier list
 * (Store scope and the supplier permission are enforced there). Payment terms and the
 * minimum order keep their own saves above.
 */
export async function saveSupplierAction(_previous: SupplierFormState, formData: FormData): Promise<SupplierFormState> {
  const id = String(formData.get('id') || '');
  const values: SupplierFormValues = {
    name: String(formData.get('name') || '').trim(),
    contactName: String(formData.get('contactName') || '').trim(),
    email: String(formData.get('email') || '').trim(),
    phone: String(formData.get('phone') || '').trim(),
    deliveryDays: DELIVERY_DAYS.filter((day) => formData.getAll('deliveryDays').map(String).includes(day)),
  };
  const fail = (error: string): SupplierFormState => ({ ok: false, error, message: null, values });
  if (!values.name || values.name.length > 120) return fail('Enter a supplier name of up to 120 characters.');
  if (values.contactName.length > 120) return fail('Keep the contact name under 120 characters.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email) || values.email.length > 254) return fail('Enter the supplier’s email address, for example orders@supplier.com.');
  if (values.phone && (!/^[0-9+()\-. ]{7,40}$/.test(values.phone))) return fail('Enter the phone number with digits, spaces, brackets, + or -.');
  const store = id ? null : await activeStoreConnection();
  if (!id && !store) return fail('Your account is not linked to a store, so this could not be saved. Sign in again and retry.');
  const response = id
    ? await keystoneClient<any>('mutation($id:ID!,$data:SupplierUpdateInput!){ updateSupplier(where:{id:$id},data:$data){ id name } }', { id, data: values }, { cache: 'no-store' })
    : await keystoneClient<any>('mutation($data:SupplierCreateInput!){ createSupplier(data:$data){ id name } }', { data: { ...values, store } }, { cache: 'no-store' });
  if (!response.success) return fail(response.error || 'The supplier could not be saved.');
  revalidatePath('/dashboard/platform/suppliers');
  return { ok: true, error: null, message: id ? `Saved ${values.name}.` : `Added ${values.name}.`, values: id ? values : undefined };
}
