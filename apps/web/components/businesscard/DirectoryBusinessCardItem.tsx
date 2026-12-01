'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Building2, Phone, Smartphone, UserRound } from 'lucide-react';

import { BoostBadge } from '@/components/ui/BoostBadge';
import { LikeButton } from '@/components/ui/LikeButton';
import { ProtectedPhone } from '@/components/ui/ProtectedPhone';
import { SaveButton } from '@/components/ui/SaveButton';
import { VerificationBadge } from '@/components/ui/VerificationBadge';
import { cn } from '@/lib/utils';
import type { DirectoryBusinessCard } from '@/lib/api';

interface Props {
  businessCard: DirectoryBusinessCard;
  selected: boolean;
  onSelect: () => void;
}

export function DirectoryBusinessCardItem({ businessCard, selected, onSelect }: Props) {
  const initials = businessCard.fullName.trim().slice(0, 1);
  const mobile = businessCard.mobile?.trim() || '';
  const landline = businessCard.phone?.trim() || '';
  const now = new Date();
  const directoryAd =
    businessCard.adDirectoryUntil &&
    new Date(businessCard.adDirectoryUntil) > now;
  const boosted =
    !directoryAd &&
    businessCard.boostedUntil &&
    new Date(businessCard.boostedUntil) > now;

  // The two numbers, rendered twice: as a stacked column at the row's far edge
  // on desktop, and as a wrapped row under the text on phones (where the square
  // avatar takes the row's full height, leaving no room for a phone column).
  const numbers = (
    <>
      {mobile ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="sr-only">تلفن همراه</span>
          <ProtectedPhone number={mobile} />
          <Smartphone className="size-3.5 shrink-0 text-brand" aria-hidden />
        </span>
      ) : null}
      {landline ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="sr-only">تلفن ثابت</span>
          <ProtectedPhone number={landline} />
          <Phone className="size-3.5 shrink-0 text-brand" aria-hidden />
        </span>
      ) : null}
    </>
  );

  return (
    // The row is clickable (split view) but the *link* is a real `<a href>` on
    // the heading so crawlers can follow it to the detail page. Keeping the
    // like/save buttons outside the anchor avoids nesting interactive elements.
    <div
      role="button"
      tabIndex={-1}
      onClick={onSelect}
      data-badge={directoryAd || boosted ? '1' : undefined}
      className={cn(
        'directory-card indeed-panel relative w-full cursor-pointer border-s-4 p-4 text-right transition',
        selected
          ? 'border-s-brand bg-brand-light/40 shadow-sm'
          : 'border-s-transparent hover:border-s-brand/50 hover:shadow-sm',
      )}
    >
      <div className="directory-card-inner flex h-full items-stretch gap-3">
        <div className="directory-card-avatar flex shrink-0 items-center justify-center overflow-hidden bg-brand-light text-lg font-extrabold text-brand">
          {businessCard.avatarUrl ? (
            <Image
              src={businessCard.avatarUrl}
              alt={businessCard.fullName}
              width={48}
              height={48}
              className="h-full w-full object-cover"
              unoptimized
            />
          ) : (
            initials
          )}
        </div>

        <div className="directory-card-text flex min-w-0 flex-1 flex-col">
          {/* The badge sits inline above the name (not absolutely positioned) so
              it never collides with the phone numbers at the row's left edge. */}
          {directoryAd || boosted ? (
            <div className="directory-card-badge mb-1 max-md:mb-0">
              {directoryAd ? (
                <BoostBadge
                  label="تبلیغات"
                  title="این کارت ویزیت تبلیغ هدفمند است و در همین دسته‌بندی شهر و کسب‌وکار در صدر لیست نمایش داده می‌شود"
                />
              ) : (
                <BoostBadge
                  label="پله"
                  title="این کارت ویزیت با «پله» به صدر لیست کل دایرکتوری آورده شده است و با ثبت موارد جدیدتر پایین می‌رود"
                />
              )}
            </div>
          ) : null}
          <h3
            className={cn(
              'directory-card-name truncate text-base font-extrabold',
              selected ? 'text-brand' : 'text-ink',
            )}
          >
            <Link
              href={`/business-cards/${businessCard.slug}`}
              onClick={(event) => {
                event.preventDefault();
                onSelect();
              }}
              className="hover:underline focus:underline focus:outline-none"
            >
              {businessCard.fullName}
              <VerificationBadge
                identity={businessCard.ownerIdentityVerified}
                businessLicense={businessCard.ownerBusinessLicenseVerified}
                className="ms-1 inline-flex align-middle"
              />
              {/* descriptive anchor text for crawlers (avoids "click here") */}
              <span className="sr-only">
                {' '}
                — مشاهده کارت ویزیت {businessCard.fullName}
                {businessCard.jobTitle ? ` (${businessCard.jobTitle})` : ''}
              </span>
            </Link>
          </h3>
          {businessCard.jobTitle ? (
            /* «نام کسب‌وکار»: on phones it leads the card (order -1), while the
               desktop row keeps the classic person-first order. */
            <p className="directory-card-role mt-0.5 flex items-center gap-1.5 text-sm text-muted">
              <UserRound className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{businessCard.jobTitle}</span>
            </p>
          ) : null}
          {businessCard.company ? (
            <p className="directory-card-company mt-0.5 flex items-center gap-1.5 text-sm text-muted">
              <Building2 className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{businessCard.company}</span>
            </p>
          ) : null}

          {/* Phones on phones: under the text, at a readable size. */}
          {mobile || landline ? (
            <div className="directory-card-phones mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted md:hidden">
              {numbers}
            </div>
          ) : null}

          <div className="directory-card-actions mt-2 flex items-center gap-2 max-md:mt-1.5">
            <LikeButton
              kind="business-cards"
              slug={businessCard.slug}
              initialCount={businessCard.likeCount ?? 0}
              initialLiked={businessCard.liked ?? false}
              reconcile={false}
            />
            <SaveButton
              kind="business-cards"
              slug={businessCard.slug}
              initialSaved={businessCard.saved ?? false}
            />
          </div>
        </div>

        {/* Numbers sit at the row's far (left) edge so a glance down the list
            reads the phone column like a real phonebook. */}
        {mobile || landline ? (
          <div className="directory-card-phones-side hidden shrink-0 flex-col items-start gap-1 text-xs text-muted md:flex">
            {numbers}
          </div>
        ) : null}
      </div>
    </div>
  );
}
