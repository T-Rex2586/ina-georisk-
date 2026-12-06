const sql = require('mssql');
const { DefaultAzureCredential } = require('@azure/identity');

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}`);
  }
  return value;
}

let poolPromise;

function buildConfig() {
  const authMode = (process.env.SYNAPSE_AUTH || 'sql').toLowerCase();
  const config = {
    server: required('SYNAPSE_SERVER'),
    database: required('SYNAPSE_DATABASE'),
    port: Number(process.env.SYNAPSE_PORT || 1433),
    options: {
      encrypt: true,
      trustServerCertificate: false,
      enableArithAbort: true
    },
    pool: {
      max: 8,
      min: 0,
      idleTimeoutMillis: 30000
    },
    requestTimeout: 60000,
    connectionTimeout: 60000
  };

  if (authMode === 'aad') {
    config.authentication = {
      type: 'azure-active-directory-access-token',
      options: { token: '' }
    };
  } else {
    config.user = required('SYNAPSE_USER');
    config.password = required('SYNAPSE_PASSWORD');
  }

  return { config, authMode };
}

async function getPool() {
  if (!poolPromise) {
    const { config, authMode } = buildConfig();

    if (authMode === 'aad') {
      const credential = new DefaultAzureCredential();
      const token = await credential.getToken('https://database.windows.net/.default');
      config.authentication.options.token = token.token;
    }

    poolPromise = new sql.ConnectionPool(config)
      .connect()
      .catch((error) => {
        poolPromise = undefined;
        throw error;
      });
  }

  return poolPromise;
}

function isTransient(error) {
  const message = String(error?.message || '').toLowerCase();
  return (
    message.includes('warming up') ||
    message.includes('temporarily') ||
    message.includes('timeout') ||
    error?.code === 'ESOCKET' ||
    error?.code === 'ETIMEOUT'
  );
}

async function query(text, params = {}, options = {}) {
  const retries = options.retries ?? 2;
  let attempt = 0;

  for (;;) {
    try {
      const pool = await getPool();
      const request = pool.request();
      Object.entries(params).forEach(([name, value]) => {
        request.input(name, value);
      });
      const result = await request.query(text);
      return result.recordset;
    } catch (error) {
      if (attempt >= retries || !isTransient(error)) {
        throw error;
      }
      attempt += 1;
      poolPromise = undefined;
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
}

async function healthCheck() {
  const rows = await query('SELECT 1 AS ok');
  return rows[0]?.ok === 1;
}

module.exports = { query, healthCheck };
