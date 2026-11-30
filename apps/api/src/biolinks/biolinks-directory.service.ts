import { Injectable } from '@nestjs/common';
import { BiolinkStatus, Prisma } from '@prisma/client';

import {
  adDirectoryScopeMatches,
  biolinkOrderBy,
  DIRECTORY_ALPHA_MAX_ROWS,
  orderedByAlpha,
} from '../common/directory-sort';
import { sortCities } from '../common/cities';
import { FacetsCacheService } from '../common/facets-cache.service';
import { applyPlanMask, resolveEffectivePlan } from '../common/plans';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { PublicBiolinkQueryDto } from './dto/public-biolink-query.dto';

/** One row of the public directory (without the per-visitor liked/saved flags). */
interface DirectoryBiolinkItem {
  id: string;
  slug: string;
  fullName: string;
  jobTitle: string | null;
  company: string | null;
  bio: string | null;
  phone: string | null;
  mobile: string | null;
  /** «محله» — shown as a tag on the public page */
  neighborhood: string | null;
  avatarUrl: string | null;
  logoUrl: string | null;
  primaryColor: string;
  template: string;
  publishedAt: Date | null;
  pinnedAt: Date;
  boostedUntil: Date | null;
  adDirectoryUntil: Date | null;
  city: { id: string; name: string } | null;
  business: { id: string; name: string } | null;
  likeCount: number;
  /** The owner passed the paid identity inquiry and has the blue tick. */
  ownerVerified: boolean;
  /** The owner completed the identity inquiry (white tick). */
  ownerIdentityVerified: boolean;
  /** The owner also verified the business license (blue tick). */
  ownerBusinessLicenseVerified: boolean;
}

/**
 * How long a rendered directory page may be served from cache. Short enough
 * that newly approved content appears almost immediately, long enough to
 * absorb the repeated queries of a traffic burst.
 */
const DIRECTORY_CACHE_TTL_MS = (() => {
  const parsed = Number(process.env.DIRECTORY_CACHE_TTL_MS ?? 15_000);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 15_000;
})();

/**
 * Public biolink directory: search, filtering, facets and pagination.
 * Split out of the large `BiolinksService`.
 */
