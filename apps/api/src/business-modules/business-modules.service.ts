import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NotificationType, Prisma, WalletEntryKind } from '@prisma/client';
import { randomBytes } from 'node:crypto';

import { ActivityService } from '../activity/activity.service';
import { paypingReturnBaseUrl } from '../common/app-url';
import {
  addMonths,
  addTerm,
  DEFAULT_PLAN,
  DEV_MINUTE_TERMS,
  devMinuteTermLabel,
  FREE_PLAN_MONTHS,
  isDevMinuteTerm,
} from '../common/plans';
import { clampLimit } from '../common/pagination-meta';
import { FINANCE_SOURCE_TYPES } from '../finance/finance.constants';
import { FinanceService } from '../finance/finance.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentSimulatorService } from '../payping/payment-simulator.service';
import { PaypingService } from '../payping/payping.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { WalletService } from '../wallet/wallet.service';
import {
  BUSINESS_MODULES,
  BusinessModuleDefinition,
  getBusinessModule,
  industryKeyForCategoryName,
  INDUSTRY_PACKAGES,
  IndustryPackageDefinition,
  withDependencies,
} from './business-modules.registry';
import { currentWorkspaceId } from './workspace-context';

/** Persian labels of the month-based management terms. */
const MANAGEMENT_MONTH_LABELS: Record<number, string> = {
  1: 'ماهانه',
  3: 'سه‌ماهه',
  6: 'شش‌ماهه',
  12: 'یک‌ساله',
};

export interface ResolvedBusinessModule extends BusinessModuleDefinition {
  enabled: boolean;
  available: boolean;
  /** Admin-set price (Toman). 0 = free to enable. */
  price: number;
  /** Term length the price buys, in months (0 = lifetime). */
  months: number;
  /** Whether the workspace owns an active paid term for this module. */
  purchased: boolean;
  paidUntil: string | null;
  /** Billable module that still needs a purchase before it can be enabled. */
  locked: boolean;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  industryKey: string;
  industryLabel: string;
  isDefault: boolean;
  enabledModules: number;
  createdAt: string;
}

export interface ResolvedWorkspace {
  id: string;
  name: string;
  /** True while the workspace is only the auto-created placeholder. */
  isPlaceholder: boolean;
  /** A display-name change awaiting admin approval, if any. */
  pendingName: string | null;
  /** Public storefront slug (`/shop/<slug>`), used to build tracking links. */
  publicSlug: string | null;
  industryKey: string;
  industry: IndustryPackageDefinition;
  isDefault: boolean;
  modules: ResolvedBusinessModule[];
  industries: IndustryPackageDefinition[];
  /** Plan capacity for business workspaces + how many are used. */
  capacity: { max: number; used: number };
  /**
   * True once a «مدیریت کسب‌وکار» has actually been bought for this workspace:
   * the industry package is then fixed (renaming stays allowed) and the other
   * packages are no longer offered — a different trade needs a new workspace.
   */
  industryLocked: boolean;
  /** End of the paid management term (ISO date) or `null` when nothing is paid. */
  subscriptionPaidUntil: string | null;
}

export interface ManagementDefinition extends IndustryPackageDefinition {
  isBase: boolean;
  sortOrder: number;
  /** Discount percent for the 3/6/12-month term vs the 1-month total. */
  discounts: { 3: number; 6: number; 12: number };
}

export interface ManagementTerm {
  months: number;
  /** Dev-only minute term (local expiry testing); null for month terms. */
  minutes: number | null;
  /** Persian label of the term, e.g. «ماهانه» / «۲ دقیقه». */
  label: string;
  /** Price for the whole term (Toman). */
  price: number;
  /** Discount percent applied to this term. */
  discount: number;
}

export interface ModulePriceView {
  moduleKey: string;
  price: number;
  months: number;
  isActive: boolean;
  description: string | null;
}

export interface ManagementPackageView {
  key: string;
  label: string;
  description: string;
  modules: ResolvedBusinessModule[];
  /** One-month price: the sum of every billable module's monthly price. */
  totalPrice: number;
  /** One-month price of the modules that still need to be bought. */
  remainingPrice: number;
  /** Purchasable terms (1/3/6/12 months) with their discounts. */
  terms: ManagementTerm[];
  /** Every module in the package is enabled for the workspace. */
  active: boolean;
  activeModules: number;
  moduleCount: number;
  /** End of this package's paid term (ISO date) or `null` when not paid. */
  paidUntil: string | null;
  /** One-time renewal offer for an already-bought package. */
  extension: ManagementExtensionView;
}

/**
 * The «تمدید» offer that follows a purchased management. A workspace may buy
 * the same package exactly once again with a *longer* term; the unused days of
 * the current term are carried over so nothing the user paid for is lost.
 */
export interface ManagementExtensionView {
  /** A longer term can still be bought for this package. */
  allowed: boolean;
  /** The one-time renewal has already been used. */
  alreadyExtended: boolean;
  /** Months of the current paid term. */
  currentMonths: number;
  /** Days left in the current term that get carried over (0 when expired). */
  remainingDays: number;
  /** Longer terms that may be bought to extend the current one. */
  terms: ManagementTerm[];
  /** End of the current paid term (ISO) or `null`. */
  paidUntil: string | null;
}

export interface AdminManagementModuleView {
  key: string;
  label: string;
  group: string;
  billable: boolean;
  defaultEnabled: boolean;
  price: number;
  months: number;
  priceActive: boolean;
}

export interface AdminManagementView {
  key: string;
  label: string;
  description: string;
  available: boolean;
  isBase: boolean;
  categories: Array<{ id: string; name: string }>;
  /** True when the admin has not linked this package to any category yet. */
  needsCategory: boolean;
  modules: AdminManagementModuleView[];
  totalPrice: number;
  discounts: { 3: number; 6: number; 12: number };
  terms: ManagementTerm[];
  productCode: string | null;
  productCodes: Record<string, string | null>;
  lastSyncedAt: string | null;
  simulated: boolean;
}

const MANAGEMENT_PAYPING_SETTING_PREFIX = 'businessManagementPayping:';

