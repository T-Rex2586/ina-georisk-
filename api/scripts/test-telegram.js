const fs = require('fs');
const path = require('path');

if (!process.env.GOLD_CONTAINER_SAS_URL) {
  const localSettings = path.join(__dirname, '..', 'local.settings.json');
  if (fs.existsSync(localSettings)) {
    const parsed = JSON.parse(fs.readFileSync(localSettings, 'utf8'));
    Object.assign(process.env, parsed.Values || {});
  }
}

// Uji isi pesan tanpa mengirim ke Telegram dan tanpa menyentuh state blob.
process.env.TELEGRAM_DRY_RUN = process.env.TELEGRAM_DRY_RUN || 'true';
process.env.ML_API_BASE_URL = process.env.ML_API_BASE_URL || 'https://georisk-province-func.azurewebsites.net';
process.env.APP_BASE_URL = process.env.APP_BASE_URL || 'https://wonderful-coast-09ea17000.4.azurestaticapps.net';

const { runAlertJob } = require('../src/shared/alertJob');

runAlertJob({
  log: message => console.log(message),
  warn: message => console.warn(message),
  error: (message, err) => console.error(message, err)
})
  .then(result => {
    console.log('\nHasil:', JSON.stringify(result, null, 2));
  })
  .catch(err => {
    console.error('Gagal menjalankan alert job:', err);
    process.exitCode = 1;
  });
