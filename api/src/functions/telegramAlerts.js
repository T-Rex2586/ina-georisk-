const { app } = require('@azure/functions');
const { runAlertJob } = require('../shared/alertJob');

// Timer hanya didaftarkan di Function App notifier. Di SWA, variabel ini
// dibiarkan kosong supaya managed functions tidak mencoba menjalankan timer.
const enabled = String(process.env.ENABLE_TELEGRAM_TIMER || '').toLowerCase() === 'true';

if (enabled) {
  const schedule = process.env.TELEGRAM_ALERT_SCHEDULE || '0 0 */3 * * *';

  app.timer('telegramAlerts', {
    schedule,
    handler: async (timer, context) => {
      context.log('Telegram alert job dimulai', timer.scheduleStatus);
      try {
        await runAlertJob(context);
      } catch (err) {
        context.error('Telegram alert job gagal', err);
        throw err;
      }
    }
  });
}
