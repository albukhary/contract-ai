import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit, llm
from ..db import SessionLocal, get_db
from ..models import ContractDocument, Conversation, Message, User
from ..prompts import COMMANDS, request_context, system_blocks
from ..schemas import ChatIn, ConversationDetail, ConversationIn, ConversationOut, ConversationUpdate
from ..security import CAN_EDIT, get_current_user, require

router = APIRouter(prefix="/api", tags=["chat"])
log = logging.getLogger(__name__)


@router.get("/commands")
def list_commands(_: User = Depends(get_current_user)):
    return [{"command": k, "label": v["label"]} for k, v in COMMANDS.items()]


def _get_conv(db: Session, conv_id: int, user: User) -> Conversation:
    c = db.get(Conversation, conv_id)
    if c is None or (c.created_by != user.id and user.role != "admin"):
        raise HTTPException(404, "Conversation not found")
    return c


@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(contract_id: int | None = None, db: Session = Depends(get_db),
                       user: User = Depends(get_current_user)):
    stmt = select(Conversation)
    if user.role != "admin":
        stmt = stmt.where(Conversation.created_by == user.id)
    if contract_id:
        stmt = stmt.where(Conversation.contract_id == contract_id)
    return db.scalars(stmt.order_by(Conversation.updated_at.desc())).all()


@router.post("/conversations", response_model=ConversationOut)
def create_conversation(body: ConversationIn, db: Session = Depends(get_db),
                        user: User = Depends(require(CAN_EDIT))):
    c = Conversation(
        title=body.title or "New conversation", contract_id=body.contract_id,
        represented_party=body.represented_party, output_language=body.output_language, created_by=user.id,
    )
    db.add(c)
    db.commit()
    return c


@router.get("/conversations/{conv_id}", response_model=ConversationDetail)
def get_conversation(conv_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return _get_conv(db, conv_id, user)


@router.patch("/conversations/{conv_id}", response_model=ConversationOut)
def update_conversation(conv_id: int, body: ConversationUpdate, db: Session = Depends(get_db),
                        user: User = Depends(require(CAN_EDIT))):
    c = _get_conv(db, conv_id, user)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(c, k, v)
    db.commit()
    return c


@router.delete("/conversations/{conv_id}")
def delete_conversation(conv_id: int, request: Request, db: Session = Depends(get_db),
                        user: User = Depends(require(CAN_EDIT))):
    c = _get_conv(db, conv_id, user)
    db.delete(c)
    audit.log(db, user, "conversation_deleted", "conversation", conv_id, None, request)
    return {"ok": True}


def _user_turn(db: Session, m: Message) -> list[dict]:
    """Rebuild the API content of a stored user message (deterministic for prompt caching)."""
    blocks: list[dict] = []
    if m.document_ids:
        docs = db.scalars(
            select(ContractDocument).where(ContractDocument.id.in_(m.document_ids)).order_by(ContractDocument.id)
        ).all()
        blocks.extend(llm.document_blocks(list(docs)))
    blocks.append({"type": "text", "text": request_context(m.represented_party, m.output_language)})
    text = m.content.strip()
    if m.command and m.command in COMMANDS:
        text = f"/{m.command} — {COMMANDS[m.command]['prompt']}\n\n{text}".strip()
    blocks.append({"type": "text", "text": text or "(no additional text)"})
    return blocks


def _api_messages(db: Session, conv: Conversation) -> list[dict]:
    out: list[dict] = []
    for m in conv.messages:
        if m.role == "user":
            out.append({"role": "user", "content": _user_turn(db, m)})
        elif m.content.strip() and m.stop_reason != "error":
            out.append({"role": "assistant", "content": [{"type": "text", "text": m.content}]})
    return out


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"


@router.post("/conversations/{conv_id}/messages")
async def send_message(conv_id: int, body: ChatIn, request: Request, db: Session = Depends(get_db),
                       user: User = Depends(require(CAN_EDIT))):
    conv = _get_conv(db, conv_id, user)
    command = (body.command or "").upper().lstrip("/") or None
    if command and command not in COMMANDS:
        raise HTTPException(400, f"Unknown command /{command}")
    if not body.content.strip() and not command:
        raise HTTPException(400, "Message is empty")
    if body.document_ids:
        found = db.scalars(select(ContractDocument.id).where(ContractDocument.id.in_(body.document_ids))).all()
        if len(found) != len(set(body.document_ids)):
            raise HTTPException(400, "One or more documents were not found")

    user_msg = Message(
        conversation_id=conv.id, role="user", command=command, content=body.content,
        document_ids=sorted(set(body.document_ids)) or None, represented_party=conv.represented_party,
        output_language=conv.output_language, web_research=body.web_research,
    )
    db.add(user_msg)
    if conv.title == "New conversation":
        conv.title = ((f"/{command} " if command else "") + body.content.strip())[:80] or f"/{command}"
    db.commit()
    audit.log(db, user, "ai_chat_request", "conversation", conv.id,
              {"command": command, "documents": user_msg.document_ids, "web_research": body.web_research}, request)

    conv_id_ = conv.id

    async def event_stream():
        s = SessionLocal()
        result = llm.ChatResult()
        error: str | None = None
        try:
            c = s.get(Conversation, conv_id_)
            system = system_blocks(s)
            messages = _api_messages(s, c)
            yield _sse({"type": "start", "user_message_id": user_msg.id})
            async for ev in llm.stream_chat(system, messages, body.web_research, result):
                yield _sse(ev)
        except Exception as e:  # noqa: BLE001 - report to the client, persist what we have
            log.exception("Chat failed")
            error = llm.friendly_error(e)
            yield _sse({"type": "error", "message": error})
        finally:
            text = result.text
            if error and not text:
                text = f"⚠️ {error}"
            msg = Message(
                conversation_id=conv_id_, role="assistant", content=text, sources=result.sources or None,
                model=result.model, input_tokens=result.input_tokens or None,
                output_tokens=result.output_tokens or None,
                stop_reason="error" if error else result.stop_reason,
            )
            s.add(msg)
            s.commit()
            s.close()
        yield _sse({"type": "done", "message_id": msg.id, "sources": result.sources,
                    "input_tokens": result.input_tokens, "output_tokens": result.output_tokens})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
