'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Check,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';

import { BusinessPanelNav } from '@/components/business/BusinessPanelNav';
import { JalaliDatePicker } from '@/components/ui/JalaliDatePicker';
import {
  api,
  type ClinicAppointment,
  type ClinicPatient,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBusinessWorkspace } from '@/lib/business-modules';
import { todayIso } from '@/lib/jalali';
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

const STATUS_STYLE: Record<string, string> = {
  SCHEDULED: 'bg-amber-100 text-amber-700',
  ATTENDED: 'bg-emerald-100 text-emerald-700',
  NO_SHOW: 'bg-rose-100 text-rose-700',
  CANCELLED: 'bg-slate-200 text-slate-600',
};

const dateInput = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const dateTimeInput = (value: string) => {
  const date = new Date(value);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
};

const dayBounds = (value: string) => {
  const [y, m, d] = value.split('-').map(Number);
  return {
    from: new Date(y, m - 1, d, 0, 0, 0, 0).toISOString(),
    to: new Date(y, m - 1, d, 23, 59, 59, 999).toISOString(),
  };
};

const dateLabel = (value: string) =>
  new Date(value).toLocaleString('fa-IR', {
    dateStyle: 'full',
    timeStyle: 'short',
  });

const emptyForm = {
  patientId: '',
  date: '',
  time: '09:00',
  visitType: 'ویزیت',
  doctorName: '',
  location: '',
  requiredItems: '',
  secretaryNote: '',
};

