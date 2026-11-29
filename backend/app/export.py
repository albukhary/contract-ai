"""Export a structured review to a Word document."""

import io

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt, RGBColor

from .models import Contract, Review
from .prompts import PARTIES

RISK_COLORS = {
    "CRITICAL": RGBColor(0xB0, 0x00, 0x20),
    "HIGH": RGBColor(0xD9, 0x5B, 0x00),
    "MEDIUM": RGBColor(0xB8, 0x8A, 0x00),
    "LOW": RGBColor(0x2E, 0x7D, 0x32),
}


def _table(doc, headers: list[str], rows: list[list[str]]):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    for i, h in enumerate(headers):
        cell = t.rows[0].cells[i]
        cell.text = ""
        run = cell.paragraphs[0].add_run(h)
        run.bold = True
    for r in rows:
        cells = t.add_row().cells
        for i, v in enumerate(r):
            cells[i].text = v or ""
            if v in RISK_COLORS:
                cells[i].paragraphs[0].runs[0].font.color.rgb = RISK_COLORS[v]
                cells[i].paragraphs[0].runs[0].bold = True
    for row in t.rows:
        for cell in row.cells:
            for p in cell.paragraphs:
                for run in p.runs:
                    run.font.size = Pt(9)
    doc.add_paragraph()


def review_to_docx(contract: Contract, review: Review) -> bytes:
    r = review.result or {}
    es = r.get("executive_summary", {})
    doc = Document()
    doc.styles["Normal"].font.name = "Calibri"
    doc.styles["Normal"].font.size = Pt(10.5)

    h = doc.add_heading("Contract Review Report", 0)
    h.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p = doc.add_paragraph()
    p.add_run("DRAFT RECOMMENDATION — requires approval by authorized personnel. ").bold = True
    p.add_run(f"Approval status: {review.approval_status.upper()}")
    if review.approval_comment:
        doc.add_paragraph(f"Approval comment: {review.approval_comment}")
    generated = f"{review.completed_at:%Y-%m-%d %H:%M} UTC" if review.completed_at else "—"
    doc.add_paragraph(
        f"Contract: {contract.title}   |   Review #{review.id}   |   "
        f"Represented party: {PARTIES.get(review.represented_party, review.represented_party)}   |   "
        f"Generated: {generated}   |   Model: {review.model or '—'}"
    )

    doc.add_heading("A. Executive Summary", 1)
    _table(
        doc,
        ["Item", "Assessment"],
        [
            ["Agreement", es.get("agreement_identification", "")],
            ["Classification", es.get("contract_classification", "")],
            ["Parties", "; ".join(f"{x.get('name')} ({x.get('role')})" for x in es.get("parties", []))],
            ["Represented party", es.get("represented_party", "")],
            ["Contract value", es.get("contract_value", "")],
            ["Subject matter", es.get("subject_matter", "")],
            ["Governing law", es.get("governing_law", "")],
            ["Overall risk", es.get("overall_risk", "")],
            ["Signing recommendation", es.get("signing_recommendation", "")],
        ],
    )

    doc.add_heading("B. Critical Findings", 1)
    for f in r.get("critical_findings", []):
        para = doc.add_paragraph(style="List Number")
        run = para.add_run(f"[{f.get('risk_level')}] {f.get('title')} ({f.get('clause_ref')}): ")
        run.bold = True
        para.add_run(f.get("description", ""))

    doc.add_heading("C. Contract Risk Matrix", 1)
    _table(
        doc,
        ["Clause", "Original wording", "Risk", "Decision", "Finding", "Recommendation"],
        [
            [x.get("clause_ref"), x.get("original_wording"), x.get("risk_level"), x.get("decision"),
             x.get("finding"), x.get("recommendation")]
            for x in r.get("risk_matrix", [])
        ],
    )

    doc.add_heading("D. Detailed Clause Analysis", 1)
    for x in r.get("detailed_analysis", []):
        doc.add_heading(x.get("clause_ref", ""), 2)
        for label, key in [
            ("Original wording", "original_wording"),
            ("Legal assessment", "legal_assessment"),
            ("Commercial implications", "commercial_implications"),
            ("Justification", "justification"),
            ("Alternative wording", "alternative_wording"),
        ]:
            para = doc.add_paragraph()
            para.add_run(f"{label}: ").bold = True
            para.add_run(x.get(key, ""))
        for lb in x.get("legal_basis", []):
            doc.add_paragraph(
                f"{lb.get('legal_act')} — {lb.get('provision')} [{lb.get('norm_type')}; {lb.get('verification')}]"
                + (f" {lb.get('source_url')}" if lb.get("source_url") else ""),
                style="List Bullet",
            )

    doc.add_heading("E. Missing Provisions", 1)
    _table(
        doc,
        ["Provision", "Area", "Risk", "Recommendation"],
        [[x.get("provision"), x.get("checklist_area"), x.get("risk_level"), x.get("recommendation")]
         for x in r.get("missing_provisions", [])],
    )

    doc.add_heading("F. Document Consistency", 1)
    _table(
        doc,
        ["Issue", "Documents", "Risk", "Recommendation"],
        [[x.get("issue"), x.get("documents_involved"), x.get("risk_level"), x.get("recommendation")]
         for x in r.get("document_consistency", [])],
    )

    doc.add_heading("G. Negotiation Position", 1)
    np_ = r.get("negotiation_position", {})
    doc.add_heading("Non-negotiable", 2)
    for i in np_.get("non_negotiable", []):
        doc.add_paragraph(i, style="List Bullet")
    doc.add_heading("Negotiable", 2)
    for i in np_.get("negotiable", []):
        doc.add_paragraph(i, style="List Bullet")
    doc.add_heading("Fallback positions", 2)
    _table(
        doc,
        ["Issue", "Preferred position", "Fallback"],
        [[x.get("issue"), x.get("preferred_position"), x.get("fallback_position")]
         for x in np_.get("fallback_positions", [])],
    )

    if r.get("assumptions_and_information_gaps"):
        doc.add_heading("Assumptions and information gaps", 1)
        for i in r["assumptions_and_information_gaps"]:
            doc.add_paragraph(i, style="List Bullet")

    doc.add_heading("H. Final Recommendation", 1)
    para = doc.add_paragraph()
    para.add_run(r.get("final_recommendation", "")).bold = True
    doc.add_paragraph(r.get("final_recommendation_rationale", ""))

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
