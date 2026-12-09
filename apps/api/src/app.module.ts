import { DynamicModule, Module } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { HealthController } from "./health.controller.js";
import { APP_CONFIG } from "./tokens.js";
import { AuthModule } from "./auth/auth.module.js";

@Module({})
export class AppModule {
  static forRoot(config: ServerConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [AuthModule.forRoot(config)],
      controllers: [HealthController],
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG, AuthModule],
    };
  }
}
