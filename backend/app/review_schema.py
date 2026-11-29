"""JSON schema for the structured comprehensive review (sections A–H of the methodology)."""

RISK = {"type": "string", "enum": ["CRITICAL", "HIGH", "MEDIUM", "LOW"]}
DECISION = {
    "type": "string",
    "enum": ["ACCEPT", "ACCEPT WITH MODIFICATIONS", "NEGOTIATE", "REJECT", "CLARIFICATION REQUIRED"],
}
ISSUE_TYPE = {
    "type": "string",
    "enum": ["LEGAL_INVALIDITY", "LEGAL_COMPLIANCE", "COMMERCIAL", "FINANCIAL", "TECHNICAL", "OPERATIONAL", "DRAFTING"],
}
FINAL = {
    "type": "string",
    "enum": [
        "RECOMMENDED FOR APPROVAL",
        "RECOMMENDED AFTER AMENDMENTS",
        "NOT RECOMMENDED FOR APPROVAL",
        "INSUFFICIENT INFORMATION",
    ],
}
CHECKLIST_AREAS = [
    "Parties and authority", "Definitions", "Subject matter", "Scope of works", "Technical specifications",
    "Contract price", "VAT and taxation", "Payment conditions", "Advance payments",
    "Bank guarantees and securities", "Retention", "Commencement and completion", "Schedule and milestones",
    "Extension of time", "Delay penalties", "Quality requirements", "Inspection and testing",
    "Acceptance and handover", "Defects and warranties", "Materials and equipment", "Site access and conditions",
    "Permits and approvals", "HSE", "Insurance", "Subcontracting", "Confidentiality", "Intellectual property",
    "Variations and additional works", "Suspension", "Force majeure", "Liability and indemnification",
    "Limitation of liability", "Termination", "Dispute resolution", "Governing law",
    "Language and order of precedence", "Notices", "Final provisions", "Other",
]
AREA = {"type": "string", "enum": CHECKLIST_AREAS}


def _obj(props: dict, ) -> dict:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def _arr(item: dict) -> dict:
    return {"type": "array", "items": item}


S = {"type": "string"}

LEGAL_BASIS = _obj(
    {
        "legal_act": S,
        "provision": S,  # article / part / paragraph, or "requires verification"
        "norm_type": {"type": "string", "enum": ["MANDATORY", "DEFAULT", "NOT_APPLICABLE"]},
        "verification": {
            "type": "string",
            "enum": ["FROM_KNOWLEDGE_BASE", "FROM_PROVIDED_DOCUMENTS", "REQUIRES_VERIFICATION"],
        },
        "source_url": S,
    }
)

REVIEW_SCHEMA = _obj(
    {
        "executive_summary": _obj(
            {
                "agreement_identification": S,
                "contract_classification": S,
                "parties": _arr(_obj({"name": S, "role": S})),
                "represented_party": S,
                "contract_value": S,
                "subject_matter": S,
                "governing_law": S,
                "overall_risk": RISK,
                "signing_recommendation": S,
            }
        ),
        "critical_findings": _arr(
            _obj({"title": S, "clause_ref": S, "risk_level": RISK, "description": S})
        ),
        "risk_matrix": _arr(
            _obj(
                {
                    "clause_ref": S,
                    "checklist_area": AREA,
                    "original_wording": S,
                    "risk_level": RISK,
                    "issue_type": ISSUE_TYPE,
                    "decision": DECISION,
                    "finding": S,
                    "recommendation": S,
                }
            )
        ),
        "detailed_analysis": _arr(
            _obj(
                {
                    "clause_ref": S,
                    "original_wording": S,
                    "legal_assessment": S,
                    "commercial_implications": S,
                    "justification": S,
                    "alternative_wording": S,
                    "legal_basis": _arr(LEGAL_BASIS),
                }
            )
        ),
        "missing_provisions": _arr(
            _obj({"provision": S, "checklist_area": AREA, "risk_level": RISK, "recommendation": S})
        ),
        "document_consistency": _arr(
            _obj({"issue": S, "documents_involved": S, "risk_level": RISK, "recommendation": S})
        ),
        "negotiation_position": _obj(
            {
                "non_negotiable": _arr(S),
                "negotiable": _arr(S),
                "fallback_positions": _arr(_obj({"issue": S, "preferred_position": S, "fallback_position": S})),
            }
        ),
        "assumptions_and_information_gaps": _arr(S),
        "final_recommendation": FINAL,
        "final_recommendation_rationale": S,
    }
)

REVIEW_TASK = """\
Perform a comprehensive contract review of the attached documents and return it in the required JSON \
structure.

Method:
1. Identify the parties and the represented side; identify the applicable law.
2. Classify the agreement by its actual legal and commercial substance.
3. Analyse the subject matter and scope, and examine every attached appendix.
4. Go clause by clause through the mandatory checklist. Put every clause that is not a plain ACCEPT into \
risk_matrix (you may also include important ACCEPT items). Quote the original wording verbatim in its \
original language (shorten long passages with "…").
5. In detailed_analysis, cover every CRITICAL and HIGH item and any item with decision REJECT or NEGOTIATE, \
with ready-to-use alternative wording in the language of the contract.
6. List missing provisions, missing appendices and missing information; list contradictions between the \
agreement and its appendices or between language versions.
7. Prepare the negotiation position and the final recommendation.

Legal basis rules: never invent article numbers. If you are not certain of the exact provision, write \
"requires verification" in `provision` and set verification to REQUIRES_VERIFICATION. Use \
FROM_KNOWLEDGE_BASE only for references that appear in the company knowledge base, and \
FROM_PROVIDED_DOCUMENTS only for references that appear in the attached documents. Use an empty string \
for source_url when you have no official link (the LexUZ home page is https://lex.uz).

Write all narrative fields in the requested output language. Use empty strings or empty arrays where a \
section genuinely has nothing to report.
"""
