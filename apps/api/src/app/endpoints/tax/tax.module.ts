import { PrismaModule } from '@ghostfolio/api/services/prisma/prisma.module';

import { Module } from '@nestjs/common';

import { TaxController } from './tax.controller';
import { TaxLotEngineService } from './tax-lot-engine.service';
import { TaxService } from './tax.service';

@Module({
  controllers: [TaxController],
  exports: [TaxService],
  imports: [PrismaModule],
  providers: [TaxLotEngineService, TaxService]
})
export class TaxModule {}
