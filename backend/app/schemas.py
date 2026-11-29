from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Role = Literal["admin", "approver", "lawyer", "viewer"]
Party = Literal[
    "customer", "general_contractor", "contractor", "subcontractor",
    "service_provider", "supplier", "buyer", "designer",
]
Lang = Literal["ru", "en", "uz"]
KBCategory = Literal["policy", "templates", "clauses", "precedents", "glossary"]
KBStatus = Literal["approved", "draft", "obsolete"]
DocKind = Literal["main", "appendix", "version", "correspondence", "other"]
ContractStatus = Literal["draft", "under_review", "reviewed", "approved", "rejected", "signed", "archived"]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- auth / users
class LoginIn(BaseModel):
    email: str
    password: str


class UserOut(ORM):
    id: int
    email: str
    full_name: str
    role: str
    is_active: bool
    created_at: datetime


class TokenOut(BaseModel):
    access_token: str
    user: UserOut


class UserCreate(BaseModel):
    email: str
    full_name: str
    password: str = Field(min_length=8)
    role: Role = "lawyer"


class UserUpdate(BaseModel):
    full_name: str | None = None
    role: Role | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8)


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8)


# --- contracts
class ContractIn(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    contract_type: str | None = None
    counterparty: str | None = None
    represented_party: Party | None = None
    language: Lang | None = None
    contract_value: str | None = None
    currency: str | None = None
    status: ContractStatus = "draft"
    notes: str | None = None


class ContractDocumentOut(ORM):
    id: int
    contract_id: int
    filename: str
    kind: str
    label: str | None
    language: str | None
    mime_type: str | None
    size_bytes: int
    char_count: int
    page_count: int | None
    needs_native_pdf: bool
    created_at: datetime


class ContractDocumentText(ContractDocumentOut):
    extracted_text: str


class ReviewSummary(ORM):
    id: int
    contract_id: int
    represented_party: str
    output_language: str
    status: str
    approval_status: str
    overall_risk: str | None
    final_recommendation: str | None
    error: str | None
    created_at: datetime
    completed_at: datetime | None


class ContractOut(ORM):
    id: int
    title: str
    contract_type: str | None
    counterparty: str | None
    represented_party: str | None
    language: str | None
    contract_value: str | None
    currency: str | None
    status: str
    notes: str | None
    created_at: datetime
    updated_at: datetime


class ContractListItem(ContractOut):
    document_count: int = 0
    latest_risk: str | None = None
    latest_recommendation: str | None = None


class ContractDetail(ContractOut):
    documents: list[ContractDocumentOut]
    reviews: list[ReviewSummary]


# --- reviews
class ReviewCreate(BaseModel):
    represented_party: Party
    output_language: Lang = "ru"
    document_ids: list[int] | None = None
    instructions: str | None = None


class ReviewOut(ReviewSummary):
    instructions: str | None
    document_ids: list[int] | None
    approval_comment: str | None
    approved_by: int | None
    approved_at: datetime | None
    result: dict | None
    model: str | None
    input_tokens: int | None
    output_tokens: int | None


class ReviewDecision(BaseModel):
    decision: Literal["approved", "rejected"]
    comment: str | None = None


# --- knowledge base
class KnowledgeIn(BaseModel):
    category: KBCategory
    title: str = Field(min_length=1)
    version: str = "1.0"
    status: KBStatus = "draft"
    effective_date: date | None = None
    content: str = ""
    notes: str | None = None


class KnowledgeOut(ORM):
    id: int
    category: str
    title: str
    version: str
    status: str
    effective_date: date | None
    source_filename: str | None
    notes: str | None
    created_at: datetime
    updated_at: datetime
    char_count: int = 0


class KnowledgeFull(KnowledgeOut):
    content: str


# --- chat
class ConversationIn(BaseModel):
    title: str | None = None
    contract_id: int | None = None
    represented_party: Party | None = None
    output_language: Lang = "ru"


class ConversationUpdate(BaseModel):
    title: str | None = None
    represented_party: Party | None = None
    output_language: Lang | None = None


class ConversationOut(ORM):
    id: int
    title: str
    contract_id: int | None
    represented_party: str | None
    output_language: str
    created_at: datetime
    updated_at: datetime


class MessageOut(ORM):
    id: int
    role: str
    command: str | None
    content: str
    document_ids: list[int] | None
    represented_party: str | None
    output_language: str | None
    web_research: bool
    sources: list[dict] | None
    model: str | None
    input_tokens: int | None
    output_tokens: int | None
    created_at: datetime


class ConversationDetail(ConversationOut):
    messages: list[MessageOut]


class ChatIn(BaseModel):
    content: str = ""
    command: str | None = None
    document_ids: list[int] = []
    web_research: bool = False


class AuditOut(ORM):
    id: int
    user_id: int | None
    user_email: str | None = None
    action: str
    entity_type: str | None
    entity_id: int | None
    details: dict | None
    ip_address: str | None
    created_at: datetime
