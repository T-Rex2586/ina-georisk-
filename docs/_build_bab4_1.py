"""Bangun aset dan dokumen Bab 4.1 (Hasil Implementasi Arsitektur Sistem).

Menjalankan berkas ini akan:
1. Menggambar diagram arsitektur -> docs/assets/bab4/arsitektur-sistem.png
2. Mengubah docs/bab4-1-hasil-implementasi-arsitektur.md menjadi
   docs/Bab4_1_Hasil_Implementasi_Arsitektur.docx dengan format laporan
   (Times New Roman 12, spasi 1,5, margin 4-3-4-3, caption Gambar di bawah).

Pemakaian: python docs/_build_bab4_1.py
"""

import re
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

BASE = Path(__file__).resolve().parent
ASSETS = BASE / "assets" / "bab4"
SRC = BASE / "bab4-1-hasil-implementasi-arsitektur.md"
OUT = BASE / "Bab4_1_Hasil_Implementasi_Arsitektur.docx"

FONT = "Times New Roman"
MONO = "Consolas"

AZURE_FILL = "#EAF2FB"
AZURE_EDGE = "#0078D4"
SOURCE_FILL = "#F4F4F4"
SOURCE_EDGE = "#8A8A8A"
CI_FILL = "#FFF4E5"
CI_EDGE = "#D97706"
TEXT = "#1F1F1F"


# --------------------------------------------------------------------------
# 1. Diagram arsitektur
# --------------------------------------------------------------------------

def box(ax, x, y, w, h, title, subtitle="", fill=AZURE_FILL, edge=AZURE_EDGE, title_size=11.5):
    ax.add_patch(
        FancyBboxPatch(
            (x - w / 2, y - h / 2),
            w,
            h,
            boxstyle="round,pad=0.35,rounding_size=1.1",
            linewidth=1.4,
            edgecolor=edge,
            facecolor=fill,
            zorder=2,
        )
    )
    if subtitle:
        ax.text(x, y + h * 0.16, title, ha="center", va="center",
                fontsize=title_size, fontweight="bold", color=TEXT, zorder=3)
        ax.text(x, y - h * 0.20, subtitle, ha="center", va="center",
                fontsize=9.6, color="#333333", zorder=3)
    else:
        ax.text(x, y, title, ha="center", va="center",
                fontsize=title_size, fontweight="bold", color=TEXT, zorder=3)


def arrow(ax, x1, y1, x2, y2, label="", dashed=False, dx=0, dy=0):
    ax.add_patch(
        FancyArrowPatch(
            (x1, y1), (x2, y2),
            arrowstyle="-|>",
            mutation_scale=14,
            linewidth=1.3,
            color="#5A5A5A",
            linestyle="--" if dashed else "-",
            shrinkA=2,
            shrinkB=2,
            zorder=1,
        )
    )
    if label:
        ax.text((x1 + x2) / 2 + dx, (y1 + y2) / 2 + dy, label, ha="center", va="center",
                fontsize=8.6, color="#4A4A4A",
                bbox=dict(boxstyle="round,pad=0.25", facecolor="white", edgecolor="none", alpha=0.92),
                zorder=4)


