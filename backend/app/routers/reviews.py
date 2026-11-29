import asyncio
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit, llm
from ..db import SessionLocal, get_db
from ..export import review_to_docx
from ..models import Review, User
from ..prompts import request_context, system_blocks
from ..review_schema import REVIEW_TASK
from ..schemas import ReviewCreate, ReviewDecision, ReviewOut
from ..security import CAN_APPROVE, CAN_EDIT, get_current_user, require
from .contracts import get_contract

router = APIRouter(prefix="/api", tags=["reviews"])
log = logging.getLogger(__name__)

# keep references so background tasks are not garbage-collected
_tasks: set[asyncio.Task] = set()


async def _generate(review_id: int) -> None:
    db = SessionLocal()
    try:
        review = db.get(Review, review_id)
        contract = review.contract
        docs = [d for d in contract.documents if not review.document_ids or d.id in review.document_ids]
        review.status = "generating"
        db.commit()

        content = [
            {"type": "text", "text": f"Contract record: {contract.title}"
                                     f"\nType (as registered): {contract.contract_type or 'not specified'}"
                                     f"\nCounterparty: {contract.counterparty or 'not specified'}"
                                     f"\nRegistered value: {contract.contract_value or ''} {contract.currency or ''}"},
            *llm.document_blocks(docs),
            {"type": "text", "text": request_context(review.represented_party, review.output_language)},
            {"type": "text", "text": REVIEW_TASK + (
                f"\nAdditional instructions from the reviewer:\n{review.instructions}" if review.instructions else "")},
        ]
        result = await llm.run_review(system_blocks(db), content)

        review.result = result.data
        review.overall_risk = result.data.get("executive_summary", {}).get("overall_risk")
        review.final_recommendation = result.data.get("final_recommendation")
        review.model = result.model
        review.input_tokens = result.input_tokens
        review.output_tokens = result.output_tokens
        review.status = "completed"
        review.completed_at = datetime.now(timezone.utc)
        if contract.status in ("draft", "under_review"):
            contract.status = "reviewed"
        audit.log(db, None, "review_completed", "review", review.id,
                  {"contract_id": contract.id, "overall_risk": review.overall_risk,
                   "recommendation": review.final_recommendation}, commit=False)
        db.commit()
    except Exception as e:  # noqa: BLE001 - record any failure on the review
        log.exception("Review %s failed", review_id)
        db.rollback()
        review = db.get(Review, review_id)
        if review:
            review.status = "failed"
            review.error = llm.friendly_error(e)
            db.commit()
    finally:
        db.close()


def _fail_stuck_reviews() -> None:
    """Reviews interrupted by a restart can never finish; mark them failed at startup."""
    db = SessionLocal()
    try:
        for r in db.scalars(select(Review).where(Review.status.in_(["queued", "generating"]))).all():
            r.status = "failed"
            r.error = "Interrupted by a server restart. Please run the review again."
        db.commit()
    finally:
        db.close()


@router.post("/contracts/{contract_id}/reviews", response_model=ReviewOut)
async def create_review(contract_id: int, body: ReviewCreate, request: Request, db: Session = Depends(get_db),
                        user: User = Depends(require(CAN_EDIT))):
    contract = get_contract(db, contract_id)
    docs = contract.documents
    if body.document_ids:
        docs = [d for d in docs if d.id in body.document_ids]
    if not docs:
        raise HTTPException(400, "Upload at least one document before running a review")
    review = Review(contract_id=contract.id, represented_party=body.represented_party,
                    output_language=body.output_language, instructions=body.instructions,
                    document_ids=body.document_ids or None, created_by=user.id)
    db.add(review)
    if contract.status == "draft":
        contract.status = "under_review"
    db.flush()
    audit.log(db, user, "review_requested", "review", review.id,
              {"contract_id": contract.id, "represented_party": body.represented_party}, request)
    task = asyncio.create_task(_generate(review.id))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return review


@router.get("/reviews/{review_id}", response_model=ReviewOut)
def get_review(review_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    r = db.get(Review, review_id)
    if r is None:
        raise HTTPException(404, "Review not found")
    return r


@router.post("/reviews/{review_id}/decision", response_model=ReviewOut)
def decide_review(review_id: int, body: ReviewDecision, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require(CAN_APPROVE))):
    r = db.get(Review, review_id)
    if r is None:
        raise HTTPException(404, "Review not found")
    if r.status != "completed":
        raise HTTPException(400, "Only completed reviews can be approved or rejected")
    r.approval_status = body.decision
    r.approval_comment = body.comment
    r.approved_by = user.id
    r.approved_at = datetime.now(timezone.utc)
    audit.log(db, user, f"review_{body.decision}", "review", r.id, {"comment": body.comment}, request)
    return r


@router.delete("/reviews/{review_id}")
def delete_review(review_id: int, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require({"admin"}))):
    r = db.get(Review, review_id)
    if r is None:
        raise HTTPException(404, "Review not found")
    db.delete(r)
    audit.log(db, user, "review_deleted", "review", review_id, None, request)
    return {"ok": True}


@router.get("/reviews/{review_id}/export")
def export_review(review_id: int, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(get_current_user)):
    r = db.get(Review, review_id)
    if r is None or r.status != "completed":
        raise HTTPException(404, "Completed review not found")
    data = review_to_docx(r.contract, r)
    audit.log(db, user, "review_exported", "review", r.id, None, request)
    return Response(
        data,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f'attachment; filename="review-{r.id}.docx"'},
    )

