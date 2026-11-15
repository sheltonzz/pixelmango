from __future__ import annotations

import re
import sys
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Pt, RGBColor


BRAND = "F4B83F"
INK = "111827"
MUTED = "626B60"
LINE = "D9D9D9"
PALE = "FFF8E6"
SOFT = "F5F5F2"
WHITE = "FFFFFF"
FONT_CN = "Microsoft YaHei"
BODY_CN = "SimSun"
FONT_EN = "Arial"


def set_run_font(run, cn=BODY_CN, en=FONT_EN, size=10.5, bold=None, color=INK):
    run.font.name = en
    run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), cn)
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), en)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), en)
    run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color:
        run.font.color.rgb = RGBColor.from_string(color)


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=110, start=120, bottom=110, end=120):
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for edge, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{edge}"))
        if node is None:
            node = OxmlElement(f"w:{edge}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_table_borders(table, color=LINE, size="6"):
    tbl_pr = table._tbl.tblPr
    borders = tbl_pr.find(qn("w:tblBorders"))
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tbl_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        node = borders.find(qn(f"w:{edge}"))
        if node is None:
            node = OxmlElement(f"w:{edge}")
            borders.append(node)
        node.set(qn("w:val"), "single")
        node.set(qn("w:sz"), size)
        node.set(qn("w:color"), color)


def repeat_table_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def set_keep_with_next(paragraph, value=True):
    p_pr = paragraph._p.get_or_add_pPr()
    node = p_pr.find(qn("w:keepNext"))
    if value and node is None:
        node = OxmlElement("w:keepNext")
        p_pr.append(node)
    elif not value and node is not None:
        p_pr.remove(node)


def add_page_number(paragraph):
    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = paragraph.add_run()
    fld_char1 = OxmlElement("w:fldChar")
    fld_char1.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    fld_char2 = OxmlElement("w:fldChar")
    fld_char2.set(qn("w:fldCharType"), "end")
    run._r.extend([fld_char1, instr, fld_char2])
    set_run_font(run, cn=FONT_CN, size=9, color=MUTED)


def add_hyperlink(paragraph, text, url):
    part = paragraph.part
    rel_id = part.relate_to(url, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", is_external=True)
    hyperlink = OxmlElement("w:hyperlink")
    hyperlink.set(qn("r:id"), rel_id)
    run = OxmlElement("w:r")
    r_pr = OxmlElement("w:rPr")
    color = OxmlElement("w:color")
    color.set(qn("w:val"), "5B6573")
    underline = OxmlElement("w:u")
    underline.set(qn("w:val"), "single")
    r_pr.extend([color, underline])
    text_node = OxmlElement("w:t")
    text_node.text = text
    run.extend([r_pr, text_node])
    hyperlink.append(run)
    paragraph._p.append(hyperlink)


INLINE = re.compile(r"(\*\*.+?\*\*|`[^`]+`|https?://\S+)")


def add_inline(paragraph, text, *, size=10.5, color=INK):
    pos = 0
    for match in INLINE.finditer(text):
        if match.start() > pos:
            run = paragraph.add_run(text[pos:match.start()])
            set_run_font(run, size=size, color=color)
        token = match.group(0)
        if token.startswith("**"):
            run = paragraph.add_run(token[2:-2])
            set_run_font(run, cn=FONT_CN, size=size, bold=True, color=color)
        elif token.startswith("`"):
            run = paragraph.add_run(token[1:-1])
            set_run_font(run, cn="Consolas", en="Consolas", size=max(9, size - 0.5), color=INK)
        else:
            add_hyperlink(paragraph, token.rstrip("。；，"), token.rstrip("。；，"))
            suffix = token[len(token.rstrip("。；，")):]
            if suffix:
                run = paragraph.add_run(suffix)
                set_run_font(run, size=size, color=color)
        pos = match.end()
    if pos < len(text):
        run = paragraph.add_run(text[pos:])
        set_run_font(run, size=size, color=color)


def setup_styles(doc):
    normal = doc.styles["Normal"]
    normal.font.name = FONT_EN
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), BODY_CN)
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = RGBColor.from_string(INK)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.42

    title = doc.styles["Title"]
    title.font.name = FONT_EN
    title._element.rPr.rFonts.set(qn("w:eastAsia"), FONT_CN)
    title.font.size = Pt(30)
    title.font.bold = True
    title.font.color.rgb = RGBColor.from_string("000000")
    title.paragraph_format.space_after = Pt(18)

    for style_name, size, before, after in (
        ("Heading 1", 18, 18, 8),
        ("Heading 2", 14, 14, 6),
        ("Heading 3", 11.5, 10, 4),
    ):
        style = doc.styles[style_name]
        style.font.name = FONT_EN
        style._element.rPr.rFonts.set(qn("w:eastAsia"), FONT_CN)
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = RGBColor.from_string("000000")
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    if "Code Block" not in [s.name for s in doc.styles]:
        code = doc.styles.add_style("Code Block", WD_STYLE_TYPE.PARAGRAPH)
    else:
        code = doc.styles["Code Block"]
    code.font.name = "Consolas"
    code._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    code.font.size = Pt(9)
    code.font.color.rgb = RGBColor.from_string(INK)
    code.paragraph_format.left_indent = Cm(0.7)
    code.paragraph_format.right_indent = Cm(0.5)
    code.paragraph_format.space_before = Pt(4)
    code.paragraph_format.space_after = Pt(4)
    code.paragraph_format.line_spacing = 1.2


