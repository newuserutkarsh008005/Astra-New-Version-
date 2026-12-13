// Public entry point of the users module (backend-architecture rule 3).
import { resolveRoles } from './roles.js';

export { ROLES, resolveRoles, primaryRole } from './roles.js';
export { toPublicUser, getProfile, updateProfile } from './service.js';
export { userRoutes } from './routes.js';
export { USER_STATUSES, toAdminUserView, listUsersForAdmin, changeUserStatusTx } from './admin.js';

/** Builds the role lookup requireAuth and the auth module use, bound to the configured allow-lists. */
export function rolesFor(config) {
  return (email) => resolveRoles(email, config.auth);
}