@Injectable()
export class BiolinksDirectoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly facetsCache: FacetsCacheService,
  ) {}

  /**
   * Public directory of published biolinks with search, filtering and pagination.
   */
  async findPublicDirectory(
    query: PublicBiolinkQueryDto,
    visitorKey?: string,
    userId?: string,
  ) {
    const { page, q, cityId, businessId, sort } = query;

    // The page size is an admin-configurable setting; it overrides the query
    // limit so the frontend always fetches exactly one page worth of rows.
    const limit = await this.settings.getDirectoryPageSize();

    // Cache the anonymous "base" page (items + total) so repeated identical
    // searches/filters are served from Redis/memory instead of Postgres. The
    // per-visitor `liked`/`saved` flags are always resolved fresh below.
    const cacheKey = [
      'dir:biolinks',
      sort,
      cityId ?? '-',
      businessId ?? '-',
      q ? q.trim().toLowerCase() : '-',
      page,
      limit,
    ].join(':');

    const { items, total } = await this.facetsCache.get(cacheKey, () =>
      this.loadDirectoryPage(query, limit),
      DIRECTORY_CACHE_TTL_MS,
    );

    const facets = await this.getDirectoryFacets();

    const itemIds = items.map((item) => item.id);
    const [likedIds, savedIds] = await Promise.all([
      visitorKey
        ? this.prisma.biolinkLike
            .findMany({
              where: { visitorKey, biolinkId: { in: itemIds } },
              select: { biolinkId: true },
            })
            .then((rows) => new Set(rows.map((row) => row.biolinkId)))
        : Promise.resolve(new Set<string>()),
      userId
        ? this.prisma.biolinkSave
            .findMany({
              where: { userId, biolinkId: { in: itemIds } },
              select: { biolinkId: true },
            })
            .then((rows) => new Set(rows.map((row) => row.biolinkId)))
        : Promise.resolve(new Set<string>()),
    ]);

    return {
      items: items.map((item) => ({
        ...item,
        liked: likedIds.has(item.id),
        saved: savedIds.has(item.id),
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        hasNext: page * limit < total,
        hasPrev: page > 1,
      },
      filters: facets,
    };
  }

  /** Uncached database read for one directory page. */
  private async loadDirectoryPage(
    query: PublicBiolinkQueryDto,
    limit: number,
  ): Promise<{ items: DirectoryBiolinkItem[]; total: number }> {
    const { page, q, cityId, businessId, sort } = query;

    const where: Prisma.BiolinkWhereInput = {
      status: BiolinkStatus.APPROVED,
      isPublished: true,
      ...(cityId ? { cityId } : {}),
      ...(businessId ? { businessId } : {}),
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: 'insensitive' } },
              { jobTitle: { contains: q, mode: 'insensitive' } },
              { company: { contains: q, mode: 'insensitive' } },
              { bio: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const select = {
      id: true,
      slug: true,
      fullName: true,
      jobTitle: true,
      company: true,
      bio: true,
      phone: true,
      mobile: true,
      neighborhood: true,
      avatarUrl: true,
      logoUrl: true,
      primaryColor: true,
      template: true,
      publishedAt: true,
      pinnedAt: true,
      boostedUntil: true,
      adDirectoryUntil: true,
      city: { select: { id: true, name: true } },
      business: { select: { id: true, name: true } },
      // The owner's plan decides which contact fields are masked on the public
      // row (a plan that hides «تلفن همراه / ثابت» nulls phone + mobile).
      user: {
        select: {
          verifiedAt: true,
          identityVerifiedAt: true,
          businessLicenseVerifiedAt: true,
          plan: {
            select: {
              name: true,
              maxBiolinks: true,
              maxBusinessCards: true,
              showSocialLinks: true,
              hiddenFields: true,
            },
          },
          planExpiresAt: true,
        },
      },
      // The workspace's own subscription governs the mask; the owner's plan is
      // the legacy fallback.
      workspace: {
        select: {
          planExpiresAt: true,
          plan: {
            select: {
              name: true,
              maxBiolinks: true,
              maxBusinessCards: true,
              showSocialLinks: true,
              hiddenFields: true,
            },
          },
        },
      },
      _count: { select: { likes: true } },
    } satisfies Prisma.BiolinkSelect;

    type DirectoryRow = Prisma.BiolinkGetPayload<{ select: typeof select }>;

    // Shape one raw row into the public directory item: derive `likeCount`, drop
    // the paid-ad timestamp outside the city+business slice (so the «تبلیغات»
    // badge cannot advertise itself), and apply the owner's plan mask.
    const project = (row: DirectoryRow, keepAdBadge: boolean) => {
      const { _count, user, workspace, ...item } = row;
      const plan = resolveEffectivePlan(workspace, user);
      const masked = applyPlanMask(
        {
          ...item,
          adDirectoryUntil: keepAdBadge ? item.adDirectoryUntil : null,
          likeCount: _count.likes,
        },
        plan,
      );
      return {
        ...masked,
        ownerVerified: Boolean(user?.verifiedAt),
        ownerIdentityVerified: Boolean(user?.identityVerifiedAt),
        ownerBusinessLicenseVerified: Boolean(
          user?.businessLicenseVerifiedAt,
        ),
      } as unknown as DirectoryBiolinkItem;
    };

    const pageSize = limit;
    const skip = (page - 1) * pageSize;
    const adScoped = adDirectoryScopeMatches(cityId, businessId);

    // Alphabetical mode orders the whole Persian-alphabet candidate set in JS
    // (the database collation misorders Persian letters) and then slices the
    // requested page — see `orderedByAlpha`. Paid ads still show their badge but
    // are not lifted above the letters, so the list stays alphabetical.
    if (sort === 'alpha') {
      const rows = await this.prisma.biolink.findMany({
        where,
        select,
        orderBy: [{ fullName: 'asc' }, { id: 'desc' }],
        take: DIRECTORY_ALPHA_MAX_ROWS,
      });
      const ordered = orderedByAlpha(rows.map((row) => project(row, adScoped)));
      return { items: ordered.slice(skip, skip + pageSize), total: ordered.length };
    }

    // A paid directory ad only lifts an item when the visitor narrowed the list
    // down to the item's own city *and* business — see
    // `adDirectoryScopeMatches`. A boost («پله») is *not* scoped: it re-pins the
    // item (see boosts.service) so it tops the whole list, and automatically
    // drops down once a newer item is created.
    if (adScoped) {
      const now = new Date();
      // Paid directory ads sit above the plain chronological rows. Each group is
      // fetched in its own order (enough rows to cover the requested page),
      // then concatenated and sliced — so the page straddles the group
      // boundaries cleanly. Boosts («پله») are part of the chronological rows:
      // their `pinnedAt` was reset on approval, so they are already the newest.
      const adWhere: Prisma.BiolinkWhereInput = {
        ...where,
        adDirectoryUntil: { gt: now },
      };
      const regularWhere: Prisma.BiolinkWhereInput = {
        AND: [
          where,
          { OR: [{ adDirectoryUntil: null }, { adDirectoryUntil: { lte: now } }] },
        ],
      };
      const take = pageSize + skip;
      const [adRows, regularRows, total] = await Promise.all([
        this.prisma.biolink.findMany({
          where: adWhere,
          select,
          orderBy: [{ adDirectoryUntil: 'desc' }, { id: 'desc' }],
          take,
        }),
        this.prisma.biolink.findMany({
          where: regularWhere,
          select,
          orderBy: biolinkOrderBy(sort),
          take,
        }),
        this.prisma.biolink.count({ where }),
      ]);

      const items = [...adRows, ...regularRows]
        .slice(skip, skip + pageSize)
        .map((row) => project(row, true));
      return { items, total };
    }

    const [rows, total] = await Promise.all([
      this.prisma.biolink.findMany({
        where,
        select,
        orderBy: biolinkOrderBy(sort),
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.biolink.count({ where }),
    ]);

    // Outside the city+business slice a promotion must not advertise itself, so
    // the public row drops the paid-ad timestamp and the client shows no
    // «تبلیغات» tag. The «پله» timestamp is kept so the boosted row still shows
    // its badge while it sits at the top of the whole directory.
    const items = rows.map((row) => project(row, false));
    return { items, total };
  }

  /**
   * Active cities/businesses that actually have a published biolink. Cached
   * briefly because it is identical across directory requests.
   */
  private getDirectoryFacets() {
    return this.facetsCache.get('biolinks:facets', async () => {
      const [cities, businesses] = await Promise.all([
        this.prisma.city.findMany({
          where: {
            isActive: true,
            biolinks: { some: { status: BiolinkStatus.APPROVED, isPublished: true } },
          },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.businessCategory.findMany({
          where: {
            isActive: true,
            biolinks: { some: { status: BiolinkStatus.APPROVED, isPublished: true } },
          },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
      ]);
      // Cities keep the «main cities first» order shared with the city select.
      return { cities: sortCities(cities), businesses };
    });
  }
}
