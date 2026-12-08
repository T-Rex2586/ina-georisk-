"""Generate diagram arsitektur GeoRisk (.drawio + PNG).

Satu sumber layout untuk dua keluaran:
- docs/assets/bab4/arsitektur-sistem.drawio  (halaman 1 + 2)
- docs/assets/bab4/arsitektur-sistem.png
- docs/assets/bab4/mlops-freshness-gate.png

Jalankan dari root repo:
    python docs/architecture_diagram.py
atau lewat docs/_build_bab4_1.py.
"""

from __future__ import annotations

import html
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable
from xml.sax.saxutils import escape as xml_escape

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch, Polygon

BASE = Path(__file__).resolve().parent
ASSETS = BASE / "assets" / "bab4"

DATASET_NAMES = [
    "dashboard_fire_hotspots",
    "dashboard_air_quality_weather",
    "dashboard_volcano_status",
    "analytics_daily_national_kpi",
    "analytics_province_risk_scorecard",
    "analytics_volcano_summary",
    "analytics_spatial_hotspot_grid",
    "ml_karhutla_features",
]

COLORS = {
    "source": ("#F3F6FB", "#5B6B84"),
    "orchestration": ("#FFF4E5", "#D97706"),
    "ingestion": ("#F3E8FF", "#7E22CE"),
    "lakehouse": ("#E8F7F5", "#0F766E"),
    "serving": ("#EAF2FB", "#0078D4"),
    "app": ("#EAF7EA", "#2E7D32"),
    "alert": ("#FDECEC", "#C62828"),
    "mlops": ("#F5F3FF", "#6D28D9"),
    "neutral": ("#FFFFFF", "#9CA3AF"),
    "gate": ("#FFF7ED", "#C2410C"),
}


@dataclass
class Node:
    id: str
    x: float
    y: float
    w: float
    h: float
    title: str
    lines: list[str] = field(default_factory=list)
    fill: str = "#FFFFFF"
    stroke: str = "#9CA3AF"
    title_size: float = 10.5
    body_size: float = 8.2
    dashed: bool = False
    shape: str = "round"
    bold: bool = True
    text_color: str = "#1F2937"


@dataclass
class Group:
    id: str
    x: float
    y: float
    w: float
    h: float
    title: str
    fill: str
    stroke: str
    title_size: float = 13.0
    title_x: float | None = None
    title_align: str = "center"


@dataclass
class Edge:
    id: str
    source: str
    target: str
    label: str = ""
    dashed: bool = False
    color: str = "#4B5563"
    width: float = 1.4
    points: list[tuple[float, float]] = field(default_factory=list)
    label_at: tuple[float, float] | None = None
    font_size: float = 7.8


@dataclass
class Page:
    id: str
    name: str
    width: float
    height: float
    groups: list[Group]
    nodes: list[Node]
    edges: list[Edge]
    title: str
    subtitle: str


def _node(
    node_id: str,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    lines: Iterable[str] = (),
    color: str = "neutral",
    *,
    dashed: bool = False,
    shape: str = "round",
    title_size: float = 10.5,
    body_size: float = 8.2,
) -> Node:
    fill, stroke = COLORS[color]
    return Node(
        id=node_id,
        x=x,
        y=y,
        w=w,
        h=h,
        title=title,
        lines=list(lines),
        fill=fill,
        stroke=stroke,
        dashed=dashed,
        shape=shape,
        title_size=title_size,
        body_size=body_size,
    )


def _group(
    group_id: str,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    color: str,
) -> Group:
    fill, stroke = COLORS[color]
    return Group(id=group_id, x=x, y=y, w=w, h=h, title=title, fill=fill, stroke=stroke)


