import { CalendarClock, CheckCircle2, ClipboardList, MapPin } from 'lucide-react';

import type { PublicClinicAppointment } from '@/lib/api';
import { cn } from '@/lib/utils';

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

export function PublicAppointmentCard({
  appointment,
  highlighted = false,
}: {
  appointment: PublicClinicAppointment;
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
        {appointment.visitType ? appointment.visitType : 'مراجعه'}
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
