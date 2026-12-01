import type { Metadata } from 'next';

import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { StoppedSectionScreen } from '@/components/layout/StoppedSectionScreen';
import { getStoppedSections, isRouteStopped } from '@/lib/sections-server';
import { ClinicLookupPanel } from './ClinicLookupPanel';

export const metadata: Metadata = {
  title: 'نوبت‌های من در کلینیک',
  description: 'با شماره موبایل، نوبت‌ها و موارد مورد نیاز مراجعه را ببینید.',
  robots: { index: false, follow: false },
};

export default async function ClinicPublicPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const stopped = await getStoppedSections();
  if (isRouteStopped(stopped, '/clinic')) {
    return (
      <>
        <Header />
        <StoppedSectionScreen title="صفحه‌ی نوبت‌های کلینیک" />
        <Footer />
      </>
    );
  }
  return (
    <>
      <Header />
      <ClinicLookupPanel token={token} />
      <Footer />
    </>
  );
}
