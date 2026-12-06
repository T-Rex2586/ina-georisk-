const { BlobServiceClient } = require('@azure/storage-blob');

const CONTAINER_NAME = process.env.ALERT_STATE_CONTAINER || 'notifier-state';
const BLOB_NAME = 'alert-state.json';

let cachedContainer = null;
let cachedConnection = null;

function getContainerClient() {
  const connectionString = String(process.env.AzureWebJobsStorage || '').trim();
  if (!connectionString) {
    throw new Error('AzureWebJobsStorage belum diset');
  }

  if (cachedContainer && cachedConnection === connectionString) {
    return cachedContainer;
  }

  const service = BlobServiceClient.fromConnectionString(connectionString);
  cachedConnection = connectionString;
  cachedContainer = service.getContainerClient(CONTAINER_NAME);
  return cachedContainer;
}

async function loadAlertState(context) {
  try {
    const container = getContainerClient();
    await container.createIfNotExists();
    const blob = container.getBlockBlobClient(BLOB_NAME);
    if (!(await blob.exists())) return {};

    const buffer = await blob.downloadToBuffer();
    const parsed = JSON.parse(buffer.toString('utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    context?.warn?.(`Gagal membaca state alert Telegram: ${err.message}`);
    return {};
  }
}

async function saveAlertState(state, context) {
  try {
    const container = getContainerClient();
    await container.createIfNotExists();
    const blob = container.getBlockBlobClient(BLOB_NAME);
    const body = JSON.stringify(state, null, 2);
    await blob.upload(body, Buffer.byteLength(body), {
      blobHTTPHeaders: { blobContentType: 'application/json' }
    });
    return true;
  } catch (err) {
    context?.warn?.(`Gagal menyimpan state alert Telegram: ${err.message}`);
    return false;
  }
}

module.exports = { loadAlertState, saveAlertState };
