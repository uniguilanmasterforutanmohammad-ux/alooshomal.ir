'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Link2, Plus, Search, Trash2 } from 'lucide-react';

import { BusinessPanelNav } from '@/components/business/BusinessPanelNav';
import { api, type ClinicPatient } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBusinessWorkspace } from '@/lib/business-modules';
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

export default function ClinicPatientsPage() {
  const router = useRouter();
  const { token, hydrated } = useAuth();
  const enabled = hydrated && Boolean(token);
  const { workspace } = useBusinessWorkspace(enabled);
  const [patients, setPatients] = useState<ClinicPatient[]>([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(emptyForm);

  const load = useCallback(async (search = '') => {
    const query = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
    setPatients(await api.get<ClinicPatient[]>(`/clinic-patients${query}`));
  }, []);

  useEffect(() => {
    if (hydrated && !token) {
      router.replace('/login?next=/dashboard/business/clinic-patients');
      return;
    }
    if (enabled) void load();
  }, [hydrated, token, router, enabled, load]);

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
          دفترچه‌ی بیماران مطب/کلینیک؛ برای هر بیمار یک لینک صفحه‌ی عمومی بسازید تا
          تاریخ مراجعه و موارد مورد نیاز را ببیند.
        </p>
      </div>

      {workspace ? <BusinessPanelNav modules={workspace.modules} /> : null}

      <form onSubmit={create} className="indeed-panel grid gap-2 p-4 md:grid-cols-4">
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
                </div>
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
    </div>
  );
}
