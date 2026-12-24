import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.middleware.js';
import { HttpError } from '../utils/HttpError.js';
import { reportOverview, reportHistory, reportDetail, reportCompare, reportCollections, reportExportRuns } from '../services/reports.service.js';
import { generateReportAnalysis } from '../services/reportAi.service.js';

const router=Router();
router.use(requireAuth);
router.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
const uuid=z.uuid();
const range=z.coerce.number().int().refine(v=>[7,30,90].includes(v));
const queryOverview=z.object({range:range.default(30),collectionId:uuid.optional()}).strict();
const queryHistory=queryOverview.extend({status:z.enum(['ALL','PENDING','RUNNING','PASSED','FAILED','CANCELLED']).default('ALL'),search:z.string().trim().max(100).default(''),page:z.coerce.number().int().min(1).max(10000).default(1),limit:z.coerce.number().int().min(1).max(50).default(20)});
const queryCompare=z.object({left:uuid,right:uuid}).strict().refine(x=>x.left!==x.right);
const bodyAnalysis=z.discriminatedUnion('scope',[
 z.object({scope:z.literal('overview'),range:range.default(30)}).strict(),
 z.object({scope:z.literal('collection'),collectionId:uuid,range:range.default(30)}).strict(),
 z.object({scope:z.literal('run'),runId:uuid}).strict(),
 z.object({scope:z.literal('compare'),left:uuid,right:uuid}).strict().refine(x=>x.left!==x.right),
]);
function parse(schema,value){const result=schema.safeParse(value);if(!result.success)throw new HttpError(400,'INVALID_REPORT_INPUT','Bộ lọc báo cáo không hợp lệ.');return result.data;}
const wrap=fn=>async(req,res)=>res.json({success:true,data:await fn(req)});
router.get('/collections',wrap(req=>reportCollections(req.user.id)));
router.get('/overview',wrap(req=>reportOverview(req.user.id,parse(queryOverview,req.query))));
router.get('/export/history',wrap(req=>reportExportRuns(req.user.id,parse(queryOverview,req.query))));
router.get('/history',wrap(req=>reportHistory(req.user.id,parse(queryHistory,req.query))));
router.get('/runs/:id',wrap(req=>reportDetail(req.user.id,parse(uuid,req.params.id))));
router.get('/compare',wrap(req=>{const p=parse(queryCompare,req.query);return reportCompare(req.user.id,p.left,p.right);}));
const aiLimiter=rateLimit({windowMs:60000,limit:4,standardHeaders:'draft-7',legacyHeaders:false,keyGenerator:req=>req.user.id,handler:(_req,res)=>res.status(429).json({success:false,error:{code:'AI_RATE_LIMITED',message:'Vui lòng thử phân tích AI sau.'}})});
router.post('/analyze',aiLimiter,wrap(req=>generateReportAnalysis(req.user.id,parse(bodyAnalysis,req.body??{}))));
export default router;