def page_one() -> Page:
    groups = [
        _group("g-sources", 30, 100, 1740, 160, "1  SUMBER DATA", "source"),
        _group("g-orch", 30, 280, 1740, 150, "2  ORKESTRASI & OTOMASI", "orchestration"),
        _group("g-lake", 30, 450, 1740, 360, "3  INGESTI, LAKEHOUSE & TRANSFORMASI", "lakehouse"),
        _group("g-serving", 30, 830, 1740, 200, "4  SERVING & API", "serving"),
        _group("g-app", 30, 1050, 1100, 180, "5  APLIKASI & PENGGUNA", "app"),
        _group("g-alert", 1150, 1050, 620, 180, "6  ALERTING & OPERASIONAL", "alert"),
        _group("g-mlops", 30, 1250, 1740, 300, "7  MLOPS & PREDIKSI", "mlops"),
    ]

    nodes = [
        # 1. Sumber data
        _node(
            "src-firms", 50, 140, 320, 105,
            "NASA FIRMS",
            ["MODIS_SP / MODIS_NRT", "hotspot, FRP, brightness", "REST API + CSV"],
            "source",
        ),
        _node(
            "src-aq", 390, 140, 320, 105,
            "Open-Meteo Air Quality",
            ["PM2.5, PM10, CO, NO2,", "SO2, O3, US AQI", "REST API + JSON"],
            "source",
        ),
        _node(
            "src-weather", 730, 140, 320, 105,
            "Open-Meteo Weather",
            ["suhu, kelembapan, hujan,", "angin, tekanan", "REST API + JSON"],
            "source",
        ),
        _node(
            "src-scar", 1070, 140, 320, 105,
            "MCD64A1 Burned Area",
            ["metadata STAC", "label D0-D2 + fitur scar", "REST API + JSON"],
            "source",
        ),
        _node(
            "src-magma", 1410, 140, 320, 105,
            "MAGMA / PVMBG",
            ["status gunung api", "snapshot dashboard", "bukan fitur ML"],
            "source",
            dashed=True,
        ),
        # 2. Orkestrasi
        _node(
            "orch-gha", 50, 320, 900, 95,
            "GitHub Actions — ml-pipeline.yml",
            [
                "cron 0 5 * * * (12.00 WIB) + workflow_dispatch",
                "ingest → transform → features → freshness gate → retrain → verify",
                "CI/CD: azure-static-web-apps.yml · ml-ci.yml · deploy-function.yml",
            ],
            "orchestration",
        ),
        _node(
            "orch-logic", 970, 320, 360, 95,
            "Logic Apps",
            ["georisk-fallback — 12.10 WIB", "georisk-warmup — tiap 10 menit"],
            "orchestration",
        ),
        _node(
            "orch-oidc", 1350, 320, 400, 95,
            "OIDC + keamanan",
            ["georisk-github-actions", "tanpa secret statis di repo", "SAS read-only · SQL db_datareader"],
            "orchestration",
        ),
        # 3. Ingesti + lakehouse
        _node(
            "lake-ingest", 50, 490, 420, 90,
            "Azure ML ingest job",
            ["ingest_job.yml · scripts.run_daily_ingestion", "compute georisk-cluster", "4 sumber harian + snapshot MAGMA"],
            "ingestion",
        ),
        _node(
            "lake-synapse", 490, 490, 620, 90,
            "Synapse pipeline",
            ["pl_bronze_to_silver_to_gold", "Spark pool sparkgeorisk", "trigger trg_daily_bronze_to_gold"],
            "lakehouse",
        ),
        _node(
            "lake-artifacts", 1130, 490, 620, 90,
            "Container georisk-ml",
            ["snapshot Bronze · feature_seed (MCD64A1)", "gold_v2/runs + gold_v2/_serving", "models/province-d0d2 · current.json"],
            "mlops",
        ),
        _node(
            "lake-bronze", 50, 610, 380, 110,
            "BRONZE",
            ["CSV/JSON mentah per slot", "bronze/runs/YYYY/MM/DD/0600/", "manifest.json"],
            "lakehouse",
        ),
        _node(
            "lake-silver", 450, 610, 380, 110,
            "SILVER",
            ["Parquet bersih + dedup", "unionByName + row_number", "atomic staging swap"],
            "lakehouse",
        ),
        _node(
            "lake-gold", 850, 610, 420, 110,
            "GOLD",
            ["8 dataset siap pakai", "dashboard · analytics · ML", "Parquet terpartisi"],
            "lakehouse",
        ),
        _node(
            "lake-datasets", 1290, 610, 460, 110,
            "Isi Gold",
            [
                "dashboard_fire_hotspots · dashboard_air_quality_weather",
                "dashboard_volcano_status · analytics_daily_national_kpi",
                "analytics_province_risk_scorecard · analytics_volcano_summary",
                "analytics_spatial_hotspot_grid · ml_karhutla_features",
            ],
            "lakehouse",
            title_size=10,
            body_size=7.4,
        ),
        # 4. Serving
        _node(
            "srv-functions", 50, 870, 650, 140,
            "Azure Functions (Node 20) — API web",
            [
                "10 endpoint Gold Parquet + /api/dashboard · /api/meta · /api/health",
                "SAS read-only · hyparquet · cache 600 detik",
                "BFF /api/ml/* · API eksternal /api/ext/* (token 12 jam)",
            ],
            "serving",
        ),
        _node(
            "srv-synapse", 720, 870, 420, 140,
            "Synapse serverless SQL",
            ["synapse-georisk-ondemand", "database tcba_dashboard", "OPENROWSET · /api/meta & /api/health", "opsional DASHBOARD_SOURCE=synapse"],
            "serving",
        ),
        _node(
            "srv-ml", 1160, 870, 590, 140,
            "ML Function App — georisk-province-func",
            [
                "Python 3.12 · Linux Consumption · East Asia",
                "8 route: health · provinces · risk · risk/latest",
                "risk/history · series · model/meta · predict (function key)",
                "model: current.json + gold_v2/_serving · CORS * (demo)",
            ],
            "serving",
        ),
        # 5. Aplikasi & pengguna
        _node(
            "app-swa", 50, 1090, 680, 120,
            "Azure Static Web Apps (Free, East Asia)",
            [
                "React 18 + Vite + Leaflet + Chart.js",
                "publik: Beranda · Peta · Prediksi · Tentang",
                "pemerintah: /dashboard · admin: /admin · login /masuk",
                "kartu risiko: GET ML Function App",
            ],
            "app",
        ),
        _node(
            "app-users", 750, 1090, 360, 120,
            "Pengguna",
            ["masyarakat umum", "pemerintah daerah", "admin · klien eksternal"],
            "app",
        ),
        # 6. Alerting
        _node(
            "alert-telegram", 1170, 1090, 580, 120,
            "Telegram + operasional",
            [
                "timer Function App telegramAlerts — tiap 3 jam",
                "digest harian 07.00 WIB · state notifier-state",
                "sumber: Gold + ML API · Logic Apps fallback/warm-up",
            ],
            "alert",
        ),
        # 7. MLOps
        _node(
            "ml-features", 50, 1295, 320, 100,
            "Feature job",
            ["georisk-features", "run_daily_features", "Gold v2 + ml_province_day", "35 fitur kandidat (34 dilatih)"],
            "mlops",
        ),
        _node(
            "ml-goldv2", 390, 1295, 320, 100,
            "Gold v2",
            ["gold_v2/runs/<versi>/", "ml_province_day.parquet", "latest · history · manifest"],
            "mlops",
        ),
        _node(
            "ml-gate", 730, 1295, 320, 100,
            "Freshness gate",
            ["check_freshness.py", "15 pemeriksaan", "lolos → retrain", "gagal → skip + warning"],
            "gate",
        ),
        _node(
            "ml-retrain", 1070, 1295, 280, 100,
            "Retrain + kalibrasi",
            ["train_job.yml", "LightGBM lean D0-D2", "data asset versi eksplisit"],
            "mlops",
        ),
        _node(
            "ml-promote", 1370, 1295, 380, 100,
            "Promotion + pointer",
            ["non-inferior + hash baru", "candidate.json · champion.json", "current.json → serving"],
            "mlops",
        ),
        _node(
            "ml-skip", 730, 1415, 460, 80,
            "Gate gagal",
            ["retrain dilewati · warning dicatat", "fitur & serving tetap diperbarui"],
            "alert",
            dashed=True,
        ),
        _node(
            "ml-state", 1210, 1415, 540, 80,
            "State & audit",
            ["state.json · manifest · job ID", "riwayat gate & model champion"],
            "neutral",
            dashed=True,
        ),
        Node(
            id="ml-input-note",
            x=50,
            y=1258,
            w=520,
            h=24,
            title="input: snapshot Bronze + feature_seed",
            lines=[],
            fill="none",
            stroke="none",
            title_size=8.6,
            body_size=8.0,
            bold=False,
            shape="text",
            text_color="#6D28D9",
        ),
    ]

    edges = [
        Edge("e-src-orch", "g-sources", "g-orch", "sumber publik", color="#5B6B84"),
        Edge("e-orch-lake", "g-orch", "g-lake", "trigger + ingest", color="#D97706"),
        Edge(
            "e-ingest-bronze", "lake-ingest", "lake-bronze", "tulis Bronze + manifest",
            color="#7E22CE", points=[(260, 595)],
        ),
        Edge(
            "e-bronze-silver", "lake-bronze", "lake-silver", "Spark: bronze_to_silver",
            color="#0F766E", points=[(240, 740), (640, 740)],
            label_at=(440, 740),
        ),
        Edge(
            "e-silver-gold", "lake-silver", "lake-gold", "Spark: silver_to_gold",
            color="#0F766E", points=[(640, 770), (1060, 770)],
            label_at=(850, 770),
        ),
        Edge(
            "e-gold-functions", "lake-gold", "srv-functions", "Parquet + SAS",
            color="#0078D4", points=[(1060, 820), (375, 820)],
            label_at=(700, 820),
        ),
        Edge(
            "e-gold-synapse", "lake-gold", "srv-synapse", "OPENROWSET (meta/health/opsional)",
            dashed=True, color="#0078D4", points=[(1060, 805), (1120, 805)],
            label_at=(1210, 805),
        ),
        Edge(
            "e-functions-swa", "srv-functions", "app-swa", "",
            color="#2E7D32", points=[(375, 1050)],
        ),
        Edge("e-swa-users", "app-swa", "app-users", "", color="#2E7D32"),
        Edge(
            "e-lake-mlops", "g-lake", "ml-features", "",
            dashed=True, color="#6D28D9",
            points=[(15, 630), (15, 1345)],
        ),
        Edge("e-features-goldv2", "ml-features", "ml-goldv2", "35 fitur", color="#6D28D9"),
        Edge("e-goldv2-gate", "ml-goldv2", "ml-gate", "validasi + manifest", color="#6D28D9"),
        Edge("e-gate-retrain", "ml-gate", "ml-retrain", "lolos", color="#6D28D9"),
        Edge("e-gate-skip", "ml-gate", "ml-skip", "", dashed=True, color="#C62828"),
        Edge("e-retrain-promote", "ml-retrain", "ml-promote", "non-inferior", color="#6D28D9"),
        Edge(
            "e-promote-serving", "ml-promote", "srv-ml", "",
            color="#6D28D9",
            points=[(1790, 1345), (1790, 940)],
        ),

    ]

    return Page(
        id="arch-main",
        name="Arsitektur Sistem",
        width=1800,
        height=1580,
        groups=groups,
        nodes=nodes,
        edges=edges,
        title="ARSITEKTUR SISTEM PEMANTAUAN LINGKUNGAN & PREDIKSI RISIKO KARHUTLA",
        subtitle="Azure • GitHub Actions • Medallion Architecture (Bronze–Silver–Gold) • Batch Harian 12.00 WIB",
    )


