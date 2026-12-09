import { Controller, Get, Header, Headers, Inject, Param, UseFilters } from "@nestjs/common";
import { AuthHttpExceptionFilter } from "../auth/auth.http.js";
import { StudioService } from "./studio.service.js";
import { STUDIO_SERVICE } from "./studio.tokens.js";

/**
 * Internal HMAC-authenticated endpoint consumed ONLY by `apps/sandbox-renderer`.
 * Zero session cookies are accepted or inspected here.
 */
@Controller("internal/sandbox")
@UseFilters(AuthHttpExceptionFilter)
export class StudioInternalController {
  constructor(@Inject(STUDIO_SERVICE) private readonly studioService: StudioService) {}

  @Get("bundles/:tokenHash")
  @Header("Cache-Control", "no-store")
  async getBundle(
    @Param("tokenHash") tokenHash: string,
    @Headers("x-sandbox-key-id") keyId?: string,
    @Headers("x-sandbox-timestamp") timestamp?: string,
    @Headers("x-sandbox-signature") signature?: string,
  ) {
    return this.studioService.fetchInternalSandboxBundle(tokenHash, timestamp, signature, keyId);
  }
}
