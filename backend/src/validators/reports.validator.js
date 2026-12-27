import { z } from 'zod';
import { HttpError } from '../utils/HttpError.js';

export const reportUuid = z.uuid();
const range = z.coerce
  .number()
  .int()
  .refine((v) => [7, 30, 90].includes(v));
export const queryOverview = z
  .object({ range: range.default(30), collectionId: reportUuid.optional() })
  .strict();
export const queryHistory = queryOverview.extend({
  status: z.enum(['ALL', 'PENDING', 'RUNNING', 'PASSED', 'FAILED', 'CANCELLED']).default('ALL'),
  search: z.string().trim().max(100).default(''),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const queryCompare = z
  .object({ left: reportUuid, right: reportUuid })
  .strict()
  .refine((x) => x.left !== x.right);
export const bodyAnalysis = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('overview'), range: range.default(30) }).strict(),
  z.object({ scope: z.literal('collection'), collectionId: reportUuid, range: range.default(30) }).strict(),
  z.object({ scope: z.literal('run'), runId: reportUuid }).strict(),
  z
    .object({ scope: z.literal('compare'), left: reportUuid, right: reportUuid })
    .strict()
    .refine((x) => x.left !== x.right),
]);
export function parseReportInput(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(400, 'INVALID_REPORT_INPUT', 'Bộ lọc báo cáo không hợp lệ.');
  return result.data;
}