def page_two() -> Page:
    g_train = _group("g-train", 30, 650, 1640, 380, "RETRAIN, PROMOTION & SERVING", "mlops")
    g_train.title_x = 200
    g_train.title_align = "left"
    groups = [
        _group("g-input", 30, 90, 1640, 170, "INPUT & FEATURE BUILD", "mlops"),
        _group("g-gate", 30, 290, 1640, 330, "FRESHNESS GATE", "gate"),
        g_train,
    ]

    nodes = [
        _node(
            "p2-input", 50, 130, 320, 105,
            "Input harian",
            ["Bronze slot 06.00 WIB", "snapshot dasar Bronze", "feature_seed MCD64A1"],
            "lakehouse",
        ),
        _node(
            "p2-features", 400, 130, 380, 105,
            "Azure ML job georisk-features",
            ["run_daily_features", "bangun Gold v2 + ml_province_day", "35 fitur kandidat (34 dilatih)"],
            "mlops",
        ),
        _node(
            "p2-validate", 810, 130, 360, 105,
            "Validasi & manifest",
            ["validasi 15/15", "latest.json · sha256", "rows · latest_date"],
            "mlops",
        ),
        _node(
            "p2-state", 1200, 130, 450, 105,
            "State pembanding",
            ["state.json champion", "row count · feature count", "config_sha256 · hash data"],
            "neutral",
            dashed=True,
        ),
        _node(
            "p2-gate", 850, 320, 300, 140,
            "Freshness gate",
            ["check_freshness.py", "15 pemeriksaan", "lolos?"],
            "gate",
            shape="rhombus",
        ),
        _node(
            "p2-checks", 50, 320, 460, 270,
            "15 pemeriksaan",
            [
                "validasi data · rows_positive · label_complete_rate",
                "latest_date · requested_end_reached",
                "weather_fresh · air_quality_fresh · firms_fresh",
                "scar_available · new_features · row_count_stable",
                "new_hash · new_labels · feature_schema_stable",
                "feature_config_stable",
            ],
            "neutral",
            title_size=10.5,
            body_size=8.0,
        ),
        _node(
            "p2-fail", 1200, 320, 450, 140,
            "GAGAL — skip retrain",
            ["warning dicatat · retrain dilewati", "fitur & serving tetap diperbarui", "bukan kegagalan pipeline"],
            "alert",
            dashed=True,
        ),
        _node(
            "p2-pass", 850, 500, 300, 90,
            "LOLOS",
            ["data asset versi eksplisit", "ml-province-day-local:<versi>"],
            "mlops",
        ),
        _node(
            "p2-retrain", 850, 680, 300, 100,
            "Retrain + kalibrasi",
            ["train_job.yml", "LightGBM lean D0-D2", "metrik test + validasi"],
            "mlops",
        ),
        _node(
            "p2-promote", 850, 830, 300, 100,
            "Promotion gate",
            ["non-inferior vs champion", "hash data berbeda", "tolak → candidate.json"],
            "gate",
        ),
        _node(
            "p2-candidate", 1200, 830, 450, 100,
            "Kandidat ditolak",
            ["candidate.json", "champion tidak berubah"],
            "neutral",
            dashed=True,
        ),
        _node(
            "p2-current", 1200, 680, 450, 100,
            "Champion + pointer",
            ["champion.json", "current.json", "API membaca pointer tanpa deploy ulang"],
            "mlops",
        ),
        _node(
            "p2-serving", 400, 830, 380, 100,
            "Function App serving",
            ["GET /api/risk/latest", "GET /api/risk · /api/series", "current.json + gold_v2/_serving"],
            "serving",
        ),
    ]

    edges = [
        Edge("p2-input-features", "p2-input", "p2-features", "snapshot + slot", color="#0F766E"),
        Edge("p2-features-validate", "p2-features", "p2-validate", "Gold v2", color="#6D28D9"),
        Edge("p2-validate-gate", "p2-validate", "p2-gate", "", color="#C2410C"),
        Edge("p2-state-gate", "p2-state", "p2-gate", "pembanding", dashed=True, color="#6B7280"),
        Edge("p2-gate-fail", "p2-gate", "p2-fail", "gagal", dashed=True, color="#C62828"),
        Edge("p2-gate-pass", "p2-gate", "p2-pass", "lolos", color="#6D28D9"),
        Edge("p2-pass-retrain", "p2-pass", "p2-retrain", "data asset", color="#6D28D9"),
        Edge("p2-retrain-promote", "p2-retrain", "p2-promote", "kandidat", color="#6D28D9"),
        Edge("p2-promote-current", "p2-promote", "p2-current", "lolos", color="#6D28D9"),
        Edge("p2-promote-candidate", "p2-promote", "p2-candidate", "tolak", dashed=True, color="#C62828"),
        Edge(
            "p2-current-serving", "p2-current", "p2-serving", "current.json",
            color="#6D28D9", points=[(1300, 660), (590, 660)],
            label_at=(930, 660),
        ),
    ]

    return Page(
        id="arch-mlops",
        name="MLOps & Freshness Gate",
        width=1700,
        height=1060,
        groups=groups,
        nodes=nodes,
        edges=edges,
        title="MLOPS & FRESHNESS GATE — DARI DATA HARIAN KE PREDIKSI",
        subtitle="Data dan fitur diperbarui otomatis; retrain hanya berjalan jika data baru lolos pemeriksaan.",
    )


