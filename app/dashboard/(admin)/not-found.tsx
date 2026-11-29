import { DashboardNotice } from '@/features/dashboard/components/DashboardNotice';

export default function DashboardNotFound() {
  return <DashboardNotice title="Page not found" description="That address isn’t a page in this dashboard. It may have been removed, or the link may be wrong." />;
}
