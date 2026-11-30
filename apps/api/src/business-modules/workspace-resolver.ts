import type { PrismaService } from '../prisma/prisma.service';
import { currentWorkspaceId } from './workspace-context';

/**
 * Resolves the business workspace a panel request is acting on, mirroring
 * `BusinessModulesService.ensureWorkspace` but without ever creating a row:
 * the `x-workspace-id` workspace when it belongs to the user, else the flagged
 * default, else the oldest real workspace.
 *
 * Returns `null` only when the user owns no workspace yet, so callers can fall
 * back to the legacy account-wide behaviour. Every panel page under
 * «کسب‌وکار من» uses this to show *only* the selected business's records.
 */
export async function resolveWorkspaceId(
  prisma: PrismaService,
  userId: string,
): Promise<string | null> {
  const requested = currentWorkspaceId();
  if (requested) {
    const owned = await prisma.businessWorkspace.findFirst({
      where: { id: requested, ownerId: userId },
      select: { id: true },
    });
    // A stale/deleted id (or one owned by someone else) falls through to the
    // default workspace instead of leaking the other business's data.
    if (owned) return owned.id;
  }
  const rows = await prisma.businessWorkspace.findMany({
    where: { ownerId: userId },
    select: { id: true, isPlaceholder: true },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  const real = rows.find((row) => !row.isPlaceholder) ?? rows[0];
  return real?.id ?? null;
}
