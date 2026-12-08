import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { FetchModule } from '@ghostfolio/api/services/fetch/fetch.module';
import { PrismaModule } from '@ghostfolio/api/services/prisma/prisma.module';
import { RedisCacheModule } from '@ghostfolio/api/services/redis-cache/redis-cache.module';

import { Module } from '@nestjs/common';

import { BinanceKlinesService } from './binance-klines.service';
import { GridBotLegacyService } from './grid-bot-legacy.service';
import { GridBotsController } from './grid-bots.controller';
import { GridBotsService } from './grid-bots.service';
import { PionexImportService } from './pionex-import.service';

@Module({
  controllers: [GridBotsController],
  exports: [GridBotsService],
  imports: [ConfigurationModule, FetchModule, PrismaModule, RedisCacheModule],
  providers: [
    BinanceKlinesService,
    GridBotLegacyService,
    GridBotsService,
    PionexImportService
  ]
})
export class GridBotsModule {}
