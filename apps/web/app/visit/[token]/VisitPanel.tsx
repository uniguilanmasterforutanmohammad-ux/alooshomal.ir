'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Stethoscope } from 'lucide-react';

import { PublicAppointmentCard } from '@/components/clinic/PublicAppointmentCard';
import { api, type PublicClinicPanel } from '@/lib/api';
import { toast } from '@/lib/toast';

const field =
  'w-full rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-surface)] px-3 py-2 text-sm text-ink outline-none focus:border-brand';

export function VisitPanel({ token }: { token: string }) {
  const [data, setData] = useState<PublicClinicPanel | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.get<PublicClinicPanel>(`/public/clinic/patient/${token}`));
    } catch {
      setError('این لینک معتبر نیست یا منقضی شده است.');
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm() {
    if (!data?.next || busy) return;
    setBusy(true);
    try {
      await api.post(`/public/clinic/patient/${token}/confirm`, {
        appointmentId: data.next.id,
        note: note.trim() || undefined,
      });
      setNote('');
      await load();
      toast.success('حضور شما ثبت شد');
    } finally {
      setBusy(false);
    }
  }

  async function sendNote() {
    if (!data?.next || !note.trim() || busy) return;
    setBusy(true);
    try {
      await api.post(`/public/clinic/patient/${token}/notes`, {
        appointmentId: data.next.id,
        note: note.trim(),
      });
      setNote('');
      await load();
      toast.success('یادداشت شما برای منشی ثبت شد');
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return <main className="mx-auto max-w-xl p-8 text-center text-sm text-muted">{error}</main>;
  }
  if (!data) {
    return <main className="mx-auto max-w-xl p-8 text-center text-sm text-muted">در حال بارگذاری…</main>;
  }

  const otherUpcoming = data.upcoming.filter((item) => item.id !== data.next?.id);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 p-4 sm:p-8">
      <header>
        <h1 className="text-xl font-extrabold text-ink">{data.patient.fullName}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
          <Stethoscope className="size-4" aria-hidden />
          {data.clinic}
          {data.patient.fileNumber ? ` • پرونده ${data.patient.fileNumber}` : ''}
        </p>
      </header>

      {data.next ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-extrabold text-ink">مراجعه‌ی بعدی شما</h2>
          <PublicAppointmentCard appointment={data.next} highlighted />
          <div className="indeed-panel flex flex-col gap-2 p-4">
            <textarea
              className={field}
              rows={3}
              placeholder="اگر سؤال یا توضیحی برای منشی دارید اینجا بنویسید (اختیاری)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="indeed-btn indeed-btn-primary"
                onClick={() => void confirm()}
                disabled={busy}
              >
                <CheckCircle2 className="size-4" aria-hidden />
                {data.next.patientConfirmedAt ? 'تأیید دوباره‌ی حضور' : 'حضور در این نوبت را تأیید می‌کنم'}
              </button>
              <button
                type="button"
                className="indeed-btn indeed-btn-ghost"
                onClick={() => void sendNote()}
                disabled={busy || !note.trim()}
              >
                ارسال یادداشت به منشی
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="indeed-panel p-5 text-center text-sm text-muted">
          در حال حاضر نوبت فعالی برای شما ثبت نشده است. برای هماهنگی با مطب تماس بگیرید.
        </section>
      )}

      {otherUpcoming.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-extrabold text-ink">نوبت‌های بعدی</h2>
          {otherUpcoming.map((appointment) => (
            <PublicAppointmentCard key={appointment.id} appointment={appointment} />
          ))}
        </section>
      ) : null}

      {data.history.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-extrabold text-ink">سابقه‌ی مراجعه</h2>
          {data.history.map((appointment) => (
            <PublicAppointmentCard key={appointment.id} appointment={appointment} />
          ))}
        </section>
      ) : null}
    </main>
  );
}