# ---------------------------------------------------------------------------
# Draw.io XML
# ---------------------------------------------------------------------------


def _html_label(node: Node) -> str:
    parts = [f"<b>{html.escape(node.title, quote=False)}</b>"]
    if node.lines:
        body = "<br>".join(html.escape(line, quote=False) for line in node.lines)
        parts.append(f'<font style="font-size:{node.body_size + 0.3:.1f}px">{body}</font>')
    return "<br>".join(parts)


def _style_node(node: Node) -> str:
    if node.shape == "text":
        return (
            "text;html=1;whiteSpace=wrap;"
            f"fillColor=none;strokeColor=none;fontSize={node.title_size:.1f};"
            f"fontStyle={'1' if node.bold else '0'};fontColor={node.text_color};"
            "verticalAlign=middle;align=left;spacing=0;"
        )
    if node.shape == "rhombus":
        base = "rhombus;whiteSpace=wrap;html=1;"
    else:
        base = "rounded=1;whiteSpace=wrap;html=1;arcSize=10;"
    style = (
        base
        + f"fillColor={node.fill};strokeColor={node.stroke};"
        + f"fontSize={node.title_size:.1f};fontStyle={'1' if node.bold else '0'};"
        + f"fontColor={node.text_color};verticalAlign=middle;align=center;spacing=6;"
    )
    if node.dashed:
        style += "dashed=1;dashPattern=6 4;"
    return style