def build_diagram():
    ASSETS.mkdir(parents=True, exist_ok=True)
    fig, ax = plt.subplots(figsize=(13, 9.6), dpi=200)
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 100)
    ax.axis("off")

    # 1. Sumber data
    box(ax, 50, 92, 82, 9,
        "Sumber Data Publik",
        "NASA FIRMS  ·  MAGMA / PVMBG  ·  Open-Meteo (AQ & Weather)  ·  MCD64A1 STAC",
        SOURCE_FILL, SOURCE_EDGE)

    # 2. CI/CD
    box(ax, 50, 78.5, 82, 9,
        "GitHub Actions — CI/CD",
        "cron 0 0 * * *  ·  workflow_dispatch  ·  autentikasi OIDC  ·  validasi manifest",
        CI_FILL, CI_EDGE)

    # 3. ADLS dengan tiga lapisan
    ax.add_patch(
        FancyBboxPatch((4, 55.5), 92, 14.5,
                       boxstyle="round,pad=0.35,rounding_size=1.1",
                       linewidth=1.4, edgecolor=AZURE_EDGE, facecolor="#F7FBFF", zorder=1)
    )
    ax.text(50, 68.2, "Azure Data Lake Storage Gen2  —  storage account georisk",
            ha="center", va="center", fontsize=10.6, fontweight="bold", color=TEXT, zorder=3)

    for cx, name, note in ((22, "Bronze", "data mentah per batch"),
                           (50, "Silver", "Parquet bersih, dedup"),
                           (78, "Gold", "8 dataset siap pakai")):
        ax.add_patch(
            FancyBboxPatch((cx - 13, 57.2), 26, 8.2,
                           boxstyle="round,pad=0.3,rounding_size=0.9",
                           linewidth=1.2, edgecolor=AZURE_EDGE, facecolor=AZURE_FILL, zorder=2)
        )
        ax.text(cx, 62.8, name, ha="center", va="center", fontsize=10.6, fontweight="bold", color=TEXT, zorder=3)
        ax.text(cx, 59.8, note, ha="center", va="center", fontsize=8.4, color="#444444", zorder=3)

    for x1, x2 in ((35, 37), (63, 65)):
        arrow(ax, x1, 61.3, x2, 61.3)

    # 4. Synapse
    box(ax, 46, 45.5, 68, 9.5,
        "Azure Synapse Analytics",
        "Spark pool sparkgeorisk (notebook PySpark)  ·  Serverless SQL tcba_dashboard (OPENROWSET)",
        AZURE_FILL, AZURE_EDGE)

    # 5. Functions
    box(ax, 50, 29.5, 82, 9,
        "Azure Functions  —  Node 20  —  /api",
        "10 endpoint Gold (Parquet + SAS)  ·  3 endpoint dashboard (SQL)  ·  cache 600 s",
        AZURE_FILL, AZURE_EDGE)

    # 6. Static Web App
    box(ax, 50, 14.5, 82, 9,
        "Azure Static Web Apps  —  React + Leaflet + Chart.js",
        "antarmuka publik (peta, risiko, wilayah)  ·  dashboard pemerintah  ·  managed functions",
        AZURE_FILL, AZURE_EDGE)

    # 7. Pengguna
    box(ax, 50, 4.2, 58, 5.6, "Pengguna",
        "masyarakat umum  ·  pemerintah daerah", SOURCE_FILL, SOURCE_EDGE, title_size=10.5)

    # Panah antar lapisan
    arrow(ax, 50, 87.5, 50, 83.0)
    arrow(ax, 50, 74.0, 50, 70.0, "unggah Bronze", dx=11)

    arrow(ax, 38, 55.5, 38, 50.3, "baca", dx=-5)
    arrow(ax, 56, 50.3, 56, 55.5, "tulis", dx=5)

    arrow(ax, 88, 55.5, 82, 34.0, "Parquet + SAS", dx=3, dy=1.5)
    arrow(ax, 44, 40.8, 44, 34.0, "view SQL", dashed=True, dx=-6, dy=1.0)

    arrow(ax, 50, 25.0, 50, 19.0)
    arrow(ax, 50, 10.0, 50, 7.0)

    fig.subplots_adjust(left=0, right=1, top=1, bottom=0)
    target = ASSETS / "arsitektur-sistem.png"
    fig.savefig(target, dpi=200, facecolor="white")
    plt.close(fig)
    print(f"Diagram  : {target}")


# --------------------------------------------------------------------------
# 2. Builder DOCX
# --------------------------------------------------------------------------

def set_run_font(run, name=FONT, size=12, bold=None, italic=None):
    run.font.name = name
    run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        rfonts.set(qn(attr), name)


def add_runs(paragraph, text, size=12, base_bold=False, base_italic=False):
    tokens = re.split(r"(\*\*.+?\*\*|`.+?`|\*[^*]+?\*)", text)
    for token in tokens:
        if not token:
            continue
        if token.startswith("**") and token.endswith("**") and len(token) > 4:
            run = paragraph.add_run(token[2:-2])
            set_run_font(run, size=size, bold=True, italic=base_italic)
        elif token.startswith("`") and token.endswith("`") and len(token) > 2:
            run = paragraph.add_run(token[1:-1])
            set_run_font(run, name=MONO, size=size - 1, bold=base_bold, italic=base_italic)
        elif token.startswith("*") and token.endswith("*") and len(token) > 2:
            run = paragraph.add_run(token[1:-1])
            set_run_font(run, size=size, bold=base_bold, italic=True)
        else:
            run = paragraph.add_run(token)
            set_run_font(run, size=size, bold=base_bold, italic=base_italic)


def shade(paragraph, fill="F2F2F2"):
    ppr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    ppr.append(shd)


def set_cell_text(cell, text, bold=False):
    cell.text = ""
    p = cell.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.line_spacing = 1.0
    add_runs(p, text.strip(), size=10, base_bold=bold)


def add_table(doc, rows):
    header, body = rows[0], rows[1:]
    table = doc.add_table(rows=1, cols=len(header))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, text in enumerate(header):
        set_cell_text(table.rows[0].cells[i], text, bold=True)
    for row in body:
        cells = table.add_row().cells
        for i, text in enumerate(row[: len(header)]):
            set_cell_text(cells[i], text)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)
    return table


