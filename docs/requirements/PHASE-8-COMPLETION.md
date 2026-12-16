# Phase 8 completion — AI processing and consultation intelligence

Date: 2026-12-16. Decision: ADR 0012.

| Criterion | Status | Evidence |
|---|---|---|
| Transcript merged after the session, then deleted (consent-gated) | Implemented and tested | `test/modules/intelligence/intelligence.test.js` |
| AI processing only with AI_PROCESSING consent | Implemented and tested | same |
| Invalid AI output is rejected, retried and bounded | Implemented and tested | same |
| Quota handling without losing attempts | Implemented and tested | same |
| Insight provenance stored | Implemented and tested | same |
| Party-only access, admin access audited, customer can delete | Implemented and tested | same |
| Live Gemini call | Not verified | needs an API key; fake adapter in tests |

Endpoints: docs/api/API.md §8a.