def _style_group(group: Group) -> str:
    align = group.title_align
    spacing = "spacingLeft=20;" if align == "left" else "spacingTop=8;"
    return (
        "rounded=1;whiteSpace=wrap;html=1;container=0;collapsible=0;"
        f"fillColor={group.fill};strokeColor={group.stroke};"
        f"verticalAlign=top;align={align};fontStyle=1;"
        f"fontSize={group.title_size:.1f};fontColor=#1F2937;{spacing}"
    )


def _style_edge(edge: Edge) -> str:
    style = (
        "edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;"
        f"strokeColor={edge.color};strokeWidth={edge.width:.1f};"
        "endArrow=block;endFill=1;startArrow=none;startFill=0;"
        f"fontSize={edge.font_size:.1f};fontColor=#374151;labelBackgroundColor=#FFFFFF;"
    )
    if edge.dashed:
        style += "dashed=1;dashPattern=6 4;"
    return style


def _xml_cell_vertex(cell_id: str, value: str, style: str, x: float, y: float, w: float, h: float) -> str:
    safe_value = xml_escape(value, {'"': "&quot;"})
    safe_style = xml_escape(style, {'"': "&quot;"})
    return (
        f'        <mxCell id="{cell_id}" value="{safe_value}" style="{safe_style}" vertex="1" parent="1">\n'
        f'          <mxGeometry x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry" />\n'
        f'        </mxCell>\n'
    )


