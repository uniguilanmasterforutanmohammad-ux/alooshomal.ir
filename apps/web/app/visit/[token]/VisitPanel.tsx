'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, ClipboardList, MapPin, Stethoscope } from 'lucide-react';

import { api, type ClinicAppointment, type PublicClinicPanel } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const field =
  'w-full rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-surface)] px-3 py-2 text-sm text-ink outline-none focus:border-brand';

const STATUS_LABEL: Record<string, string> = {
  SCHEDULED: 'در انتظار مراجعه',
  ATTENDED: 'حاضر شد',
  NO_SHOW: 'مراجعه نکرد',
  CANCELLED: 'لغو شد',
};

const dateLabel = (value: string) =>
  new Date(value).toLocaleString('fa-IR', {
    dateStyle: 'full',
    timeStyle: 'short',
  });

function AppointmentCard({
  appointment,
  highlighted = false,
}: {
  appointment: ClinicAppointment;
  highlighted?: boolean;
}) {
  return (
    <article
      className={cn(
        'indeed-panel flex flex-col gap-2 p-4',
        highlighted && 'ring-2 ring-brand',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1 text-sm font-extrabold text-ink">
          <CalendarClock className="size-4" aria-hidden />
          {dateLabel(appointment.scheduledAt)}
        </h3>
        <span className="rounded-full bg-[var(--vintage-surface)] px-2 py-0.5 text-[10px] font-bold text-muted">
          {STATUS_LABEL[appointment.status] ?? appointment.status}
        </span>
      </div>
      <p className="text-xs text-muted">
        {appointment.visitType ? `${appointment.visitType}` : 'مراجعه'}
        {appointment.doctorName ? ` • ${appointment.doctorName}` : ''}
      </p>
      {appointment.location ? (
        <p className="flex items-center gap-1 text-xs text-muted">
          <MapPin className="size-3.5" aria-hidden /> {appointment.location}
        </p>
      ) : null}
      {appointment.requiredItems ? (
        <div className="rounded-lg bg-[var(--vintage-surface)] p-2 text-xs text-ink">
          <p className="flex items-center gap-1 font-bold">
            <ClipboardList className="size-3.5" aria-hidden /> موارد مورد نیاز
          </p>
          <p className="mt-1 whitespace-pre-line">{appointment.requiredItems}</p>
        </div>
      ) : null}
      {appointment.patientConfirmedAt ? (
        <p className="flex items-center gap-1 text-[11px] font-bold text-emerald-700">
          <CheckCircle2 className="size-3.5" aria-hidden /> حضور تأیید شده است
        </p>
      ) : null}
      {appointment.patientNote ? (
        <p className="text-[11px] text-muted">یادداشت شما: {appointment.patientNote}</p>
      ) : null}
    </article>
  );
}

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
          <AppointmentCard appointment={data.next} highlighted />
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
            <AppointmentCard key={appointment.id} appointment={appointment} />
          ))}
        </section>
      ) : null}

      {data.history.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-extrabold text-ink">سابقه‌ی مراجعه</h2>
          {data.history.map((appointment) => (
            <AppointmentCard key={appointment.id} appointment={appointment} />
          ))}
        </section>
      ) : null}
    </main>
  );
}
