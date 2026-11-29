import { getAuthenticatedUser } from '@/features/dashboard/actions'
import { canOpenAllRecords } from './recordAccess'

/** True when the signed-in person may open the record screens, so work pages can link to them. */
export async function viewerCanOpenRecords() {
  const response = await getAuthenticatedUser()
  const user = response.success ? (response.data as any)?.authenticatedItem : null
  return canOpenAllRecords(user)
}
