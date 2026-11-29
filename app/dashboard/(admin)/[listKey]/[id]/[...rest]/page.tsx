import { notFound } from 'next/navigation';

// Deeper addresses that match no dashboard page land on the dashboard's own not-found page.
export default function DashboardUnknownPage() {
  notFound();
}
