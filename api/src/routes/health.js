const { app } = require('@azure/functions');
const { healthCheck } = require('../db.js');
const { ok, serverError } = require('../http.js');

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
