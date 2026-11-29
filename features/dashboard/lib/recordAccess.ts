/**
 * Who may open the record screens (/dashboard/<table>, /create, /<id>).
 * The whole set belongs to whoever sets the store up. Other staff reach one record
 * only where a work page links to it, and only with that page's own capability.
 * Plain module: no 'use server' / 'use client'.
 */

type RecordRole = Record<string, boolean | null | undefined> | null | undefined
type RecordUser = { id?: string | null; role?: RecordRole } | null | undefined
export type RecordScreen = 'list' | 'create' | 'item'

const linkedRecordCapability: Record<string, string> = {
  orders: 'canManageOrders',
  payments: 'canManagePayments',
  suppliers: 'canManageSuppliers',
  coupons: 'canManageProducts',
}

export function canOpenAllRecords(user: RecordUser) {
  return user?.role?.canManageOnboarding === true
}

export function canOpenRecordScreen(user: RecordUser, listPath: string, screen: RecordScreen, itemId?: string) {
  if (canOpenAllRecords(user)) return true
  const role = user?.role
  if (!role) return false
  if (screen === 'item') {
    if (listPath === 'users') return Boolean(itemId && user?.id && itemId === user.id)
    const capability = linkedRecordCapability[listPath]
    return Boolean(capability && role[capability] === true)
  }
  if (screen === 'create') return listPath === 'suppliers' && role.canManageSuppliers === true
  return false
}
