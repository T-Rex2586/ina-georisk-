import { app } from '@azure/functions';
import { healthCheck } from '../db.js';
import { ok, serverError } from '../http.js';

app.http('health', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'health',
  handler: async () => {
    try {
      const synapse = await healthCheck();
      return ok({
        status: 'ok',
        synapse,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      return serverError(error);
    }
  }
});
