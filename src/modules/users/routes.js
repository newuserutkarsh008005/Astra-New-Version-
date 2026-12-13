// GET and PATCH /users/me. Authorization: any signed-in ACTIVE user, own record only.
import { Router } from 'express';
import { sendData } from '../../core/http/response.js';
import { getProfile, updateProfile } from './service.js';

/** @param {{ prisma: any, authenticate: import('express').RequestHandler }} deps */
export function userRoutes({ prisma, authenticate }) {
  const router = Router();

  router.get('/users/me', authenticate, async (req, res) => {
    sendData(res, await getProfile(prisma, req.principal));
  });

  router.patch('/users/me', authenticate, async (req, res) => {
    sendData(res, await updateProfile(prisma, req.principal, req.body ?? {}));
  });

  return router;
}
