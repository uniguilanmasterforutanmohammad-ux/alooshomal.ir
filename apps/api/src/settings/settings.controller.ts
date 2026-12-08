import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { ADMIN_NOTIFY_REGISTRY } from '../notifications/admin-sms';
import {
  ADMIN_NOTIFY_CATEGORIES,
  AdminNotifyCategory,
  BIOLINK_TEMPLATE_KEYS,
  DIRECTORY_VIEW_KEYS,
  DIRECTORY_DISPLAY_MODES,
  DirectoryDisplayMode,
  FEATURE_FLAGS,
  NEWS_ACCESS_LEVELS,
  NewsAccessLevel,
  SITE_THEMES,
  SiteTheme,
  SettingsService,
} from './settings.service';

class UpdateSettingsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  directoryPageSize?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  adminListPageSize?: number;

  @IsOptional()
  @IsIn(DIRECTORY_DISPLAY_MODES as unknown as string[])
  directoryDisplayMode?: DirectoryDisplayMode;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  myListPageSize?: number;
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  biolinkTemplatesEnabled?: string[];

  /** Looks enabled for the business-card directory (list/tiles/notebook). */
  @ApiPropertyOptional({ enum: DIRECTORY_VIEW_KEYS, isArray: true })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  businessCardDirectoryViews?: string[];

  /** Looks enabled for the biolink directory (list/tiles). */
  @ApiPropertyOptional({ enum: DIRECTORY_VIEW_KEYS, isArray: true })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  biolinkDirectoryViews?: string[];

  /** Admin-tunable rules for the business-card / biolink builder. */
  @ApiPropertyOptional({
    description:
      'قواعد فرم ساخت کارت ویزیت و بیولینک (فیلدهای قفل‌شده، برچسب دکمه، افزودن/تغییر تلفن)',
  })
  @IsOptional()
  @IsObject()
  businessAssetForm?: {
    businessCard?: {
      lockedFields?: string[];
      submitLabel?: string;
      allowMobileChange?: boolean;
      allowMobileAdd?: boolean;
    };
    biolink?: {
      lockedFields?: string[];
      submitLabel?: string;
      allowMobileChange?: boolean;
      allowMobileAdd?: boolean;
    };
  };

  /** Site-wide visual theme (`vintage` | `modern` | `bazaar` | `twitter` | `kashi`). */
  @ApiPropertyOptional({
    enum: SITE_THEMES,
    description: 'تم سراسری سایت؛ روی همه‌ی صفحات عمومی و پنل‌ها اعمال می‌شود.',
  })
  @IsOptional()
  @IsIn(SITE_THEMES as unknown as string[])
  siteTheme?: SiteTheme;


  @IsOptional()
  adminNotifications?: Partial<Record<AdminNotifyCategory, boolean>>;

  /** Per-category switches for the admin SMS (independent from the bell). */
  @IsOptional()
  adminSmsNotifications?: Partial<Record<AdminNotifyCategory, boolean>>;

  @IsOptional()
  @IsBoolean()
  allowBiolinkCreation?: boolean;

  @IsOptional()
  @IsBoolean()
  allowBusinessCardCreation?: boolean;

  /**
   * Unified user-facing feature switches, keyed by the flag's `key`
   * (see `FEATURE_FLAGS`). Unknown keys are ignored server-side.
   */
  @IsOptional()
  features?: Record<string, boolean>;

  /**
   * Paired *visibility* switches (same keys as `features`): when false the
   * enabled feature is not advertised in the site chrome (nav/CTAs/links).
   */
  @IsOptional()
  featureVisibility?: Record<string, boolean>;

  /** Whether the site-wide «توقف موقت» notice bar may be shown. */
  @IsOptional()
  @IsBoolean()
  featureNoticeEnabled?: boolean;

  /** Put the whole public site into «در حال تکمیل» mode. */
  @IsOptional()
  @IsBoolean()
  siteComingSoonEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  newsHeadlineCount?: number;

  @IsOptional()
  newsAccessLevel?: NewsAccessLevel;

  @IsOptional()
  @IsBoolean()
  phoneLoginEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  emailLoginEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  adDurationDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  adDailySlots?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  boostDurationDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  adDirectoryDurationDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  boostPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  adHomePrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  adDirectoryPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  feedTagPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  walletSettlementDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  pointsPerNews?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  feedMaxImages?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(64)
  @Max(20480)
  feedMaxImageKb?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  retailProductMaxImages?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(64)
  @Max(20480)
  retailProductMaxImageKb?: number;
}
const ADMIN_NOTIFY_CATEGORY_SET = new Set<string>(ADMIN_NOTIFY_CATEGORIES);
const NEWS_ACCESS_LEVEL_SET = new Set<string>(NEWS_ACCESS_LEVELS);

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Public()
  @Get('public')
  @ApiOperation({ summary: 'تنظیمات عمومی (اندازه صفحه دایرکتوری)' })
  async publicSettings() {
    const locks = await this.settingsService.getCreationLocks();
    return {
      directoryPageSize: await this.settingsService.getDirectoryPageSize(),
      directoryDisplayMode: await this.settingsService.getDirectoryDisplayMode(),
      myListPageSize: await this.settingsService.getMyListPageSize(),
      phoneLoginEnabled: await this.settingsService.getPhoneLoginEnabled(),
      emailLoginEnabled: await this.settingsService.getEmailLoginEnabled(),
      feedMaxImages: await this.settingsService.getFeedMaxImages(),
      feedMaxImageKb: await this.settingsService.getFeedMaxImageKb(),
      retailProductMaxImages:
        await this.settingsService.getRetailProductMaxImages(),
      retailProductMaxImageKb:
        await this.settingsService.getRetailProductMaxImageKb(),
      // Admin master switches for store order capabilities. The storefront
      // already receives the effective (shop AND global) values per shop; this
      // copy lets the seller settings page disable methods the admin turned off.
      retailCapabilities: {
        snapEnabled: await this.settingsService.getRetailSnapEnabled(),
        pickupEnabled: await this.settingsService.getRetailPickupEnabled(),
        cashOnDeliveryEnabled:
          await this.settingsService.getRetailCashOnDeliveryEnabled(),
        cardToCardEnabled:
          await this.settingsService.getRetailCardToCardOrderEnabled(),
      },
      biolinkTemplatesEnabled:
        await this.settingsService.getBiolinkTemplatesEnabled(),
      businessCardDirectoryViews:
        await this.settingsService.getBusinessCardDirectoryViews(),
      biolinkDirectoryViews:
        await this.settingsService.getBiolinkDirectoryViews(),
      businessAssetForm: await this.settingsService.getBusinessAssetForm(),
      siteTheme: await this.settingsService.getSiteTheme(),
      features: await this.settingsService.getFeatureFlags(),
      featureVisibility: await this.settingsService.getFeatureVisibility(),
      featureNoticeEnabled:
        await this.settingsService.getFeatureNoticeEnabled(),
      siteComingSoonEnabled: await this.settingsService.getSiteComingSoon(),
      hiddenNavHrefs: await this.settingsService.getHiddenNavHrefs(),
      // Public areas whose display the admin stopped (drives the notice bar).
      stoppedSections: await this.settingsService.getStoppedSections(),
      ...locks,
    };
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Roles('ADMIN')
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'همه تنظیمات برای پنل مدیر' })
  async admin() {
    const { ...all } = await this.settingsService.all();
    const locks = await this.settingsService.getCreationLocks();
    return {
      ...all,
      directoryPageSize: await this.settingsService.getDirectoryPageSize(),
      directoryDisplayMode: await this.settingsService.getDirectoryDisplayMode(),
      adminListPageSize: await this.settingsService.getAdminListPageSize(),
      myListPageSize: await this.settingsService.getMyListPageSize(),
      adminNotifications: await this.settingsService.getAdminNotifyPrefs(),
      adminSmsNotifications:
        await this.settingsService.getAdminSmsPrefs(),
      adminNotifyRegistry: ADMIN_NOTIFY_REGISTRY,
      newsHeadlineCount: await this.settingsService.getNewsHeadlineCount(),
      newsAccessLevel: await this.settingsService.getNewsAccessLevel(),
      phoneLoginEnabled: await this.settingsService.getPhoneLoginEnabled(),
      emailLoginEnabled: await this.settingsService.getEmailLoginEnabled(),
      adDurationDays: await this.settingsService.getAdDurationDays(),
      adDailySlots: await this.settingsService.getAdDailySlots(),
      boostDurationDays: await this.settingsService.getBoostDurationDays(),
      adDirectoryDurationDays:
        await this.settingsService.getAdDirectoryDurationDays(),
      boostPrice: await this.settingsService.getBoostPrice(),
      adHomePrice: await this.settingsService.getAdHomePrice(),
      adDirectoryPrice: await this.settingsService.getAdDirectoryPrice(),
      feedTagPrice: await this.settingsService.getFeedTagPrice(),
      walletSettlementDays:
        await this.settingsService.getWalletSettlementDays(),
      pointsPerNews: await this.settingsService.getPointsPerNews(),
      feedMaxImages: await this.settingsService.getFeedMaxImages(),
      feedMaxImageKb: await this.settingsService.getFeedMaxImageKb(),
      retailProductMaxImages:
        await this.settingsService.getRetailProductMaxImages(),
      retailProductMaxImageKb:
        await this.settingsService.getRetailProductMaxImageKb(),
      biolinkTemplatesEnabled:
        await this.settingsService.getBiolinkTemplatesEnabled(),
      businessCardDirectoryViews:
        await this.settingsService.getBusinessCardDirectoryViews(),
      biolinkDirectoryViews:
        await this.settingsService.getBiolinkDirectoryViews(),
      siteTheme: await this.settingsService.getSiteTheme(),
      biolinkTemplateKeys: [...BIOLINK_TEMPLATE_KEYS],
      features: await this.settingsService.getFeatureFlags(),
      featureVisibility: await this.settingsService.getFeatureVisibility(),
      featureNoticeEnabled:
        await this.settingsService.getFeatureNoticeEnabled(),
      siteComingSoonEnabled: await this.settingsService.getSiteComingSoon(),
      stoppedSections: await this.settingsService.getStoppedSections(),
      // The registry drives the single admin panel (labels/groups/defaults).
      featureFlags: FEATURE_FLAGS,
      ...locks,
    };
  }

  @Patch()
  @ApiOperation({ summary: 'به‌روزرسانی تنظیمات مدیر' })
  async update(@Body() dto: UpdateSettingsDto) {
    const result: {
      directoryPageSize?: number;
      directoryDisplayMode?: DirectoryDisplayMode;
      adminListPageSize?: number;
      myListPageSize?: number;
      biolinkTemplatesEnabled?: string[];
      businessCardDirectoryViews?: string[];
      biolinkDirectoryViews?: string[];
      businessAssetForm?: Awaited<
        ReturnType<SettingsService['getBusinessAssetForm']>
      >;
      siteTheme?: SiteTheme;
      adminNotifications?: Record<AdminNotifyCategory, boolean>;
      adminSmsNotifications?: Record<AdminNotifyCategory, boolean>;
      allowBiolinkCreation?: boolean;
      allowBusinessCardCreation?: boolean;
      features?: Record<string, boolean>;
      featureVisibility?: Record<string, boolean>;
      featureNoticeEnabled?: boolean;
      siteComingSoonEnabled?: boolean;
      newsHeadlineCount?: number;
      newsAccessLevel?: NewsAccessLevel;
      phoneLoginEnabled?: boolean;
      emailLoginEnabled?: boolean;
      adDurationDays?: number;
      adDailySlots?: number;
      boostDurationDays?: number;
      adDirectoryDurationDays?: number;
      boostPrice?: number;
      adHomePrice?: number;
      adDirectoryPrice?: number;
      feedTagPrice?: number;
      walletSettlementDays?: number;
      pointsPerNews?: number;
      feedMaxImages?: number;
      feedMaxImageKb?: number;
      retailProductMaxImages?: number;
      retailProductMaxImageKb?: number;
    } = {};
    if (dto.siteTheme !== undefined) {
      result.siteTheme = await this.settingsService.setSiteTheme(dto.siteTheme);
    }
    if (dto.directoryPageSize !== undefined) {
      result.directoryPageSize = await this.settingsService.setDirectoryPageSize(
        dto.directoryPageSize,
      );
    }
    if (dto.adminListPageSize !== undefined) {
      result.adminListPageSize = await this.settingsService.setAdminListPageSize(
        dto.adminListPageSize,
      );
    }
    if (dto.directoryDisplayMode !== undefined) {
      result.directoryDisplayMode =
        await this.settingsService.setDirectoryDisplayMode(
          dto.directoryDisplayMode,
        );
    }
    if (dto.myListPageSize !== undefined) {
      result.myListPageSize = await this.settingsService.setMyListPageSize(
        dto.myListPageSize,
      );
    }
    if (dto.biolinkTemplatesEnabled !== undefined) {
      result.biolinkTemplatesEnabled =
        await this.settingsService.setBiolinkTemplatesEnabled(
          dto.biolinkTemplatesEnabled,
        );
    }
    if (dto.businessCardDirectoryViews !== undefined) {
      result.businessCardDirectoryViews =
        await this.settingsService.setBusinessCardDirectoryViews(
          dto.businessCardDirectoryViews,
        );
    }
    if (dto.biolinkDirectoryViews !== undefined) {
      result.biolinkDirectoryViews =
        await this.settingsService.setBiolinkDirectoryViews(
          dto.biolinkDirectoryViews,
        );
    }
    if (dto.businessAssetForm !== undefined) {
      result.businessAssetForm =
        await this.settingsService.setBusinessAssetForm(
          dto.businessAssetForm,
        );
    }
    if (dto.adminNotifications !== undefined) {
      const clean: Partial<Record<AdminNotifyCategory, boolean>> = {};
      for (const [key, value] of Object.entries(dto.adminNotifications)) {
        if (ADMIN_NOTIFY_CATEGORY_SET.has(key) && typeof value === 'boolean') {
          clean[key as AdminNotifyCategory] = value;
        }
      }
      result.adminNotifications =
        await this.settingsService.setAdminNotifyPrefs(clean);
    }
    if (dto.adminSmsNotifications !== undefined) {
      const clean: Partial<Record<AdminNotifyCategory, boolean>> = {};
      for (const [key, value] of Object.entries(dto.adminSmsNotifications)) {
        if (ADMIN_NOTIFY_CATEGORY_SET.has(key) && typeof value === 'boolean') {
          clean[key as AdminNotifyCategory] = value;
        }
      }
      result.adminSmsNotifications =
        await this.settingsService.setAdminSmsPrefs(clean);
    }
    if (
      dto.allowBiolinkCreation !== undefined ||
      dto.allowBusinessCardCreation !== undefined
    ) {
      const locks = await this.settingsService.setCreationLocks({
        allowBiolinkCreation: dto.allowBiolinkCreation,
        allowBusinessCardCreation: dto.allowBusinessCardCreation,
      });
      result.allowBiolinkCreation = locks.allowBiolinkCreation;
      result.allowBusinessCardCreation = locks.allowBusinessCardCreation;
    }
    if (dto.features !== undefined) {
      // A single bag for every user-facing feature switch; unknown keys are
      // dropped inside the service, and the two creation locks stay mirrored
      // into their dedicated fields for backward compatibility.
      const flags = await this.settingsService.setFeatureFlags(dto.features);
      result.features = flags;
      result.allowBiolinkCreation = flags.allowBiolinkCreation;
      result.allowBusinessCardCreation = flags.allowBusinessCardCreation;
    }
    if (dto.featureVisibility !== undefined) {
      result.featureVisibility = await this.settingsService.setFeatureVisibility(
        dto.featureVisibility,
      );
    }
    if (dto.featureNoticeEnabled !== undefined) {
      result.featureNoticeEnabled =
        await this.settingsService.setFeatureNoticeEnabled(
          dto.featureNoticeEnabled,
        );
    }
    if (dto.siteComingSoonEnabled !== undefined) {
      result.siteComingSoonEnabled =
        await this.settingsService.setSiteComingSoon(
          dto.siteComingSoonEnabled,
        );
    }
    if (dto.newsHeadlineCount !== undefined) {
      result.newsHeadlineCount = await this.settingsService.setNewsHeadlineCount(
        dto.newsHeadlineCount,
      );
    }
    if (
      dto.newsAccessLevel !== undefined &&
      NEWS_ACCESS_LEVEL_SET.has(dto.newsAccessLevel)
    ) {
      result.newsAccessLevel = await this.settingsService.setNewsAccessLevel(
        dto.newsAccessLevel,
      );
    }
    if (dto.phoneLoginEnabled !== undefined) {
      result.phoneLoginEnabled = await this.settingsService.setPhoneLoginEnabled(
        dto.phoneLoginEnabled,
      );
    }
    if (dto.emailLoginEnabled !== undefined) {
      result.emailLoginEnabled = await this.settingsService.setEmailLoginEnabled(
        dto.emailLoginEnabled,
      );
    }
    if (dto.adDurationDays !== undefined) {
      result.adDurationDays = await this.settingsService.setAdDurationDays(
        dto.adDurationDays,
      );
    }
    if (dto.adDailySlots !== undefined) {
      result.adDailySlots = await this.settingsService.setAdDailySlots(
        dto.adDailySlots,
      );
    }
    if (dto.boostDurationDays !== undefined) {
      result.boostDurationDays = await this.settingsService.setBoostDurationDays(
        dto.boostDurationDays,
      );
    }
    if (dto.adDirectoryDurationDays !== undefined) {
      result.adDirectoryDurationDays =
        await this.settingsService.setAdDirectoryDurationDays(
          dto.adDirectoryDurationDays,
        );
    }
    if (dto.boostPrice !== undefined) {
      result.boostPrice = await this.settingsService.setBoostPrice(
        dto.boostPrice,
      );
    }
    if (dto.adHomePrice !== undefined) {
      result.adHomePrice = await this.settingsService.setAdHomePrice(
        dto.adHomePrice,
      );
    }
    if (dto.adDirectoryPrice !== undefined) {
      result.adDirectoryPrice = await this.settingsService.setAdDirectoryPrice(
        dto.adDirectoryPrice,
      );
    }
    if (dto.feedTagPrice !== undefined) {
      result.feedTagPrice = await this.settingsService.setFeedTagPrice(
        dto.feedTagPrice,
      );
    }
    if (dto.walletSettlementDays !== undefined) {
      result.walletSettlementDays =
        await this.settingsService.setWalletSettlementDays(
          dto.walletSettlementDays,
        );
    }
    if (dto.pointsPerNews !== undefined) {
      result.pointsPerNews = await this.settingsService.setPointsPerNews(
        dto.pointsPerNews,
      );
    }
    if (dto.feedMaxImages !== undefined) {
      result.feedMaxImages = await this.settingsService.setFeedMaxImages(
        dto.feedMaxImages,
      );
    }
    if (dto.feedMaxImageKb !== undefined) {
      result.feedMaxImageKb = await this.settingsService.setFeedMaxImageKb(
        dto.feedMaxImageKb,
      );
    }
    if (dto.retailProductMaxImages !== undefined) {
      result.retailProductMaxImages =
        await this.settingsService.setRetailProductMaxImages(
          dto.retailProductMaxImages,
        );
    }
    if (dto.retailProductMaxImageKb !== undefined) {
      result.retailProductMaxImageKb =
        await this.settingsService.setRetailProductMaxImageKb(
          dto.retailProductMaxImageKb,
        );
    }
    return result;
  }
}
