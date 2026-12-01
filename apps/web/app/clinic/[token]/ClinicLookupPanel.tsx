'use client';

import { useCallback, useEffect, useState } from 'react';
import { Search, Stethoscope } from 'lucide-react';

import { PublicAppointmentCard } from '@/components/clinic/PublicAppointmentCard';
import {
  api,
  type PublicClinicInfo,
  type PublicClinicLookupResult,
} from '@/lib/api';

const field =
  'w-full rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-surface)] px-3 py-2 text-sm text-ink outline-none focus:border-brand';

export function ClinicLookupPanel({ token }: { token: string }) {
  const [clinic, setClinic] = useState<PublicClinicInfo['clinic'] | null>(null);
  const [nationalId, setNationalId] = useState('');
  const [result, setResult] = useState<PublicClinicLookupResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadClinic = useCallback(async () => {
    try {
      const data = await api.get<PublicClinicInfo>(`/public/clinic/${token}`);
      setClinic(data.clinic);
    } catch {
      setError('این QR معتبر نیست یا منقضی شده است.');
    }
  }, [token]);

  useEffect(() => {
    void loadClinic();
  }, [loadClinic]);

  async function lookup(event: React.FormEvent) {
    event.preventDefault();
    const code = nationalId.replace(/\D/g, '');
    if (!/^\d{10}$/.test(code)) {
      setError('کد ملی باید دقیقاً ۱۰ رقم باشد.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setResult(
        await api.post<PublicClinicLookupResult>(
          `/public/clinic/${token}/lookup`,
          { nationalId: code },
        ),
      );
    } catch (err) {
      setResult(null);
      setError(
        err instanceof Error
          ? err.message
          : 'بیماری با این کد ملی در این کلینیک پیدا نشد.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (!clinic) {
    return (
      <main className="mx-auto max-w-xl p-8 text-center text-sm text-muted">
        {error || 'در حال بارگذاری…'}
      </main>
    );
  }

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 p-4 sm:p-8">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-extrabold text-ink">
          <Stethoscope className="size-5" aria-hidden />
          {clinic.name}
        </h1>
        <p className="mt-1 text-sm text-muted">
          برای دیدن نوبت‌ها و موارد مورد نیاز، کد ملی خود را وارد کنید.
        </p>
        {clinic.address ? (
          <p className="mt-1 text-xs text-muted">{clinic.address}</p>
        ) : null}
        {clinic.phone ? (
          <p className="mt-1 text-xs text-muted" dir="ltr">
            {clinic.phone}
          </p>
        ) : null}
      </header>

      <form onSubmit={lookup} className="indeed-panel flex flex-col gap-2 p-4 sm:flex-row">
        <input
          className={field}
          inputMode="numeric"
          placeholder="کد ملی ۱۰ رقمی"
          dir="ltr"
          maxLength={10}
          value={nationalId}
          onChange={(e) => setNationalId(e.target.value.replace(/\D/g, ''))}
          required
        />
        <button
          type="submit"
          className="indeed-btn indeed-btn-primary shrink-0"
          disabled={busy}
        >
          <Search className="size-4" aria-hidden />
          {busy ? 'در حال جستجو…' : 'مشاهده‌ی نوبت‌ها'}
        </button>
      </form>

      {error ? (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>
      ) : null}

      {result ? (
        <>
          <section className="indeed-panel p-4">
            <h2 className="text-sm font-extrabold text-ink">{result.patient.fullName}</h2>
            <p className="mt-1 text-xs text-muted">
              {result.patient.fileNumber
                ? `شماره پرونده ${result.patient.fileNumber}`
                : 'بیمار این کلینیک'}
            </p>
          </section>

          {result.next ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-extrabold text-ink">مراجعه‌ی بعدی شما</h2>
              <PublicAppointmentCard appointment={result.next} highlighted />
            </section>
          ) : (
            <p className="indeed-panel p-4 text-center text-sm text-muted">
              در حال حاضر نوبت فعالی برای شما ثبت نشده است.
            </p>
          )}

          {result.upcoming.filter((item) => item.id !== result.next?.id).length > 0 ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-extrabold text-ink">نوبت‌های بعدی</h2>
              {result.upcoming
                .filter((item) => item.id !== result.next?.id)
                .map((appointment) => (
                  <PublicAppointmentCard
                    key={appointment.id}
                    appointment={appointment}
                  />
                ))}
            </section>
          ) : null}

          {result.history.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-extrabold text-ink">سابقه‌ی مراجعه</h2>
              {result.history.map((appointment) => (
                <PublicAppointmentCard
                  key={appointment.id}
                  appointment={appointment}
                />
              ))}
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
