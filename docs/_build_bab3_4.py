"""Bangun DOCX Bab 3.4 (Pengembangan Model Machine Learning).

Sumber : docs/bab3-4-pengembangan-model-machine-learning.md
Keluaran: docs/Bab3_4_Pengembangan_Model_Machine_Learning.docx

Format mengikuti dokumen Bab 4.1: A4, margin 4-3-4-3 cm,
Times New Roman 12 pt, spasi 1,5, tabel bergaris, dan caption di atas tabel.
"""

import re
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

BASE = Path(__file__).resolve().parent
SRC = BASE / "bab3-4-pengembangan-model-machine-learning.md"
OUT = BASE / "Bab3_4_Pengembangan_Model_Machine_Learning.docx"

FONT = "Times New Roman"
MONO = "Consolas"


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


def set_cell_text(cell, text, bold=False, size=10):
    cell.text = ""
    p = cell.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.line_spacing = 1.0
    add_runs(p, text.strip(), size=size, base_bold=bold)


def add_table(doc, rows):
    header, body = rows[0], rows[1:]
    table = doc.add_table(rows=1, cols=len(header))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    cell_size = 9 if len(header) >= 8 else 10
    for i, text in enumerate(header):
        set_cell_text(table.rows[0].cells[i], text, bold=True, size=cell_size)
    for row in body:
        cells = table.add_row().cells
        for i, text in enumerate(row[: len(header)]):
            set_cell_text(cells[i], text, size=cell_size)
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


def add_bullet(doc, text, numbered=False, index=1):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    pf.left_indent = Cm(0.9)
    pf.first_line_indent = Cm(-0.45)
    pf.space_after = Pt(0)
    marker = f"{index}. " if numbered else "• "
    add_runs(p, marker + text)
    return p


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

        if stripped.startswith("**Tabel"):
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_before = Pt(8)
            p.paragraph_format.space_after = Pt(4)
            p.paragraph_format.line_spacing = 1.0
            p.paragraph_format.keep_with_next = True
            add_runs(p, stripped, size=11, base_bold=True)
            i += 1
            continue

        numbered = re.match(r"^(\d+)\.\s+(.*)$", stripped)
        if numbered:
            add_bullet(doc, numbered.group(2), numbered=True, index=int(numbered.group(1)))
            i += 1
            continue

        if stripped.startswith("- "):
            add_bullet(doc, stripped[2:], numbered=False)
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
    build_docx()