const nowTime = () => {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes(),
  ).padStart(2, '0')}`;
};

/** Matches a patient against a free-text query (name, file no, national id, phone). */
function matchesPatient(patient: ClinicPatient, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const fields = [
    patient.fullName,
    patient.fileNumber ?? '',
    patient.nationalId ?? '',
    patient.phone ?? '',
  ];
  if (fields.some((value) => value.toLowerCase().includes(q))) return true;
  const digits = q.replace(/\D/g, '');
  if (digits) {
    return [patient.nationalId ?? '', patient.phone ?? ''].some((value) =>
      value.replace(/\D/g, '').includes(digits),
    );
  }
  return false;
}

export default function ClinicAppointmentsPage() {
  const router = useRouter();
  const { token, hydrated } = useAuth();
  const enabled = hydrated && Boolean(token);
  const { workspace } = useBusinessWorkspace(enabled);
  const [patients, setPatients] = useState<ClinicPatient[]>([]);
  const [appointments, setAppointments] = useState<ClinicAppointment[]>([]);
  const [from, setFrom] = useState(() => dateInput(new Date()));
  const [to, setTo] = useState(() => dateInput(new Date()));
  const [status, setStatus] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [patientSearch, setPatientSearch] = useState('');
  const [patientListOpen, setPatientListOpen] = useState(false);
  const [editing, setEditing] = useState<{
    id: string;
    scheduledAt: string;
    visitType: string;
    doctorName: string;
    location: string;
    requiredItems: string;
    secretaryNote: string;
  } | null>(null);

  const load = useCallback(async () => {
    const bounds = dayBounds(from);
    const end = dayBounds(to || from).to;
    const params = new URLSearchParams({ from: bounds.from, to: end });
    if (status) params.set('status', status);
    const [list, people] = await Promise.all([
      api.get<ClinicAppointment[]>(`/clinic-appointments?${params.toString()}`),
      api.get<ClinicPatient[]>('/clinic-patients?status=ACTIVE'),
    ]);
    setAppointments(list);
    setPatients(people);
  }, [from, to, status]);

  useEffect(() => {
    if (hydrated && !token) {
      router.replace('/login?next=/dashboard/business/clinic-appointments');
      return;
    }
    if (enabled) void load();
  }, [hydrated, token, router, enabled, load]);

  function openCreate() {
    setForm({ ...emptyForm, date: todayIso(), time: nowTime() });
    setPatientSearch('');
    setPatientListOpen(false);
    setCreateOpen(true);
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!form.patientId || !form.date || !form.time) {
      toast.error('بیمار و تاریخ مراجعه را انتخاب کنید.');
      return;
    }
    setCreating(true);
    try {
      await api.post('/clinic-appointments', {
        patientId: form.patientId,
        scheduledAt: new Date(`${form.date}T${form.time}`).toISOString(),
        visitType: form.visitType.trim() || undefined,
        doctorName: form.doctorName.trim() || undefined,
        location: form.location.trim() || undefined,
        requiredItems: form.requiredItems.trim() || undefined,
        secretaryNote: form.secretaryNote.trim() || undefined,
      });
      setForm(emptyForm);
      setPatientSearch('');
      setCreateOpen(false);
      await load();
      toast.success('نوبت ثبت شد');
    } catch {
      // API client already surfaced the error
    } finally {
      setCreating(false);
    }
  }

  async function mark(appointment: ClinicAppointment, next: string) {
    await api.post(`/clinic-appointments/${appointment.id}/attendance`, {
      status: next,
    });
    await load();
    toast.success('وضعیت حضور ثبت شد');
  }

  async function saveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    await api.patch(`/clinic-appointments/${editing.id}`, {
      scheduledAt: editing.scheduledAt
        ? new Date(editing.scheduledAt).toISOString()
        : undefined,
      visitType: editing.visitType,
      doctorName: editing.doctorName,
      location: editing.location,
      requiredItems: editing.requiredItems,
      secretaryNote: editing.secretaryNote,
    });
    setEditing(null);
    await load();
    toast.success('نوبت به‌روزرسانی شد');
  }

  async function remove(appointment: ClinicAppointment) {
    if (!window.confirm('این نوبت حذف شود؟')) return;
    await api.delete(`/clinic-appointments/${appointment.id}`);
    await load();
    toast.success('نوبت حذف شد');
  }

  async function copyPatientLink(patientId: string) {
    const result = await api.post<{ token: string }>(
      `/clinic-patients/${patientId}/access-token`,
    );
    const url = `${window.location.origin}/visit/${result.token}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('لینک صفحه‌ی بیمار کپی شد');
    } catch {
      toast.info(url);
    }
  }

  const filteredPatients = patients.filter((patient) =>
    matchesPatient(patient, patientSearch),
  );
  const selectedPatient =
    patients.find((patient) => patient.id === form.patientId) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">نوبت و تاریخ مراجعه</h1>
          <p className="mt-1 text-sm text-muted">
            تاریخ مراجعه‌ی بعدی و موارد مورد نیاز را ثبت کنید؛ بیمار از صفحه‌ی عمومی
            خودش آن را می‌بیند و حضور را تأیید می‌کند.
          </p>
        </div>
        <button
          type="button"
          className="indeed-btn indeed-btn-primary shrink-0"
          onClick={openCreate}
        >
          <Plus className="size-4" aria-hidden /> ثبت نوبت
        </button>
      </div>

      {workspace ? <BusinessPanelNav modules={workspace.modules} /> : null}

      <div className="indeed-panel grid gap-2 p-4 md:grid-cols-4">
        <label className="text-xs text-muted">
          از تاریخ
          <input
            className={field}
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="text-xs text-muted">
          تا تاریخ
          <input
            className={field}
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label className="text-xs text-muted">
          وضعیت
          <select className={field} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">همه</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <button type="button" className="indeed-btn indeed-btn-ghost self-end" onClick={() => void load()}>
          <RefreshCw className="size-4" aria-hidden /> به‌روزرسانی
        </button>
      </div>

      {appointments.length === 0 ? (
        <div className="indeed-panel p-6 text-center text-sm text-muted">
          در این بازه نوبتی ثبت نشده است.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {appointments.map((appointment) => (
            <article key={appointment.id} className="indeed-panel flex flex-col gap-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-ink">
                    {appointment.patient?.fullName ?? 'بیمار'}
                    {appointment.visitType ? ` • ${appointment.visitType}` : ''}
                  </h2>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-muted">
                    <CalendarClock className="size-3.5" aria-hidden />
                    {dateLabel(appointment.scheduledAt)}
                    {appointment.doctorName ? ` • ${appointment.doctorName}` : ''}
                    {appointment.location ? ` • ${appointment.location}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-bold',
                      STATUS_STYLE[appointment.status] ?? 'bg-slate-200 text-slate-600',
                    )}
                  >
                    {STATUS_LABEL[appointment.status] ?? appointment.status}
                  </span>
                  {appointment.patientConfirmedAt ? (
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                      تأیید بیمار
                    </span>
                  ) : null}
                </div>
              </div>

              {appointment.requiredItems ? (
                <p className="rounded-lg bg-[var(--vintage-surface)] p-2 text-xs text-ink">
                  <span className="font-bold">موارد مورد نیاز: </span>
                  {appointment.requiredItems}
                </p>
              ) : null}
              {appointment.patientNote ? (
                <p className="text-xs text-muted">یادداشت بیمار: {appointment.patientNote}</p>
              ) : null}
              {appointment.secretaryNote ? (
                <p className="text-xs text-muted">یادداشت منشی: {appointment.secretaryNote}</p>
              ) : null}

              <div className="mt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="indeed-btn indeed-btn-primary py-1 text-xs"
                  onClick={() => void mark(appointment, 'ATTENDED')}
                >
                  <Check className="size-3.5" aria-hidden /> حاضر شد
                </button>
                <button
                  type="button"
                  className="indeed-btn indeed-btn-ghost py-1 text-xs"
                  onClick={() => void mark(appointment, 'NO_SHOW')}
                >
                  <X className="size-3.5" aria-hidden /> مراجعه نکرد
                </button>
                <button
                  type="button"
                  className="indeed-btn indeed-btn-ghost py-1 text-xs"
                  onClick={() =>
                    setEditing({
                      id: appointment.id,
                      scheduledAt: dateTimeInput(appointment.scheduledAt),
                      visitType: appointment.visitType ?? '',
                      doctorName: appointment.doctorName ?? '',
                      location: appointment.location ?? '',
                      requiredItems: appointment.requiredItems ?? '',
                      secretaryNote: appointment.secretaryNote ?? '',
                    })
                  }
                >
                  ویرایش/جابه‌جایی
                </button>
                {appointment.patient ? (
                  <button
                    type="button"
                    className="indeed-btn indeed-btn-ghost py-1 text-xs"
                    onClick={() => void copyPatientLink(appointment.patient!.id)}
                  >
                    <Link2 className="size-3.5" aria-hidden /> لینک بیمار
                  </button>
                ) : null}
                <button
                  type="button"
                  className="indeed-btn indeed-btn-ghost py-1 text-xs text-rose-600"
                  onClick={() => void remove(appointment)}
                >
                  <Trash2 className="size-3.5" aria-hidden /> حذف
                </button>
              </div>

              {editing?.id === appointment.id ? (
                <form onSubmit={saveEdit} className="mt-2 grid gap-2 rounded-lg border border-[var(--vintage-border)] p-3 md:grid-cols-3">
                  <input
                    className={field}
                    type="datetime-local"
                    value={editing.scheduledAt}
                    onChange={(e) => setEditing((p) => p && { ...p, scheduledAt: e.target.value })}
                  />
                  <input
                    className={field}
                    placeholder="نوع مراجعه"
                    value={editing.visitType}
                    onChange={(e) => setEditing((p) => p && { ...p, visitType: e.target.value })}
                  />
                  <input
                    className={field}
                    placeholder="نام پزشک"
                    value={editing.doctorName}
                    onChange={(e) => setEditing((p) => p && { ...p, doctorName: e.target.value })}
                  />
                  <input
                    className={field}
                    placeholder="محل مراجعه"
                    value={editing.location}
                    onChange={(e) => setEditing((p) => p && { ...p, location: e.target.value })}
                  />
                  <textarea
                    className={`${field} md:col-span-2`}
                    rows={2}
                    placeholder="موارد مورد نیاز"
                    value={editing.requiredItems}
                    onChange={(e) => setEditing((p) => p && { ...p, requiredItems: e.target.value })}
                  />
                  <textarea
                    className={`${field} md:col-span-2`}
                    rows={2}
                    placeholder="یادداشت منشی"
                    value={editing.secretaryNote}
                    onChange={(e) => setEditing((p) => p && { ...p, secretaryNote: e.target.value })}
                  />
                  <div className="flex items-end gap-2">
                    <button type="submit" className="indeed-btn indeed-btn-primary py-1 text-xs">
                      ذخیره
                    </button>
                    <button
                      type="button"
                      className="indeed-btn indeed-btn-ghost py-1 text-xs"
                      onClick={() => setEditing(null)}
                    >
                      انصراف
                    </button>
                  </div>
                </form>
              ) : null}
            </article>
          ))}
        </div>
      )}

      {createOpen ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={create}
            onClick={(event) => event.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--vintage-border)] bg-[var(--vintage-surface)] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                <Plus className="size-4 text-brand" aria-hidden /> ثبت نوبت جدید
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-full p-1 text-muted hover:bg-[var(--vintage-paper)]"
                aria-label="بستن"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <div className="mt-4 grid gap-2 md:grid-cols-2">
              <div className="flex flex-col gap-1 text-xs font-bold text-muted md:col-span-2">
                بیمار
                {selectedPatient ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-brand bg-brand-light/40 px-3 py-2 text-sm text-ink">
                    <span className="min-w-0 truncate">
                      {selectedPatient.fullName}
                      {selectedPatient.fileNumber
                        ? ` (${selectedPatient.fileNumber})`
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setForm((p) => ({ ...p, patientId: '' }));
                        setPatientSearch('');
                        setPatientListOpen(true);
                      }}
                      className="shrink-0 rounded-full p-0.5 text-muted hover:text-rose-600"
                      aria-label="تغییر بیمار"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </div>
                ) : (
                  <div
                    className="relative"
                    onBlur={(event) => {
                      if (
                        !event.currentTarget.contains(
                          event.relatedTarget as Node | null,
                        )
                      ) {
                        setPatientListOpen(false);
                      }
                    }}
                  >
                    <Search
                      className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                      aria-hidden
                    />
                    <input
                      className={`${field} pr-9`}
                      placeholder="جستجو با نام، کد ملی، شماره تماس یا شماره پرونده…"
                      value={patientSearch}
                      onChange={(event) => {
                        setPatientSearch(event.target.value);
                        setPatientListOpen(true);
                      }}
                      onFocus={() => setPatientListOpen(true)}
                      autoFocus
                    />
                    {patientListOpen ? (
                      <div className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-surface)] shadow-lg">
                        {filteredPatients.length === 0 ? (
                          <p className="p-3 text-xs text-muted">
                            بیماری با این مشخصات پیدا نشد.
                          </p>
                        ) : (
                          filteredPatients.slice(0, 50).map((patient) => (
                            <button
                              key={patient.id}
                              type="button"
                              onClick={() => {
                                setForm((p) => ({
                                  ...p,
                                  patientId: patient.id,
                                }));
                                setPatientListOpen(false);
                              }}
                              className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-right transition hover:bg-brand-light/50"
                            >
                              <span className="text-xs font-bold text-ink">
                                {patient.fullName}
                              </span>
                              <span className="text-[10px] text-muted">
                                {[
                                  patient.fileNumber
                                    ? `پرونده ${patient.fileNumber}`
                                    : null,
                                  patient.nationalId,
                                  patient.phone,
                                ]
                                  .filter(Boolean)
                                  .join(' • ') || 'بدون مشخصات تکمیلی'}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
              <label className="flex flex-col gap-1 text-xs font-bold text-muted">
                تاریخ مراجعه (شمسی)
                <JalaliDatePicker
                  value={form.date}
                  onChange={(iso) => setForm((p) => ({ ...p, date: iso }))}
                  placeholder="انتخاب تاریخ"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-muted">
                ساعت مراجعه
                <input
                  className={field}
                  type="time"
                  value={form.time}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, time: e.target.value }))
                  }
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-muted">
                نوع مراجعه
                <input
                  className={field}
                  placeholder="ویزیت، کنترل، …"
                  value={form.visitType}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, visitType: e.target.value }))
                  }
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-muted">
                نام پزشک
                <input
                  className={field}
                  value={form.doctorName}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, doctorName: e.target.value }))
                  }
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-muted">
                محل مراجعه
                <input
                  className={field}
                  value={form.location}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, location: e.target.value }))
                  }
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-muted md:col-span-2">
                موارد مورد نیاز
                <textarea
                  className={field}
                  rows={2}
                  placeholder="ناشتا بودن، مدارک، آزمایش قبلی، …"
                  value={form.requiredItems}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, requiredItems: e.target.value }))
                  }
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-muted md:col-span-2">
                یادداشت داخلی منشی/پزشک
                <textarea
                  className={field}
                  rows={2}
                  placeholder="برای بیمار نمایش داده نمی‌شود"
                  value={form.secretaryNote}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, secretaryNote: e.target.value }))
                  }
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="indeed-btn"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={creating}
                className="indeed-btn indeed-btn-primary disabled:opacity-50"
              >
                {creating ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Plus className="size-4" aria-hidden />
                )}
                ثبت نوبت
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
