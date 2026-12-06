const { app } = require('@azure/functions');
const { query } = require('../db.js');
const { ok, serverError, toDateString, toNumber } = require('../http.js');

app.http('meta', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'meta',
  handler: async () => {
    try {
      const [provinces, dates, latest, riskLevels, aqiCategories] = await Promise.all([
        query(
          `SELECT ProvinceKey, province, latitude, longitude
           FROM dbo.dim_province
           ORDER BY province`
        ),
        query('SELECT MIN(DateKey) AS minDate, MAX(DateKey) AS maxDate FROM dbo.dim_date'),
        query('SELECT MAX(DateKey) AS latestDate FROM dbo.fact_province_risk_scorecard'),
        query(
          `SELECT DISTINCT risk_level
           FROM dbo.fact_province_risk_scorecard
           WHERE risk_level IS NOT NULL
           ORDER BY risk_level`
        ),
        query(
          `SELECT DISTINCT aqi_category
           FROM dbo.fact_province_air_quality_weather
           WHERE aqi_category IS NOT NULL
           ORDER BY aqi_category`
        )
      ]);

      return ok({
        source: 'live',
        generatedAt: new Date().toISOString(),
        meta: {
          dateRange: {
            min: toDateString(dates[0]?.minDate),
            max: toDateString(dates[0]?.maxDate)
          },
          latestDate: toDateString(latest[0]?.latestDate),
          provinces: provinces.map((row) => ({
            provinceKey: row.ProvinceKey,
            province: row.province,
            latitude: toNumber(row.latitude),
            longitude: toNumber(row.longitude)
          })),
          riskLevels: riskLevels.map((row) => row.risk_level),
          aqiCategories: aqiCategories.map((row) => row.aqi_category)
        }
      });
    } catch (error) {
      return serverError(error);
    }
  }
});
