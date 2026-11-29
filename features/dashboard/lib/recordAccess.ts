/**
 * Who may open the record screens (/dashboard/<table>, /create, /<id>).
 * They belong to whoever sets the store up. Every other role does its work on the
 * work pages (Orders, Payments, Suppliers…), which carry their own forms and actions.
 * Plain module: no 'use server' / 'use client'.
 */

type RecordRole = Record<string, boolean | null | undefined> | null | undefined
type RecordUser = { id?: string | null; role?: RecordRole } | null | undefined
export type RecordScreen = 'list' | 'create' | 'item'

export function canOpenAllRecords(user: RecordUser) {
  return user?.role?.canManageOnboarding === true
}

export function canOpenRecordScreen(user: RecordUser, _listPath?: string, _screen?: RecordScreen, _itemId?: string) {
  return canOpenAllRecords(user)
}
