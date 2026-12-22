import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { FinanceModule } from '../finance/finance.module';
import { ReportsModule } from '../reports/reports.module';
import { AiController } from './ai.controller';
import { AiGatewayService } from './ai-gateway.service';
import { CopilotService } from './copilot/copilot.service';
import { AI_PROVIDER } from './providers/ai-provider.interface';
import { GeminiProvider } from './providers/gemini.provider';
import { AiUsageLog, AiUsageLogSchema } from './schemas/ai-usage-log.schema';
import { BusinessToolRegistry } from './tools/business-tool.registry';
import { FinanceInventoryBusinessTools } from './tools/finance-inventory-tools';
import { ReportBusinessTools } from './tools/report-tools';

/**
 * Trường Thành AI Engine (Phase 01 + Copilot read-only của Phase 03).
 * Module khác dùng AI qua AiGatewayService (được export), không gọi provider trực tiếp.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AiUsageLog.name, schema: AiUsageLogSchema },
    ]),
    ReportsModule,
    FinanceModule,
  ],
  controllers: [AiController],
  providers: [
    GeminiProvider,
    { provide: AI_PROVIDER, useExisting: GeminiProvider },
    AiGatewayService,
    BusinessToolRegistry,
    ReportBusinessTools,
    FinanceInventoryBusinessTools,
    CopilotService,
  ],
  exports: [AiGatewayService],
})
export class AiModule {}
