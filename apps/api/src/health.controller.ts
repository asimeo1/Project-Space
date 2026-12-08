import { Controller, Get, Header, Inject } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { APP_CONFIG } from "./tokens.js";

@Controller("health")
export class HealthController {
  constructor(@Inject(APP_CONFIG) private readonly config: ServerConfig) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @Header("X-Content-Type-Options", "nosniff")
  getHealth() {
    return {
      status: "ok",
      service: "api",
      env: this.config.public.appEnv,
      publicRegistrationEnabled: this.config.publicRegistrationEnabled,
      timestamp: new Date().toISOString(),
    };
  }
}
