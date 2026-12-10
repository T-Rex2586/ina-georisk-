const fs = require('fs');
const path = require('path');

const localSettings = path.join(__dirname, '..', 'local.settings.json');
if (fs.existsSync(localSettings)) {
  const parsed = JSON.parse(fs.readFileSync(localSettings, 'utf8'));
  Object.assign(process.env, parsed.Values || {});
}

process.env.AUTH_SEED_USERS = 'true';

const { seedDefaultUsers, useFileStore } = require('../src/shared/userStore');

seedDefaultUsers()
  .then((result) => {
    console.log(`User store: ${useFileStore() ? 'local file' : 'Azure Table Storage'}`);
    console.log(`Seeded: ${result.seeded.length ? result.seeded.join(', ') : 'tidak ada akun baru'}`);
  })
  .catch((error) => {
    console.error('Gagal seed akun auth:', error.message);
    process.exitCode = 1;
  });
