from datetime import date

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..db import get_db
from ..extraction import UnsupportedFile, extract
from ..models import KnowledgeDocument, User
from ..prompts import KB_CATEGORIES, build_knowledge_base
from ..schemas import KBCategory, KBStatus, KnowledgeFull, KnowledgeIn, KnowledgeOut
from ..security import CAN_APPROVE, CAN_EDIT, get_current_user, require

router = APIRouter(prefix="/api/knowledge", tags=["knowledge"])


def _out(d: KnowledgeDocument) -> KnowledgeOut:
    o = KnowledgeOut.model_validate(d)
    o.char_count = len(d.content or "")
    return o


def _check_status_permission(user: User, status: str, previous: str | None = None) -> None:
    if (status == "approved" or previous == "approved") and user.role not in CAN_APPROVE:
        raise HTTPException(403, "Only an approver or admin can approve or change approved documents")


@router.get("", response_model=list[KnowledgeOut])
def list_kb(category: str | None = None, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    stmt = select(KnowledgeDocument)
    if category:
        stmt = stmt.where(KnowledgeDocument.category == category)
    return [_out(d) for d in db.scalars(stmt.order_by(KnowledgeDocument.category, KnowledgeDocument.id)).all()]


@router.get("/stats")
def kb_stats(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    docs = db.scalars(select(KnowledgeDocument)).all()
    per_cat = {
        k: {
            "label": v,
            "approved": sum(1 for d in docs if d.category == k and d.status == "approved"),
            "draft": sum(1 for d in docs if d.category == k and d.status == "draft"),
            "obsolete": sum(1 for d in docs if d.category == k and d.status == "obsolete"),
        }
        for k, v in KB_CATEGORIES.items()
    }
    return {"categories": per_cat, "context_chars": len(build_knowledge_base(db))}


@router.get("/{doc_id}", response_model=KnowledgeFull)
def get_kb(doc_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    d = db.get(KnowledgeDocument, doc_id)
    if d is None:
        raise HTTPException(404, "Document not found")
    o = KnowledgeFull.model_validate(d)
    o.char_count = len(d.content or "")
    return o


@router.post("", response_model=KnowledgeOut)
def create_kb(body: KnowledgeIn, request: Request, db: Session = Depends(get_db),
              user: User = Depends(require(CAN_EDIT))):
    _check_status_permission(user, body.status)
    d = KnowledgeDocument(**body.model_dump(), updated_by=user.id)
    db.add(d)
    db.flush()
    audit.log(db, user, "kb_created", "knowledge", d.id, {"title": d.title, "status": d.status}, request)
    return _out(d)


@router.post("/upload", response_model=KnowledgeOut)
async def upload_kb(
    request: Request,
    file: UploadFile = File(...),
    category: KBCategory = Form(...),
    title: str | None = Form(None),
    version: str = Form("1.0"),
    status: KBStatus = Form("draft"),
    effective_date: date | None = Form(None),
    notes: str | None = Form(None),
    db: Session = Depends(get_db),
    user: User = Depends(require(CAN_EDIT)),
):
    _check_status_permission(user, status)
    data = await file.read()
    try:
        ex = extract(file.filename or "document", data)
    except UnsupportedFile as e:
        raise HTTPException(400, str(e))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"Could not read the file: {e}")
    d = KnowledgeDocument(
        category=category, title=title or file.filename or "Untitled", version=version, status=status,
        effective_date=effective_date, content=ex.text, source_filename=file.filename, notes=notes,
        updated_by=user.id,
    )
    db.add(d)
    db.flush()
    audit.log(db, user, "kb_uploaded", "knowledge", d.id, {"title": d.title, "status": d.status}, request)
    return _out(d)


@router.put("/{doc_id}", response_model=KnowledgeOut)
def update_kb(doc_id: int, body: KnowledgeIn, request: Request, db: Session = Depends(get_db),
              user: User = Depends(require(CAN_EDIT))):
    d = db.get(KnowledgeDocument, doc_id)
    if d is None:
        raise HTTPException(404, "Document not found")
    _check_status_permission(user, body.status, d.status)
    for k, v in body.model_dump().items():
        setattr(d, k, v)
    d.updated_by = user.id
    audit.log(db, user, "kb_updated", "knowledge", d.id, {"title": d.title, "status": d.status,
                                                          "version": d.version}, request)
    return _out(d)


@router.delete("/{doc_id}")
def delete_kb(doc_id: int, request: Request, db: Session = Depends(get_db),
              user: User = Depends(require(CAN_APPROVE))):
    d = db.get(KnowledgeDocument, doc_id)
    if d is None:
        raise HTTPException(404, "Document not found")
    title = d.title
    db.delete(d)
    audit.log(db, user, "kb_deleted", "knowledge", doc_id, {"title": title}, request)
    return {"ok": True}
