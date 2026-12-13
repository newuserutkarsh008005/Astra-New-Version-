// Route registry. Module routers are mounted under /api/v1 as their phases land (docs/architecture/MODULES.md).
import { Router } from 'express';

export function apiV1Routes() {
  const router = Router();
  return router;
}
