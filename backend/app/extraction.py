"""Text extraction from uploaded contract files (DOCX, PDF, TXT/MD)."""

import io
from dataclasses import dataclass

from docx import Document as DocxDocument
from docx.table import Table
from docx.text.paragraph import Paragraph
from pypdf import PdfReader

SUPPORTED_EXTENSIONS = {".docx", ".pdf", ".txt", ".md"}


@dataclass
class Extracted:
    text: str
    page_count: int | None = None
    needs_native_pdf: bool = False


class UnsupportedFile(ValueError):
    pass


def _docx_text(data: bytes) -> str:
    doc = DocxDocument(io.BytesIO(data))
    parts: list[str] = []
    # Walk body in document order so tables stay where they appear
    for child in doc.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            text = Paragraph(child, doc).text.strip()
            if text:
                parts.append(text)
        elif tag == "tbl":
            table = Table(child, doc)
            for row in table.rows:
                cells = []
                prev = None
                for cell in row.cells:
                    # merged cells repeat; skip consecutive duplicates
                    if cell._tc is prev:
                        continue
                    prev = cell._tc
                    cells.append(cell.text.strip().replace("\n", " "))
                if any(cells):
                    parts.append("| " + " | ".join(cells) + " |")
    return "\n".join(parts)


def _pdf_text(data: bytes) -> Extracted:
    reader = PdfReader(io.BytesIO(data))
    pages = []
    for i, page in enumerate(reader.pages, start=1):
        try:
            t = page.extract_text() or ""
        except Exception:  # noqa: BLE001 - malformed page; keep going
            t = ""
        pages.append(f"[Page {i}]\n{t.strip()}")
    text = "\n\n".join(pages)
    n = len(reader.pages)
    real_chars = sum(len(p) for p in pages) - sum(len(f"[Page {i}]\n") for i in range(1, n + 1))
    # Scanned PDFs have no text layer: let Claude read the PDF natively instead
    needs_native = n > 0 and real_chars < 200 * n
    return Extracted(text=text, page_count=n, needs_native_pdf=needs_native)


def extract(filename: str, data: bytes) -> Extracted:
    lower = filename.lower()
    if lower.endswith(".docx"):
        return Extracted(text=_docx_text(data))
    if lower.endswith(".pdf"):
        return _pdf_text(data)
    if lower.endswith((".txt", ".md")):
        for enc in ("utf-8", "cp1251", "latin-1"):
            try:
                return Extracted(text=data.decode(enc))
            except UnicodeDecodeError:
                continue
    if lower.endswith(".doc"):
        raise UnsupportedFile("Legacy .doc files are not supported. Please save the file as .docx or PDF.")
    raise UnsupportedFile(f"Unsupported file type. Supported: {', '.join(sorted(SUPPORTED_EXTENSIONS))}")
