'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Lock, Phone } from 'lucide-react';

import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

/**
 * Phone numbers in the public listings are only readable by signed-in users.
 * Guests see the real digits blurred behind a link to the login page (with a
 * `next` back to the current page), so the number is not usable until they
 * sign in. Used by both directory lists, the tile views and the home cards.
 */
export function ProtectedPhone({
  number,
  className,
  children,
  tel = false,
}: {
  number: string;
  className?: string;
  /** Optional pre-rendered content (e.g. search highlighting) for the digits. */
  children?: ReactNode;
  /** Signed-in users get a click-to-call link instead of plain text. */
  tel?: boolean;
}) {
  const { token, hydrated } = useAuth();
  const pathname = usePathname();
  const content = children ?? number;

  if (hydrated && token) {
    if (tel) {
      return (
        <a dir="ltr" href={`tel:${number.replace(/[^\d+]/g, '')}`} className={className}>
          {content}
        </a>
      );
    }
    return (
      <span dir="ltr" className={className}>
        {content}
      </span>
    );
  }

  return (
    <Link
      dir="ltr"
      href={`/login?next=${encodeURIComponent(pathname || '/')}`}
      onClick={(event) => event.stopPropagation()}
      title="برای مشاهده شماره تماس وارد شوید"
      aria-label="برای مشاهده شماره تماس وارد شوید"
      className={cn(
        'select-none blur-[4px] transition hover:blur-[3px]',
        className,
      )}
    >
      {content}
    </Link>
  );
}

/**
 * The «تماس» action of the home cards: guests get a login link instead of a
 * working `tel:` link so contact details stay behind the sign-in wall.
 */
export function ProtectedCallButton({
  number,
  className,
  label = 'تماس',
  guestLabel = 'ورود برای تماس',
}: {
  number: string;
  className?: string;
  label?: string;
  guestLabel?: string;
}) {
  const { token, hydrated } = useAuth();
  const pathname = usePathname();

  if (hydrated && token) {
    return (
      <a href={`tel:${number.replace(/[^\d+]/g, '')}`} className={className}>
        <Phone className="size-5" aria-hidden />
        {label}
      </a>
    );
  }

  return (
    <Link
      href={`/login?next=${encodeURIComponent(pathname || '/')}`}
      title="برای تماس وارد شوید"
      className={className}
    >
      <Lock className="size-5" aria-hidden />
      {guestLabel}
    </Link>
  );
}
