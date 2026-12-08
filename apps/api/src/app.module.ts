import { DynamicModule, Module } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { HealthController } from "./health.controller.js";
import { APP_CONFIG } from "./tokens.js";

@Module({})
export class AppModule {
  static forRoot(config: ServerConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController],
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}