def setup_section(section):
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(0.78)
    section.bottom_margin = Inches(0.72)
    section.left_margin = Inches(0.82)
    section.right_margin = Inches(0.82)
    section.header_distance = Inches(0.3)
    section.footer_distance = Inches(0.3)


def add_cover(doc, logo_path):
    section = doc.sections[0]
    setup_section(section)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(42)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    if logo_path.exists():
        p.add_run().add_picture(str(logo_path), width=Inches(1.0))

    p = doc.add_paragraph(style="Title")
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(24)
    p.add_run("像素芒果商业计划书")

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run("Pixel Mango Business Plan")
    set_run_font(run, cn=FONT_CN, size=13, color=MUTED)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(38)
    run = p.add_run("面向内容运营与获客的 AI 创作工作台")
    set_run_font(run, cn=FONT_CN, size=16, bold=True, color=INK)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(10)
    run = p.add_run("指挥 AI 团队  低成本运营与获客")
    set_run_font(run, cn=FONT_CN, size=12, color=MUTED)

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(115)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for text in ("版本 V1.0", "2026 年 10 月", "产品上线与早期验证阶段"):
        run = p.add_run(text + "\n")
        set_run_font(run, cn=FONT_CN, size=10.5, color=MUTED)

    doc.add_page_break()