def add_code_block(doc, lines):
    for i, line in enumerate(lines):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.alignment = WD_ALIGN_PARAGRAPH.LEFT
        pf.left_indent = Cm(0.75)
        pf.right_indent = Cm(0.5)
        pf.space_before = Pt(0 if i else 4)
        pf.space_after = Pt(0)
        pf.line_spacing = 1.0
        shade(p)
        run = p.add_run(line if line else " ")
        set_run_font(run, name=MONO, size=9)


def add_figure(doc, path, width_cm=14.0):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.line_spacing = 1.0
    p.paragraph_format.keep_with_next = True
    p.add_run().add_picture(str(path), width=Cm(width_cm))


def build_docx():
    lines = SRC.read_text(encoding="utf-8").splitlines()
    doc = Document()

    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(4)
    section.bottom_margin = Cm(3)
    section.left_margin = Cm(4)
    section.right_margin = Cm(3)

    normal = doc.styles["Normal"]
    normal.font.name = FONT
    normal.font.size = Pt(12)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    normal.paragraph_format.line_spacing = 1.5
    normal.paragraph_format.space_after = Pt(0)

    # Dokumen ini potongan subbab, jadi semua heading 12 pt bold.
    for name, size in (("Heading 1", 12), ("Heading 2", 12), ("Heading 3", 12)):
        style = doc.styles[name]
        style.font.name = FONT
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = RGBColor(0, 0, 0)
        style.paragraph_format.space_before = Pt(12)
        style.paragraph_format.space_after = Pt(6)
        style.paragraph_format.line_spacing = 1.5
        rpr = style.element.get_or_add_rPr()
        rfonts = rpr.find(qn("w:rFonts"))
        if rfonts is None:
            rfonts = OxmlElement("w:rFonts")
            rpr.append(rfonts)
        for attr in ("w:ascii", "w:hAnsi", "w:cs"):
            rfonts.set(qn(attr), FONT)

    i = 0
    in_code = False
    code_lines = []

    while i < len(lines):
        line = lines[i].rstrip()
        stripped = line.strip()

        if stripped.startswith("```"):
            if in_code:
                add_code_block(doc, code_lines)
                code_lines = []
                in_code = False
            else:
                in_code = True
            i += 1
            continue

        if in_code:
            code_lines.append(line)
            i += 1
            continue

        if not stripped:
            i += 1
            continue

        # Gambar: ![alt](path)
        image = re.match(r"^!\[[^\]]*\]\(([^)]+)\)$", stripped)
        if image:
            rel = image.group(1)
            path = (SRC.parent / rel).resolve()
            if path.exists():
                add_figure(doc, path)
            else:
                print(f"PERINGATAN: gambar tidak ditemukan -> {path}")
            i += 1
            continue

        if stripped.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                raw = lines[i].strip().strip("|")
                if not re.fullmatch(r"[:\-\s|]+", raw):
                    rows.append([c.strip() for c in raw.split("|")])
                i += 1
            if rows:
                add_table(doc, rows)
            continue

        if stripped.startswith("# "):
            p = doc.add_paragraph(style="Heading 1")
            add_runs(p, stripped[2:].strip(), size=12, base_bold=True)
            i += 1
            continue

        if stripped.startswith("## "):
            p = doc.add_paragraph(style="Heading 2")
            add_runs(p, stripped[3:].strip(), size=12, base_bold=True)
            i += 1
            continue

        if stripped.startswith("### "):
            p = doc.add_paragraph(style="Heading 3")
            add_runs(p, stripped[4:].strip(), size=12, base_bold=True)
            i += 1
            continue

        # Caption tabel (di atas tabel) atau gambar (di bawah gambar)
        if stripped.startswith("**Tabel") or stripped.startswith("**Gambar"):
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_before = Pt(8)
            p.paragraph_format.space_after = Pt(4)
            p.paragraph_format.line_spacing = 1.0
            p.paragraph_format.keep_with_next = stripped.startswith("**Tabel")
            add_runs(p, stripped, size=11, base_bold=True)
            i += 1
            continue

        if stripped.startswith("*[") and stripped.endswith("]*"):
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_after = Pt(10)
            p.paragraph_format.line_spacing = 1.0
            run = p.add_run(stripped[1:-1])
            set_run_font(run, size=10, italic=True)
            i += 1
            continue

        numbered = re.match(r"^(\d+)\.\s+(.*)$", stripped)
        if numbered:
            p = doc.add_paragraph()
            pf = p.paragraph_format
            pf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
            pf.left_indent = Cm(0.9)
            pf.first_line_indent = Cm(-0.65)
            pf.space_after = Pt(0)
            add_runs(p, f"{numbered.group(1)}. {numbered.group(2)}")
            i += 1
            continue

        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        pf.first_line_indent = Cm(1.25)
        pf.space_after = Pt(0)
        add_runs(p, stripped)
        i += 1

    doc.save(OUT)
    print(f"Dokumen  : {OUT}")


if __name__ == "__main__":
    build_diagram()
    build_docx()
