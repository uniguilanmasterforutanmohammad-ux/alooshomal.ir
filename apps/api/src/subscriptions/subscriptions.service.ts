import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import {
  NotificationType,
  PaymentStatus,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';

import {
  addMonths,
  addTerm,
  DEFAULT_PLAN,
  DEFAULT_PLANS,
  DEFAULT_HIDDEN_LINK_FIELDS,
  FREE_PLAN_MONTHS,
  hiddenFieldsFrom,
  isFreePlan,
  planLimitsFrom,
  PlanLimits,
  resolveEffectivePlan,
} from '../common/plans';
import { NotificationsService } from '../notifications/notifications.service';
import { ActivityService } from '../activity/activity.service';
import { FINANCE_SOURCE_TYPES } from '../finance/finance.constants';
import { PrismaService } from '../prisma/prisma.service';
import { BusinessPackageService } from './business-package.service';
import { SubscriptionsPaymentService } from './subscriptions-payment.service';
import { currentWorkspaceId } from '../business-modules/workspace-context';
import { buildSubscriptionInvoiceLines } from './subscription-invoice';
import { CreatePlanDto } from './dto/create-plan.dto';
import { DecideSubscriptionDto } from './dto/decide-subscription.dto';
import { RequestSubscriptionDto } from './dto/request-subscription.dto';
import { UpdatePlanDto } from './dto/update-plan.dto';

@Injectable()
export class SubscriptionsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly activity: ActivityService,
    private readonly payments: SubscriptionsPaymentService,
    private readonly packages: BusinessPackageService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Make sure the built-in plans always exist, even without running the seed.
    try {
      await this.ensureDefaultPlans();
      await this.backfillHiddenFields();
      await this.backfillFreeEmailHidden();
      await this.backfillPlanPrices();
      await this.backfillPlanBusinessLimits();
      await this.backfillPlanTermMonths();
    } catch {
      // The table may not exist yet on a very first boot; ignore and let the
      // entrypoint `prisma db push` create it, a later boot will seed it.
    }
  }

  /**
   * One-time migration for installations that already had the built-in plans
   * with a zero price. A marker row in `settings` guarantees an admin's later
   * decision to keep a plan free is never overwritten on the next boot.
   */
  private async backfillPlanPrices() {
    const marker = 'plansPriceBackfillV1';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    for (const plan of DEFAULT_PLANS) {
      if (plan.price <= 0) continue;
      await this.prisma.subscriptionPlan.updateMany({
        where: { name: plan.name, price: 0 },
        data: { price: plan.price },
      });
    }
    await this.prisma.setting.upsert({
      where: { key: marker },
      update: {},
      create: { key: marker, value: new Date().toISOString() },
    });
  }

  /**
   * One-time migration for the «subscriptions are sold per business» model:
   * the built-in plans gain their `maxBusinesses` capacity (free/eco = 1,
   * plus = 3) and their feature copy mentions the business count.
   */
  private async backfillPlanBusinessLimits() {
    const marker = 'plansBusinessLimitsV1';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    for (const plan of DEFAULT_PLANS) {
      await this.prisma.subscriptionPlan.updateMany({
        where: { name: plan.name },
        data: {
          maxBusinesses: plan.maxBusinesses,
          features: plan.features,
        },
      });
    }
    await this.prisma.setting.upsert({
      where: { key: marker },
      update: {},
      create: { key: marker, value: new Date().toISOString() },
    });
  }

  /**
   * One-time migration: seed every user's `planTermMonths` from their latest
   * paid subscription payment, so existing multi-month subscribers keep the
   * matching management-package term instead of defaulting to monthly.
   */
  private async backfillPlanTermMonths() {
    const marker = 'planTermMonthsBackfillV1';
    const done = await this.prisma.setting.findUnique({ where: { key: marker } });
    if (done) return;
    const payments = await this.prisma.subscriptionPayment.findMany({
      where: { status: 'PAID' },
      orderBy: { createdAt: 'desc' },
      select: { userId: true, months: true },
    });
    const seen = new Set<string>();
    for (const payment of payments) {
      if (seen.has(payment.userId)) continue;
      seen.add(payment.userId);
      if (![1, 3, 6, 12].includes(payment.months)) continue;
      await this.prisma.user
        .update({
          where: { id: payment.userId },
          data: { planTermMonths: payment.months },
        })
        .catch(() => undefined);
    }
    await this.prisma.setting.upsert({
      where: { key: marker },
      update: {},
      create: { key: marker, value: new Date().toISOString() },
    });
  }

  /**
   * One-time migration for plans created before the per-field `hiddenFields`
   * column existed: a plan that had social/web links hidden (`showSocialLinks
   * = false`) gets the legacy link-field list. The write path keeps the two in
   * sync, so this only ever matches un-migrated rows and is safe to re-run.
   */
  private async backfillHiddenFields() {
    await this.prisma.subscriptionPlan.updateMany({
      where: { showSocialLinks: false, hiddenFields: { equals: [] } },
      data: { hiddenFields: DEFAULT_HIDDEN_LINK_FIELDS },
    });
  }

  /**
   * Keep link-hiding plans in sync as new contact/social fields are added
   * (e-mail, the five Iranian networks, …). Only plans whose
   * `showSocialLinks` is false are touched, and missing keys are appended so
   * a custom list an admin curated is never replaced.
   */
  private async backfillFreeEmailHidden() {
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { showSocialLinks: false },
      select: { id: true, hiddenFields: true },
    });
    for (const plan of plans) {
      const hidden = Array.isArray(plan.hiddenFields) ? plan.hiddenFields : [];
      const missing = DEFAULT_HIDDEN_LINK_FIELDS.filter(
        (field) => !hidden.includes(field),
      );
      if (missing.length === 0) continue;
      await this.prisma.subscriptionPlan.update({
        where: { id: plan.id },
        data: { hiddenFields: [...hidden, ...missing] },
      });
    }
  }

  /**
   * Ensure the three built-in plans exist. Called on boot (seeding) and before
   * any plan listing so the catalogue is never empty.
   */
  async ensureDefaultPlans() {
    for (const plan of DEFAULT_PLANS) {
      await this.prisma.subscriptionPlan.upsert({
        where: { name: plan.name },
        update: {},
        create: {
          name: plan.name,
          description: plan.description,
          price: plan.price,
          maxBiolinks: plan.maxBiolinks,
          maxBusinessCards: plan.maxBusinessCards,
          maxBusinesses: plan.maxBusinesses,
          showSocialLinks: plan.showSocialLinks,
          hiddenFields: plan.hiddenFields,
          features: plan.features,
          sortOrder: plan.sortOrder,
          isActive: true,
        },
      });
    }
  }

  listPlans(activeOnly = true) {
    return this.prisma.subscriptionPlan.findMany({
      where: activeOnly ? { isActive: true } : {},
      orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
    });
  }

  /**
   * Brand-new users start on the free plan. We assign it lazily the first time
   * their limits/subscription are read, so the panel shows «اشتراک فعلی شما»
   * on the free plan instead of an «درخواست اشتراک» button.
   */
  private async ensureDefaultPlanForUser(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { planId: true },
    });
    if (!user || user.planId) return;
    const free = await this.prisma.subscriptionPlan.findFirst({
      where: { name: DEFAULT_PLAN.name },
      select: { id: true },
    });
    if (!free) return;
    await this.prisma.user.update({
      where: { id: userId },
      // The free plan runs on a monthly term and is renewed automatically.
      data: { planId: free.id, planExpiresAt: addMonths(new Date(), FREE_PLAN_MONTHS) },
    });
  }

  private async freePlanId(): Promise<string | null> {
    const free = await this.prisma.subscriptionPlan.findFirst({
      where: { name: DEFAULT_PLAN.name },
      select: { id: true },
    });
    return free?.id ?? null;
  }

  /**
   * Brings every expired account back onto the free plan. A paid term that ran
   * out without an upgrade drops to «رایگان»; the free plan itself is renewed
   * one month at a time, so it never stays expired. Called by the periodic job
   * and lazily on the subscription read paths.
   */
  async reconcileExpiredPlans(now = new Date()) {
    const freeId = await this.freePlanId();
    if (!freeId) return { renewedFree: 0, downgraded: 0 };
    const nextExpiry = addMonths(now, FREE_PLAN_MONTHS);
    const [renewedFree, downgraded] = await this.prisma.$transaction([
      this.prisma.user.updateMany({
        where: { planId: freeId, planExpiresAt: { lte: now } },
        data: { planExpiresAt: nextExpiry },
      }),
      this.prisma.user.updateMany({
        where: { planExpiresAt: { lte: now }, planId: { not: freeId } },
        data: { planId: freeId, planExpiresAt: nextExpiry },
      }),
    ]);
    // Keep the history honest: a term that ran out is no longer «فعال».
    await this.prisma.userSubscription.updateMany({
      where: { status: SubscriptionStatus.ACTIVE, expiresAt: { lte: now } },
      data: { status: SubscriptionStatus.CANCELLED, adminNote: 'پایان دوره' },
    });
    return { renewedFree: renewedFree.count, downgraded: downgraded.count };
  }

  /**
   * Lazily reconciles one account so a read never shows an expired paid plan.
   * The free plan is renewed monthly; any other expired plan falls back to it.
   */
  private async refreshExpiredPlanForUser(userId: string, now = new Date()) {
    await this.ensureDefaultPlanForUser(userId);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { plan: true },
    });
    if (!user?.planExpiresAt || user.planExpiresAt.getTime() > now.getTime()) {
      return user;
    }
    const freeId = await this.freePlanId();
    if (!freeId) return user;
    await this.prisma.userSubscription.updateMany({
      where: {
        userId,
        status: SubscriptionStatus.ACTIVE,
        expiresAt: { lte: now },
      },
      data: { status: SubscriptionStatus.CANCELLED, adminNote: 'پایان دوره' },
    });
    return this.prisma.user.update({
      where: { id: userId },
      data:
        user.planId === freeId
          ? {
              planExpiresAt: addMonths(now, FREE_PLAN_MONTHS),
              planTermMonths: FREE_PLAN_MONTHS,
            }
          : {
              planId: freeId,
              planExpiresAt: addMonths(now, FREE_PLAN_MONTHS),
              planTermMonths: FREE_PLAN_MONTHS,
            },
      include: { plan: true },
    });
  }

  /**
   * Give a brand-new user the free plan immediately (called on registration).
   * Kept public so auth can seed the account without duplicating the lookup.
   */
  async assignDefaultPlan(userId: string): Promise<void> {
    await this.ensureDefaultPlanForUser(userId);
  }

  async createPlan(dto: CreatePlanDto) {
    const exists = await this.prisma.subscriptionPlan.findUnique({
      where: { name: dto.name },
    });
    if (exists) {
      throw new ConflictException('اشتراکی با این نام قبلاً وجود دارد');
    }
    const hiddenFields = dto.hiddenFields ?? [];
    const created = await this.prisma.subscriptionPlan.create({
      data: {
        name: dto.name,
        description: dto.description,
        price: dto.price ?? 0,
        maxBiolinks: dto.maxBiolinks ?? 1,
        maxBusinessCards: dto.maxBusinessCards ?? 1,
        maxBusinesses: dto.maxBusinesses ?? 1,
        // `showSocialLinks` is kept in sync with the field toggles so the
        // legacy flag (and older clients) still behaves correctly.
        showSocialLinks: !hiddenFields.includes('website'),
        hiddenFields,
        features: dto.features ?? [],
        discount3Months: dto.discount3Months ?? 0,
        discount6Months: dto.discount6Months ?? 0,
        discount12Months: dto.discount12Months ?? 0,
        isActive: dto.isActive ?? true,
        sortOrder: dto.sortOrder ?? 99,
      },
    });
    await this.payments.syncPlanProductQuietly(created);
    return created;
  }

  async updatePlan(id: string, dto: UpdatePlanDto) {
    const current = await this.getPlan(id);
    const hiddenFields =
      dto.hiddenFields !== undefined
        ? dto.hiddenFields
        : hiddenFieldsFrom(current);
    const updated = await this.prisma.subscriptionPlan.update({
      where: { id },
      data: {
        ...dto,
        hiddenFields,
        showSocialLinks: !hiddenFields.includes('website'),
      },
    });
    // Best-effort: keep every term's PayPing product (1/3/6/12 months) in
    // sync with the plan's current price and discounts.
    await this.payments.syncPlanProductQuietly(updated);
    return updated;
  }

  async getPlan(id: string) {
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!plan) {
      throw new NotFoundException('اشتراک یافت نشد');
    }
    return plan;
  }

  async removePlan(id: string) {
    const activeUsers = await this.prisma.user.count({ where: { planId: id } });
    if (activeUsers > 0) {
      throw new BadRequestException(
        'این اشتراک به کاربران فعال اختصاص یافته و قابل حذف نیست؛ آن را غیرفعال کنید.',
      );
    }
    const payments = await this.prisma.subscriptionPayment.count({
      where: { planId: id },
    });
    if (payments > 0) {
      throw new BadRequestException(
        'برای این اشتراک سابقه‌ی پرداخت ثبت شده و قابل حذف نیست؛ آن را غیرفعال کنید.',
      );
    }
    await this.getPlan(id);
    await this.prisma.subscriptionPlan.delete({ where: { id } });
    return { deleted: true };
  }

  /** The plan limits currently in force for a user. */
  async limitsForUser(userId: string): Promise<PlanLimits> {
    // An expired paid term falls back to the free plan (and the free plan
    // renews monthly), so the quota gate never serves a plan the user no
    // longer pays for.
    const user = await this.refreshExpiredPlanForUser(userId);
    return planLimitsFrom(user?.plan ?? null);
  }

  /**
   * Term length (months) the user's current plan was bought for. Business
   * «مدیریت» packages must use the same term, so a monthly Plus subscription
   * can only buy a monthly management package.
   */
  async subscriptionTermMonths(userId: string): Promise<number> {
    const user = await this.refreshExpiredPlanForUser(userId);
    const months = user?.planTermMonths ?? 1;
    return [1, 3, 6, 12].includes(months) ? months : 1;
  }

  /** Loads a workspace plus the owner data needed to resolve its plan. */
  private async loadWorkspacePlan(workspaceId: string) {
    return this.prisma.businessWorkspace.findUnique({
      where: { id: workspaceId },
      select: {
        id: true,
        ownerId: true,
        planId: true,
        planStartedAt: true,
        planExpiresAt: true,
        planTermMonths: true,
        planTermMinutes: true,
        plan: true,
        owner: {
          select: { planId: true, planExpiresAt: true, plan: true },
        },
      },
    });
  }

  /**
   * Effective plan («اشتراک») of one business. The workspace's own plan wins;
   * when its term has run out — or the workspace has none — the owner's legacy
   * plan is used, and finally the built-in free defaults. This is the
   * per-business counterpart of {@link limitsForUser}: each business owns its
   * own subscription term, independent from every other business.
   */
  async workspacePlan(workspaceId: string, now = new Date()) {
    const workspace = await this.loadWorkspacePlan(workspaceId);
    if (!workspace) return null;
    const plan = resolveEffectivePlan(
      { plan: workspace.plan, planExpiresAt: workspace.planExpiresAt },
      {
        plan: workspace.owner?.plan,
        planExpiresAt: workspace.owner?.planExpiresAt,
      },
      now,
    );
    return { workspace, plan };
  }

  /** Limits of the plan a single business runs on. */
  async limitsForWorkspace(workspaceId: string): Promise<PlanLimits> {
    const found = await this.workspacePlan(workspaceId);
    return planLimitsFrom(found?.plan ?? null);
  }

  /**
   * Term length (months) of the subscription a business runs on. The
   * «مدیریت کسب‌وکار» package term is deliberately *not* pinned to this — the
   * two time windows are independent.
   */
  async subscriptionTermMonthsForWorkspace(
    workspaceId: string,
  ): Promise<number> {
    const found = await this.workspacePlan(workspaceId);
    const months = found?.workspace.planTermMonths ?? 1;
    return [1, 3, 6, 12].includes(months) ? months : 1;
  }

  /**
   * Apply a plan (plus the term the buyer chose) to one business. Re-buying the
   * same plan before its term ends extends from the current expiry; a different
   * plan starts now. `minutes` is the dev-only short term used for local expiry
   * testing.
   */
  async applyPlanToWorkspace(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    planId: string,
    months = 1,
    minutes: number | null = null,
    at: Date = new Date(),
  ): Promise<{ startsAt: Date | null; expiresAt: Date | null }> {
    const current = await tx.businessWorkspace.findUnique({
      where: { id: workspaceId },
      select: { planId: true, planExpiresAt: true },
    });
    let startsAt: Date | null = null;
    let expiresAt: Date | null = null;
    if (months > 0 || minutes) {
      const activeTerm =
        current?.planId === planId &&
        current.planExpiresAt &&
        current.planExpiresAt.getTime() > at.getTime()
          ? current.planExpiresAt
          : at;
      startsAt = activeTerm;
      expiresAt = addTerm(activeTerm, months, minutes);
    }
    await tx.businessWorkspace.update({
      where: { id: workspaceId },
      data: {
        planId,
        planStartedAt: startsAt,
        planExpiresAt: expiresAt,
        planTermMonths: months > 0 ? months : 1,
        planTermMinutes: minutes ?? null,
      },
    });
    return { startsAt, expiresAt };
  }

  /**
   * Bring every expired per-business subscription back to the free plan, and
   * renew an already-free workspace's term, mirroring
   * {@link reconcileExpiredPlans} for the workspace-scoped model.
   */
  async reconcileExpiredWorkspacePlans(now = new Date()) {
    const freeId = await this.freePlanId();
    if (!freeId) return { downgraded: 0 };
    const nextExpiry = addMonths(now, FREE_PLAN_MONTHS);
    // Paid terms that ran out drop to free; the free plan itself is renewed so
    // a workspace never stays on an expired free term.
    const downgraded = await this.prisma.businessWorkspace.updateMany({
      where: {
        planId: { not: null },
        planExpiresAt: { lte: now },
      },
      data: {
        planId: freeId,
        planExpiresAt: nextExpiry,
        planTermMonths: FREE_PLAN_MONTHS,
        planTermMinutes: null,
        planStartedAt: now,
      },
    });
    return { downgraded: downgraded.count };
  }

  /**
   * «ارتقا فقط»: a user may never move to a *lower* plan (e.g. از بلاس به اکو).
   * Sideways/upward moves and the free-plan upgrade path stay allowed.
   */
  async assertNotDowngrade(userId: string, targetPlanId: string): Promise<void> {
    const [user, target] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { plan: { select: { name: true, sortOrder: true } } },
      }),
      this.prisma.subscriptionPlan.findUnique({
        where: { id: targetPlanId },
        select: { sortOrder: true },
      }),
    ]);
    const current = user?.plan;
    if (!current || !target) return;
    if (target.sortOrder < current.sortOrder) {
      throw new BadRequestException(
        `امکان تغییر از اشتراک «${current.name}» به اشتراک پایین‌تر وجود ندارد؛ فقط ارتقا به بسته‌های بالاتر ممکن است.`,
      );
    }
  }

  /**
   * Applies a plan — plus the term the user bought — to an account. Buying the
   * same plan again before its term ends extends from the current expiry.
   */
  async applyPlanToUser(
    tx: Prisma.TransactionClient,
    userId: string,
    planId: string,
    months = 1,
    at: Date = new Date(),
  ): Promise<{ startsAt: Date | null; expiresAt: Date | null }> {
    const current = await tx.user.findUnique({
      where: { id: userId },
      select: { planId: true, planExpiresAt: true },
    });
    let startsAt: Date | null = null;
    let expiresAt: Date | null = null;
    if (months > 0) {
      const activeTerm =
        current?.planId === planId &&
        current.planExpiresAt &&
        current.planExpiresAt.getTime() > at.getTime()
          ? current.planExpiresAt
          : at;
      startsAt = activeTerm;
      expiresAt = addMonths(activeTerm, months);
    }
    await tx.user.update({
      where: { id: userId },
      data: {
        planId,
        planExpiresAt: expiresAt,
        planTermMonths: months > 0 ? months : 1,
      },
    });
    return { startsAt, expiresAt };
  }

  async mySubscriptions(userId: string) {
    await this.refreshExpiredPlanForUser(userId);
    const [account, requests, payments, workspaces] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { plan: true, planExpiresAt: true },
      }),
      this.prisma.userSubscription.findMany({
        where: { userId },
        include: {
          plan: true,
          payment: {
            select: { id: true, status: true, amount: true, paidAt: true },
          },
        },
        orderBy: { requestedAt: 'desc' },
        take: 20,
      }),
      this.prisma.subscriptionPayment.findMany({
        where: { userId },
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.businessWorkspace.findMany({
        where: { ownerId: userId, isPlaceholder: false },
        select: {
          id: true,
          name: true,
          industryKey: true,
          isDefault: true,
          planId: true,
          planStartedAt: true,
          planExpiresAt: true,
          planTermMonths: true,
          planTermMinutes: true,
          plan: true,
          modules: {
            where: { enabled: true, paidUntil: { not: null } },
            select: { paidUntil: true },
            orderBy: { paidUntil: 'desc' },
            take: 1,
          },
        },
      }),
    ]);
    // «بسته مدیریت کسب‌وکار» the user has actually bought: a workspace has at
    // least one enabled, time-limited module that has not expired yet. The base
    // package («کسب‌وکار عمومی») is free and always active, so its workspace is
    // listed as an active package even without a paid term.
    const now = new Date();
    const baseKeys = new Set(
      (
        await this.prisma.businessManagement.findMany({
          where: { isBase: true },
          select: { key: true },
        })
      ).map((row) => row.key),
    );
    const activePackages = workspaces
      .map((workspace) => {
        const paidUntil = workspace.modules[0]?.paidUntil ?? null;
        const isBasePackage = baseKeys.has(workspace.industryKey);
        if (
          !isBasePackage &&
          (!paidUntil || paidUntil.getTime() <= now.getTime())
        ) {
          return null;
        }
        return {
          workspaceId: workspace.id,
          name: workspace.name,
          packageKey: workspace.industryKey,
          free: isBasePackage,
          paidUntil:
            paidUntil && paidUntil.getTime() > now.getTime() ? paidUntil : null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort(
        (a, b) =>
          (a.paidUntil?.getTime() ?? 0) - (b.paidUntil?.getTime() ?? 0),
      );
    const packageKeys = [...new Set(activePackages.map((item) => item.packageKey))];
    const labels =
      packageKeys.length > 0
        ? await this.prisma.businessManagement.findMany({
            where: { key: { in: packageKeys } },
            select: { key: true, label: true },
          })
        : [];
    const labelByKey = new Map(labels.map((row) => [row.key, row.label]));
    const activeStarts = requests
      .filter(
        (request) =>
          request.status === SubscriptionStatus.ACTIVE &&
          request.planId === account?.plan?.id &&
          request.startsAt,
      )
      .map((request) => request.startsAt as Date);
    const planStartedAt =
      activeStarts.length > 0
        ? new Date(Math.min(...activeStarts.map((date) => date.getTime())))
        : null;
    const businessPackages = activePackages.map((item) => ({
      ...item,
      label: labelByKey.get(item.packageKey) ?? item.packageKey,
    }));
    const managementByWorkspace = new Map(
      businessPackages.map((item) => [item.workspaceId, item]),
    );
    // «اشتراک هر کسب‌وکار»: each business owns its own subscription term,
    // independent from the others and from its management package.
    const workspaceSubscriptions = workspaces.map((workspace) => {
      const effective = resolveEffectivePlan(
        { plan: workspace.plan, planExpiresAt: workspace.planExpiresAt },
        {
          plan: account?.plan ?? null,
          planExpiresAt: account?.planExpiresAt ?? null,
        },
        now,
      );
      return {
        id: workspace.id,
        name: workspace.name,
        industryKey: workspace.industryKey,
        planId: effective?.id ?? workspace.planId ?? null,
        planName: effective?.name ?? DEFAULT_PLAN.name,
        planStartedAt: workspace.planStartedAt,
        planExpiresAt: workspace.planExpiresAt,
        planTermMonths: workspace.planTermMonths,
        planTermMinutes: workspace.planTermMinutes,
        isFree: !effective || isFreePlan(effective),
        management: managementByWorkspace.get(workspace.id) ?? null,
      };
    });
    // The panel is business-scoped: the top-level plan reflects the active
    // workspace, so the «اشتراک فعلی» tab shows the current business's term.
    const activeWorkspaceId = currentWorkspaceId() ?? null;
    const activeWorkspace =
      workspaces.find((row) => row.id === activeWorkspaceId) ??
      workspaces.find((row) => row.isDefault) ??
      workspaces[0] ??
      null;
    const activePlan = activeWorkspace
      ? resolveEffectivePlan(
          {
            plan: activeWorkspace.plan,
            planExpiresAt: activeWorkspace.planExpiresAt,
          },
          {
            plan: account?.plan ?? null,
            planExpiresAt: account?.planExpiresAt ?? null,
          },
          now,
        )
      : (account?.plan ?? null);
    // The panel is business-scoped: only the active business's management
    // package is listed here (the «کسبوکارها» tab shows every business).
    const scopedBusinessPackages = activeWorkspace
      ? businessPackages.filter(
          (item) => item.workspaceId === activeWorkspace.id,
        )
      : businessPackages;
    // Payment history is business-scoped too: a payment belongs to the active
    // business when it was bought for that workspace, or when its add-on list
    // contains that workspace (mid-term management purchases have no
    // `workspaceId` but carry the businesses in `businessPackages`).
    const scopedPayments = activeWorkspace
      ? payments.filter((payment) => {
          if (payment.workspaceId === activeWorkspace.id) return true;
          const addons = Array.isArray(payment.businessPackages)
            ? (payment.businessPackages as Array<Record<string, unknown>>)
            : [];
          return addons.some(
            (entry) => entry?.workspaceId === activeWorkspace.id,
          );
        })
      : payments;
    return {
      plan: activePlan ?? null,
      planStartedAt: activeWorkspace?.planStartedAt ?? planStartedAt,
      planExpiresAt: activeWorkspace
        ? activeWorkspace.planExpiresAt
        : (account?.planExpiresAt ?? null),
      requests,
      payments: scopedPayments,
      businessPackages: scopedBusinessPackages,
      workspaces: workspaceSubscriptions,
    };
  }

  /**
   * The archived invoice of one of the user's own subscription payments
   * (including the mid-term «بسته مدیریت کسب‌وکار» add-on). Invoices are
   * created by the finance module when a payment is marked PAID.
   */
  async paymentInvoice(userId: string, paymentId: string) {
    const payment = await this.prisma.subscriptionPayment.findFirst({
      where: { id: paymentId, userId },
      select: {
        id: true,
        status: true,
        amount: true,
        months: true,
        businessAmount: true,
        identityAmount: true,
        moduleAmount: true,
        moduleItems: true,
        identityData: true,
        businessPackages: true,
        plan: { select: { name: true } },
      },
    });
    if (!payment) throw new NotFoundException('پرداخت یافت نشد');
    let invoice = await this.prisma.invoice.findUnique({
      where: {
        sourceType_sourceId: {
          sourceType: FINANCE_SOURCE_TYPES.SUBSCRIPTION,
          sourceId: payment.id,
        },
      },
      include: {
        items: true,
        customer: {
          select: {
            id: true,
            fullName: true,
            firstName: true,
            lastName: true,
            fatherName: true,
            birthDate: true,
            nationalCode: true,
            email: true,
            phone: true,
          },
        },
      },
    });
    if (!invoice) {
      throw new NotFoundException(
        payment.status === 'PAID'
          ? 'فاکتور این پرداخت هنوز صادر نشده است؛ چند لحظه بعد دوباره تلاش کنید.'
          : 'برای این پرداخت فاکتوری صادر نشده است.',
      );
    }

    // Older invoices were archived as one line equal to the total even when
    // the buyer paid for a cart (plan + business packages). Rebuild those
    // lines from the payment snapshot so the downloadable invoice matches the
    // products actually bought. Idempotent: only runs while lines are missing.
    const lines = buildSubscriptionInvoiceLines({
      months: payment.months,
      amount: payment.amount,
      businessAmount: payment.businessAmount,
      identityAmount: payment.identityAmount,
      businessPackages: payment.businessPackages,
      moduleAmount: payment.moduleAmount,
      moduleItems: payment.moduleItems,
      identityData: payment.identityData,
      planName: payment.plan.name,
    });
    if (lines.length > 1 && invoice.items.length < lines.length) {
      const invoiceId = invoice.id;
      await this.prisma.$transaction([
        this.prisma.invoiceItem.deleteMany({ where: { invoiceId } }),
        this.prisma.invoiceItem.createMany({
          data: lines.map((line) => ({ ...line, invoiceId })),
        }),
      ]);
      invoice = await this.prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: {
          items: true,
          customer: {
            select: {
              id: true,
              fullName: true,
              firstName: true,
              lastName: true,
              fatherName: true,
              birthDate: true,
              nationalCode: true,
              email: true,
              phone: true,
            },
          },
        },
      });
      if (!invoice) throw new NotFoundException('فاکتور یافت نشد');
    }

    // Fill any missing buyer snapshot from the verified account, so invoices
    // issued before the customer fields were captured still print completely.
    const customer = invoice.customer;
    if (customer) {
      const next = {
        customerName: invoice.customerName ?? customer.fullName,
        customerPhone: invoice.customerPhone ?? customer.phone,
        customerEmail: invoice.customerEmail ?? customer.email,
        customerNationalCode:
          invoice.customerNationalCode ?? customer.nationalCode,
      };
      if (
        next.customerName !== invoice.customerName ||
        next.customerPhone !== invoice.customerPhone ||
        next.customerEmail !== invoice.customerEmail ||
        next.customerNationalCode !== invoice.customerNationalCode
      ) {
        invoice = await this.prisma.invoice.update({
          where: { id: invoice.id },
          data: next,
          include: {
            items: true,
            customer: {
              select: {
                id: true,
                fullName: true,
                firstName: true,
                lastName: true,
                fatherName: true,
                birthDate: true,
                nationalCode: true,
                email: true,
                phone: true,
              },
            },
          },
        });
      }
    }
    return invoice;
  }

  /**
   * Confirm a paid-but-pending subscription (a cross-plan purchase made while
   * another paid term was still active). Activating it replaces the current
   * plan, so the remaining days of the old term are intentionally dropped.
   */
  async activatePaidPending(userId: string, subscriptionId: string) {
    const request = await this.prisma.userSubscription.findFirst({
      where: { id: subscriptionId, userId },
      include: {
        plan: true,
        payment: {
          select: {
            id: true,
            status: true,
            amount: true,
            withBusinessPackage: true,
            businessPackages: true,
          },
        },
      },
    });
    if (!request) {
      throw new NotFoundException('اشتراک یافت نشد');
    }
    if (request.status !== SubscriptionStatus.PENDING) {
      throw new BadRequestException('این اشتراک در انتظار فعال‌سازی نیست');
    }
    if (request.payment?.status !== PaymentStatus.PAID) {
      throw new BadRequestException('پرداخت این اشتراک هنوز تأیید نشده است');
    }

    const now = new Date();
    const months = request.months || 1;
    const startsAt = now;
    const expiresAt = addMonths(now, months);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.userSubscription.updateMany({
        where: { userId, status: SubscriptionStatus.ACTIVE },
        data: {
          status: SubscriptionStatus.CANCELLED,
          decidedAt: now,
          adminNote: 'با فعال‌سازی اشتراک جدید لغو شد',
        },
      });
      const row = await tx.userSubscription.update({
        where: { id: request.id },
        data: {
          status: SubscriptionStatus.ACTIVE,
          startsAt,
          expiresAt,
          decidedAt: now,
          adminNote: 'فعال‌سازی توسط کاربر پس از پرداخت آنلاین',
        },
        include: { plan: true },
      });
      await tx.user.update({
        where: { id: userId },
        data: { planId: request.planId, planExpiresAt: expiresAt },
      });
      return row;
    });

    // The bundle bought with this term is granted when the user finally
    // activates it, expiring with the same term.
    if (request.payment?.withBusinessPackage) {
      await this.grantStoredBusinessPackages(
        request.payment.businessPackages,
        expiresAt,
      );
    }
    await this.notifications.notify({
      userId,
      type: NotificationType.SUCCESS,
      title: 'اشتراک جدید فعال شد',
      body: `بسته «${request.plan.name}» روی حساب شما فعال شد.`,
      link: '/dashboard/subscriptions',
    });
    await this.activity.log({
      action: 'SUBSCRIPTION_ACTIVATED',
      summary: `فعال‌سازی اشتراک «${request.plan.name}» توسط کاربر`,
      entityType: 'SUBSCRIPTION',
      entityId: request.id,
    });
    return updated;
  }

  /** Grant the add-on packages stored on a payment, idempotently. */
  private async grantStoredBusinessPackages(
    raw: Prisma.JsonValue | null | undefined,
    paidUntil: Date,
  ): Promise<void> {
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      if (
        typeof row.workspaceId !== 'string' ||
        typeof row.packageKey !== 'string'
      ) {
        continue;
      }
      try {
        await this.packages.activate(
          row.workspaceId,
          row.packageKey,
          paidUntil,
        );
      } catch {
        // A single failed grant must not break the subscription activation.
      }
    }
  }

  /**
   * A user requests a plan. A pending request replaces any previous pending one.
   * If the user is already on that plan, the request is rejected early.
   */
  async requestSubscription(userId: string, dto: RequestSubscriptionDto) {
    const plan = await this.getPlan(dto.planId);
    if (!plan.isActive) {
      throw new BadRequestException('این اشتراک در حال حاضر فعال نیست');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (user?.planId === plan.id) {
      throw new BadRequestException('شما در حال حاضر مشترک این بسته هستید');
    }
    await this.assertNotDowngrade(userId, plan.id);

    // Never delete a paid activation that is waiting for the user's
    // confirmation; only unpaid pending requests are replaced.
    const pending = await this.prisma.userSubscription.findMany({
      where: { userId, status: SubscriptionStatus.PENDING },
      select: { id: true, payment: { select: { status: true } } },
    });
    const replaceable = pending
      .filter((row) => row.payment?.status !== PaymentStatus.PAID)
      .map((row) => row.id);
    if (replaceable.length > 0) {
      await this.prisma.userSubscription.deleteMany({
        where: { id: { in: replaceable } },
      });
    }

    const request = await this.prisma.userSubscription.create({
      data: {
        userId,
        planId: plan.id,
        note: dto.note,
        months: isFreePlan(plan) ? FREE_PLAN_MONTHS : dto.months ?? 1,
      },
      include: { plan: true },
    });

    await this.notifications.notifyAdmins({
      category: 'SUBSCRIPTION',
      scope: 'SUBSCRIPTION',
      title: 'درخواست اشتراک جدید',
      body: `${user?.fullName ?? user?.email ?? 'کاربر'} درخواست بسته «${plan.name}» را ثبت کرد.`,
      type: NotificationType.INFO,
      link: '/jga4rm8j?section=subscriptions',
      actorId: userId,
    });

    await this.activity.log({
      action: 'SUBSCRIPTION_REQUESTED',
      summary: `درخواست اشتراک «${plan.name}»`,
      entityType: 'SUBSCRIPTION',
      entityId: request.id,
    });

    return request;
  }

  async listRequests(status?: SubscriptionStatus) {
    const where: Prisma.UserSubscriptionWhereInput = status ? { status } : {};
    return this.prisma.userSubscription.findMany({
      where,
      include: {
        plan: true,
        user: { select: { id: true, email: true, fullName: true } },
        decidedBy: { select: { id: true, email: true, fullName: true } },
      },
      orderBy: { requestedAt: 'desc' },
      take: 100,
    });
  }

  /**
   * Paginated review queue for the limited «کاربر ادمین» panel. Pending rows
   * are shown to every reviewer; decided rows only to the reviewer who made
   * the call (`decidedById`).
   */
  async listRequestQueue(params: {
    status?: SubscriptionStatus;
    decidedById?: string;
    skip: number;
    take: number;
  }) {
    const { status, decidedById, skip, take } = params;
    const where: Prisma.UserSubscriptionWhereInput = {
      ...(status ? { status } : {}),
      ...(decidedById && status && status !== SubscriptionStatus.PENDING
        ? { decidedById }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.userSubscription.findMany({
        where,
        include: {
          plan: true,
          user: { select: { id: true, email: true, fullName: true } },
          decidedBy: { select: { id: true, email: true, fullName: true } },
        },
        orderBy: { requestedAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.userSubscription.count({ where }),
    ]);
    return { items, total };
  }

  /** Per-status counts for the review-queue tabs. */
  async requestQueueCounts(decidedById: string) {
    const [pending, approved, rejected] = await this.prisma.$transaction([
      this.prisma.userSubscription.count({ where: { status: SubscriptionStatus.PENDING } }),
      this.prisma.userSubscription.count({
        where: { status: SubscriptionStatus.ACTIVE, decidedById },
      }),
      this.prisma.userSubscription.count({
        where: { status: SubscriptionStatus.REJECTED, decidedById },
      }),
    ]);
    return { pending, approved, rejected };
  }

  /**
   * Admin decides a subscription request. Approving applies the plan to the user
   * (and cancels that user's other pending/active requests).
   */
  async decideRequest(
    adminId: string,
    requestId: string,
    dto: DecideSubscriptionDto,
  ) {
    const request = await this.prisma.userSubscription.findUnique({
      where: { id: requestId },
      include: { plan: true },
    });
    if (!request) {
      throw new NotFoundException('درخواست اشتراک یافت نشد');
    }
    if (request.status !== SubscriptionStatus.PENDING) {
      throw new BadRequestException('این درخواست قبلاً بررسی شده است');
    }

    const now = new Date();
    const months = isFreePlan(request.plan)
      ? FREE_PLAN_MONTHS
      : request.months ?? 1;
    const updated = await this.prisma.$transaction(async (tx) => {
      let term: { startsAt: Date | null; expiresAt: Date | null } | null = null;
      if (dto.status === SubscriptionStatus.ACTIVE) {
        term = await this.applyPlanToUser(
          tx,
          request.userId,
          request.planId,
          months,
          now,
        );
        // Supersede other *unpaid* pending requests. A paid activation that is
        // waiting for the user's confirmation must never be discarded here.
        const others = await tx.userSubscription.findMany({
          where: {
            userId: request.userId,
            status: SubscriptionStatus.PENDING,
            id: { not: requestId },
          },
          select: { id: true, payment: { select: { status: true } } },
        });
        const cancellable = others
          .filter((row) => row.payment?.status !== PaymentStatus.PAID)
          .map((row) => row.id);
        if (cancellable.length > 0) {
          await tx.userSubscription.updateMany({
            where: { id: { in: cancellable } },
            data: {
              status: SubscriptionStatus.CANCELLED,
              decidedAt: now,
              decidedById: adminId,
              adminNote: 'با تأیید درخواست دیگر لغو شد',
            },
          });
        }
      }

      return tx.userSubscription.update({
        where: { id: requestId },
        data: {
          status: dto.status,
          months,
          startsAt: term?.startsAt ?? null,
          expiresAt: term?.expiresAt ?? null,
          decidedAt: now,
          decidedById: adminId,
          adminNote: dto.adminNote ?? null,
        },
        include: { plan: true },
      });
    });

    const approved = dto.status === SubscriptionStatus.ACTIVE;
    await this.notifications.notify({
      userId: request.userId,
      type: approved ? NotificationType.SUCCESS : NotificationType.WARNING,
      title: approved ? 'اشتراک شما فعال شد' : 'درخواست اشتراک شما رد شد',
      body: approved
        ? `بسته «${request.plan?.name ?? ''}» روی حساب شما فعال شد.`
        : `درخواست بسته «${request.plan?.name ?? ''}» رد شد.` +
          (dto.adminNote ? ` دلیل: ${dto.adminNote}` : ''),
      link: '/dashboard/subscriptions',
      actorId: adminId,
    });

    await this.activity.log({
      action: approved ? 'SUBSCRIPTION_APPROVED' : 'SUBSCRIPTION_REJECTED',
      summary: `${approved ? 'تأیید' : 'رد'} اشتراک «${request.plan?.name ?? ''}»`,
      entityType: 'SUBSCRIPTION',
      entityId: requestId,
    });

    return updated;
  }

  /** Admin assigns a plan directly to a user (no request needed). */
  async assignPlan(userId: string, planId: string | null) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('کاربر یافت نشد');
    }
    const plan = planId ? await this.getPlan(planId) : null;
    const updated = await this.prisma.user.update({
      where: { id: userId },
      // A direct admin assignment is permanent (no term): clearing the expiry
      // keeps the plan from lapsing back to free afterwards.
      data: { planId, planExpiresAt: null },
      select: { id: true, email: true, fullName: true, planId: true },
    });

    if (plan) {
      await this.notifications.notify({
        userId,
        type: NotificationType.SUCCESS,
        title: 'اشتراک شما تغییر کرد',
        body: `بسته «${plan.name}» روی حساب شما فعال شد.`,
        link: '/dashboard/subscriptions',
      });
    }

    await this.activity.log({
      action: 'SUBSCRIPTION_ASSIGNED',
      summary: plan
        ? `تخصیص اشتراک «${plan.name}» به کاربر`
        : 'حذف اشتراک کاربر',
      entityType: 'USER',
      entityId: userId,
    });

    return updated;
  }

  async enforceNotExceeded(userId: string, kind: 'biolink' | 'businessCard') {
    // Each business owns its own subscription and its own card/biolink, so the
    // quota is counted per workspace; a request without a workspace falls back
    // to the owner-level legacy quota.
    const requestedId = currentWorkspaceId() ?? null;
    const workspace = requestedId
      ? await this.prisma.businessWorkspace.findFirst({
          where: { id: requestedId, ownerId: userId },
          select: { id: true },
        })
      : null;
    const limits = workspace
      ? await this.limitsForWorkspace(workspace.id)
      : await (async () => {
          await this.ensureDefaultPlanForUser(userId);
          return this.limitsForUser(userId);
        })();
    if (kind === 'biolink') {
      const count = await this.prisma.biolink.count({
        where: workspace ? { userId, workspaceId: workspace.id } : { userId },
      });
      if (count >= limits.maxBiolinks) {
        throw new ForbiddenException(
          `سقف اشتراک شما (${limits.maxBiolinks} بیولینک) تکمیل شده است. برای ساخت بیشتر اشتراک خود را ارتقا دهید.`,
        );
      }
    } else {
      const count = await this.prisma.businessCard.count({
        where: workspace ? { userId, workspaceId: workspace.id } : { userId },
      });
      if (count >= limits.maxBusinessCards) {
        throw new ForbiddenException(
          `سقف اشتراک شما (${limits.maxBusinessCards} کارت ویزیت) تکمیل شده است. برای ساخت بیشتر اشتراک خود را ارتقا دهید.`,
        );
      }
    }
  }
}
