import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';

import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ProfileCompleteGuard } from '../common/guards/profile-complete.guard';
import { DEV_MINUTE_TERMS, PLAN_PERIOD_MONTHS } from '../common/plans';
import {
  GATEWAY_CALLBACK_BODY_SCHEMA,
  parseGatewayCallback,
  type GatewayCallbackPayload,
} from '../payping/gateway-callback';
import { SubscriptionsService } from './subscriptions.service';
import { SubscriptionsPaymentService } from './subscriptions-payment.service';
import { CheckoutSubscriptionDto } from './dto/checkout-subscription.dto';
import { AddonCheckoutDto } from './dto/addon-checkout.dto';
import { RequestSubscriptionDto } from './dto/request-subscription.dto';

@ApiTags('subscriptions')
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(
    private readonly subscriptionsService: SubscriptionsService,
    private readonly payments: SubscriptionsPaymentService,
  ) {}

  @Public()
  @Get('plans')
  @ApiOperation({ summary: 'فهرست اشتراک‌های فعال' })
  plans() {
    return this.subscriptionsService.listPlans(true);
  }

  /**
   * Billable terms offered by the checkout UIs. In every environment except
   * production this also lists the dev-only minute terms («۱ دقیقه») used to
   * test expiry locally; `minuteTerms` is empty in production.
   */
  @Public()
  @Get('terms')
  @ApiOperation({
    summary:
      'دوره‌های قابل خرید اشتراک و بسته مدیریت (ماهانه/سه‌ماهه/…؛ در محیط توسعه دوره‌های دقیقه‌ای)',
  })
  terms() {
    return { months: [...PLAN_PERIOD_MONTHS], minuteTerms: DEV_MINUTE_TERMS };
  }

  @Get('plans/:planId/addon-quote')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'استعلام «بسته مدیریت کسب‌وکار» برای هر کسب‌وکار: مبلغ روزشمار دوره‌ی انتخابی و تاریخ انقضای دقیق پیش از پرداخت',
  })
  @ApiQuery({ name: 'months', required: false, enum: [...PLAN_PERIOD_MONTHS] })
  addonQuote(
    @CurrentUser() user: AuthUser,
    @Param('planId') planId: string,
    @Query('months') months?: string,
  ) {
    const parsed = Number.parseInt(String(months ?? '1'), 10);
    return this.payments.addonQuote(
      user.id,
      planId,
      Number.isFinite(parsed) ? parsed : 1,
    );
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'اشتراک فعلی و درخواست‌های من' })
  mine(@CurrentUser() user: AuthUser) {
    return this.subscriptionsService.mySubscriptions(user.id);
  }

  @Get('payments/:id/invoice')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'فاکتور پرداخت اشتراک یا «بسته مدیریت کسب‌وکار» متعلق به کاربر (برای نمایش/دانلود)',
  })
  paymentInvoice(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.subscriptionsService.paymentInvoice(user.id, id);
  }

  @Post('request')
  @UseGuards(ProfileCompleteGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'درخواست اشتراک جدید (در انتظار تأیید مدیر)' })
  request(@CurrentUser() user: AuthUser, @Body() dto: RequestSubscriptionDto) {
    return this.subscriptionsService.requestSubscription(user.id, dto);
  }

  @Post(':id/activate')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'فعال‌سازی اشتراک پرداخت‌شده‌ای که در انتظار تأیید کاربر است (خرید طرح دیگر پیش از پایان دوره‌ی فعلی)',
  })
  activate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.subscriptionsService.activatePaidPending(user.id, id);
  }

  /**
   * Declared before `:planId/checkout` on purpose: Express matches routes in
   * order, so `addon/checkout` must not be swallowed by the `:planId` param.
   */
  @Post('addon/checkout')
  @UseGuards(ProfileCompleteGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'خرید میان‌دوره‌ای «بسته مدیریت کسب‌وکار» برای اشتراک فعال: مبلغ روزشمار تا پایان دوره و انقضای همان دوره',
  })
  addonCheckout(
    @CurrentUser() user: AuthUser,
    @Body() dto: AddonCheckoutDto,
  ) {
    return this.payments.addonCheckout(user.id, dto?.workspaceIds, dto?.returnTo, {
      months: dto?.months,
      minutes: dto?.minutes,
    });
  }

  @Post(':planId/checkout')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'شروع پرداخت آنلاین اشتراک با درگاه پی‌پینگ؛ `months` دوره را تعیین می‌کند (۱/۳/۶/۱۲) و با `workspaceIds` بسته‌ی مدیریت کسب‌وکار هم به همان پرداخت اضافه می‌شود. استعلام هویت هم می‌تواند در همین پرداخت خریداری شود، پس این مسیر به استعلام کامل‌شده نیاز ندارد.',
  })
  checkout(
    @CurrentUser() user: AuthUser,
    @Param('planId') planId: string,
    @Body() dto: CheckoutSubscriptionDto,
  ) {
    return this.payments.checkout(
      user.id,
      planId,
      dto?.months ?? 1,
      dto?.returnTo,
      {
        workspaceId: dto?.workspaceId,
        termMinutes: dto?.termMinutes,
        workspaceIds: dto?.workspaceIds,
        managementMonths: dto?.managementMonths,
        managementMinutes: dto?.managementMinutes,
        identity: dto?.identity,
        managementPackageKey: dto?.managementPackageKey,
        moduleStepIds: dto?.moduleStepIds,
      },
    );
  }

  /**
   * Public return URL registered with PayPing. The gateway normally calls it
   * with a form-encoded POST (see below), but a GET with query parameters is
   * kept for older integrations and manual retries.
   */
  @Public()
  @Get('payments/callback')
  @ApiOperation({ summary: 'بازگشت GET از درگاه پی‌پینگ و تأیید پرداخت اشتراک' })
  @ApiQuery({ name: 'paymentCode', required: false })
  @ApiQuery({ name: 'refId', required: false })
  @ApiQuery({ name: 'paymentRefId', required: false })
  @ApiQuery({ name: 'clientRefId', required: false })
  async paymentCallbackGet(
    @Query() query: Record<string, unknown>,
    @Res() res: Response,
  ) {
    return this.finishPaymentCallback(parseGatewayCallback(query, null), res);
  }

  /**
   * PayPing returns the browser with a form-encoded POST (not a GET). The
   * fields live inside a JSON `data` body, so both shapes are normalised.
   */
  @Public()
  @Post('payments/callback')
  @ApiOperation({ summary: 'بازگشت POST از درگاه پی‌پینگ و تأیید پرداخت اشتراک' })
  @ApiBody({ schema: GATEWAY_CALLBACK_BODY_SCHEMA })
  async paymentCallbackPost(
    @Body() body: Record<string, unknown>,
    @Query() query: Record<string, unknown>,
    @Res() res: Response,
  ) {
    return this.finishPaymentCallback(parseGatewayCallback(query, body), res);
  }

  private async finishPaymentCallback(
    payload: GatewayCallbackPayload,
    res: Response,
  ) {
    const result = await this.payments.handlePaymentCallback(payload);
    res.redirect(302, result.redirectUrl);
  }
}
