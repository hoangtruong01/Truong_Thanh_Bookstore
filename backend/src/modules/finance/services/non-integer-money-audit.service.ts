import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import {
  NON_INTEGER_MONEY_DEFINITION,
  NON_INTEGER_MONEY_DEFS,
  NON_INTEGER_MONEY_LIMITATIONS,
  NonIntegerMoneyCollectionResult,
  buildCountPipeline,
  buildSamplePipeline,
  summarizeCounts,
} from './non-integer-money-audit';

const SAMPLE_LIMIT = 5;

/**
 * DI-12-COMPAT: audit CHỈ ĐỌC. Chỉ dùng aggregate ($group/$match/$limit/$project),
 * không có lệnh ghi. Đọc model qua connection để không phải đăng ký lại schema
 * của module khác trong FinanceModule.
 */
@Injectable()
export class NonIntegerMoneyAuditService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async run() {
    const collections: NonIntegerMoneyCollectionResult[] = [];
    for (const def of NON_INTEGER_MONEY_DEFS) {
      const model = this.connection.models[def.model];
      if (!model) {
        collections.push({
          model: def.model,
          available: false,
          scanned: 0,
          documentsWithNonInteger: 0,
          byField: {},
          samples: [],
        });
        continue;
      }
      const [row] = await model
        .aggregate<Record<string, number>>(buildCountPipeline(def) as any[])
        .exec();
      const samples =
        row && Number(row.any) > 0
          ? await model
              .aggregate<
                Record<string, unknown>
              >(buildSamplePipeline(def, SAMPLE_LIMIT) as any[])
              .exec()
          : [];
      collections.push(summarizeCounts(def, row, samples));
    }
    return {
      generatedAt: new Date().toISOString(),
      readOnly: true,
      totalDocumentsWithNonInteger: collections.reduce(
        (s, c) => s + c.documentsWithNonInteger,
        0,
      ),
      collections,
      definition: NON_INTEGER_MONEY_DEFINITION,
      limitations: NON_INTEGER_MONEY_LIMITATIONS,
    };
  }
}
