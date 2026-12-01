const { ContainerClient } = require('@azure/storage-blob');

let cachedClient = null;
let cachedUrl = null;

function getContainerClient() {
  const url = String(process.env.GOLD_CONTAINER_SAS_URL || '').trim();
  if (!url) {
    throw new Error(
      'GOLD_CONTAINER_SAS_URL belum diset. Format: https://<account>.blob.core.windows.net/gold?<SAS_READ_ONLY>'
    );
  }
  if (cachedClient && cachedUrl === url) return cachedClient;
  cachedUrl = url;
  cachedClient = new ContainerClient(url);
  return cachedClient;
}

async function listBlobNames(prefix) {
  const client = getContainerClient();
  const names = [];
  for await (const blob of client.listBlobsFlat({ prefix })) {
    if (blob.name && blob.name.endsWith('.parquet')) names.push(blob.name);
  }
  return names;
}

async function downloadBlobBuffer(name) {
  const client = getContainerClient();
  const blobClient = client.getBlobClient(name);
  return blobClient.downloadToBuffer();
}

module.exports = { getContainerClient, listBlobNames, downloadBlobBuffer };
