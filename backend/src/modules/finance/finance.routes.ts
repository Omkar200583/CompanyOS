import { Router } from 'express';
import { requireAuth, requireCompany } from '../../middleware/auth.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { overviewHandler, createEntryHandler } from './finance.controller.js';

export const financeRouter = Router();
financeRouter.get('/finance/overview', requireAuth, requireCompany, asyncHandler(overviewHandler));
financeRouter.post('/finance/entries', requireAuth, requireCompany, asyncHandler(createEntryHandler));
