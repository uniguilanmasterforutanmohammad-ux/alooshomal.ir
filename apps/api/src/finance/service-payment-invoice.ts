import type { Prisma } from '@prisma/client';

/**
 * One bought leg of a one-off service/composite payment, snapshotted on
 * `ServicePayment.items` as `{ modules: [...] }` (see `zohal.service.ts` and
 * the identity bundle in `profile.service.ts`).
 */
export interface ServicePaymentModule {
  serviceKey?: string;
  label?: string;
  /** Total price of this leg (unit price × quantity). */
  amount?: number;
  quantity?: number;
}

/** One invoice line built from a stored service module. */
export interface ServiceInvoiceLine {
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

/** Read the `modules` array out of a stored `ServicePayment.items` snapshot. */
export function storedServiceModules(
  raw: Prisma.JsonValue | null | undefined,
): ServicePaymentModule[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const modules = (raw as { modules?: unknown }).modules;
  if (!Array.isArray(modules)) return [];
  return modules.filter(
    (item): item is ServicePaymentModule =>
      Boolean(item) && typeof item === 'object' && !Array.isArray(item),
  );
}

/**
 * Itemise a paid service/composite payment so its invoice lists every bought
 * inquiry separately (identity, extra number, license, each module, …) instead
 * of a single lumped line. Lines are `recordSale`-shaped; the total is spread
 * across the modules so they always sum to the amount that was charged. Returns
 * an empty array when the payment stored no module snapshot, so the caller can
 * fall back to the single-line title.
 */
export function serviceInvoiceLines(
  raw: Prisma.JsonValue | null | undefined,
): ServiceInvoiceLine[] {
  const modules = storedServiceModules(raw);
  const lines: ServiceInvoiceLine[] = [];
  for (const module of modules) {
    const amount = Math.max(0, Math.floor(module.amount ?? 0));
    if (amount <= 0) continue;
    const quantity = Math.max(1, Math.floor(module.quantity ?? 1));
    lines.push({
      description: module.label?.trim() || module.serviceKey?.trim() || 'خدمت',
      quantity,
      unitPrice: Math.round(amount / quantity),
      total: amount,
    });
  }
  return lines;
}
