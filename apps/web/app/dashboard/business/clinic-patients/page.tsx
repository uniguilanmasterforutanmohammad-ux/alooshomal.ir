'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Link2, Plus, QrCode, Search, Smartphone, Trash2 } from 'lucide-react';

import { BusinessPanelNav } from '@/components/business/BusinessPanelNav';
import { JalaliDatePicker } from '@/components/ui/JalaliDatePicker';
import { api, type ClinicPatient, type ClinicProfileInfo } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBusinessWorkspace } from '@/lib/business-modules';
import { isoToJalali } from '@/lib/jalali';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const field =
  'w-full rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-surface)] px-3 py-2 text-sm text-ink outline-none focus:border-brand';

const emptyForm = {
  fullName: '',
  phone: '',
  nationalId: '',
  fileNumber: '',
  notes: '',
};

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'فعال',
  INACTIVE: 'غیرفعال',
};

const toJalaliString = (iso: string) => {
  const jalali = isoToJalali(iso);
  if (!jalali) return '';
  return `${jalali.year}/${String(jalali.month).padStart(2, '0')}/${String(
    jalali.day,
  ).padStart(2, '0')}`;
};

export default function ClinicPatientsPage() {
  const router = useRouter();
  const { token, hydrated } = useAuth();
  const enabled = hydrated && Boolean(token);
  const { workspace } = useBusinessWorkspace(enabled);
  const [patients, setPatients] = useState<ClinicPatient[]>([]);
  const [profile, setProfile] = useState<ClinicProfileInfo | null>(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [inquiry, setInquiry] = useState({ nationalId: '', birthDateIso: '' });
  const [inquiryBusy, setInquiryBusy] = useState(false);
  const [pendingPatient, setPendingPatient] = useState<ClinicPatient | null>(null);
  const [mobile, setMobile] = useState('');

  const load = useCallback(async (search = '') => {
    const query = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
    const [list, clinicProfile] = await Promise.all([
      api.get<ClinicPatient[]>(`/clinic-patients${query}`),
      api
        .get<ClinicProfileInfo>('/clinic-profile')
        .catch(() => null as ClinicProfileInfo | null),
    ]);
    setPatients(list);
    setProfile(clinicProfile);
  }, []);

  useEffect(() => {
    if (hydrated && !token) {
      router.replace('/login?next=/dashboard/business/clinic-patients');
      return;
    }
    if (enabled) void load();
  }, [hydrated, token, router, enabled, load]);

  async function inquire(event: React.FormEvent) {
    event.preventDefault();
    const nationalId = inquiry.nationalId.replace(/\D/g, '');
    if (!/^\d{10}$/.test(nationalId)) {
      toast.error('کد ملی باید دقیقاً ۱۰ رقم باشد');
      return;
    }
    const birthDate = toJalaliString(inquiry.birthDateIso);
    if (!birthDate) {
      toast.error('برای استعلام هویت، تاریخ تولد را انتخاب کنید');
      return;
    }
    setInquiryBusy(true);
    try {
      const result = await api.post<{
        patient: ClinicPatient;
        alreadyExists: boolean;
        charged: number;
      }>('/clinic-patients/inquire', { nationalId, birthDate });
      setPendingPatient(result.patient);
      setMobile(result.patient.phone ?? '');
      setInquiry({ nationalId: '', birthDateIso: '' });
      await load(q);
      toast.success(
        result.alreadyExists
          ? 'این بیمار قبلاً در این کلینیک ثبت شده است'
          : result.charged > 0
            ? `استعلام انجام شد و ${result.charged.toLocaleString('fa-IR')} تومان از کیف پول کسر شد`
            : 'استعلام و ثبت بیمار انجام شد',
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'استعلام هویت انجام نشد',
      );
    } finally {
      setInquiryBusy(false);
    }
  }

  async function saveMobile(event: React.FormEvent) {
    event.preventDefault();
    if (!pendingPatient) return;
    await api.patch(`/clinic-patients/${pendingPatient.id}`, {
      phone: mobile.trim() || undefined,
    });
    setPendingPatient(null);
    setMobile('');
    await load(q);
    toast.success('شماره موبایل بیمار ثبت شد');
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!form.fullName.trim()) return;
    await api.post('/clinic-patients', {
      fullName: form.fullName.trim(),
      phone: form.phone.trim() || undefined,
      nationalId: form.nationalId.trim() || undefined,
      fileNumber: form.fileNumber.trim() || undefined,
      notes: form.notes.trim() || undefined,
    });
    setForm(emptyForm);
    await load(q);
    toast.success('پرونده‌ی بیمار ثبت شد');
  }

  async function copyLink(patient: ClinicPatient) {
    const result = await api.post<{ token: string }>(
      `/clinic-patients/${patient.id}/access-token`,
    );
    const url = `${window.location.origin}/visit/${result.token}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('لینک صفحه‌ی بیمار کپی شد');
    } catch {
      toast.info(url);
    }
  }

  async function copyClinicLink() {
    if (!profile) return;
    try {
      await navigator.clipboard.writeText(profile.link);
      toast.success('لینک QR کلینیک کپی شد');
    } catch {
      toast.info(profile.link);
    }
  }

  async function toggleStatus(patient: ClinicPatient) {
    const status = patient.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await api.patch(`/clinic-patients/${patient.id}`, { status });
    await load(q);
  }

  async function remove(patient: ClinicPatient) {
    if (!window.confirm(`پرونده‌ی «${patient.fullName}» و همه‌ی نوبت‌هایش حذف شود؟`)) {
      return;
    }
    await api.delete(`/clinic-patients/${patient.id}`);
    await load(q);
    toast.success('پرونده حذف شد');
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-extrabold text-ink">پرونده‌ی بیماران</h1>
        <p className="mt-1 text-sm text-muted">
          با کد ملی و تاریخ تولد، اطلاعات بیمار را استعلام و ثبت کنید؛ هزینه‌ی
          استعلام از کیف پول کلینیک کسر می‌شود. سپس شماره موبایل را دستی وارد کنید.
        </p>
      </div>

      {workspace ? <BusinessPanelNav modules={workspace.modules} /> : null}

      {profile ? (
        <section className="indeed-panel flex flex-col gap-3 p-4 md:flex-row md:items-center">
          <img
            src={profile.qr}
            alt="QR اختصاصی کلینیک"
            width={132}
            height={132}
            className="rounded-lg border border-[var(--vintage-border)] bg-white p-1"
          />
          <div className="flex flex-col gap-2">
            <h2 className="flex items-center gap-1 text-sm font-extrabold text-ink">
              <QrCode className="size-4" aria-hidden /> QR اختصاصی کلینیک
            </h2>
            <p className="text-xs text-muted">
              بیمار این QR را اسکن می‌کند، شماره موبایل خود را وارد می‌کند و
              نوبت‌ها و موارد مورد نیاز را می‌بیند.
            </p>
            <p className="break-all text-[11px] text-muted" dir="ltr">
              {profile.link}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="indeed-btn indeed-btn-ghost py-1 text-xs"
                onClick={() => void copyClinicLink()}
              >
                <Link2 className="size-3.5" aria-hidden /> کپی لینک
              </button>
              <a
                className="indeed-btn indeed-btn-ghost py-1 text-xs"
                href={profile.link}
                target="_blank"
                rel="noreferrer"
              >
                مشاهده‌ی صفحه
              </a>
            </div>
          </div>
        </section>
      ) : null}

      <form onSubmit={inquire} className="indeed-panel grid gap-2 p-4 md:grid-cols-3">
        <label className="text-xs font-bold text-muted">
          کد ملی بیمار
          <input
            className={field}
            inputMode="numeric"
            placeholder="۱۰ رقم"
            dir="ltr"
            maxLength={10}
            value={inquiry.nationalId}
            onChange={(e) =>
              setInquiry((p) => ({
                ...p,
                nationalId: e.target.value.replace(/\D/g, ''),
              }))
            }
            required
          />
        </label>
        <label className="text-xs font-bold text-muted">
          تاریخ تولد (شمسی)
          <JalaliDatePicker
            className="mt-1"
            value={inquiry.birthDateIso}
            onChange={(value) =>
              setInquiry((p) => ({ ...p, birthDateIso: value }))
            }
          />
        </label>
        <button
          type="submit"
          className="indeed-btn indeed-btn-primary self-end"
          disabled={inquiryBusy}
        >
          <Smartphone className="size-4" aria-hidden />
          {inquiryBusy ? 'در حال استعلام…' : 'استعلام و ثبت بیمار'}
        </button>
      </form>

      {pendingPatient ? (
        <form
          onSubmit={saveMobile}
          className="indeed-panel flex flex-col gap-2 border-2 border-brand p-4"
        >
          <h2 className="text-sm font-extrabold text-ink">
            استعلام موفق: {pendingPatient.fullName}
          </h2>
          <p className="text-xs text-muted">
            {pendingPatient.fatherName ? `فرزند ${pendingPatient.fatherName} • ` : ''}
            کد ملی {pendingPatient.nationalId}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className={field}
              inputMode="tel"
              placeholder="شماره موبایل بیمار"
              dir="ltr"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
            />
            <button type="submit" className="indeed-btn indeed-btn-primary shrink-0">
              ثبت موبایل
            </button>
          </div>
        </form>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void load(q);
        }}
        className="flex gap-2"
      >
        <input
          className={field}
          placeholder="جستجو با نام، تلفن، کد ملی یا شماره پرونده…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="submit" className="indeed-btn indeed-btn-ghost shrink-0">
          <Search className="size-4" aria-hidden /> جستجو
        </button>
      </form>

      {patients.length === 0 ? (
        <div className="indeed-panel p-6 text-center text-sm text-muted">
          هنوز بیماری ثبت نشده است.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {patients.map((patient) => (
            <article key={patient.id} className="indeed-panel flex flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-ink">{patient.fullName}</h2>
                  <p className="mt-1 text-[11px] text-muted">
                    {patient.fileNumber ? `پرونده ${patient.fileNumber} • ` : ''}
                    {patient.phone ?? 'بدون تلفن'}
                    {patient._count ? ` • ${patient._count.appointments} نوبت` : ''}
                  </p>
                  {patient.fatherName ? (
                    <p className="text-[11px] text-muted">
                      فرزند {patient.fatherName}
                      {patient.nationalId ? ` • ${patient.nationalId}` : ''}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-bold',
                      patient.status === 'ACTIVE'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-200 text-slate-600',
                    )}
                  >
                    {STATUS_LABEL[patient.status] ?? patient.status}
                  </span>
                  {patient.identityVerifiedAt ? (
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                      هویت استعلام‌شده
                    </span>
                  ) : null}
                </div>
              </div>
              {patient.notes ? (
                <p className="text-xs text-muted">{patient.notes}</p>
              ) : null}
              <div className="mt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="indeed-btn indeed-btn-ghost py-1 text-xs"
                  onClick={() => void copyLink(patient)}
                >
                  <Link2 className="size-3.5" aria-hidden /> لینک صفحه‌ی بیمار
                </button>
                <button
                  type="button"
                  className="indeed-btn indeed-btn-ghost py-1 text-xs"
                  onClick={() => {
                    setPendingPatient(patient);
                    setMobile(patient.phone ?? '');
                  }}
                >
                  <Smartphone className="size-3.5" aria-hidden /> ثبت موبایل
                </button>
                <button
                  type="button"
                  className="indeed-btn indeed-btn-ghost py-1 text-xs"
                  onClick={() => void toggleStatus(patient)}
                >
                  {patient.status === 'ACTIVE' ? 'غیرفعال‌کردن' : 'فعال‌کردن'}
                </button>
                <button
                  type="button"
                  className="indeed-btn indeed-btn-ghost py-1 text-xs text-rose-600"
                  onClick={() => void remove(patient)}
                >
                  <Trash2 className="size-3.5" aria-hidden /> حذف
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <details className="indeed-panel p-4">
        <summary className="cursor-pointer text-sm font-extrabold text-ink">
          ثبت دستی بیمار (بدون استعلام)
        </summary>
        <form onSubmit={create} className="mt-3 grid gap-2 md:grid-cols-4">
          <input
            className={field}
            placeholder="نام و نام خانوادگی"
            value={form.fullName}
            onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
            required
          />
          <input
            className={field}
            placeholder="تلفن"
            value={form.phone}
            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
          />
          <input
            className={field}
            placeholder="کد ملی"
            value={form.nationalId}
            onChange={(e) => setForm((p) => ({ ...p, nationalId: e.target.value }))}
          />
          <input
            className={field}
            placeholder="شماره پرونده"
            value={form.fileNumber}
            onChange={(e) => setForm((p) => ({ ...p, fileNumber: e.target.value }))}
          />
          <input
            className={`${field} md:col-span-3`}
            placeholder="یادداشت داخلی"
            value={form.notes}
            onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
          />
          <button type="submit" className="indeed-btn indeed-btn-primary">
            <Plus className="size-4" aria-hidden /> ثبت بیمار
          </button>
        </form>
      </details>
    </div>
  );
}