@Injectable()
export class BusinessModulesService implements OnModuleInit {
  private readonly logger = new Logger(BusinessModulesService.name);
  private managementCache: ManagementDefinition[] = [];
  /** DB id of each management key, used to join its category links. */
  private managementIdByKey = new Map<string, string>();
  /** Serialises lazy workspace creation per owner to avoid duplicate rows. */
  private readonly workspaceLocks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly wallet: WalletService,
    private readonly payping: PaypingService,
    private readonly simulator: PaymentSimulatorService,
    private readonly notifications: NotificationsService,
    private readonly activity: ActivityService,
    private readonly finance: FinanceService,
  ) {}

  /**
   * One-time migration to the «only business card + biolink by default» rule.
   * Older workspaces had every industry-package module auto-enabled; this
   * turns the billable ones off unless they carry a paid term. A marker setting
   * keeps a later manual enable from being reset on every boot.
   */
  async onModuleInit(): Promise<void> {
    try {
      await this.seedManagements();
      await this.syncRegistryManagements();
      await this.alignRegistryManagements();
      await this.backfillPublicSlugs();
      await this.backfillCardWorkspaceScopes();
      await this.backfillPanelWorkspaceScopes();
      await this.reloadManagements();
      await this.backfillManagementModuleGrants();
    } catch {
      // The management tables may not exist yet on a very first boot.
    }
    try {
      const marker = 'businessModulesDefaultsV1';
      const done = await this.prisma.setting.findUnique({
        where: { key: marker },
      });
      if (done) return;
      const billableKeys = BUSINESS_MODULES.filter(
        (definition) => definition.billable,
      ).map((definition) => definition.key);
      await this.prisma.businessModuleActivation.updateMany({
        where: {
          moduleKey: { in: billableKeys },
          paidUntil: null,
        },
        data: { enabled: false },
      });
      await this.prisma.setting.create({
        data: { key: marker, value: new Date().toISOString() },
      });
    } catch {
      // The table may not exist yet on a very first boot.
    }
  }

  /**
   * Seed the editable management table from the code registry exactly once.
   * After this, the database is the source of truth so the admin can rename,
   * delete, or change the modules of a management without a redeploy.
   */
  private async seedManagements(): Promise<void> {
    const marker = 'businessManagementsSeededV1';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    for (const [index, industry] of INDUSTRY_PACKAGES.entries()) {
      await this.prisma.businessManagement.upsert({
        where: { key: industry.key },
        update: {},
        create: {
          key: industry.key,
          label: industry.label,
          description: industry.description,
          available: Boolean(industry.available),
          isBase: industry.key === 'generalBusiness',
          sortOrder: index,
          modules: {
            create: industry.modules.map((moduleKey) => ({ moduleKey })),
          },
        },
      });
    }
    await this.prisma.setting.create({
      data: { key: marker, value: new Date().toISOString() },
    });
  }

  /**
   * One-time sync of the code registry into the editable management table.
   * `seedManagements` only runs on a brand-new database; this pass adds the
   * modules and availability of newly shipped packages (e.g. the retail
   * management) to an existing installation without touching admin edits to
   * other managements.
   */
  private async syncRegistryManagements(): Promise<void> {
    // V9 adds the healthcare/clinic package (patients, appointments, public
    // patient page) to existing installations without touching admin edits.
    const marker = 'businessManagementsSeedV9';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    for (const [index, industry] of INDUSTRY_PACKAGES.entries()) {
      const row = await this.prisma.businessManagement.findUnique({
        where: { key: industry.key },
      });
      if (!row) {
        await this.prisma.businessManagement.create({
          data: {
            key: industry.key,
            label: industry.label,
            description: industry.description,
            available: Boolean(industry.available),
            isBase: industry.key === 'generalBusiness',
            sortOrder: index,
            modules: {
              create: industry.modules.map((moduleKey) => ({ moduleKey })),
            },
          },
        });
        continue;
      }
      if (industry.available && !row.available) {
        await this.prisma.businessManagement.update({
          where: { id: row.id },
          data: { available: true },
        });
      }
      const existing = await this.prisma.businessManagementModule.findMany({
        where: { managementId: row.id },
        select: { moduleKey: true },
      });
      const known = new Set(existing.map((item) => item.moduleKey));
      const missing = industry.modules.filter((key) => !known.has(key));
      if (missing.length) {
        await this.prisma.businessManagementModule.createMany({
          data: missing.map((moduleKey) => ({
            managementId: row.id,
            moduleKey,
          })),
          skipDuplicates: true,
        });
      }
    }
    await this.prisma.setting.create({
      data: { key: marker, value: new Date().toISOString() },
    });
  }

  /** Give every pre-existing workspace a public storefront slug. */
  private async backfillPublicSlugs(): Promise<void> {
    const marker = 'businessWorkspaceSlugsV1';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    const rows = await this.prisma.businessWorkspace.findMany({
      where: { publicSlug: null },
      select: { id: true, name: true },
    });
    for (const row of rows) {
      await this.prisma.businessWorkspace.update({
        where: { id: row.id },
        data: { publicSlug: await this.uniquePublicSlug(row.name) },
      });
    }
    await this.prisma.setting.create({
      data: { key: marker, value: new Date().toISOString() },
    });
  }

  /**
   * One-time backfill for the workspace scoping added to business cards and
   * biolinks: rows created before the column existed are attached to their
   * owner's default workspace, so the panel keeps showing them.
   */
  private async backfillCardWorkspaceScopes(): Promise<void> {
    const marker = 'cardWorkspaceScopeV1';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    const select = { id: true, userId: true } as const;
    const [cards, biolinks] = await Promise.all([
      this.prisma.businessCard.findMany({ where: { workspaceId: null }, select }),
      this.prisma.biolink.findMany({ where: { workspaceId: null }, select }),
    ]);
    const workspaceByOwner = new Map<string, string>();
    for (const ownerId of new Set(
      [...cards, ...biolinks].map((row) => row.userId),
    )) {
      try {
        workspaceByOwner.set(ownerId, (await this.ensureWorkspace(ownerId)).id);
      } catch {
        // A user whose workspace cannot be resolved keeps a null scope.
      }
    }
    const groupByOwner = (rows: typeof cards) => {
      const grouped = new Map<string, string[]>();
      for (const row of rows) {
        const list = grouped.get(row.userId) ?? [];
        list.push(row.id);
        grouped.set(row.userId, list);
      }
      return grouped;
    };
    for (const [ownerId, ids] of groupByOwner(cards)) {
      const workspaceId = workspaceByOwner.get(ownerId);
      if (!workspaceId) continue;
      await this.prisma.businessCard.updateMany({
        where: { id: { in: ids } },
        data: { workspaceId },
      });
    }
    for (const [ownerId, ids] of groupByOwner(biolinks)) {
      const workspaceId = workspaceByOwner.get(ownerId);
      if (!workspaceId) continue;
      await this.prisma.biolink.updateMany({
        where: { id: { in: ids } },
        data: { workspaceId },
      });
    }
    await this.prisma.setting.create({
      data: { key: marker, value: new Date().toISOString() },
    });
  }

  /**
   * One-time backfill for the workspace scoping added to the «کسب‌وکار من»
   * records — the guest-checkout services (inquiries), boost/ad request
   * payments, boost/ad requests and feed posts. Rows created before the column
   * existed are attached to their owner's default workspace so switching
   * businesses never hides (or leaks) their history.
   */
  private async backfillPanelWorkspaceScopes(): Promise<void> {
    const marker = 'panelWorkspaceScopeV1';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    const select = { id: true, userId: true } as const;
    const [services, requests, posts, boosts, ads] = await Promise.all([
      this.prisma.servicePayment.findMany({ where: { workspaceId: null }, select }),
      this.prisma.requestPayment.findMany({ where: { workspaceId: null }, select }),
      this.prisma.feedPost.findMany({ where: { workspaceId: null }, select }),
      this.prisma.boostRequest.findMany({ where: { workspaceId: null }, select }),
      this.prisma.adRequest.findMany({ where: { workspaceId: null }, select }),
    ]);
    const owners = new Set(
      [...services, ...requests, ...posts, ...boosts, ...ads].map(
        (row) => row.userId,
      ),
    );
    const workspaceByOwner = new Map<string, string>();
    for (const ownerId of owners) {
      try {
        workspaceByOwner.set(ownerId, (await this.ensureWorkspace(ownerId)).id);
      } catch {
        // A user whose workspace cannot be resolved keeps a null scope.
      }
    }
    const persist = async (
      rows: typeof services,
      update: (ids: string[], workspaceId: string) => Promise<unknown>,
    ) => {
      const grouped = new Map<string, string[]>();
      for (const row of rows) {
        const list = grouped.get(row.userId) ?? [];
        list.push(row.id);
        grouped.set(row.userId, list);
      }
      for (const [ownerId, ids] of grouped) {
        const workspaceId = workspaceByOwner.get(ownerId);
        if (!workspaceId) continue;
        await update(ids, workspaceId);
      }
    };
    await persist(services, (ids, workspaceId) =>
      this.prisma.servicePayment.updateMany({
        where: { id: { in: ids } },
        data: { workspaceId },
      }),
    );
    await persist(requests, (ids, workspaceId) =>
      this.prisma.requestPayment.updateMany({
        where: { id: { in: ids } },
        data: { workspaceId },
      }),
    );
    await persist(posts, (ids, workspaceId) =>
      this.prisma.feedPost.updateMany({
        where: { id: { in: ids } },
        data: { workspaceId },
      }),
    );
    await persist(boosts, (ids, workspaceId) =>
      this.prisma.boostRequest.updateMany({
        where: { id: { in: ids } },
        data: { workspaceId },
      }),
    );
    await persist(ads, (ids, workspaceId) =>
      this.prisma.adRequest.updateMany({
        where: { id: { in: ids } },
        data: { workspaceId },
      }),
    );
    await this.prisma.setting.create({
      data: { key: marker, value: new Date().toISOString() },
    });
  }

  /**
   * One-time alignment of the shipped packages with the code registry: remove
   * module memberships that the registry no longer lists (e.g. the social feed
   * that older retail seeds carried). Admin-created managements are untouched.
   */
  private async alignRegistryManagements(): Promise<void> {
    const marker = 'businessManagementsSeedV3';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    for (const industry of INDUSTRY_PACKAGES) {
      const row = await this.prisma.businessManagement.findUnique({
        where: { key: industry.key },
        select: { id: true },
      });
      if (!row) continue;
      await this.prisma.businessManagementModule.deleteMany({
        where: {
          managementId: row.id,
          moduleKey: { notIn: industry.modules },
        },
      });
    }
    await this.prisma.setting.create({
      data: { key: marker, value: new Date().toISOString() },
    });
  }

  /** URL-safe, unique storefront slug derived from the workspace name. */
  private async uniquePublicSlug(name: string): Promise<string> {
    const base =
      name
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'shop';
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = `${base}-${randomBytes(3).toString('hex')}`;
      const exists = await this.prisma.businessWorkspace.findUnique({
        where: { publicSlug: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    return `${base}-${Date.now().toString(36)}`;
  }

  /**
   * Resolve the paid term of one management package for each workspace. A
   * package can be bought either directly (`business_module_purchases` with a
   * `package:<key>` row) or as a subscription add-on (stored in
   * `subscription_payments.businessPackages`), so both sources are merged and
   * the latest expiry wins. A `null` value means a lifetime term.
   */
  private async resolvePackageTerms(
    packageKey: string,
    workspaces: Array<{ id: string; ownerId: string }>,
  ): Promise<Map<string, Date | null>> {
    const terms = new Map<string, Date | null>();
    if (workspaces.length === 0) return terms;
    const workspaceIds = workspaces.map((workspace) => workspace.id);
    const ownerIds = [
      ...new Set(workspaces.map((workspace) => workspace.ownerId)),
    ];
    const [purchases, payments] = await Promise.all([
      this.prisma.businessModulePurchase.findMany({
        where: {
          workspaceId: { in: workspaceIds },
          moduleKey: `package:${packageKey}`,
          status: 'PAID',
        },
        select: { workspaceId: true, expiresAt: true },
      }),
      this.prisma.subscriptionPayment.findMany({
        where: {
          userId: { in: ownerIds },
          status: 'PAID',
          businessPackages: { not: Prisma.DbNull },
        },
        select: { businessPackages: true },
      }),
    ]);
    const merge = (workspaceId: string, term: Date | null) => {
      if (!terms.has(workspaceId)) {
        terms.set(workspaceId, term);
        return;
      }
      const current = terms.get(workspaceId) ?? null;
      if (current === null) return;
      if (term === null || term.getTime() > current.getTime()) {
        terms.set(workspaceId, term);
      }
    };
    for (const purchase of purchases) {
      merge(purchase.workspaceId, purchase.expiresAt);
    }
    for (const payment of payments) {
      if (!Array.isArray(payment.businessPackages)) continue;
      for (const item of payment.businessPackages) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        if (
          typeof row.workspaceId !== 'string' ||
          row.packageKey !== packageKey ||
          !workspaceIds.includes(row.workspaceId) ||
          typeof row.paidUntil !== 'string'
        ) {
          continue;
        }
        const paidUntil = new Date(row.paidUntil);
        if (Number.isNaN(paidUntil.getTime())) continue;
        merge(row.workspaceId, paidUntil);
      }
    }
    return terms;
  }

  /**
   * Grant newly added package modules to workspaces that already own the
   * management. A paid package keeps every module for the rest of its term;
   * the free base package only auto-enables free modules. Existing activation
   * rows are left untouched so a user's manual on/off choice is preserved.
   */
  private async grantManagementModulesToWorkspaces(
    packageKey: string,
    moduleKeys: string[],
  ): Promise<void> {
    if (moduleKeys.length === 0) return;
    const management = this.management(packageKey);
    if (!management) return;
    const definitions = withDependencies(moduleKeys)
      .map((key) => getBusinessModule(key))
      .filter((item): item is BusinessModuleDefinition => Boolean(item));
    if (definitions.length === 0) return;
    const keys = definitions.map((item) => item.key);

    const [workspaces, prices] = await Promise.all([
      this.prisma.businessWorkspace.findMany({
        where: { industryKey: packageKey },
        select: { id: true, ownerId: true },
      }),
      this.prisma.businessModulePrice.findMany({
        where: { moduleKey: { in: keys }, isActive: true },
        select: { moduleKey: true, price: true },
      }),
    ]);
    if (workspaces.length === 0) return;

    const paidTermByWorkspace = await this.resolvePackageTerms(
      packageKey,
      workspaces,
    );
    const pricedKeys = new Set(
      prices.filter((row) => row.price > 0).map((row) => row.moduleKey),
    );
    const now = Date.now();
    const rows: Array<{
      workspaceId: string;
      moduleKey: string;
      enabled: boolean;
      enabledAt: Date;
      paidUntil: Date | null;
    }> = [];
    for (const workspace of workspaces) {
      const hasPaidPurchase = paidTermByWorkspace.has(workspace.id);
      const paidUntil = paidTermByWorkspace.get(workspace.id) ?? null;
      const paidActive =
        hasPaidPurchase && (!paidUntil || paidUntil.getTime() > now);
      for (const definition of definitions) {
        const billable = Boolean(
          definition.billable && pricedKeys.has(definition.key),
        );
        if (billable && !paidActive) continue;
        if (!billable && !paidActive && !management.isBase) continue;
        rows.push({
          workspaceId: workspace.id,
          moduleKey: definition.key,
          enabled: true,
          enabledAt: new Date(),
          paidUntil: billable ? paidUntil : null,
        });
      }
    }
    if (rows.length === 0) return;

    const existing = await this.prisma.businessModuleActivation.findMany({
      where: {
        workspaceId: { in: workspaces.map((workspace) => workspace.id) },
        moduleKey: { in: keys },
      },
      select: { workspaceId: true, moduleKey: true },
    });
    const existingKeys = new Set(
      existing.map((row) => `${row.workspaceId}:${row.moduleKey}`),
    );
    const missing = rows.filter(
      (row) => !existingKeys.has(`${row.workspaceId}:${row.moduleKey}`),
    );
    if (missing.length === 0) return;
    await this.prisma.businessModuleActivation.createMany({
      data: missing,
      skipDuplicates: true,
    });
  }

  /**
   * One-time fix for workspaces that bought a management before the admin
   * added modules to it: ensure every current package module is granted.
   */
  private async backfillManagementModuleGrants(): Promise<void> {
    const marker = 'businessManagementModuleGrantsV1';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    for (const management of this.managementCache) {
      await this.grantManagementModulesToWorkspaces(
        management.key,
        management.modules,
      );
    }
    await this.prisma.setting.upsert({
      where: { key: marker },
      update: {},
      create: { key: marker, value: new Date().toISOString() },
    });
  }

  /** Reload the in-memory management cache from the database. */
  private async reloadManagements(): Promise<void> {
    const rows = await this.prisma.businessManagement.findMany({
      include: { modules: { select: { moduleKey: true } } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    this.managementCache = rows.map((row) => {
      const modules = row.modules.map((item) => item.moduleKey);
      return {
        key: row.key,
        label: row.label,
        description: row.description,
        available: row.available,
        isBase: row.isBase,
        sortOrder: row.sortOrder,
        discounts: {
          3: row.discount3,
          6: row.discount6,
          12: row.discount12,
        },
        modules,
        defaultModules: modules.filter(
          (moduleKey) => getBusinessModule(moduleKey)?.defaultEnabled,
        ),
      };
    });
    this.managementIdByKey = new Map(rows.map((row) => [row.key, row.id]));
  }

  private management(key: string): ManagementDefinition | undefined {
    return this.managementCache.find((item) => item.key === key);
  }

  private baseManagement(): ManagementDefinition | undefined {
    return this.management('generalBusiness') ?? this.managementCache[0];
  }

  private managementTerms(
    basePrice: number,
    discounts: { 3: number; 6: number; 12: number },
  ): ManagementTerm[] {
    const monthTerms: ManagementTerm[] = ([1, 3, 6, 12] as const).map(
      (months) => {
      const discount = months === 1 ? 0 : discounts[months];
      const gross = basePrice * months;
      return {
        months,
        minutes: null,
        label: MANAGEMENT_MONTH_LABELS[months],
        price: Math.max(0, Math.round(gross * (1 - discount / 100))),
        discount,
      };
      },
    );
    // Local-only minute terms («۱ دقیقه») for quick expiry testing.
    const minuteTerms: ManagementTerm[] = DEV_MINUTE_TERMS.map((minutes) => ({
      months: 1,
      minutes,
      label: devMinuteTermLabel(minutes),
      price: Math.max(0, Math.round(basePrice)),
      discount: 0,
    }));
    return [...monthTerms, ...minuteTerms];
  }

  private async ensureManagementsLoaded(): Promise<void> {
    if (this.managementCache.length === 0) {
      await this.reloadManagements();
    }
  }

  // -------------------------------------------------------------------------
  //  Workspaces
  // -------------------------------------------------------------------------

  private async fallbackName(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, firstName: true, lastName: true },
    });
    return (
      [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
      user?.fullName ||
      'کسب‌وکار من'
    );
  }

  /** Run `fn` after every earlier workspace mutation of the same owner. */
  private async withWorkspaceLock<T>(
    userId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const previous = this.workspaceLocks.get(userId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(fn);
    this.workspaceLocks.set(userId, run);
    try {
      return await run;
    } finally {
      if (this.workspaceLocks.get(userId) === run) {
        this.workspaceLocks.delete(userId);
      }
    }
  }

  /**
   * A workspace is a placeholder when it was created lazily by
   * `ensureWorkspace` (or predates the `isPlaceholder` column) and has no
   * onboarding draft. A user-created business always has either a real name or
   * an onboarding draft, so it never matches this heuristic.
   */
  private isPlaceholderWorkspace(
    row: {
      name: string;
      onboardingData: Prisma.JsonValue | null;
      isPlaceholder: boolean;
    },
    fallback: string,
  ): boolean {
    if (row.isPlaceholder) return true;
    if (row.onboardingData != null) return false;
    const name = row.name.trim();
    return name === 'کسب‌وکار من' || name === fallback.trim();
  }

  private hasWorkspaceContent(counts: {
    businessCards?: number;
    biolinks?: number;
    purchases?: number;
    properties?: number;
    channels?: number;
    bookingRequests?: number;
    customers?: number;
    interactions?: number;
    products?: number;
    orders?: number;
    stockMovements?: number;
    cardPayments?: number;
  }): boolean {
    return Object.values(counts).some((value) => (value ?? 0) > 0);
  }

  /**
   * Removes empty placeholder workspaces once the owner has a real business.
   * Without this a user who opened the business panel before finishing
   * «شروع آسان» would keep seeing both «کسب‌وکار من» and their real business.
   */
  private async pruneEmptyPlaceholders(userId: string): Promise<void> {
    const fallback = await this.fallbackName(userId);
    const rows = await this.prisma.businessWorkspace.findMany({
      where: { ownerId: userId },
      select: {
        id: true,
        name: true,
        onboardingData: true,
        isDefault: true,
        isPlaceholder: true,
        _count: {
          select: {
            businessCards: true,
            biolinks: true,
            purchases: true,
            properties: true,
            channels: true,
            bookingRequests: true,
            customers: true,
            interactions: true,
            products: true,
            orders: true,
            stockMovements: true,
            cardPayments: true,
          },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    const real = rows.filter(
      (row) =>
        !this.isPlaceholderWorkspace(row, fallback) ||
        this.hasWorkspaceContent(row._count),
    );
    if (real.length === 0) return;

    // A legacy placeholder that already has content is a real business now.
    const legacyWithContent = rows.filter(
      (row) =>
        row.isPlaceholder && this.hasWorkspaceContent(row._count),
    );
    if (legacyWithContent.length > 0) {
      await this.prisma.businessWorkspace.updateMany({
        where: { id: { in: legacyWithContent.map((row) => row.id) } },
        data: { isPlaceholder: false },
      });
    }

    const empty = rows.filter(
      (row) =>
        this.isPlaceholderWorkspace(row, fallback) &&
        !this.hasWorkspaceContent(row._count),
    );
    if (empty.length === 0) return;
    await this.prisma.businessWorkspace.deleteMany({
      where: { id: { in: empty.map((row) => row.id) } },
    });
    if (empty.some((row) => row.isDefault)) {
      await this.prisma.businessWorkspace.update({
        where: { id: real[0].id },
        data: { isDefault: true },
      });
    }
  }

  private async createWorkspaceRow(
    userId: string,
    name: string | undefined,
    industryKey: string,
    isDefault: boolean,
    onboardingData?: Prisma.InputJsonValue,
    isPlaceholder = false,
  ) {
    await this.ensureManagementsLoaded();
    const industry =
      this.management(industryKey)?.key ??
      this.baseManagement()?.key ??
      'generalBusiness';
    const fallback = await this.fallbackName(userId);
    const displayName = name?.trim() || fallback;
    const publicSlug = await this.uniquePublicSlug(displayName);
    // Every business starts on the free subscription of its own (the new
    // per-business model): without an explicit free row it would inherit the
    // owner's account plan, which leaks one business's plan to another.
    const freePlan = isPlaceholder
      ? null
      : await this.prisma.subscriptionPlan.findFirst({
          where: { name: DEFAULT_PLAN.name },
          select: { id: true },
        });
    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.businessWorkspace.create({
        data: {
          ownerId: userId,
          name: displayName,
          industryKey: industry,
          publicSlug,
          isDefault,
          isPlaceholder,
          ...(freePlan
            ? {
                planId: freePlan.id,
                planStartedAt: new Date(),
                planExpiresAt: addMonths(new Date(), FREE_PLAN_MONTHS),
                planTermMonths: FREE_PLAN_MONTHS,
              }
            : {}),
          ...(onboardingData ? { onboardingData } : {}),
        },
      });
      const keys = this.management(industry)?.defaultModules ?? [];
      if (keys.length) {
        await tx.businessModuleActivation.createMany({
          data: keys.map((moduleKey) => ({
            workspaceId: workspace.id,
            moduleKey,
            enabled: true,
            enabledAt: new Date(),
          })),
        });
      }
      return workspace;
    });
  }

  /**
   * Resolves the workspace the current request is acting on: the one selected
   * with `x-workspace-id` (validated to belong to the user), else the flagged
   * default, else the oldest one. Creates a first workspace lazily.
   */
  async ensureWorkspace(userId: string) {
    const requested = currentWorkspaceId();
    if (requested) {
      const selected = await this.prisma.businessWorkspace.findFirst({
        where: { id: requested, ownerId: userId },
        include: { modules: true },
      });
      if (selected) return selected;
      // A stale/deleted id (or one owned by someone else) is ignored and the
      // default workspace is used instead of breaking the whole panel.
    }

    return this.withWorkspaceLock(userId, async () => {
      await this.pruneEmptyPlaceholders(userId);
      const rows = await this.prisma.businessWorkspace.findMany({
        where: { ownerId: userId },
        include: { modules: true },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      });
      const existing = rows.find((row) => !row.isPlaceholder) ?? rows[0];
      if (existing) return existing;

      try {
        const created = await this.createWorkspaceRow(
          userId,
          undefined,
          'generalBusiness',
          true,
          undefined,
          true,
        );
        return this.prisma.businessWorkspace.findUniqueOrThrow({
          where: { id: created.id },
          include: { modules: true },
        });
      } catch {
        return this.prisma.businessWorkspace.findFirstOrThrow({
          where: { ownerId: userId },
          include: { modules: true },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        });
      }
    });
  }

  /**
   * Create-or-update the workspace captured by the «شروع آسان» business step.
   * It never creates a business card or biolink — only the workspace (name,
   * industry and the raw onboarding draft) so the plan step can price the
   * matching management package and the card can be completed later.
   */
  async upsertOnboardingBusiness(
    userId: string,
    dto: {
      name: string;
      industryKey: string;
      onboardingData: Prisma.InputJsonValue;
    },
  ) {
    await this.ensureManagementsLoaded();
    return this.withWorkspaceLock(userId, async () => {
      await this.pruneEmptyPlaceholders(userId);
      const rows = await this.prisma.businessWorkspace.findMany({
        where: { ownerId: userId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      });
      // Prefer the real business over a leftover placeholder, so submitting
      // the wizard twice never creates a second workspace.
      const existing = rows.find((row) => !row.isPlaceholder) ?? rows[0];
      if (!existing) {
        const created = await this.createWorkspaceRow(
          userId,
          dto.name,
          dto.industryKey,
          true,
          dto.onboardingData,
        );
        await this.activity.log({
          actor: { id: userId },
          action: 'BUSINESS_WORKSPACE_CREATED',
          summary: `ایجاد کسب‌وکار «${created.name}» از «شروع آسان»`,
          entityType: 'BUSINESS_WORKSPACE',
          entityId: created.id,
        });
        return created;
      }

      // The onboarding business step runs before any purchase, so the industry
      // is editable. The locked check keeps a later edit from changing a paid
      // management behind the user's back.
      const locked = (await this.paidState(existing.id)).locked;
      return this.prisma.businessWorkspace.update({
        where: { id: existing.id },
        data: {
          name: dto.name.trim() || existing.name,
          ...(locked ? {} : { industryKey: dto.industryKey }),
          onboardingData: dto.onboardingData,
          isPlaceholder: false,
        },
      });
    });
  }

  async getWorkspaceId(userId: string): Promise<string> {
    return (await this.ensureWorkspace(userId)).id;
  }

  /** Public storefront lookup by slug (used by `/public/shops/:slug`). */
  async findWorkspaceByPublicSlug(slug: string) {
    return this.prisma.businessWorkspace.findUnique({
      where: { publicSlug: slug },
      select: {
        id: true,
        name: true,
        industryKey: true,
        publicSlug: true,
        status: true,
      },
    });
  }

  /**
   * Whether a module is active for one workspace, including the global feature
   * flag. Public controllers use it to avoid serving a module the owner has
   * not bought (or that the admin stopped for everyone).
   */
  async isModuleEnabledForWorkspace(
    workspaceId: string,
    moduleKey: string,
  ): Promise<boolean> {
    const definition = getBusinessModule(moduleKey);
    if (!definition) return false;
    if (
      definition.featureFlag &&
      !(await this.settings.isFeatureEnabled(definition.featureFlag))
    ) {
      return false;
    }
    const activation = await this.prisma.businessModuleActivation.findUnique({
      where: { workspaceId_moduleKey: { workspaceId, moduleKey } },
    });
    if (!activation) return definition.defaultEnabled;
    return (
      activation.enabled &&
      (!activation.paidUntil || activation.paidUntil.getTime() > Date.now())
    );
  }

  /**
   * Whether a «مدیریت کسب‌وکار» has been bought for this workspace, plus when
   * the paid term ends. A purchase row is the signal — free activations keep
   * the industry editable — and the expiry is the latest paid activation.
   */
  private async paidState(workspaceId: string): Promise<{
    locked: boolean;
    paidUntil: Date | null;
  }> {
    const [paidCount, latest] = await Promise.all([
      this.prisma.businessModulePurchase.count({
        where: { workspaceId, status: 'PAID' },
      }),
      this.prisma.businessModuleActivation.findFirst({
        where: { workspaceId, paidUntil: { not: null } },
        orderBy: { paidUntil: 'desc' },
        select: { paidUntil: true },
      }),
    ]);
    return { locked: paidCount > 0, paidUntil: latest?.paidUntil ?? null };
  }

  async listWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
    await this.ensureManagementsLoaded();
    await this.pruneEmptyPlaceholders(userId);
    const rows = await this.prisma.businessWorkspace.findMany({
      // Only real businesses: a brand-new account's auto-created placeholder
      // must not appear in the switcher (and must not become "active").
      where: { ownerId: userId, isPlaceholder: false },
      include: { modules: { where: { enabled: true }, select: { id: true } } },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      industryKey: row.industryKey,
      industryLabel:
        this.management(row.industryKey)?.label ?? row.industryKey,
      isDefault: row.isDefault,
      enabledModules: row.modules.length,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createWorkspace(
    userId: string,
    dto: { name?: string; industryKey?: string; categoryId?: string },
  ) {
    await this.ensureManagementsLoaded();
    await this.pruneEmptyPlaceholders(userId);
    const used = await this.prisma.businessWorkspace.count({
      where: { ownerId: userId, isPlaceholder: false },
    });
    // Subscriptions are per-business now, so creating businesses is unlimited:
    // each business owns its own subscription and «مدیریت کسب‌وکار» term.
    // A new business must declare its category so the matching «مدیریت
    // کسب‌وکار» can be offered. The category also fixes the industry package.
    let industryKey = dto.industryKey?.trim();
    let onboardingData: Prisma.InputJsonValue | undefined;
    if (dto.categoryId) {
      const category = await this.prisma.businessCategory.findUnique({
        where: { id: dto.categoryId },
        select: { id: true, name: true },
      });
      if (!category) {
        throw new BadRequestException('دسته‌بندی انتخاب‌شده معتبر نیست.');
      }
      industryKey = await this.managementKeyForCategory(
        category.id,
        category.name,
      );
      onboardingData = { businessId: category.id };
    }
    if (!industryKey) {
      throw new BadRequestException(
        'برای ساخت کسب‌وکار، دسته‌بندی کسب‌وکار را انتخاب کنید.',
      );
    }
    if (!this.management(industryKey)) {
      throw new BadRequestException('صنف انتخاب‌شده معتبر نیست.');
    }
    const created = await this.createWorkspaceRow(
      userId,
      dto.name,
      industryKey,
      used === 0,
      onboardingData,
    );
    await this.pruneEmptyPlaceholders(userId);
    await this.activity.log({
      action: 'BUSINESS_WORKSPACE_CREATED',
      summary: `ایجاد کسب‌وکار «${created.name}»`,
      entityType: 'BUSINESS_WORKSPACE',
      entityId: created.id,
    });
    return this.listWorkspaces(userId);
  }

  async updateWorkspaceById(
    userId: string,
    workspaceId: string,
    dto: { name?: string; industryKey?: string; isDefault?: boolean },
  ) {
    await this.ensureManagementsLoaded();
    const workspace = await this.prisma.businessWorkspace.findFirst({
      where: { id: workspaceId, ownerId: userId },
    });
    if (!workspace) throw new NotFoundException('کسب‌وکار پیدا نشد');
    if (dto.industryKey && !this.management(dto.industryKey)) {
      throw new BadRequestException('صنف انتخاب‌شده معتبر نیست');
    }
    if (
      dto.industryKey &&
      dto.industryKey !== workspace.industryKey &&
      (await this.paidState(workspaceId)).locked
    ) {
      throw new ForbiddenException({
        message:
          'پس از خرید «مدیریت کسب‌وکار»، صنف این کسب‌وکار ثابت می‌شود. برای صنف دیگر یک کسب‌وکار جدید بسازید.',
        code: 'INDUSTRY_LOCKED',
      });
    }
    await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.businessWorkspace.updateMany({
          where: { ownerId: userId, isDefault: true },
          data: { isDefault: false },
        });
      }
      await tx.businessWorkspace.update({
        where: { id: workspaceId },
        data: {
          ...(dto.name && dto.name.trim() !== workspace.name
            ? { pendingName: dto.name.trim(), nameRequestedAt: new Date() }
            : {}),
          ...(dto.industryKey ? { industryKey: dto.industryKey } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
        },
      });
    });
    if (dto.industryKey) {
      const keys = this.management(dto.industryKey)?.defaultModules ?? [];
      await this.prisma.$transaction(
        keys.map((moduleKey) =>
          this.prisma.businessModuleActivation.upsert({
            where: { workspaceId_moduleKey: { workspaceId, moduleKey } },
            update: { enabled: true, enabledAt: new Date() },
            create: {
              workspaceId,
              moduleKey,
              enabled: true,
              enabledAt: new Date(),
            },
          }),
        ),
      );
    }
    return this.resolve(userId);
  }

  async removeWorkspace(userId: string, workspaceId: string) {
    const workspace = await this.prisma.businessWorkspace.findFirst({
      where: { id: workspaceId, ownerId: userId },
    });
    if (!workspace) throw new NotFoundException('کسب‌وکار پیدا نشد');
    const count = await this.prisma.businessWorkspace.count({
      where: { ownerId: userId },
    });
    if (count <= 1) {
      throw new BadRequestException('حداقل یک کسب‌وکار باید باقی بماند');
    }
    await this.prisma.businessWorkspace.delete({ where: { id: workspaceId } });
    if (workspace.isDefault) {
      const next = await this.prisma.businessWorkspace.findFirst({
        where: { ownerId: userId },
        orderBy: { createdAt: 'asc' },
      });
      if (next) {
        await this.prisma.businessWorkspace.update({
          where: { id: next.id },
          data: { isDefault: true },
        });
      }
    }
    return this.listWorkspaces(userId);
  }

  // -------------------------------------------------------------------------
  //  Catalog / resolution
  // -------------------------------------------------------------------------

  async resolveCatalog() {
    await this.ensureManagementsLoaded();
    const prices = await this.prisma.businessModulePrice.findMany();
    return {
      modules: BUSINESS_MODULES,
      industries: this.managementCache,
      prices: prices.map((row) => this.priceView(row)),
    };
  }

  private priceView(row: {
    moduleKey: string;
    price: number;
    months: number;
    isActive: boolean;
    description: string | null;
  }): ModulePriceView {
    return {
      moduleKey: row.moduleKey,
      price: row.price,
      months: row.months,
      isActive: row.isActive,
      description: row.description,
    };
  }

  async resolve(userId: string): Promise<ResolvedWorkspace> {
    await this.ensureManagementsLoaded();
    const workspace = await this.ensureWorkspace(userId);
    const industry =
      this.management(workspace.industryKey) ?? this.baseManagement();
    if (!industry) {
      throw new BadRequestException('مدیریت کسب‌وکار پیش‌فرض یافت نشد');
    }
    const activationByKey = new Map(
      workspace.modules.map((row) => [row.moduleKey, row]),
    );
    const availableKeys = new Set(industry.modules);
    const defaultKeys = new Set(industry.defaultModules);
    const prices = await this.prisma.businessModulePrice.findMany();
    const priceByKey = new Map(prices.map((row) => [row.moduleKey, row]));
    const now = Date.now();

    const visibleKeys = new Set([
      ...industry.modules,
      ...activationByKey.keys(),
    ]);
    const modules: ResolvedBusinessModule[] = BUSINESS_MODULES.filter(
      (definition) => visibleKeys.has(definition.key),
    ).map((definition) => {
      const activation = activationByKey.get(definition.key);
      const paidUntil = activation?.paidUntil ?? null;
      const paidActive = !!paidUntil && paidUntil.getTime() > now;
      const enabled = activation
        ? activation.enabled && (!activation.paidUntil || paidActive)
        : definition.defaultEnabled && defaultKeys.has(definition.key);
      const priceRow = priceByKey.get(definition.key);
      const price = priceRow?.isActive ? priceRow.price : 0;
      const purchased = paidActive;
      const locked =
        definition.billable && !purchased && price > 0 && !enabled;
      return {
        ...definition,
        enabled,
        available: availableKeys.has(definition.key),
        price,
        months: 0,
        purchased,
        paidUntil: paidUntil ? paidUntil.toISOString() : null,
        locked,
      };
    });

    // Businesses are unlimited now (each owns its own subscription), so the
    // capacity payload only reports how many exist.
    const used = await this.prisma.businessWorkspace.count({
      where: { ownerId: userId },
    });
    const paid = await this.paidState(workspace.id);

    return {
      id: workspace.id,
      name: workspace.name,
      isPlaceholder: workspace.isPlaceholder,
      pendingName: workspace.pendingName ?? null,
      publicSlug: workspace.publicSlug,
      industryKey: industry.key,
      industry,
      isDefault: workspace.isDefault,
      modules,
      industries: this.managementCache,
      capacity: { max: 9999, used },
      industryLocked: paid.locked,
      subscriptionPaidUntil: paid.paidUntil
        ? paid.paidUntil.toISOString()
        : null,
    };
  }

  async updateWorkspace(
    userId: string,
    dto: { name?: string },
  ): Promise<ResolvedWorkspace> {
    const workspace = await this.ensureWorkspace(userId);
    const nextName = dto.name?.trim();
    // Renaming is a public-facing change: it waits for admin approval and the
    // live name (and its stable publicSlug) stay untouched in the meantime.
    if (nextName && nextName !== workspace.name) {
      await this.prisma.businessWorkspace.update({
        where: { id: workspace.id },
        data: { pendingName: nextName, nameRequestedAt: new Date() },
      });
    }
    return this.resolve(userId);
  }

  /** Workspaces whose display-name change is waiting for admin approval. */
  async listNameRequests() {
    return this.prisma.businessWorkspace.findMany({
      where: { pendingName: { not: null } },
      select: {
        id: true,
        name: true,
        pendingName: true,
        nameRequestedAt: true,
        owner: { select: { id: true, fullName: true, phone: true } },
      },
      orderBy: { nameRequestedAt: 'asc' },
    });
  }

  async approveNameRequest(id: string) {
    const workspace = await this.prisma.businessWorkspace.findUnique({
      where: { id },
    });
    if (!workspace || !workspace.pendingName) {
      throw new NotFoundException('درخواست تغییر نام پیدا نشد');
    }
    return this.prisma.businessWorkspace.update({
      where: { id },
      data: {
        name: workspace.pendingName,
        pendingName: null,
        nameRequestedAt: null,
      },
    });
  }

  async rejectNameRequest(id: string) {
    const workspace = await this.prisma.businessWorkspace.findUnique({
      where: { id },
    });
    if (!workspace || !workspace.pendingName) {
      throw new NotFoundException('درخواست تغییر نام پیدا نشد');
    }
    return this.prisma.businessWorkspace.update({
      where: { id },
      data: { pendingName: null, nameRequestedAt: null },
    });
  }

  async setIndustry(userId: string, industryKey: string): Promise<ResolvedWorkspace> {
    await this.ensureManagementsLoaded();
    const industry = this.management(industryKey);
    if (!industry) {
      throw new BadRequestException('صنف انتخاب‌شده معتبر نیست');
    }
    const workspace = await this.ensureWorkspace(userId);
    if ((await this.paidState(workspace.id)).locked) {
      throw new ForbiddenException({
        message:
          'پس از خرید «مدیریت کسب‌وکار»، صنف این کسب‌وکار ثابت می‌شود. برای صنف دیگر یک کسب‌وکار جدید بسازید.',
        code: 'INDUSTRY_LOCKED',
      });
    }
    const keys = industry.defaultModules;

    await this.prisma.$transaction([
      this.prisma.businessWorkspace.update({
        where: { id: workspace.id },
        data: { industryKey: industry.key },
      }),
      ...keys.map((moduleKey) =>
        this.prisma.businessModuleActivation.upsert({
          where: {
            workspaceId_moduleKey: { workspaceId: workspace.id, moduleKey },
          },
          update: { enabled: true, enabledAt: new Date() },
          create: {
            workspaceId: workspace.id,
            moduleKey,
            enabled: true,
            enabledAt: new Date(),
          },
        }),
      ),
    ]);
    return this.resolve(userId);
  }

  async setModuleEnabled(
    userId: string,
    moduleKey: string,
    enabled: boolean,
  ): Promise<ResolvedWorkspace> {
    const definition = getBusinessModule(moduleKey);
    if (!definition) {
      throw new BadRequestException('ماژول انتخاب‌شده معتبر نیست');
    }
    const workspace = await this.ensureWorkspace(userId);
    const current = await this.resolve(userId);
    const resolved = current.modules.find((item) => item.key === moduleKey);

    if (enabled) {
      if (definition.billable && resolved?.price && !resolved.purchased) {
        throw new ForbiddenException({
          message: `ماژول «${definition.label}» نیاز به خرید دارد. آن را از «مدیریت کسب‌وکار» تهیه کنید.`,
          code: 'MODULE_PURCHASE_REQUIRED',
        });
      }
      const keys = withDependencies([moduleKey]);
      await this.prisma.$transaction(
        keys.map((key) =>
          this.prisma.businessModuleActivation.upsert({
            where: {
              workspaceId_moduleKey: { workspaceId: workspace.id, moduleKey: key },
            },
            update: { enabled: true, enabledAt: new Date() },
            create: {
              workspaceId: workspace.id,
              moduleKey: key,
              enabled: true,
              enabledAt: new Date(),
            },
          }),
        ),
      );
    } else {
      const dependents = current.modules.filter(
        (item) => item.enabled && (item.dependsOn ?? []).includes(moduleKey),
      );
      if (dependents.length) {
        throw new ConflictException({
          message: `ابتدا ماژول‌های وابسته را غیرفعال کنید: ${dependents
            .map((item) => item.label)
            .join('، ')}`,
          code: 'MODULE_HAS_DEPENDENTS',
        });
      }
      await this.prisma.businessModuleActivation.upsert({
        where: {
          workspaceId_moduleKey: { workspaceId: workspace.id, moduleKey },
        },
        update: { enabled: false },
        create: {
          workspaceId: workspace.id,
          moduleKey,
          enabled: false,
        },
      });
    }
    return this.resolve(userId);
  }

  /**
   * Server-side gate used by `@RequireModule(...)`. It checks the global admin
   * feature flag first (so a module can be stopped for everyone) and then the
   * per-workspace activation.
   */
  async assertModuleEnabled(userId: string, moduleKey: string): Promise<void> {
    const definition = getBusinessModule(moduleKey);
    if (!definition) {
      throw new BadRequestException('ماژول انتخاب‌شده معتبر نیست');
    }
    if (definition.featureFlag) {
      await this.settings.assertFeatureEnabled(definition.featureFlag);
    }
    if (!definition.enforced) return;

    const workspace = await this.resolve(userId);
    const module = workspace.modules.find((item) => item.key === moduleKey);
    if (!module?.enabled) {
      throw new ForbiddenException({
        message: `ماژول «${definition.label}» برای این کسب‌وکار فعال نیست. آن را از «مدیریت کسب‌وکار» فعال کنید.`,
        code: 'MODULE_DISABLED',
      });
    }
  }

  // -------------------------------------------------------------------------
  //  Purchase (wallet or PayPing)
  // -------------------------------------------------------------------------

  async listPurchases(userId: string) {
    const workspace = await this.ensureWorkspace(userId);
    return this.prisma.businessModulePurchase.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /**
   * The «مدیریت کسب‌وکار» catalog: every industry package with its modules,
   * which ones are active for this workspace, and the total price of the
   * package (sum of module prices) plus what is still payable.
   */
  async listManagements(userId: string): Promise<ManagementPackageView[]> {
    await this.ensureManagementsLoaded();
    const workspace = await this.ensureWorkspace(userId);
    const prices = await this.prisma.businessModulePrice.findMany();
    const priceByKey = new Map(prices.map((row) => [row.moduleKey, row]));
    const activationByKey = new Map(
      workspace.modules.map((row) => [row.moduleKey, row]),
    );
    const now = Date.now();
    const paid = await this.paidState(workspace.id);
    // Paid «مدیریت کسب‌وکار» purchases of this workspace, used to decide
    // whether the one-time renewal is still available and which term it had.
    const paidPackagePurchases =
      await this.prisma.businessModulePurchase.findMany({
        where: {
          workspaceId: workspace.id,
          status: 'PAID',
          moduleKey: { startsWith: 'package:' },
        },
        select: { moduleKey: true, months: true, expiresAt: true },
        orderBy: { createdAt: 'asc' },
      });

    // Packages the admin has linked to this workspace's business category.
    // When no link exists we keep the legacy behaviour (show every available
    // package) so an un-migrated installation never loses its catalogue.
    const categoryIds = await this.workspaceCategoryIds(workspace);
    let linkedKeys: Set<string> | null = null;
    if (categoryIds.length > 0) {
      const links = await this.prisma.businessManagementCategory.findMany({
        where: { categoryId: { in: categoryIds } },
        include: { management: { select: { key: true } } },
      });
      if (links.length > 0) {
        linkedKeys = new Set(links.map((link) => link.management.key));
      } else {
        // No admin link yet: fall back to the keyword mapping so the buyer
        // still only sees the package that matches their category.
        const category = await this.prisma.businessCategory.findUnique({
          where: { id: categoryIds[0] },
          select: { id: true, name: true },
        });
        if (category) {
          linkedKeys = new Set([
            await this.managementKeyForCategory(category.id, category.name),
          ]);
        }
      }
    }

    // Once a management is bought, the trade is fixed: only that package is
    // offered (to renew/upgrade), so the user is never nudged into a second
    // unrelated package inside the same workspace.
    return this.managementCache
      .filter(
        (industry) =>
          industry.available &&
          (!paid.locked || industry.key === workspace.industryKey) &&
          (!linkedKeys ||
            linkedKeys.has(industry.key) ||
            industry.key === workspace.industryKey),
      )
      .map((industry) => {
      const modules: ResolvedBusinessModule[] = BUSINESS_MODULES.filter(
        (definition) => industry.modules.includes(definition.key),
      ).map((definition) => {
        const activation = activationByKey.get(definition.key);
        const paidUntil = activation?.paidUntil ?? null;
        const paidActive = !!paidUntil && paidUntil.getTime() > now;
        const enabled = activation
          ? activation.enabled && (!activation.paidUntil || paidActive)
          : definition.defaultEnabled;
        const priceRow = priceByKey.get(definition.key);
        const price = priceRow?.isActive ? priceRow.price : 0;
        return {
          ...definition,
          enabled,
          available: true,
          price,
          months: 0,
          purchased: paidActive,
          paidUntil: paidUntil ? paidUntil.toISOString() : null,
          locked:
            definition.billable && !paidActive && price > 0 && !enabled,
        };
      });
      const billable = modules.filter((module) => module.billable);
      const totalPrice = billable.reduce((sum, module) => sum + module.price, 0);
      const paidUntil =
        modules
          .map((module) => module.paidUntil)
          .filter((value): value is string => Boolean(value))
          .sort()
          .pop() ?? null;
      const ownPurchases = paidPackagePurchases.filter(
        (row) => row.moduleKey === `package:${industry.key}`,
      );
      const currentMonths = ownPurchases.reduce(
        (max, row) => Math.max(max, row.months || 0),
        0,
      );
      // The one-time «تمدید با حفظ مانده» is scoped to the *current* paid term:
      // it is only blocked once an upgrade has already been made while the term
      // is still running. After the term expires there is no remaining period to
      // carry over, so the workspace starts a fresh purchase again (the new
      // per-business model allows renewal after expiry).
      const paidUntilDate = paidUntil ? new Date(paidUntil) : null;
      const termActive = Boolean(
        paidUntilDate && paidUntilDate.getTime() > now,
      );
      const alreadyExtended =
        ownPurchases.filter(
          (row) =>
            row.expiresAt && row.expiresAt.getTime() > now,
        ).length > 1;
      const extensionTerms = alreadyExtended
        ? []
        : this.managementTerms(totalPrice, industry.discounts).filter(
            (option) => option.months > currentMonths,
          );
      const remainingDays =
        paidUntilDate && paidUntilDate.getTime() > now
          ? Math.ceil((paidUntilDate.getTime() - now) / 86_400_000)
          : 0;
      return {
        key: industry.key,
        label: industry.label,
        description: industry.description,
        modules,
        totalPrice,
        remainingPrice: billable
          .filter((module) => !module.purchased)
          .reduce((sum, module) => sum + module.price, 0),
        terms: this.managementTerms(totalPrice, industry.discounts),
        active: modules.every((module) => module.enabled),
        activeModules: modules.filter((module) => module.enabled).length,
        moduleCount: modules.length,
        paidUntil,
        extension: {
          allowed:
            paid.locked &&
            industry.key === workspace.industryKey &&
            termActive &&
            !alreadyExtended &&
            totalPrice > 0 &&
            extensionTerms.length > 0,
          alreadyExtended,
          currentMonths,
          remainingDays,
          terms: extensionTerms,
          paidUntil,
        },
      };
    });
  }

  /** Display label of one industry package (falls back to the key). */
  async managementLabel(industryKey: string): Promise<string> {
    await this.ensureManagementsLoaded();
    return this.management(industryKey)?.label ?? industryKey;
  }

  /**
   * The «مدیریت کسب‌وکار» package that matches this user's business category,
   * regardless of plan. The subscriptions page uses it to nudge a buyer who
   * has not purchased the matching package yet; a free plan still sees it but
   * `canPurchase` is false so the UI can ask them to upgrade first.
   *
   * The base package («کسب‌وکار عمومی») is free and always active for every
   * workspace, so a user who never picked an industry is never nudged to buy or
   * upgrade for it. `free` lets the UI show it as active rather than a catalogue
   * entry with a purchase button.
   */
  async suggestedManagement(userId: string): Promise<{
    key: string;
    label: string;
    description: string;
    totalPrice: number;
    terms: ManagementTerm[];
    purchased: boolean;
    free: boolean;
    paidUntil: string | null;
    canPurchase: boolean;
  } | null> {
    await this.ensureManagementsLoaded();
    const workspace = await this.ensureWorkspace(userId);
    const categoryIds = await this.workspaceCategoryIds(workspace);
    let key = workspace.industryKey;
    if (categoryIds.length > 0) {
      const link = await this.prisma.businessManagementCategory.findFirst({
        where: {
          categoryId: { in: categoryIds },
          management: { available: true },
        },
        include: { management: { select: { key: true } } },
      });
      if (link?.management?.key) key = link.management.key;
    }
    const industry = this.management(key) ?? this.management('generalBusiness');
    if (!industry) return null;
    // The base package is the free default for any workspace whose category has
    // no (or not yet built) management package, so it is always considered
    // active — even on the free subscription.
    const isBasePackage = industry.isBase || industry.key === 'generalBusiness';

    const prices = await this.prisma.businessModulePrice.findMany();
    const priceByKey = new Map(prices.map((row) => [row.moduleKey, row]));
    const totalPrice = BUSINESS_MODULES.filter(
      (definition) =>
        industry.modules.includes(definition.key) && definition.billable,
    ).reduce((sum, definition) => {
      const row = priceByKey.get(definition.key);
      return sum + (row?.isActive ? row.price : 0);
    }, 0);
    const paid = await this.paidState(workspace.id);
    const paidUntilDate = paid.paidUntil;
    const purchased =
      isBasePackage ||
      (!!paidUntilDate && paidUntilDate.getTime() > Date.now());
    return {
      key: industry.key,
      label: industry.label,
      description: industry.description,
      totalPrice,
      terms: this.managementTerms(totalPrice, industry.discounts),
      purchased,
      free: isBasePackage,
      paidUntil:
        !isBasePackage && paidUntilDate ? paidUntilDate.toISOString() : null,
      // A free-plan business may still hold a «مدیریت کسب‌وکار» package, so the
      // only thing that blocks a purchase is the always-free base package.
      canPurchase: !isBasePackage,
    };
  }

  /**
   * Resolve the management package a business category belongs to. The admin
   * links categories to packages in «ماژول‌های کسب‌وکار»; when no link exists
   * yet we keep the legacy keyword mapping so older data still works.
   */
  async managementKeyForCategory(
    categoryId?: string | null,
    categoryName?: string | null,
  ): Promise<string> {
    await this.ensureManagementsLoaded();
    if (categoryId) {
      const link = await this.prisma.businessManagementCategory.findFirst({
        where: { categoryId, management: { available: true } },
        include: { management: { select: { key: true } } },
      });
      if (link?.management?.key) return link.management.key;
    }
    if (categoryName?.trim()) {
      return industryKeyForCategoryName(categoryName);
    }
    return 'generalBusiness';
  }

  /** Category ids linked to the workspace's saved business category. */
  private async workspaceCategoryIds(workspace: {
    onboardingData: Prisma.JsonValue | null;
  }): Promise<string[]> {
    const data = (workspace.onboardingData ?? {}) as {
      businessId?: unknown;
    };
    const id = typeof data.businessId === 'string' ? data.businessId : null;
    if (!id) return [];
    const category = await this.prisma.businessCategory.findUnique({
      where: { id },
      select: { id: true },
    });
    return category ? [category.id] : [];
  }

  /** Buy a whole «مدیریت کسب‌وکار» package (all its modules at once). */
  async purchaseManagement(
    userId: string,
    packageKey: string,
    requestedMonths?: number,
    returnTo?: string,
    requestedMinutes?: number,
  ) {
    await this.ensureManagementsLoaded();
    const industry = this.management(packageKey);
    if (!industry) {
      throw new BadRequestException('مدیریت کسب‌وکار انتخاب‌شده معتبر نیست');
    }
    const workspace = await this.ensureWorkspace(userId);
    const views = await this.listManagements(userId);
    const view = views.find((item) => item.key === packageKey);
    if (!view) {
      throw new BadRequestException(
        'این صنف برای کسب‌وکار فعلی قابل خرید نیست؛ برای صنف دیگر یک کسب‌وکار جدید بسازید',
      );
    }
    // Modules carry a monthly price; the management owns the term discounts.
    const months = ([1, 3, 6, 12] as const).includes(
      requestedMonths as 1 | 3 | 6 | 12,
    )
      ? (requestedMonths as 1 | 3 | 6 | 12)
      : 1;
    // Dev-only minute term (local expiry testing); independent from the plan.
    const minutes = isDevMinuteTerm(requestedMinutes)
      ? Number(requestedMinutes)
      : null;
    // A workspace that already bought its package may renew the *same* package
    // once with a longer term while the current term is still running; the
    // unused days are carried over so a paid-for period is never thrown away.
    // Once the term has expired there is nothing to carry over, so it becomes a
    // fresh purchase with any term (the new per-business model allows renewal
    // after expiry).
    const paid = await this.paidState(workspace.id);
    const termActive = Boolean(
      paid.paidUntil && paid.paidUntil.getTime() > Date.now(),
    );
    const isExtension =
      paid.locked && termActive && workspace.industryKey === packageKey;
    let basePrice: number;
    let targetPaidUntil: Date | null = null;
    if (isExtension) {
      const extension = view.extension;
      if (!extension || extension.alreadyExtended) {
        throw new BadRequestException(
          'امکان تمدید مدیریت کسب‌وکار تنها یک‌بار وجود دارد',
        );
      }
      if (!extension.terms.some((item) => item.months === months)) {
        throw new BadRequestException(
          'برای تمدید باید دوره‌ای طولانی‌تر از دوره‌ی فعلی انتخاب کنید',
        );
      }
      basePrice = view.totalPrice;
      const current = paid.paidUntil;
      const from =
        current && current.getTime() > Date.now() ? current : new Date();
      targetPaidUntil = addTerm(from, months, minutes);
    } else {
      const chargeable = view.modules.filter(
        (module) => module.billable && !module.purchased && module.price > 0,
      );
      basePrice = chargeable.reduce((sum, module) => sum + module.price, 0);
    }
    const term = this.managementTerms(basePrice, industry.discounts).find(
      (item) =>
        minutes != null
          ? item.minutes === minutes
          : item.minutes === null && item.months === months,
    );
    const amount = term?.price ?? 0;
    const purchaseExpiresAt = isExtension
      ? targetPaidUntil
      : months > 0 || minutes
        ? addTerm(new Date(), months, minutes)
        : null;
    if (amount <= 0) {
      await this.activatePackage(
        workspace.id,
        packageKey,
        months,
        purchaseExpiresAt,
      );
      return {
        free: true,
        activated: true,
        extended: isExtension,
        paidUntil: purchaseExpiresAt?.toISOString() ?? null,
      };
    }

    const onlineOnly = await this.settings.getPaymentsOnlineOnly();
    if (!onlineOnly && (await this.settings.isFeatureEnabled('featureWallet'))) {
      const purchase = await this.prisma.businessModulePurchase.create({
        data: {
          workspaceId: workspace.id,
          moduleKey: `package:${packageKey}`,
          userId,
          amount,
          months,
          termMinutes: minutes,
          status: 'PAID',
          clientRefId: randomBytes(16).toString('hex'),
          paidAt: new Date(),
          expiresAt: purchaseExpiresAt,
        },
      });
      const charged = await this.wallet.charge({
        userId,
        kind: WalletEntryKind.BUSINESS_MODULE,
        amount,
        title: isExtension
          ? `تمدید مدیریت کسب‌وکار «${industry.label}»`
          : `خرید مدیریت کسب‌وکار «${industry.label}»`,
        sourceType: 'BUSINESS_MODULE',
        sourceId: purchase.id,
        idempotencyKey: `business-package:${purchase.id}`,
      });
      await this.activatePackage(
        workspace.id,
        packageKey,
        months,
        purchaseExpiresAt ?? undefined,
      );
      await this.recordModuleInvoice(purchase, { isExtension });
      await this.notifications.notify({
        userId,
        type: NotificationType.SUCCESS,
        title: isExtension
          ? 'مدیریت کسب‌وکار تمدید شد'
          : 'مدیریت کسب‌وکار فعال شد',
        body:
          charged > 0
            ? `مدیریت «${industry.label}» ${isExtension ? 'تمدید' : 'فعال'} شد و مبلغ ${charged.toLocaleString('fa-IR')} تومان به بدهی کیف پول شما اضافه شد.`
            : `مدیریت «${industry.label}» ${isExtension ? 'تمدید' : 'فعال'} شد.`,
        link: '/dashboard/business',
      });
      return {
        wallet: true,
        activated: true,
        extended: isExtension,
        amount: charged,
        purchase,
        paidUntil: targetPaidUntil?.toISOString() ?? null,
      };
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, phone: true, email: true },
    });
    const clientRefId = randomBytes(16).toString('hex');
    const purchase = await this.prisma.businessModulePurchase.create({
      data: {
        workspaceId: workspace.id,
        moduleKey: `package:${packageKey}`,
        userId,
        amount,
        months,
        termMinutes: minutes,
        clientRefId,
        // For a renewal the target expiry is fixed up-front so a slow callback
        // still credits the carried-over days.
        ...(isExtension ? { expiresAt: targetPaidUntil } : {}),
      },
    });
    const returnUrl = `${paypingReturnBaseUrl()}/api/business-modules/payments/callback`;
    let result: { paymentCode?: string; url?: string } | null = null;
    try {
      result = this.simulator.isEnabled
        ? this.simulator.createPayment({
            amount,
            returnUrl,
            clientRefId,
            description: `مدیریت ${industry.label} — شمالی‌کارت`,
          })
        : ((await this.payping.createPayment({
            amount,
            returnUrl,
            payerIdentity: user?.phone ?? user?.email ?? undefined,
            payerName: user?.fullName ?? undefined,
            description: `مدیریت ${industry.label} — شمالی‌کارت`,
            clientRefId,
            isReversible: false,
          })) as { paymentCode?: string; url?: string } | null);
    } catch (error) {
      await this.prisma.businessModulePurchase.update({
        where: { id: purchase.id },
        data: { status: 'FAILED' },
      });
      throw error;
    }
    if (!result?.paymentCode || !result?.url) {
      await this.prisma.businessModulePurchase.update({
        where: { id: purchase.id },
        data: { status: 'FAILED' },
      });
      throw new BadGatewayException('ساخت پرداخت در پی‌پینگ ناموفق بود');
    }
    await this.prisma.businessModulePurchase.update({
      where: { id: purchase.id },
      data: { paymentCode: result.paymentCode, gatewayUrl: result.url },
    });
    return {
      paymentId: purchase.id,
      amount,
      months,
      extended: isExtension,
      paidUntil: targetPaidUntil?.toISOString() ?? null,
      paymentCode: result.paymentCode,
      url: result.url,
      returnTo: returnTo && /^\/(?!\/)/.test(returnTo) ? returnTo : null,
    };
  }

  /** Enable every module of a package and make it the workspace's industry. */
  private async activatePackage(
    workspaceId: string,
    packageKey: string,
    months: number,
    paidUntilOverride?: Date | null,
  ) {
    await this.ensureManagementsLoaded();
    const industry = this.management(packageKey);
    if (!industry) return;
    const keys = withDependencies(industry.modules);
    const paidUntil =
      months > 0
        ? (paidUntilOverride ?? addMonths(new Date(), months))
        : null;
    // Only modules that actually carry a price should expire. Free/default
    // modules stay enabled regardless of the purchased term.
    const prices = await this.prisma.businessModulePrice.findMany({
      where: { moduleKey: { in: keys }, isActive: true },
      select: { moduleKey: true, price: true },
    });
    const paidKeys = new Set(
      prices.filter((row) => row.price > 0).map((row) => row.moduleKey),
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.businessWorkspace.update({
        where: { id: workspaceId },
        data: { industryKey: packageKey },
      });
      for (const key of keys) {
        const definition = getBusinessModule(key);
        const timeLimited = Boolean(definition?.billable && paidKeys.has(key));
        await tx.businessModuleActivation.upsert({
          where: { workspaceId_moduleKey: { workspaceId, moduleKey: key } },
          update: {
            enabled: true,
            enabledAt: new Date(),
            ...(timeLimited ? { paidUntil } : {}),
          },
          create: {
            workspaceId,
            moduleKey: key,
            enabled: true,
            enabledAt: new Date(),
            ...(timeLimited ? { paidUntil } : {}),
          },
        });
      }
    });
  }

  private async requirePrice(moduleKey: string) {
    const definition = getBusinessModule(moduleKey);
    if (!definition) throw new BadRequestException('ماژول انتخاب‌شده معتبر نیست');
    if (!definition.billable) {
      throw new BadRequestException('این ماژول رایگان و پیش‌فرض است');
    }
    const price = await this.prisma.businessModulePrice.findUnique({
      where: { moduleKey },
    });
    if (!price || !price.isActive) {
      throw new BadRequestException(
        'قیمت این ماژول هنوز توسط مدیر تعیین نشده است',
      );
    }
    return { definition, price };
  }

  /**
   * Archive a paid module/package purchase as an invoice, so every settled
   * business-module payment shows up in the admin finance panel and the user's
   * «پرداخت‌های من» with full details (rule: every payment has an invoice).
   * Idempotent per purchase id.
   */
  private async recordModuleInvoice(
    purchase: {
      id: string;
      workspaceId: string;
      moduleKey: string;
      userId: string;
      amount: number;
      months: number;
      paidAt: Date | null;
      expiresAt: Date | null;
    },
    options: { isExtension?: boolean } = {},
  ) {
    const isPackage = purchase.moduleKey.startsWith('package:');
    const key = isPackage
      ? purchase.moduleKey.slice('package:'.length)
      : purchase.moduleKey;
    const label = isPackage
      ? (this.management(key)?.label ?? key)
      : (getBusinessModule(key)?.label ?? key);
    const isExtension = options.isExtension ?? false;
    const paidAt = purchase.paidAt ?? new Date();
    await this.finance.recordSale({
      sourceType: FINANCE_SOURCE_TYPES.BUSINESS_MODULE,
      sourceId: purchase.id,
      title: isPackage
        ? `${isExtension ? 'تمدید' : 'خرید'} مدیریت کسب‌وکار «${label}»`
        : `خرید ماژول «${label}»`,
      amount: purchase.amount,
      issuedAt: paidAt,
      paidAt,
      userId: purchase.userId,
      metadata: {
        moduleKey: purchase.moduleKey,
        months: purchase.months,
        workspaceId: purchase.workspaceId,
        expiresAt: purchase.expiresAt?.toISOString() ?? null,
      },
    });
  }

  async purchase(
    userId: string,
    moduleKey: string,
    requestedMonths?: number,
    returnTo?: string,
  ) {
    const { definition, price } = await this.requirePrice(moduleKey);
    const workspace = await this.ensureWorkspace(userId);
    const months =
      Number.isFinite(requestedMonths) && requestedMonths! > 0
        ? Math.min(Math.round(requestedMonths!), 24)
        : price.months;
    const amount = price.price * (months || 1);
    if (amount <= 0) {
      await this.activateModule(workspace.id, moduleKey, months);
      return { free: true, activated: true };
    }

    const existing = await this.prisma.businessModuleActivation.findUnique({
      where: {
        workspaceId_moduleKey: { workspaceId: workspace.id, moduleKey },
      },
    });
    if (existing?.paidUntil && existing.paidUntil.getTime() > Date.now()) {
      throw new ConflictException('این ماژول برای کسب‌وکار شما فعال است');
    }

    const onlineOnly = await this.settings.getPaymentsOnlineOnly();
    if (!onlineOnly && (await this.settings.isFeatureEnabled('featureWallet'))) {
      const purchase = await this.prisma.businessModulePurchase.create({
        data: {
          workspaceId: workspace.id,
          moduleKey,
          userId,
          amount,
          months,
          status: 'PAID',
          clientRefId: randomBytes(16).toString('hex'),
          paidAt: new Date(),
          expiresAt: months > 0 ? addMonths(new Date(), months) : null,
        },
      });
      const charged = await this.wallet.charge({
        userId,
        kind: WalletEntryKind.BUSINESS_MODULE,
        amount,
        title: `خرید ماژول «${definition.label}»`,
        sourceType: 'BUSINESS_MODULE',
        sourceId: purchase.id,
        idempotencyKey: `business-module:${purchase.id}`,
      });
      await this.activateModule(workspace.id, moduleKey, months);
      await this.recordModuleInvoice(purchase);
      await this.notifications.notify({
        userId,
        type: NotificationType.SUCCESS,
        title: 'ماژول کسب‌وکار فعال شد',
        body:
          charged > 0
            ? `ماژول «${definition.label}» فعال شد و مبلغ ${charged.toLocaleString('fa-IR')} تومان به بدهی کیف پول شما اضافه شد.`
            : `ماژول «${definition.label}» فعال شد.`,
        link: '/dashboard/business',
      });
      return { wallet: true, activated: true, amount: charged, purchase };
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, phone: true, email: true },
    });
    const clientRefId = randomBytes(16).toString('hex');
    const purchase = await this.prisma.businessModulePurchase.create({
      data: {
        workspaceId: workspace.id,
        moduleKey,
        userId,
        amount,
        months,
        clientRefId,
      },
    });
    const returnUrl = `${paypingReturnBaseUrl()}/api/business-modules/payments/callback`;
    let result: { paymentCode?: string; url?: string } | null = null;
    try {
      result = this.simulator.isEnabled
        ? this.simulator.createPayment({
            amount,
            returnUrl,
            clientRefId,
            description: `ماژول ${definition.label} — شمالی‌کارت`,
          })
        : ((await this.payping.createPayment({
            amount,
            returnUrl,
            payerIdentity: user?.phone ?? user?.email ?? undefined,
            payerName: user?.fullName ?? undefined,
            description: `ماژول ${definition.label} — شمالی‌کارت`,
            clientRefId,
            isReversible: false,
          })) as { paymentCode?: string; url?: string } | null);
    } catch (error) {
      await this.prisma.businessModulePurchase.update({
        where: { id: purchase.id },
        data: { status: 'FAILED' },
      });
      throw error;
    }
    if (!result?.paymentCode || !result?.url) {
      await this.prisma.businessModulePurchase.update({
        where: { id: purchase.id },
        data: { status: 'FAILED' },
      });
      throw new BadGatewayException('ساخت پرداخت در پی‌پینگ ناموفق بود');
    }
    await this.prisma.businessModulePurchase.update({
      where: { id: purchase.id },
      data: { paymentCode: result.paymentCode, gatewayUrl: result.url },
    });
    return {
      paymentId: purchase.id,
      amount,
      months,
      paymentCode: result.paymentCode,
      url: result.url,
      returnTo: returnTo && /^\/(?!\/)/.test(returnTo) ? returnTo : null,
    };
  }

  private async activateModule(
    workspaceId: string,
    moduleKey: string,
    months: number,
  ) {
    const keys = withDependencies([moduleKey]);
    const paidUntil = months > 0 ? addMonths(new Date(), months) : null;
    await this.prisma.$transaction(
      keys.map((key) =>
        this.prisma.businessModuleActivation.upsert({
          where: { workspaceId_moduleKey: { workspaceId, moduleKey: key } },
          update: {
            enabled: true,
            enabledAt: new Date(),
            ...(key === moduleKey ? { paidUntil } : {}),
          },
          create: {
            workspaceId,
            moduleKey: key,
            enabled: true,
            enabledAt: new Date(),
            ...(key === moduleKey ? { paidUntil } : {}),
          },
        }),
      ),
    );
  }

  async handlePurchaseCallback(params: {
    paymentCode?: string;
    refId?: string;
    clientRefId?: string;
    status?: number;
  }) {
    const paymentCode = params.paymentCode?.trim() || undefined;
    const clientRefId = params.clientRefId?.trim() || undefined;
    const purchase = paymentCode
      ? await this.prisma.businessModulePurchase.findUnique({
          where: { paymentCode },
        })
      : clientRefId
        ? await this.prisma.businessModulePurchase.findUnique({
            where: { clientRefId },
          })
        : null;
    const base = `${paypingReturnBaseUrl()}/dashboard/business/overview`;
    if (!purchase) {
      return { redirectUrl: `${base}?purchase=failed` };
    }
    if (purchase.status === 'PAID') {
      return { redirectUrl: `${base}?purchase=success` };
    }
    if (params.status === 0) {
      await this.prisma.businessModulePurchase.update({
        where: { id: purchase.id },
        data: { status: 'CANCELED' },
      });
      return { redirectUrl: `${base}?purchase=failed` };
    }
    if (!params.refId || !purchase.paymentCode) {
      return { redirectUrl: `${base}?purchase=failed` };
    }
    const paymentRefId = Number(params.refId);
    if (!Number.isFinite(paymentRefId)) {
      return { redirectUrl: `${base}?purchase=failed` };
    }
    type VerifyResult = {
      amount?: number;
      clientRefId?: string;
      paymentRefId?: number;
      payedDate?: string;
    };
    let verified: VerifyResult | null = null;
    let alreadyVerified = false;
    try {
      if (this.simulator.handles(purchase.paymentCode)) {
        verified = this.simulator.verifyPayment({
          paymentCode: purchase.paymentCode,
          amount: purchase.amount,
          clientRefId: purchase.clientRefId,
        });
      } else {
        // PayPing's `/v3/pay/verify` expects `paymentRefId` (number) plus the
        // original `amount`; sending `refId` or omitting the amount is rejected
        // and used to fail the purchase even though the bank had charged it.
        verified = (await this.payping.verifyPayment({
          paymentRefId,
          paymentCode: purchase.paymentCode,
          amount: purchase.amount,
        })) as VerifyResult;
      }
    } catch (error) {
      const current = await this.prisma.businessModulePurchase.findUnique({
        where: { id: purchase.id },
      });
      if (current?.status === 'PAID') {
        return { redirectUrl: `${base}?purchase=success` };
      }
      const upstreamStatus = (error as { paypingStatus?: number }).paypingStatus;
      const status =
        upstreamStatus ??
        (error instanceof HttpException ? error.getStatus() : 500);
      if (status === 409) {
        // PayPing code 110: the transaction is already verified (e.g. a
        // duplicated callback). Continue and activate instead of failing.
        alreadyVerified = true;
      } else if (status >= 500) {
        // Verification is still processing upstream; keep the purchase open so
        // a later callback can finish it.
        return { redirectUrl: `${base}?purchase=pending` };
      } else {
        await this.prisma.businessModulePurchase.update({
          where: { id: purchase.id },
          data: { status: 'FAILED' },
        });
        return { redirectUrl: `${base}?purchase=failed` };
      }
    }
    if (
      !alreadyVerified &&
      verified &&
      typeof verified.amount === 'number' &&
      verified.amount !== purchase.amount
    ) {
      await this.prisma.businessModulePurchase.update({
        where: { id: purchase.id },
        data: { status: 'FAILED' },
      });
      return { redirectUrl: `${base}?purchase=failed` };
    }
    const isPackage = purchase.moduleKey.startsWith('package:');
    // A «تمدید» purchase carries its pre-computed target expiry from creation
    // time, so the days carried over from the previous term are not lost when
    // the callback arrives late.
    const isExtension = isPackage && Boolean(purchase.expiresAt);
    // A dev-only minute purchase also needs a minute-aware expiry.
    const resolvedExpiresAt =
      purchase.expiresAt ??
      (purchase.months > 0 || purchase.termMinutes
        ? addTerm(new Date(), purchase.months, purchase.termMinutes)
        : null);
    await this.prisma.businessModulePurchase.update({
      where: { id: purchase.id },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        expiresAt: resolvedExpiresAt,
      },
    });
    if (isPackage) {
      await this.activatePackage(
        purchase.workspaceId,
        purchase.moduleKey.slice('package:'.length),
        purchase.months,
        resolvedExpiresAt ?? undefined,
      );
    } else {
      await this.activateModule(
        purchase.workspaceId,
        purchase.moduleKey,
        purchase.months,
      );
    }
    await this.recordModuleInvoice(
      {
        ...purchase,
        paidAt: new Date(),
        expiresAt:
          purchase.expiresAt ??
          (purchase.months > 0 ? addMonths(new Date(), purchase.months) : null),
      },
      { isExtension },
    );
    await this.notifications.notify({
      userId: purchase.userId,
      type: NotificationType.SUCCESS,
      title: isPackage
        ? isExtension
          ? 'مدیریت کسب‌وکار تمدید شد'
          : 'مدیریت کسب‌وکار فعال شد'
        : 'ماژول کسب‌وکار فعال شد',
      body: isPackage
        ? isExtension
          ? 'پرداخت شما تأیید شد؛ دوره‌ی این مدیریت کسب‌وکار با احتساب مانده‌ی دوره‌ی قبل تمدید شد.'
          : 'پرداخت شما تأیید شد و تمام ماژول‌های این مدیریت کسب‌وکار فعال شد.'
        : 'پرداخت شما تأیید شد و ماژول موردنظر فعال شد.',
      link: '/dashboard/business',
    });
    return { redirectUrl: `${base}?purchase=success` };
  }

  // -------------------------------------------------------------------------
  //  Admin
  // -------------------------------------------------------------------------

  async adminCatalog() {
    await this.ensureManagementsLoaded();
    const [prices, activations, workspaces] = await Promise.all([
      this.prisma.businessModulePrice.findMany(),
      this.prisma.businessModuleActivation.groupBy({
        by: ['moduleKey'],
        where: { enabled: true },
        _count: { _all: true },
      }),
      this.prisma.businessWorkspace.count(),
    ]);
    const priceByKey = new Map(prices.map((row) => [row.moduleKey, row]));
    const countByKey = new Map(
      activations.map((row) => [row.moduleKey, row._count._all]),
    );
    return {
      modules: BUSINESS_MODULES.map((definition) => ({
        ...definition,
        price: priceByKey.get(definition.key)?.price ?? 0,
        months: 0,
        priceActive: priceByKey.get(definition.key)?.isActive ?? false,
        priceDescription: priceByKey.get(definition.key)?.description ?? null,
        enabledWorkspaces: countByKey.get(definition.key) ?? 0,
      })),
      industries: this.managementCache,
      totals: { workspaces },
    };
  }

  /** Every «مدیریت کسب‌وکار» as a card, with its modules and PayPing state. */
  async adminManagements(): Promise<AdminManagementView[]> {
    await this.ensureManagementsLoaded();
    const [prices, synced, links] = await Promise.all([
      this.prisma.businessModulePrice.findMany(),
      this.prisma.setting.findMany({
        where: { key: { startsWith: MANAGEMENT_PAYPING_SETTING_PREFIX } },
      }),
      this.prisma.businessManagementCategory.findMany({
        include: { category: { select: { id: true, name: true } } },
      }),
    ]);
    const priceByKey = new Map(prices.map((row) => [row.moduleKey, row]));
    const syncByKey = new Map(
      synced.map((row) => [
        row.key.slice(MANAGEMENT_PAYPING_SETTING_PREFIX.length),
        this.parseManagementSync(row.value),
      ]),
    );
    const categoriesByManagement = new Map<
      string,
      Array<{ id: string; name: string }>
    >();
    for (const link of links) {
      const list = categoriesByManagement.get(link.managementId) ?? [];
      list.push(link.category);
      categoriesByManagement.set(link.managementId, list);
    }

    return this.managementCache.map((industry) => {
      const modules: AdminManagementModuleView[] = BUSINESS_MODULES.filter(
        (definition) => industry.modules.includes(definition.key),
      ).map((definition) => {
        const priceRow = priceByKey.get(definition.key);
        return {
          key: definition.key,
          label: definition.label,
          group: definition.group,
          billable: definition.billable,
          defaultEnabled: definition.defaultEnabled,
          price: priceRow?.isActive ? priceRow.price : 0,
          months: 0,
          priceActive: priceRow?.isActive ?? false,
        };
      });
      const sync = syncByKey.get(industry.key);
      const managementId = this.managementIdByKey.get(industry.key);
      const categories = managementId
        ? categoriesByManagement.get(managementId) ?? []
        : [];
      const totalPrice = modules
        .filter((module) => module.billable)
        .reduce((sum, module) => sum + module.price, 0);
      return {
        key: industry.key,
        label: industry.label,
        description: industry.description,
        available: Boolean(industry.available),
        isBase: industry.isBase,
        categories,
        needsCategory: categories.length === 0,
        modules,
        totalPrice,
        discounts: industry.discounts,
        terms: this.managementTerms(totalPrice, industry.discounts),
        productCode: sync?.codes?.['1'] ?? sync?.code ?? null,
        productCodes: sync?.codes ?? {},
        lastSyncedAt: sync?.syncedAt ?? null,
        simulated: sync?.simulated ?? false,
      };
    });
  }

  /**
   * Create/update one PayPing «آیتم مالی» for a management card. The amount is
   * the sum of the card's module prices, so the merchant catalog always matches
   * what the user panel shows. In local dev the simulator returns a fake code
   * instead of touching the real merchant account.
   */
  async syncManagementPayping(packageKey: string) {
    await this.ensureManagementsLoaded();
    const industry = this.management(packageKey);
    if (!industry) {
      throw new BadRequestException('مدیریت کسب‌وکار انتخاب‌شده معتبر نیست');
    }
    const cards = await this.adminManagements();
    const card = cards.find((item) => item.key === packageKey);
    if (!card) {
      throw new BadRequestException('مدیریت کسب‌وکار انتخاب‌شده معتبر نیست');
    }
    const termCards = card.terms.filter((term) => term.price >= 1000);
    if (termCards.length === 0) {
      throw new BadRequestException(
        'برای ساخت محصول پی‌پینگ، مجموع قیمت ماژول‌های این مدیریت باید حداقل ۱۰۰۰ تومان باشد.',
      );
    }

    const settingKey = `${MANAGEMENT_PAYPING_SETTING_PREFIX}${packageKey}`;
    const previous = this.parseManagementSync(
      (await this.prisma.setting.findUnique({ where: { key: settingKey } }))
        ?.value ?? '',
    );
    const codes: Record<string, string | null> = { ...(previous?.codes ?? {}) };
    const amounts: Record<string, number> = {};
    let simulated = false;
    const terms: Array<{
      months: number;
      price: number;
      productCode: string | null;
      created: boolean;
    }> = [];

    for (const term of termCards) {
      const monthsKey = String(term.months);
      const termLabel =
        term.months === 1
          ? 'یک‌ماهه'
          : term.months === 12
            ? 'یک‌ساله'
            : `${term.months} ماهه`;
      const payload = {
        title: `مدیریت کسب‌وکار ${industry.label} — ${termLabel} — شمالی‌کارت`,
        description: industry.description,
        amount: term.price,
        defineAmountByUser: false,
        haveTax: false,
        unlimited: true,
      };
      let code = codes[monthsKey] ?? null;
      let created = false;

      if (this.simulator.isEnabled) {
        simulated = true;
        created = !code;
        code =
          code ??
          `SIM-PRODUCT-${packageKey}-${term.months}-${randomBytes(3).toString('hex')}`;
      } else {
        if (!this.payping.configured) {
          throw new ServiceUnavailableException(
            'توکن درگاه پرداخت پی‌پینگ تنظیم نشده است. مقدار PAYPING_TOKEN را در محیط سرور قرار دهید.',
          );
        }
        if (code) {
          try {
            await this.payping.updateProduct({ ...payload, code });
          } catch (error) {
            const status = (error as { paypingStatus?: number } | null)
              ?.paypingStatus;
            this.logger.warn(
              `PayPing management product ${code} update failed: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
            // A 4xx (e.g. the product was deleted in the PayPing console)
            // means the cached code is dead: recreate it instead of failing
            // the whole sync. Other failures are transient and surface as-is.
            if (typeof status === 'number' && status >= 400 && status < 500) {
              code = null;
            } else {
              throw error;
            }
          }
        }
        if (!code) {
          const result = (await this.payping.createProduct(payload)) as {
            code?: string;
          } | null;
          if (!result?.code) {
            throw new BadGatewayException(
              'ساخت محصول مدیریت کسب‌وکار در پی‌پینگ ناموفق بود؛ لطفاً دوباره تلاش کنید.',
            );
          }
          code = result.code;
          created = true;
        }
      }

      codes[monthsKey] = code;
      amounts[monthsKey] = term.price;
      terms.push({
        months: term.months,
        price: term.price,
        productCode: code,
        created,
      });
    }

    const syncedAt = new Date().toISOString();
    const value = JSON.stringify({ codes, amounts, syncedAt, simulated });
    await this.prisma.setting.upsert({
      where: { key: settingKey },
      create: { key: settingKey, value },
      update: { value },
    });
    await this.activity.log({
      action: 'BUSINESS_MANAGEMENT_PAYPING_SYNC',
      summary: `همگام‌سازی محصولات پی‌پینگ مدیریت «${industry.label}» (${terms
        .map((term) => `${term.months} ماهه`)
        .join('، ')})`,
      entityType: 'SETTING',
      entityId: settingKey,
    });

    return {
      packageKey,
      label: industry.label,
      terms,
      simulated,
      syncedAt,
      modules: card.modules.filter((module) => module.billable),
    };
  }

  private parseManagementSync(value: string): {
    code: string | null;
    codes: Record<string, string | null>;
    amounts: Record<string, number>;
    amount: number;
    syncedAt: string | null;
    simulated: boolean;
  } | null {
    try {
      const parsed = JSON.parse(value) as {
        code?: string | null;
        codes?: Record<string, string | null>;
        amounts?: Record<string, number>;
        amount?: number;
        syncedAt?: string | null;
        simulated?: boolean;
      };
      const codes = parsed.codes ?? (parsed.code ? { '1': parsed.code } : {});
      return {
        code: parsed.code ?? null,
        codes,
        amounts: parsed.amounts ?? {},
        amount: Number(parsed.amount) || 0,
        syncedAt: parsed.syncedAt ?? null,
        simulated: Boolean(parsed.simulated),
      };
    } catch {
      return null;
    }
  }

  async adminListWorkspaces(query: {
    q?: string;
    take?: number;
    ownerId?: string;
  }) {
    const take = clampLimit(query.take, 50, 200);
    const rows = await this.prisma.businessWorkspace.findMany({
      where: {
        ...(query.ownerId ? { ownerId: query.ownerId } : {}),
        ...(query.q
          ? {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' as const } },
                {
                  owner: {
                    OR: [
                      {
                        fullName: {
                          contains: query.q,
                          mode: 'insensitive' as const,
                        },
                      },
                      {
                        email: {
                          contains: query.q,
                          mode: 'insensitive' as const,
                        },
                      },
                      {
                        phone: {
                          contains: query.q,
                          mode: 'insensitive' as const,
                        },
                      },
                    ],
                  },
                },
              ],
            }
          : {}),
      },
      include: {
        owner: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
        modules: true,
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      industryKey: row.industryKey,
      isDefault: row.isDefault,
      createdAt: row.createdAt.toISOString(),
      owner: row.owner,
      modules: row.modules.map((module) => ({
        moduleKey: module.moduleKey,
        enabled: module.enabled,
        paidUntil: module.paidUntil?.toISOString() ?? null,
      })),
    }));
  }

  async adminSetModule(workspaceId: string, moduleKey: string, enabled: boolean) {
    const definition = getBusinessModule(moduleKey);
    if (!definition) throw new BadRequestException('ماژول انتخاب‌شده معتبر نیست');
    const workspace = await this.prisma.businessWorkspace.findUnique({
      where: { id: workspaceId },
      select: { id: true },
    });
    if (!workspace) throw new NotFoundException('کسب‌وکار پیدا نشد');
    const keys = enabled ? withDependencies([moduleKey]) : [moduleKey];
    await this.prisma.$transaction(
      keys.map((key) =>
        this.prisma.businessModuleActivation.upsert({
          where: { workspaceId_moduleKey: { workspaceId, moduleKey: key } },
          update: {
            enabled,
            ...(enabled ? { enabledAt: new Date() } : {}),
          },
          create: {
            workspaceId,
            moduleKey: key,
            enabled,
            enabledAt: enabled ? new Date() : null,
          },
        }),
      ),
    );
    await this.activity.log({
      action: 'BUSINESS_MODULE_ADMIN_SET',
      summary: `${enabled ? 'فعال‌سازی' : 'غیرفعال‌سازی'} ماژول «${definition.label}» توسط مدیر`,
      entityType: 'BUSINESS_WORKSPACE',
      entityId: workspaceId,
    });
    return { workspaceId, moduleKey, enabled };
  }

  async adminSetPrice(
    moduleKey: string,
    dto: {
      price?: number;
      isActive?: boolean;
      description?: string | null;
    },
  ) {
    const definition = getBusinessModule(moduleKey);
    if (!definition) throw new BadRequestException('ماژول انتخاب‌شده معتبر نیست');
    const row = await this.prisma.businessModulePrice.upsert({
      where: { moduleKey },
      update: {
        ...(dto.price !== undefined ? { price: dto.price } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
      },
      create: {
        moduleKey,
        price: dto.price ?? 0,
        months: 0,
        isActive: dto.isActive ?? true,
        description: dto.description ?? null,
      },
    });
    return this.priceView(row);
  }

  async adminListPrices() {
    const rows = await this.prisma.businessModulePrice.findMany();
    return rows.map((row) => this.priceView(row));
  }

  // -------------------------------------------------------------------------
  //  Admin — management CRUD
  // -------------------------------------------------------------------------

  private clampDiscount(value: unknown): number {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.min(90, Math.max(0, Math.round(number)));
  }

  async adminCreateManagement(dto: {
    key?: string;
    label: string;
    description?: string;
    available?: boolean;
    discounts?: { 3?: number; 6?: number; 12?: number };
    modules?: string[];
    categoryIds: string[];
  }) {
    const key = (dto.key ?? '').trim();
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{1,40}$/.test(key)) {
      throw new BadRequestException(
        'کلید مدیریت باید با حرف شروع شود و فقط شامل حروف انگلیسی، عدد، خط تیره و زیرخط باشد.',
      );
    }
    const exists = await this.prisma.businessManagement.findUnique({
      where: { key },
    });
    if (exists) {
      throw new ConflictException('مدیریتی با این کلید قبلاً وجود دارد');
    }
    const modules = Array.from(
      new Set((dto.modules ?? []).filter((item) => getBusinessModule(item))),
    );
    const categoryIds = Array.from(new Set(dto.categoryIds ?? []));
    if (categoryIds.length === 0) {
      throw new BadRequestException(
        'حداقل یک دسته‌بندی کسب‌وکار را برای این بسته انتخاب کنید.',
      );
    }
    const categories = await this.prisma.businessCategory.findMany({
      where: { id: { in: categoryIds } },
      select: { id: true },
    });
    if (categories.length !== categoryIds.length) {
      throw new BadRequestException('یکی از دسته‌بندی‌های انتخاب‌شده معتبر نیست.');
    }
    const max = await this.prisma.businessManagement.aggregate({
      _max: { sortOrder: true },
    });
    await this.prisma.businessManagement.create({
      data: {
        key,
        label: dto.label.trim(),
        description: dto.description?.trim() ?? '',
        available: dto.available ?? false,
        isBase: false,
        sortOrder: (max._max.sortOrder ?? 0) + 1,
        discount3: this.clampDiscount(dto.discounts?.[3]),
        discount6: this.clampDiscount(dto.discounts?.[6]),
        discount12: this.clampDiscount(dto.discounts?.[12]),
        modules: { create: modules.map((moduleKey) => ({ moduleKey })) },
        categories: {
          create: categoryIds.map((categoryId) => ({ categoryId })),
        },
      },
    });
    await this.reloadManagements();
    await this.activity.log({
      action: 'BUSINESS_MANAGEMENT_ADMIN_CREATED',
      summary: `ایجاد مدیریت کسب‌وکار «${dto.label.trim()}»`,
      entityType: 'SETTING',
      entityId: key,
    });
    return this.adminManagements();
  }

  async adminUpdateManagement(
    key: string,
    dto: {
      label?: string;
      description?: string;
      available?: boolean;
      discounts?: { 3?: number; 6?: number; 12?: number };
      modules?: string[];
      categoryIds?: string[];
    },
  ) {
    const row = await this.prisma.businessManagement.findUnique({
      where: { key },
      include: { modules: { select: { moduleKey: true } } },
    });
    if (!row) throw new NotFoundException('مدیریت کسب‌وکار پیدا نشد');

    let modules: string[] | undefined;
    let addedModules: string[] = [];
    if (dto.modules) {
      modules = Array.from(
        new Set(dto.modules.filter((item) => getBusinessModule(item))),
      );
      if (row.isBase) {
        const defaults = BUSINESS_MODULES.filter(
          (definition) => definition.defaultEnabled,
        ).map((definition) => definition.key);
        for (const moduleKey of defaults) {
          if (!modules.includes(moduleKey)) modules.push(moduleKey);
        }
      }
      const existing = new Set(row.modules.map((item) => item.moduleKey));
      addedModules = modules.filter((moduleKey) => !existing.has(moduleKey));
    }

    let categoryIds: string[] | undefined;
    if (dto.categoryIds) {
      categoryIds = Array.from(new Set(dto.categoryIds));
      if (categoryIds.length === 0) {
        throw new BadRequestException(
          'حداقل یک دسته‌بندی کسب‌وکار را برای این بسته انتخاب کنید.',
        );
      }
      const found = await this.prisma.businessCategory.findMany({
        where: { id: { in: categoryIds } },
        select: { id: true },
      });
      if (found.length !== categoryIds.length) {
        throw new BadRequestException(
          'یکی از دسته‌بندی‌های انتخاب‌شده معتبر نیست.',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.businessManagement.update({
        where: { key },
        data: {
          ...(dto.label !== undefined ? { label: dto.label.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description.trim() }
            : {}),
          ...(dto.available !== undefined ? { available: dto.available } : {}),
          ...(dto.discounts
            ? {
                discount3: this.clampDiscount(dto.discounts[3]),
                discount6: this.clampDiscount(dto.discounts[6]),
                discount12: this.clampDiscount(dto.discounts[12]),
              }
            : {}),
        },
      });
      if (modules) {
        await tx.businessManagementModule.deleteMany({
          where: { managementId: row.id },
        });
        if (modules.length) {
          await tx.businessManagementModule.createMany({
            data: modules.map((moduleKey) => ({
              managementId: row.id,
              moduleKey,
            })),
          });
        }
      }
      if (categoryIds) {
        await tx.businessManagementCategory.deleteMany({
          where: { managementId: row.id },
        });
        await tx.businessManagementCategory.createMany({
          data: categoryIds.map((categoryId) => ({
            managementId: row.id,
            categoryId,
          })),
        });
      }
    });
    await this.reloadManagements();
    if (addedModules.length) {
      await this.grantManagementModulesToWorkspaces(key, addedModules);
    }
    return this.adminManagements();
  }

  async adminDeleteManagement(key: string) {
    const row = await this.prisma.businessManagement.findUnique({
      where: { key },
    });
    if (!row) throw new NotFoundException('مدیریت کسب‌وکار پیدا نشد');
    if (row.isBase) {
      throw new BadRequestException(
        'مدیریت پایه قابل حذف نیست؛ می‌توانید نام یا ماژول‌های آن را ویرایش کنید.',
      );
    }
    await this.ensureManagementsLoaded();
    const base = this.baseManagement();
    if (!base || base.key === key) {
      throw new BadRequestException('مدیریت پایه برای انتقال کسب‌وکارها یافت نشد');
    }
    const affected = await this.prisma.businessWorkspace.findMany({
      where: { industryKey: key },
      select: { id: true },
    });
    if (affected.length) {
      const ids = affected.map((item) => item.id);
      await this.prisma.$transaction([
        this.prisma.businessWorkspace.updateMany({
          where: { id: { in: ids } },
          data: { industryKey: base.key },
        }),
        this.prisma.businessModuleActivation.updateMany({
          where: {
            workspaceId: { in: ids },
            moduleKey: { notIn: base.modules },
          },
          data: { enabled: false },
        }),
      ]);
    }
    await this.prisma.businessManagement.delete({ where: { key } });
    await this.prisma.setting.deleteMany({
      where: { key: `${MANAGEMENT_PAYPING_SETTING_PREFIX}${key}` },
    });
    await this.reloadManagements();
    await this.activity.log({
      action: 'BUSINESS_MANAGEMENT_ADMIN_DELETED',
      summary: `حذف مدیریت کسب‌وکار «${row.label}»${
        affected.length ? ` و انتقال ${affected.length} کسب‌وکار به مدیریت پایه` : ''
      }`,
      entityType: 'SETTING',
      entityId: key,
    });
    return this.adminManagements();
  }

  async adminAddManagementModule(key: string, moduleKey: string) {
    const definition = getBusinessModule(moduleKey);
    if (!definition) {
      throw new BadRequestException('ماژول انتخاب‌شده معتبر نیست');
    }
    const row = await this.prisma.businessManagement.findUnique({
      where: { key },
    });
    if (!row) throw new NotFoundException('مدیریت کسب‌وکار پیدا نشد');
    await this.prisma.businessManagementModule.upsert({
      where: {
        managementId_moduleKey: { managementId: row.id, moduleKey },
      },
      update: {},
      create: { managementId: row.id, moduleKey },
    });
    await this.reloadManagements();
    await this.grantManagementModulesToWorkspaces(key, [moduleKey]);
    return this.adminManagements();
  }

  async adminRemoveManagementModule(key: string, moduleKey: string) {
    const row = await this.prisma.businessManagement.findUnique({
      where: { key },
    });
    if (!row) throw new NotFoundException('مدیریت کسب‌وکار پیدا نشد');
    const definition = getBusinessModule(moduleKey);
    if (!definition) {
      throw new BadRequestException('ماژول انتخاب‌شده معتبر نیست');
    }
    if (row.isBase && definition.defaultEnabled) {
      throw new BadRequestException(
        'ماژول‌های پیش‌فرض (کارت ویزیت و بیولینک) از مدیریت پایه قابل حذف نیستند.',
      );
    }
    await this.prisma.businessManagementModule.deleteMany({
      where: { managementId: row.id, moduleKey },
    });
    await this.reloadManagements();
    return this.adminManagements();
  }
}
