import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from .. import audit
from ..config import get_settings
from ..db import get_db
from ..extraction import UnsupportedFile, extract
from ..models import Contract, ContractDocument, User
from ..schemas import (
    ContractDetail,
    ContractDocumentOut,
    ContractDocumentText,
    ContractIn,
    ContractListItem,
    ContractOut,
    DocKind,
    Lang,
)
from ..security import CAN_EDIT, get_current_user, require

router = APIRouter(prefix="/api/contracts", tags=["contracts"])


def get_contract(db: Session, contract_id: int) -> Contract:
    c = db.get(Contract, contract_id)
    if c is None:
        raise HTTPException(404, "Contract not found")
    return c


@router.get("", response_model=list[ContractListItem])
def list_contracts(q: str | None = None, status: str | None = None, db: Session = Depends(get_db),
                   _: User = Depends(get_current_user)):
    stmt = select(Contract).options(selectinload(Contract.documents), selectinload(Contract.reviews))
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(func.lower(Contract.title).like(like) | func.lower(Contract.counterparty).like(like))
    if status:
        stmt = stmt.where(Contract.status == status)
    out = []
    for c in db.scalars(stmt.order_by(Contract.updated_at.desc())).all():
        item = ContractListItem.model_validate(c)
        item.document_count = len(c.documents)
        done = [r for r in c.reviews if r.status == "completed"]
        if done:
            item.latest_risk = done[0].overall_risk
            item.latest_recommendation = done[0].final_recommendation
        out.append(item)
    return out


@router.post("", response_model=ContractOut)
def create_contract(body: ContractIn, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require(CAN_EDIT))):
    c = Contract(**body.model_dump(), created_by=user.id)
    db.add(c)
    db.flush()
    audit.log(db, user, "contract_created", "contract", c.id, {"title": c.title}, request)
    return c


@router.get("/{contract_id}", response_model=ContractDetail)
def contract_detail(contract_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return get_contract(db, contract_id)


@router.put("/{contract_id}", response_model=ContractOut)
def update_contract(contract_id: int, body: ContractIn, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require(CAN_EDIT))):
    c = get_contract(db, contract_id)
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    audit.log(db, user, "contract_updated", "contract", c.id, {"status": c.status}, request)
    return c


@router.delete("/{contract_id}")
def delete_contract(contract_id: int, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require({"admin"}))):
    c = get_contract(db, contract_id)
    paths = [d.storage_path for d in c.documents]
    title = c.title
    db.delete(c)
    audit.log(db, user, "contract_deleted", "contract", contract_id, {"title": title}, request)
    for p in paths:
        Path(p).unlink(missing_ok=True)
    return {"ok": True}


# ------------------------------------------------------------- documents


@router.post("/{contract_id}/documents", response_model=ContractDocumentOut)
async def upload_document(
    contract_id: int,
    request: Request,
    file: UploadFile = File(...),
    kind: DocKind = Form("main"),
    label: str | None = Form(None),
    language: Lang | None = Form(None),
    db: Session = Depends(get_db),
    user: User = Depends(require(CAN_EDIT)),
):
    s = get_settings()
    c = get_contract(db, contract_id)
    data = await file.read()
    if len(data) > s.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"File exceeds {s.max_upload_mb} MB")
    filename = Path(file.filename or "document").name
    try:
        ex = extract(filename, data)
    except UnsupportedFile as e:
        raise HTTPException(400, str(e))
    except Exception as e:  # noqa: BLE001 - corrupted file
        raise HTTPException(400, f"Could not read the file: {e}")

    folder = Path(s.upload_dir) / "contracts" / str(c.id)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{uuid.uuid4().hex}{Path(filename).suffix.lower()}"
    path.write_bytes(data)

    doc = ContractDocument(
        contract_id=c.id, filename=filename, kind=kind, label=label or None, language=language,
        mime_type=file.content_type, size_bytes=len(data), storage_path=str(path),
        extracted_text=ex.text, char_count=len(ex.text), page_count=ex.page_count,
        needs_native_pdf=ex.needs_native_pdf, uploaded_by=user.id,
    )
    db.add(doc)
    db.flush()
    audit.log(db, user, "document_uploaded", "contract", c.id, {"document_id": doc.id, "filename": filename}, request)
    return doc


@router.get("/{contract_id}/documents/{doc_id}", response_model=ContractDocumentText)
def get_document(contract_id: int, doc_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    d = db.get(ContractDocument, doc_id)
    if d is None or d.contract_id != contract_id:
        raise HTTPException(404, "Document not found")
    return d


@router.get("/{contract_id}/documents/{doc_id}/download")
def download_document(contract_id: int, doc_id: int, request: Request, db: Session = Depends(get_db),
                      user: User = Depends(get_current_user)):
    d = db.get(ContractDocument, doc_id)
    if d is None or d.contract_id != contract_id or not Path(d.storage_path).exists():
        raise HTTPException(404, "Document not found")
    audit.log(db, user, "document_downloaded", "contract", contract_id, {"document_id": d.id}, request)
    return FileResponse(d.storage_path, filename=d.filename, media_type=d.mime_type or "application/octet-stream")


@router.delete("/{contract_id}/documents/{doc_id}")
def delete_document(contract_id: int, doc_id: int, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require(CAN_EDIT))):
    d = db.get(ContractDocument, doc_id)
    if d is None or d.contract_id != contract_id:
        raise HTTPException(404, "Document not found")
    path = d.storage_path
    db.delete(d)
    audit.log(db, user, "document_deleted", "contract", contract_id, {"document_id": doc_id, "filename": d.filename},
              request)
    Path(path).unlink(missing_ok=True)
    return {"ok": True}

