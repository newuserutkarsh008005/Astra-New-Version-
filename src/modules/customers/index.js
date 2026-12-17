// Public entry point of the customers module (backend-architecture rule 3).
export { createChartService, toChartView } from './service.js';
export { customerRoutes } from './routes.js';
export { computeChart, CALC_VERSION } from './astro.js';
