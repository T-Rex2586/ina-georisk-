const TELEGRAM_API = 'https://api.telegram.org';

function readToken() {
  return String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
}

function readChatId() {
  return String(process.env.TELEGRAM_CHAT_ID || '').trim();
}

async function sendTelegramMessage(text, { dryRun = false, context } = {}) {
  const message = String(text || '').slice(0, 4000);
  if (!message.trim()) return { ok: false, skipped: true, reason: 'empty' };

  if (dryRun) {
    context?.log?.(`[telegram:dry-run] ${message}`);
    return { ok: true, skipped: true, message };
  }

  const token = readToken();
  const chatId = readChatId();
  if (!token || !chatId) {
    throw new Error('TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID wajib diisi');
  }

  const response = await fetch(`${TELEGRAM_API}/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: message,
      parse_mode: 'HTML',
      disable_web_page_preview: true
    })
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ok === false) {
    throw new Error(`Telegram API ${response.status}: ${payload.description || 'gagal mengirim pesan'}`);
  }

  return {
    ok: true,
    messageId: payload.result?.message_id ?? null,
    message
  };
}

module.exports = { sendTelegramMessage };
