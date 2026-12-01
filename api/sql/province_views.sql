-- ============================================================
-- Province-level views for the 38-province dashboard
-- Database: tcba_dashboard (Synapse serverless)
-- Run after the Gold province risk / air quality tables exist.
-- ============================================================

USE tcba_dashboard;
GO

-- ------------------------------------------------------------
-- 1. National KPI refresh (API uses fact_daily_national_kpi)
-- ------------------------------------------------------------
CREATE OR ALTER VIEW dbo.vw_daily_national_kpi AS
SELECT *
FROM OPENROWSET(
    BULK 'https://georisk.blob.core.windows.net/gold/analytics_daily_national_kpi/*.parquet',
    FORMAT = 'PARQUET'
) AS data;
GO

CREATE OR ALTER VIEW dbo.fact_daily_national_kpi AS
SELECT
    data.*,
    CAST(data.[date] AS date) AS DateKey
FROM dbo.vw_daily_national_kpi AS data;
GO

-- ------------------------------------------------------------
-- 2. Province risk scorecard
-- ------------------------------------------------------------
CREATE OR ALTER VIEW dbo.vw_province_risk_scorecard AS
SELECT *
FROM OPENROWSET(
    BULK 'https://georisk.blob.core.windows.net/gold/analytics_province_risk_scorecard/year=*/month=*/*.parquet',
    FORMAT = 'PARQUET'
) AS data;
GO

CREATE OR ALTER VIEW dbo.fact_province_risk_scorecard AS
SELECT
    data.*,
    UPPER(LTRIM(RTRIM(data.province))) AS ProvinceKey,
    CAST(data.[date] AS date) AS DateKey
FROM dbo.vw_province_risk_scorecard AS data;
GO

-- ------------------------------------------------------------
-- 3. Province air quality & weather
-- ------------------------------------------------------------
CREATE OR ALTER VIEW dbo.vw_province_air_quality_weather AS
SELECT *
FROM OPENROWSET(
    BULK 'https://georisk.blob.core.windows.net/gold/dashboard_air_quality_weather/year=*/month=*/*.parquet',
    FORMAT = 'PARQUET'
) AS data;
GO

CREATE OR ALTER VIEW dbo.fact_province_air_quality_weather AS
SELECT
    data.*,
    UPPER(LTRIM(RTRIM(data.province))) AS ProvinceKey,
    CAST(data.[date] AS date) AS DateKey
FROM dbo.vw_province_air_quality_weather AS data;
GO

-- ------------------------------------------------------------
-- 4. Province dimension
-- ------------------------------------------------------------
CREATE OR ALTER VIEW dbo.dim_province AS
WITH provinces AS (
    SELECT province, latitude, longitude
    FROM dbo.vw_province_risk_scorecard

    UNION ALL

    SELECT province, latitude, longitude
    FROM dbo.vw_province_air_quality_weather
)
SELECT
    UPPER(LTRIM(RTRIM(province))) AS ProvinceKey,
    province,
    MAX(latitude) AS latitude,
    MAX(longitude) AS longitude
FROM provinces
WHERE province IS NOT NULL
GROUP BY province;
GO

-- ------------------------------------------------------------
-- 5. Date dimension
-- ------------------------------------------------------------
CREATE OR ALTER VIEW dbo.dim_date AS
WITH all_dates AS (
    SELECT CAST([date] AS date) AS DateKey
    FROM dbo.vw_province_risk_scorecard

    UNION

    SELECT CAST([date] AS date)
    FROM dbo.vw_province_air_quality_weather

    UNION

    SELECT CAST([date] AS date)
    FROM dbo.vw_daily_national_kpi
)
SELECT
    DateKey,
    YEAR(DateKey) AS [Year],
    MONTH(DateKey) AS [Month],
    DATENAME(month, DateKey) AS MonthName,
    DAY(DateKey) AS [Day]
FROM all_dates
WHERE DateKey IS NOT NULL;
GO

-- ------------------------------------------------------------
-- 6. Volcano views (refresh metadata after Gold schema change)
-- ------------------------------------------------------------
CREATE OR ALTER VIEW dbo.vw_volcano_status AS
SELECT *
FROM OPENROWSET(
    BULK 'https://georisk.blob.core.windows.net/gold/dashboard_volcano_status/*.parquet',
    FORMAT = 'PARQUET'
) AS data;
GO

CREATE OR ALTER VIEW dbo.vw_volcano_summary AS
SELECT *
FROM OPENROWSET(
    BULK 'https://georisk.blob.core.windows.net/gold/analytics_volcano_summary/*.parquet',
    FORMAT = 'PARQUET'
) AS data;
GO

-- ------------------------------------------------------------
-- 7. Validation
-- ------------------------------------------------------------
SELECT TOP 5 * FROM dbo.fact_province_risk_scorecard;
GO

SELECT TOP 5 * FROM dbo.fact_province_air_quality_weather;
GO

SELECT TOP 5 * FROM dbo.dim_province;
GO

SELECT TOP 5 * FROM dbo.dim_date;
GO

SELECT TOP 5 * FROM dbo.vw_volcano_status;
GO
