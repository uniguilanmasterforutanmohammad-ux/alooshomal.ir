import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

import { PLAN_PERIOD_MONTHS } from '../../common/plans';

/**
 * Body of the mid-term add-on purchase: which businesses the «بسته مدیریت
 * کسب‌وکار» is bought for. There is no term here — the add-on always ends with
 * the running subscription.
 */
export class AddonCheckoutDto {
  @ApiPropertyOptional({
    enum: PLAN_PERIOD_MONTHS,
    description:
      'طول دوره‌ی «بسته مدیریت کسب‌وکار» به ماه (مستقل از اشتراک).',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn(PLAN_PERIOD_MONTHS)
  months?: number;

  @ApiPropertyOptional({
    example: 1,
    description:
      'دوره‌ی آزمایشی «بسته مدیریت کسب‌وکار» بر حسب دقیقه (فقط لوکال).',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  minutes?: number;

  @ApiPropertyOptional({
    type: [String],
    description:
      'شناسه‌ی کسب‌وکارهایی که مدیریت برای آن‌ها تا پایان دوره‌ی فعلی خریداری می‌شود.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  workspaceIds?: string[];

  @ApiPropertyOptional({
    example: '/dashboard/subscriptions',
    description: 'مسیر داخلی بازگشت پس از پرداخت (فقط مسیر نسبی با /).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^\/(?!\/)/, { message: 'returnTo باید یک مسیر داخلی معتبر باشد' })
  returnTo?: string;
}
