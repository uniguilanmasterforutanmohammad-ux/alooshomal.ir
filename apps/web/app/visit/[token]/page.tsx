import type { Metadata } from 'next';

import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { StoppedSectionScreen } from '@/components/layout/StoppedSectionScreen';
import { getStoppedSections, isRouteStopped } from '@/lib/sections-server';
import { VisitPanel } from './VisitPanel';

export const metadata: Metadata = {
  title: 'صفحه‌ی مراجعه‌ی بیمار',
  description: 'تاریخ مراجعه‌ی بعدی، موارد مورد نیاز و تأیید حضور.',
  robots: { index: false, follow: false },
};

export default async function VisitPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const stopped = await getStoppedSections();
  if (isRouteStopped(stopped, '/visit')) {
    return (
      <>
        <Header />
        <StoppedSectionScreen title="صفحه‌ی مراجعه‌ی بیمار" />
        <Footer />
      </>
    );
  }
  return (
    <>
      <Header />
      <VisitPanel token={token} />
      <Footer />
    </>
  );
}
