const { downloadBlobBuffer } = require('./blob');

let modulesPromise = null;

async function loadModules() {
  if (!modulesPromise) {
    modulesPromise = (async () => {
      const hyparquet = await import('hyparquet');
      let compressors;
      try {
        ({ compressors } = await import('hyparquet-compressors'));
      } catch (err) {
        console.warn('hyparquet-compressors tidak tersedia, memakai codec bawaan:', err.message);
      }
      return { parquetReadObjects: hyparquet.parquetReadObjects, compressors };
    })();
  }
  return modulesPromise;
}

function toArrayBuffer(buffer) {
  if (buffer instanceof ArrayBuffer) return buffer;
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

async function readParquetBlob(name) {
  const { parquetReadObjects, compressors } = await loadModules();
  const buffer = await downloadBlobBuffer(name);
  const options = { file: toArrayBuffer(buffer) };
  if (compressors) options.compressors = compressors;
  return parquetReadObjects(options);
}

async function readParquetBlobs(names, { concurrency = 4 } = {}) {
  const rows = [];
  const queue = [...names];

  async function worker() {
    while (queue.length > 0) {
      const name = queue.shift();
      try {
        const part = await readParquetBlob(name);
        for (const row of part) rows.push(row);
      } catch (err) {
        console.warn(`Gagal membaca Parquet ${name}: ${err.message}`);
      }
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, queue.length));
  await Promise.all(Array.from({ length: workerCount }, worker));
  return rows;
}

module.exports = { readParquetBlob, readParquetBlobs };
