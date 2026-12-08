import { Hammer } from 'lucide-react';

import { SITE_NAME } from '@/lib/seo';

/**
 * Full-page «سایت در حال تکمیل» screen. When the admin flips the site-wide
 * switch, the root layout renders only this (no header/footer/nav) on every
 * public page until the switch is turned back off.
 */
export function ComingSoonScreen() {
  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center px-4 py-16">
      <div className="indeed-panel w-full max-w-lg p-8 text-center sm:p-10">
        <span className="vintage-avatar mx-auto flex size-16 items-center justify-center">
          <Hammer className="size-8" aria-hidden />
        </span>
        <h1 className="mt-5 text-2xl font-extrabold text-ink">
          سایت در حال تکمیل است
        </h1>
        <p className="mt-3 text-sm leading-7 text-muted">
          در حال آماده‌سازی نسخه‌ی تازه‌ی {SITE_NAME} هستیم. کمی صبر کنید؛
          به‌زودی برمی‌گردیم.
        </p>
        <div className="mt-6 rounded-xl border border-dashed border-[var(--vintage-border)] bg-soft/50 px-4 py-3 text-xs text-muted">
          از شکیبایی شما سپاسگزاریم. برای مشاهده‌ی نسخه‌ی جدید، بعداً همین آدرس را
          دوباره باز کنید.
        </div>
      </div>
    </main>
  );
}
