'use client';

import { useCallback, useEffect, useState } from 'react';
import { Phone, Search, Stethoscope } from 'lucide-react';

import { PublicAppointmentCard } from '@/components/clinic/PublicAppointmentCard';
import {
  api,
  type PublicClinicInfo,
  type PublicClinicLookupResult,
  type PublicClinicPatientRecord,
} from '@/lib/api';

const field =
  'w-full rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-surface)] px-3 py-2 text-sm text-ink outline-none focus:border-brand';

function PatientRecordBlock({ record }: { record: PublicClinicPatientRecord }) {
  return (
    <div className="flex flex-col gap-3">
      <section className="indeed-panel p-4">
        <h2 className="text-sm font-extrabold text-ink">{record.patient.fullName}</h2>
        <p className="mt-1 text-xs text-muted">
          {record.patient.fileNumber
            ? `شماره پرونده ${record.patient.fileNumber}`
            : 'بیمار این کلینیک'}
        </p>
      </section>

      {record.next ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-extrabold text-ink">مراجعه‌ی بعدی شما</h2>
          <PublicAppointmentCard appointment={record.next} highlighted />
        </section>
      ) : (
        <p className="indeed-panel p-4 text-center text-sm text-muted">
          در حال حاضر نوبت فعالی برای این پرونده ثبت نشده است.
        </p>
      )}

      {record.upcoming.filter((item) => item.id !== record.next?.id).length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-extrabold text-ink">نوبت‌های بعدی</h2>
          {record.upcoming
            .filter((item) => item.id !== record.next?.id)
            .map((appointment) => (
              <PublicAppointmentCard
                key={appointment.id}
                appointment={appointment}
              />
            ))}
        </section>
      ) : null}

      {record.history.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-extrabold text-ink">سابقه‌ی مراجعه</h2>
          {record.history.map((appointment) => (
            <PublicAppointmentCard
              key={appointment.id}
              appointment={appointment}
            />
          ))}
        </section>
      ) : null}
    </div>
  );
}

export function ClinicLookupPanel({ token }: { token: string }) {
  const [clinic, setClinic] = useState<PublicClinicInfo['clinic'] | null>(null);
  const [phone, setPhone] = useState('');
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
    const digits = phone.replace(/\D/g, '');
    if (!/^0?9\d{9}$/.test(digits)) {
      setError('شماره موبایل معتبر نیست (مثال: ۰۹۱۲۱۲۳۴۵۶۷).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setResult(
        await api.post<PublicClinicLookupResult>(
          `/public/clinic/${token}/lookup`,
          { phone: digits },
        ),
      );
    } catch (err) {
      setResult(null);
      setError(
        err instanceof Error
          ? err.message
          : 'بیماری با این شماره موبایل در این کلینیک پیدا نشد.',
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
          برای دیدن نوبت‌ها و موارد مورد نیاز، شماره موبایل خود را وارد کنید.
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
        <div className="relative flex-1">
          <Phone
            className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            className={`${field} pr-9`}
            inputMode="tel"
            placeholder="شماره موبایل (۰۹۱۲۱۲۳۴۵۶۷)"
            dir="ltr"
            maxLength={13}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
        </div>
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
        <div className="flex flex-col gap-6">
          {result.patients.map((record, index) => (
            <PatientRecordBlock
              key={`${record.patient.fullName}-${index}`}
              record={record}
            />
          ))}
        </div>
      ) : null}
    </main>
  );
}
