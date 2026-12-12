import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/session';
import { getServices } from '@/lib/server';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const user = await currentUser();
  if (user) redirect('/week');
  if (!(await getServices().repo.hasActiveAdmin())) redirect('/setup');
  redirect('/login');
}