def add_front_matter(doc, headings):
    p = doc.add_paragraph("商业计划书说明", style="Heading 1")
    p.paragraph_format.space_before = Pt(0)
    add_inline(doc.add_paragraph(), "本计划书说明像素芒果的产品定位、目标用户、商业模式、技术路线、增长策略和阶段性财务测算。文中的已实现能力依据当前产品状态，经营目标和测算数据用于规划，不代表已经取得的收入或市场份额。")

    doc.add_paragraph("目录", style="Heading 1")
    table = doc.add_table(rows=0, cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    for idx, heading in enumerate(headings, start=1):
        row = table.add_row()
        row.cells[0].width = Inches(0.5)
        row.cells[1].width = Inches(5.9)
        for cell in row.cells:
            set_cell_margins(cell, top=55, bottom=55)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        p1 = row.cells[0].paragraphs[0]
        p1.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        run = p1.add_run(f"{idx:02d}")
        set_run_font(run, cn=FONT_CN, size=9.5, bold=True, color=MUTED)
        p2 = row.cells[1].paragraphs[0]
        add_inline(p2, re.sub(r"^[一二三四五六七八九十]+、", "", heading), size=10.5)
    # Deliberately borderless contents list.
    tbl_pr = table._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        node = OxmlElement(f"w:{edge}")
        node.set(qn("w:val"), "nil")
        borders.append(node)
    tbl_pr.append(borders)
    doc.add_page_break()


def parse_table(lines, start):
    rows = []
    i = start
    while i < len(lines) and lines[i].strip().startswith("|"):
        cells = [cell.strip() for cell in lines[i].strip().strip("|").split("|")]
        rows.append(cells)
        i += 1
    if len(rows) >= 2 and all(re.fullmatch(r":?-{3,}:?", cell.replace(" ", "")) for cell in rows[1]):
        rows.pop(1)
    return rows, i


def add_table(doc, rows):
    if not rows:
        return
    cols = max(len(row) for row in rows)
    table = doc.add_table(rows=len(rows), cols=cols)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    set_table_borders(table)
    repeat_table_header(table.rows[0])
    for r_idx, row in enumerate(rows):
        for c_idx in range(cols):
            cell = table.cell(r_idx, c_idx)
            cell.text = ""
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            set_cell_margins(cell)
            if r_idx == 0:
                set_cell_shading(cell, INK)
            elif r_idx % 2 == 0:
                set_cell_shading(cell, PALE)
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.22
            value = row[c_idx] if c_idx < len(row) else ""
            add_inline(p, value, size=9.1, color=WHITE if r_idx == 0 else INK)
            for run in p.runs:
                if r_idx == 0:
                    run.bold = True
                    run.font.color.rgb = RGBColor.from_string(WHITE)
            if r_idx > 0 and re.fullmatch(r"[\d,.%—–\- 元万元年月]+", value):
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    before = doc.paragraphs[-1] if doc.paragraphs else None
    if before:
        before.paragraph_format.space_after = Pt(7)
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(2)


def build(source_path, output_path, logo_path):
    source = source_path.read_text(encoding="utf-8")
    lines = source.splitlines()
    level2_headings = [m.group(1).strip() for line in lines if (m := re.match(r"^##\s+(.+)$", line))]

    doc = Document()
    setup_styles(doc)
    add_cover(doc, logo_path)
    add_front_matter(doc, level2_headings)

    in_code = False
    code_lines = []
    i = 0
    while i < len(lines):
        raw = lines[i]
        stripped = raw.strip()
        if stripped.startswith("```"):
            if not in_code:
                in_code = True
                code_lines = []
            else:
                p = doc.add_paragraph(style="Code Block")
                for idx, code_line in enumerate(code_lines):
                    run = p.add_run(code_line)
                    set_run_font(run, cn="Microsoft YaHei", en="Consolas", size=9)
                    if idx < len(code_lines) - 1:
                        run.add_break()
                in_code = False
            i += 1
            continue
        if in_code:
            code_lines.append(raw)
            i += 1
            continue
        if not stripped or stripped == "---":
            i += 1
            continue
        if stripped.startswith("# "):
            i += 1
            continue
        if stripped.startswith("> "):
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Cm(0.6)
            p.paragraph_format.space_after = Pt(4)
            add_inline(p, stripped[2:], size=9.7, color=MUTED)
            i += 1
            continue
        if stripped.startswith("|"):
            rows, i = parse_table(lines, i)
            add_table(doc, rows)
            continue
        heading = re.match(r"^(#{2,4})\s+(.+)$", stripped)
        if heading:
            level = len(heading.group(1)) - 1
            text = heading.group(2).replace("：", " ").replace("·", " ")
            p = doc.add_paragraph(text, style=f"Heading {min(level, 3)}")
            set_keep_with_next(p)
            i += 1
            continue
        bullet = re.match(r"^-\s+(.+)$", stripped)
        numbered = re.match(r"^(\d+)\.\s+(.+)$", stripped)
        if bullet or numbered:
            text = (bullet or numbered).group(1 if bullet else 2)
            style = "List Bullet" if bullet else "List Number"
            p = doc.add_paragraph(style=style)
            p.paragraph_format.left_indent = Cm(0.72)
            p.paragraph_format.first_line_indent = Cm(-0.3)
            p.paragraph_format.space_after = Pt(3)
            add_inline(p, text)
            i += 1
            continue
        p = doc.add_paragraph()
        p.paragraph_format.first_line_indent = Cm(0.74)
        add_inline(p, stripped)
        i += 1

    # Header/footer after content exists.
    for section in doc.sections:
        setup_section(section)
        header = section.header
        hp = header.paragraphs[0]
        hp.text = "像素芒果商业计划书"
        hp.alignment = WD_ALIGN_PARAGRAPH.LEFT
        for run in hp.runs:
            set_run_font(run, cn=FONT_CN, size=8.5, color=MUTED)
        fp = section.footer.paragraphs[0]
        fp.text = ""
        add_page_number(fp)

    # Keep cover free of header/footer by using a separate first-page configuration.
    first = doc.sections[0]
    first.different_first_page_header_footer = True
    first.first_page_header.paragraphs[0].text = ""
    first.first_page_footer.paragraphs[0].text = ""

    doc.core_properties.title = "像素芒果商业计划书"
    doc.core_properties.subject = "Pixel Mango 产品 商业模式 市场策略 技术路线与财务测算"
    doc.core_properties.author = "Pixel Mango"
    doc.core_properties.keywords = "Pixel Mango, 像素芒果, AI 创作, 商业计划书"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(output_path)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("usage: build_business_plan_docx.py SOURCE.md OUTPUT.docx LOGO.png")
    build(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
