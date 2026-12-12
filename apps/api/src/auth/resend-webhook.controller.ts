import { Body, Controller, Headers, HttpCode, HttpStatus, Inject, Post, Req } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { APP_CONFIG } from "../tokens.js";
import type { AuthRequest } from "./auth.http.js";
import { RESEND_WEBHOOK_SERVICE } from "./auth.tokens.js";
import { ResendWebhookService } from "./resend-webhook.service.js";

/**
 * Authenticated Resend (Svix) webhook endpoint.
 * Inactive without RESEND_WEBHOOK_SECRET (fail-closed 503).
 * Does not activate live Resend delivery.
 */
@Controller()
export class ResendWebhookController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(RESEND_WEBHOOK_SERVICE) private readonly webhooks: ResendWebhookService,
  ) {}

  @Post("webhooks/email/resend")
  @HttpCode(HttpStatus.OK)
  async handleResendWebhook(
    @Req() req: AuthRequest & { rawBody?: Buffer },
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: unknown,
  ) {
    const rawBody = req.rawBody
      ? req.rawBody.toString("utf8")
      : typeof body === "string"
        ? body
        : JSON.stringify(body ?? {});

    const result = await this.webhooks.handleSignedWebhook({
      rawBody,
      headers,
      webhookSecret: this.config.auth.email.resendWebhookSecret,
    });

    return {
      ok: true,
      status: result.status,
      eventType: result.eventType,
      // Echo svix id only — never email content.
      svixId: result.svixId,
    };
  }
}
