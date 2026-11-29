from collections import Counter

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import AuditLog, Contract, KnowledgeDocument, Review, User
from ..schemas import AuditOut
from ..security import CAN_ADMIN, get_current_user, require

router = APIRouter(prefix="/api", tags=["analytics"])

RISK_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW"]


@router.get("/analytics")
def analytics(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    contracts = db.scalars(select(Contract)).all()
    reviews = db.scalars(select(Review).where(Review.status == "completed").order_by(Review.id.desc())).all()

    risk_levels: Counter = Counter()
    areas: Counter = Counter()
    area_high: Counter = Counter()
    decisions: Counter = Counter()
    issue_types: Counter = Counter()
    missing: Counter = Counter()
    for r in reviews:
        data = r.result or {}
        for row in data.get("risk_matrix", []):
            lvl = row.get("risk_level")
            risk_levels[lvl] += 1
            areas[row.get("checklist_area", "Other")] += 1
            if lvl in ("CRITICAL", "HIGH"):
                area_high[row.get("checklist_area", "Other")] += 1
            decisions[row.get("decision")] += 1
            issue_types[row.get("issue_type")] += 1
        for row in data.get("missing_provisions", []):
            missing[row.get("checklist_area", "Other")] += 1

    return {
        "totals": {
            "contracts": len(contracts),
            "reviews_completed": len(reviews),
            "reviews_pending_approval": sum(1 for r in reviews if r.approval_status == "pending"),
            "kb_approved": len(db.scalars(select(KnowledgeDocument.id).where(KnowledgeDocument.status == "approved")).all()),
        },
        "contracts_by_status": dict(Counter(c.status for c in contracts)),
        "reviews_by_overall_risk": {k: sum(1 for r in reviews if r.overall_risk == k) for k in RISK_ORDER},
        "reviews_by_recommendation": dict(Counter(r.final_recommendation for r in reviews if r.final_recommendation)),
        "findings_by_risk": {k: risk_levels.get(k, 0) for k in RISK_ORDER},
        "findings_by_decision": dict(decisions),
        "findings_by_issue_type": dict(issue_types),
        "top_risk_areas": [{"area": a, "count": n, "high_or_critical": area_high.get(a, 0)}
                           for a, n in areas.most_common(12)],
        "top_missing_areas": [{"area": a, "count": n} for a, n in missing.most_common(8)],
        "recent_reviews": [
            {"id": r.id, "contract_id": r.contract_id, "contract_title": r.contract.title,
             "overall_risk": r.overall_risk, "final_recommendation": r.final_recommendation,
             "approval_status": r.approval_status, "completed_at": r.completed_at}
            for r in reviews[:8]
        ],
    }


@router.get("/audit", response_model=list[AuditOut])
def audit_log(limit: int = 200, action: str | None = None, db: Session = Depends(get_db),
              _: User = Depends(require(CAN_ADMIN))):
    stmt = select(AuditLog, User.email).outerjoin(User, AuditLog.user_id == User.id)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    rows = db.execute(stmt.order_by(AuditLog.id.desc()).limit(min(limit, 1000))).all()
    out = []
    for entry, email in rows:
        o = AuditOut.model_validate(entry)
        o.user_email = email
        out.append(o)
    return out
