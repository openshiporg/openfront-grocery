import Link from 'next/link'
import { PageContainer } from './PageContainer'
import { getAuthenticatedUser } from '../actions/auth'
import { canOpenRecordScreen } from '../lib/recordAccess'

/** A full-page notice inside the dashboard shell: the sidebar and the way back stay on screen. */
export function DashboardNotice({ title, description }: { title: string; description: string }) {
  return (
    <PageContainer title={title} breadcrumbs={[{ type: 'link', label: 'Dashboard', href: '/dashboard' }, { type: 'page', label: title }]}>
      <div className="px-4 py-10 md:px-6">
        <div className="mx-auto max-w-lg rounded-xl border bg-card p-6 text-center shadow-xs">
          <h1 className="text-base font-semibold">{title}</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
          <div className="mt-5 flex justify-center">
            <Link href="/dashboard" className="inline-flex h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-xs hover:bg-primary/90">Back to dashboard</Link>
          </div>
        </div>
      </div>
    </PageContainer>
  )
}

export async function recordScreenRefusal(listPath: string, screen: 'list' | 'create' | 'item', itemId?: string) {
  const response = await getAuthenticatedUser()
  const user = response.success ? (response.data as any)?.authenticatedItem : null
  if (canOpenRecordScreen(user, listPath, screen, itemId)) return null
  return <DashboardNotice title="Not part of your role" description="This page is for the people who set the store up. Your own work pages are on the dashboard." />
}