def _xml_cell_edge(edge: Edge) -> str:
    safe_value = xml_escape(edge.label, {'"': "&quot;"})
    safe_style = xml_escape(_style_edge(edge), {'"': "&quot;"})
    geometry = '          <mxGeometry relative="1" as="geometry">\n'
    if edge.points:
        geometry += '            <Array as="points">\n'
        for px, py in edge.points:
            geometry += f'              <mxPoint x="{px:.1f}" y="{py:.1f}" />\n'
        geometry += "            </Array>\n"
    geometry += "          </mxGeometry>\n"
    return (
        f'        <mxCell id="{edge.id}" value="{safe_value}" style="{safe_style}" edge="1" parent="1" '
        f'source="{edge.source}" target="{edge.target}">\n'
        f"{geometry}"
        f"        </mxCell>\n"
    )


def _diagram_xml(page: Page) -> str:
    cells = []
    for group in page.groups:
        cells.append(
            _xml_cell_vertex(
                group.id,
                html.escape(group.title, quote=False),
                _style_group(group),
                group.x,
                group.y,
                group.w,
                group.h,
            )
        )
    for node in page.nodes:
        cells.append(
            _xml_cell_vertex(
                node.id,
                _html_label(node),
                _style_node(node),
                node.x,
                node.y,
                node.w,
                node.h,
            )
        )
    for edge in page.edges:
        cells.append(_xml_cell_edge(edge))
    body = "".join(cells)
    return (
        f'  <diagram id="{page.id}" name="{xml_escape(page.name, {chr(34): "&quot;"})}">\n'
        f'    <mxGraphModel dx="{page.width:.0f}" dy="{page.height:.0f}" grid="1" gridSize="10" guides="1" '
        f'tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" '
        f'pageWidth="{page.width:.0f}" pageHeight="{page.height:.0f}" math="0" shadow="0">\n'
        f"      <root>\n"
        f'        <mxCell id="0" />\n'
        f'        <mxCell id="1" parent="0" />\n'
        f"{body}"
        f"      </root>\n"
        f"    </mxGraphModel>\n"
        f"  </diagram>\n"
    )


