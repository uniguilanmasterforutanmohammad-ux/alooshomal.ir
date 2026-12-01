'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Stethoscope } from 'lucide-react';

import { PublicAppointmentCard } from '@/components/clinic/PublicAppointmentCard';
import { Skeleton } from '@/components/ui/Skeleton';
import { api, type MyClinicVisit, type MyClinicVisits } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFeatures } from '@/lib/features';

function VisitBlock({ visit }: { visit: MyClinicVisit }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="indeed-panel flex flex-wrap items-center justify-between gap-2 p-4">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-lg bg-brand-light text-brand">
            <Stethoscope className="size-4" aria-hidden />
          </span>
          <div>
            <h2 className="text-sm font-extrabold text-ink">{visit.clinic.name}</h2>
            <p className="text-[11px] text-muted">
              {visit.patient.fullName}
              {visit.patient.fileNumber
                ? ` • پرونده ${visit.patient.fileNumber}`
                : ''}
            </p>
          </div>
        </div>
      </div>

      {visit.next ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-extrabold text-ink">مراجعه‌ی بعدی</h3>
          <PublicAppointmentCard appointment={visit.next} highlighted />
        </div>
      ) : (
        <p className="indeed-panel p-4 text-center text-sm text-muted">
          نوبت فعالی برای این پرونده ثبت نشده است.
        </p>
      )}

      {visit.upcoming.filter((item) => item.id !== visit.next?.id).length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-extrabold text-ink">نوبت‌های بعدی</h3>
          {visit.upcoming
            .filter((item) => item.id !== visit.next?.id)
            .map((appointment) => (
              <PublicAppointmentCard
                key={appointment.id}
                appointment={appointment}
              />
            ))}
        </div>
      ) : null}

      {visit.history.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-extrabold text-ink">سابقه‌ی مراجعه</h3>
          {visit.history.map((appointment) => (
            <PublicAppointmentCard
              key={appointment.id}
              appointment={appointment}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/**
 * «نوبت‌های کلینیک من» — every clinic where the signed-in user's mobile number
 * is registered as a patient. The section appears automatically as soon as a
 * clinic saves the phone; no action is needed from the user.
 */
export default function MyClinicVisitsPage() {
  const router = useRouter();
  const { token, hydrated } = useAuth();
  const { isFeatureVisible } = useFeatures();
  const clinicVisible = isFeatureVisible('featureMyClinicVisits');
  const [visits, setVisits] = useState<MyClinicVisit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<MyClinicVisits>('/clinic-my-visits');
      setVisits(data.items);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'دریافت نوبت‌های کلینیک ناموفق بود.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!token) {
      router.replace('/login');
      return;
    }
    if (!clinicVisible) {
      setLoading(false);
      return;
    }
    void load();
  }, [hydrated, token, router, load, clinicVisible]);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-extrabold text-ink">نوبت‌های کلینیک من</h1>
        <p className="mt-1 text-sm text-muted">
          تاریخ مراجعه و موارد مورد نیاز کلینیک‌هایی که شماره موبایل شما را ثبت
          کرده‌اند.
        </p>
      </header>

      {!clinicVisible ? (
        <p className="indeed-panel p-6 text-center text-sm text-muted">
          این بخش در حال حاضر غیرفعال است.
        </p>
      ) : loading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : error ? (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>
      ) : visits.length === 0 ? (
        <div className="indeed-panel p-8 text-center">
          <Stethoscope className="mx-auto size-8 text-muted" aria-hidden />
          <p className="mt-3 text-sm font-bold text-ink">
            هنوز نوبتی برای شما ثبت نشده است.
          </p>
          <p className="mt-1 text-xs text-muted">
            وقتی کلینیکی شماره موبایل شما را ثبت کند، نوبت‌ها و موارد مورد نیاز
            همین‌جا نمایش داده می‌شود.
          </p>
          <Link
            href="/dashboard"
            prefetch={false}
            className="mt-4 inline-block text-[11px] font-bold text-brand underline underline-offset-4"
          >
            بازگشت به پنل
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {visits.map((visit, index) => (
            <VisitBlock key={`${visit.clinic.id}-${index}`} visit={visit} />
          ))}
        </div>
      )}
    </div>
  );
}
