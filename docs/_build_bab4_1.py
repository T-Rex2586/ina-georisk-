"""Bangun aset dan dokumen Bab 4.1 (Hasil Implementasi Arsitektur Sistem).

Menjalankan berkas ini akan:
1. Menghasilkan diagram arsitektur dari docs/architecture_diagram.py:
   - docs/assets/bab4/arsitektur-sistem.drawio (2 halaman)
   - docs/assets/bab4/arsitektur-sistem.png
   - docs/assets/bab4/mlops-freshness-gate.png
2. Mengubah docs/bab4-1-hasil-implementasi-arsitektur.md menjadi
   docs/Bab4_1_Hasil_Implementasi_Arsitektur.docx dengan format laporan
   (Times New Roman 12, spasi 1,5, margin 4-3-4-3, caption Gambar di bawah).

Pemakaian: python docs/_build_bab4_1.py
"""

import re
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

from architecture_diagram import build_assets

BASE = Path(__file__).resolve().parent
ASSETS = BASE / "assets" / "bab4"
SRC = BASE / "bab4-1-hasil-implementasi-arsitektur.md"
OUT = BASE / "Bab4_1_Hasil_Implementasi_Arsitektur.docx"

FONT = "Times New Roman"
MONO = "Consolas"


# --------------------------------------------------------------------------
# 1. Diagram arsitektur
# --------------------------------------------------------------------------

def build_diagram():
    ASSETS.mkdir(parents=True, exist_ok=True)
    result = build_assets()
    print(f"Diagram  : {result['main_png']}")
    print(f"MLOps    : {result['mlops_png']}")
    print(f"Draw.io  : {result['drawio']}")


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