def build_drawio(pages: list[Page], target: Path) -> Path:
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = (
        '<mxfile host="app.diagrams.net" modified="2026-12-08T00:00:00.000Z" '
        'agent="GeoRisk architecture builder" version="24.7.17" type="device">\n'
        + "".join(_diagram_xml(page) for page in pages)
        + "</mxfile>\n"
    )
    target.write_text(payload, encoding="utf-8")
    return target


# ---------------------------------------------------------------------------
# Matplotlib rendering
# ---------------------------------------------------------------------------


def _node_center(node: Node | Group) -> tuple[float, float]:
    return node.x + node.w / 2, node.y + node.h / 2


def _border_point(node: Node | Group, toward: tuple[float, float]) -> tuple[float, float]:
    """Titik potong garis dari pusat node menuju `toward` dengan tepi node."""
    cx, cy = _node_center(node)
    dx, dy = toward[0] - cx, toward[1] - cy
    if dx == 0 and dy == 0:
        return cx, cy
    sx = (node.w / 2) / abs(dx) if dx else float("inf")
    sy = (node.h / 2) / abs(dy) if dy else float("inf")
    scale = min(sx, sy)
    return cx + dx * scale, cy + dy * scale


def _draw_page(page: Page, target: Path) -> Path:
    width, height = page.width, page.height
    fig, ax = plt.subplots(figsize=(width / 110, height / 110), dpi=150)
    ax.set_xlim(0, width)
    ax.set_ylim(height, 0)
    ax.axis("off")
    fig.patch.set_facecolor("white")
    ax.set_facecolor("white")

    # Title
    ax.text(
        width / 2,
        34,
        page.title,
        ha="center",
        va="center",
        fontsize=22,
        fontweight="bold",
        color="#111827",
    )
    ax.text(
        width / 2,
        68,
        page.subtitle,
        ha="center",
        va="center",
        fontsize=10.5,
        color="#4B5563",
    )

    lookup: dict[str, Node | Group] = {}
    for group in page.groups:
        lookup[group.id] = group
        ax.add_patch(
            FancyBboxPatch(
                (group.x, group.y),
                group.w,
                group.h,
                boxstyle="round,pad=0,rounding_size=14",
                linewidth=1.6,
                edgecolor=group.stroke,
                facecolor=group.fill,
                zorder=1,
            )
        )
        title_x = group.title_x if group.title_x is not None else group.x + group.w / 2
        if group.title_align == "left" and group.title_x is None:
            title_x = group.x + 20
        ax.text(
            title_x,
            group.y + 19,
            group.title,
            ha=group.title_align,
            va="center",
            fontsize=group.title_size,
            fontweight="bold",
            color="#1F2937",
            zorder=3,
        )

    for node in page.nodes:
        lookup[node.id] = node
        if node.shape == "text":
            ax.text(
                node.x,
                node.y + node.h / 2,
                node.title,
                ha="left",
                va="center",
                fontsize=node.title_size,
                fontweight="bold" if node.bold else "normal",
                color=node.text_color,
                zorder=4,
            )
            continue
        if node.shape == "rhombus":
            cx, cy = node.x + node.w / 2, node.y + node.h / 2
            polygon = Polygon(
                [(cx, node.y), (node.x + node.w, cy), (cx, node.y + node.h), (node.x, cy)],
                closed=True,
                facecolor=node.fill,
                edgecolor=node.stroke,
                linewidth=1.6,
                linestyle="--" if node.dashed else "-",
                zorder=2,
            )
            ax.add_patch(polygon)
        else:
            ax.add_patch(
                FancyBboxPatch(
                    (node.x, node.y),
                    node.w,
                    node.h,
                    boxstyle="round,pad=0,rounding_size=9",
                    linewidth=1.4,
                    edgecolor=node.stroke,
                    facecolor=node.fill,
                    linestyle="--" if node.dashed else "-",
                    zorder=2,
                )
            )

        if node.lines:
            title_y = node.y + node.h * 0.30
            body_start = node.y + node.h * 0.52
        else:
            title_y = node.y + node.h / 2
            body_start = title_y
        ax.text(
            node.x + node.w / 2,
            title_y,
            node.title,
            ha="center",
            va="center",
            fontsize=node.title_size,
            fontweight="bold" if node.bold else "normal",
            color=node.text_color,
            zorder=4,
        )
        if node.lines:
            line_height = node.body_size * 1.55
            for index, line in enumerate(node.lines):
                ax.text(
                    node.x + node.w / 2,
                    body_start + index * line_height,
                    line,
                    ha="center",
                    va="center",
                    fontsize=node.body_size,
                    color="#374151",
                    zorder=4,
                )

    for edge in page.edges:
        source = lookup.get(edge.source)
        target_node = lookup.get(edge.target)
        if source is None or target_node is None:
            continue
        source_toward = edge.points[0] if edge.points else _node_center(target_node)
        target_toward = edge.points[-1] if edge.points else _node_center(source)
        start = _border_point(source, source_toward)
        end = _border_point(target_node, target_toward)
        trimmed = [start, *edge.points, end]
        if len(trimmed) < 2:
            continue
        for index in range(len(trimmed) - 1):
            p1, p2 = trimmed[index], trimmed[index + 1]
            if index == len(trimmed) - 2:
                arrow = FancyArrowPatch(
                    p1,
                    p2,
                    arrowstyle="-|>",
                    mutation_scale=12,
                    linewidth=edge.width,
                    color=edge.color,
                    linestyle="--" if edge.dashed else "-",
                    shrinkA=0,
                    shrinkB=0,
                    zorder=5,
                )
                ax.add_patch(arrow)
            else:
                ax.add_line(
                    Line2D(
                        [p1[0], p2[0]],
                        [p1[1], p2[1]],
                        linewidth=edge.width,
                        color=edge.color,
                        linestyle="--" if edge.dashed else "-",
                        zorder=5,
                    )
                )
        if edge.label:
            if edge.label_at:
                lx, ly = edge.label_at
            else:
                # Label di tengah segmen terpanjang.
                best = max(
                    zip(trimmed[:-1], trimmed[1:]),
                    key=lambda pair: (pair[1][0] - pair[0][0]) ** 2 + (pair[1][1] - pair[0][1]) ** 2,
                )
                lx = (best[0][0] + best[1][0]) / 2
                ly = (best[0][1] + best[1][1]) / 2
            ax.text(
                lx,
                ly,
                edge.label,
                ha="center",
                va="center",
                fontsize=edge.font_size,
                color="#374151",
                bbox=dict(boxstyle="round,pad=0.22", facecolor="white", edgecolor="none", alpha=0.94),
                zorder=6,
            )

    fig.subplots_adjust(left=0, right=1, top=1, bottom=0)
    target.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(target, dpi=150, facecolor="white")
    plt.close(fig)
    return target


def build_assets() -> dict[str, str]:
    pages = [page_one(), page_two()]
    drawio = build_drawio(pages, ASSETS / "arsitektur-sistem.drawio")
    main_png = _draw_page(pages[0], ASSETS / "arsitektur-sistem.png")
    mlops_png = _draw_page(pages[1], ASSETS / "mlops-freshness-gate.png")
    return {
        "drawio": str(drawio),
        "main_png": str(main_png),
        "mlops_png": str(mlops_png),
    }


if __name__ == "__main__":
    result = build_assets()
    print(json.dumps(result, indent=2))
