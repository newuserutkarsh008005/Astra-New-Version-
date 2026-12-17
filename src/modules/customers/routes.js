// Customer routes (docs/api/CONVENTIONS.md). Birth charts belong to the signed-in customer only
// (REQUIREMENTS §2.2); the owner comes from the verified principal, never from the request.
import { Router } from 'express';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { validateParams } from '../../core/http/validate.js';
import { chartIdParams } from './service.js';
import { computeChart } from './astro.js';

export function customerRoutes({ charts, authenticate }) {
  const router = Router();
  const customerOnly = [authenticate, requireRole('CUSTOMER')];
  const withChartId = validateParams(chartIdParams);

  router.get('/customers/me/charts', ...customerOnly, async (req, res) => {
    sendData(res, await charts.list(req.principal));
  });
  router.post('/customers/me/charts', ...customerOnly, async (req, res) => {
    sendData(res, await charts.create(req.principal, req.body ?? {}), { status: 201 });
  });
  router.get('/customers/me/charts/:chartId', ...customerOnly, withChartId, async (req, res) => {
    sendData(res, await charts.get(req.principal, req.validParams.chartId));
  });
  router.get('/customers/me/charts/:chartId/computed', ...customerOnly, withChartId, async (req, res) => {
    sendData(res, computeChart(await charts.get(req.principal, req.validParams.chartId)));
  });
  router.patch('/customers/me/charts/:chartId', ...customerOnly, withChartId, async (req, res) => {
    sendData(res, await charts.update(req.principal, req.validParams.chartId, req.body ?? {}));
  });
  router.delete('/customers/me/charts/:chartId', ...customerOnly, withChartId, async (req, res) => {
    await charts.remove(req.principal, req.validParams.chartId);
    res.status(204).end();
  });
  return router;
}
