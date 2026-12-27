import {
  reportOverview,
  reportHistory,
  reportDetail,
  reportCompare,
  reportCollections,
  reportExportRuns,
} from '../services/reports.service.js';
import { generateReportAnalysis } from '../services/reportAi.service.js';
import {
  reportUuid,
  queryOverview,
  queryHistory,
  queryCompare,
  bodyAnalysis,
  parseReportInput as parse,
} from '../validators/reports.validator.js';

const wrap = (fn) => async (req, res) => res.json({ success: true, data: await fn(req) });
export const collections = wrap((req) => reportCollections(req.user.id));
export const overview = wrap((req) => reportOverview(req.user.id, parse(queryOverview, req.query)));
export const exportHistory = wrap((req) => reportExportRuns(req.user.id, parse(queryOverview, req.query)));
export const history = wrap((req) => reportHistory(req.user.id, parse(queryHistory, req.query)));
export const detail = wrap((req) => reportDetail(req.user.id, parse(reportUuid, req.params.id)));
export const compare = wrap((req) => {
  const p = parse(queryCompare, req.query);
  return reportCompare(req.user.id, p.left, p.right);
});
export const analyze = wrap((req) =>
  generateReportAnalysis(req.user.id, parse(bodyAnalysis, req.body ?? {})),
);
