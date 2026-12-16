// Public entry point of the intelligence module (ai-processing + consultation-intelligence).
export { createIntelligenceService, redact, mergeSegments, aiOutputSchema, PROMPT_VERSION, PROCESSING_VERSION, MAX_ATTEMPTS, TRANSCRIPT_HOLD_MS, QUOTA_BACKOFF_MS } from './service.js';
export { intelligenceRoutes } from './routes.js';
