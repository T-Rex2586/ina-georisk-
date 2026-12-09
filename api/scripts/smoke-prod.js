const BASE_URL = (
  process.argv[2] ||
  process.env.BASE_URL ||
  'https://icy-sand-091000f00.8.azurestaticapps.net'
).replace(/\/+$/, '');

const checks = [
  {
    name: 'Dashboard tanpa login ditolak',
    path: '/api/dashboard',
    method: 'GET',
    accept: [401, 403]
  },
  {
    name: 'Prediksi manual tanpa login ditolak',
    path: '/api/ml/predict',
    method: 'POST',
    body: {},
    accept: [401, 403]
  },
  {
    name: 'Series publik lebih dari 30 hari ditolak',
    path: '/api/ml/series?province=Riau&start=2026-11-01&end=2026-12-02',
    method: 'GET',
    accept: [400]
  },
  {
    name: 'Series eksternal tanpa token ditolak',
    path: '/api/ext/ml/series?province=Riau&start=2026-11-01&end=2026-11-30',
    method: 'GET',
    accept: [401]
  },
  {
    name: 'Registrasi eksternal tanpa key ditolak',
    path: '/api/ext/register',
    method: 'POST',
    body: {},
    accept: [401]
  },
  {
    name: 'Hotspot publik tersedia',
    path: '/api/hotspots?days=7',
    method: 'GET',
    accept: [200]
  }
];

async function runCheck(check) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);

  try {
    const response = await fetch(`${BASE_URL}${check.path}`, {
      method: check.method,
      headers: {
        Accept: 'application/json',
        ...(check.body ? { 'Content-Type': 'application/json' } : {})
      },
      body: check.body ? JSON.stringify(check.body) : undefined,
      signal: controller.signal
    });

    const ok = check.accept.includes(response.status);
    console.log(
      `${ok ? 'PASS' : 'FAIL'} | ${check.name} | HTTP ${response.status} | expected ${check.accept.join('/')}`
    );
    return ok;
  } catch (error) {
    console.log(`FAIL | ${check.name} | ${error.message}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

(async () => {
  console.log(`Smoke test: ${BASE_URL}\n`);
  let failed = 0;

  for (const check of checks) {
    const ok = await runCheck(check);
    if (!ok) failed += 1;
  }

  console.log(`\n${checks.length - failed}/${checks.length} cek lulus.`);
  if (failed > 0) {
    console.log('Deployment belum siap. Periksa SWA roles, ML_FUNCTION_KEY, dan build production.');
    process.exitCode = 1;
  }
})();
