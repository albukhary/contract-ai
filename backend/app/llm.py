"""Claude API integration: streaming chat and structured contract reviews."""

import base64
import json
import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path

import anthropic

from .config import get_settings
from .models import ContractDocument
from .review_schema import REVIEW_SCHEMA

log = logging.getLogger(__name__)

FALLBACK_BETA = "server-side-fallback-2026-07-01"

_client: anthropic.AsyncAnthropic | None = None


class LLMError(RuntimeError):
    pass


def client() -> anthropic.AsyncAnthropic:
    global _client
    if _client is None:
        key = get_settings().anthropic_api_key
        _client = anthropic.AsyncAnthropic(api_key=key) if key else anthropic.AsyncAnthropic()
    return _client


def _base_kwargs(extra_output_config: dict | None = None) -> dict:
    s = get_settings()
    output_config = {"effort": s.claude_effort, **(extra_output_config or {})}
    kwargs: dict = {
        "model": s.claude_model,
        "max_tokens": s.claude_max_tokens,
        "thinking": {"type": "adaptive"},
        "output_config": output_config,
    }
    if s.enable_refusal_fallback:
        # On a safety decline, the API re-runs the request on Anthropic's recommended model.
        kwargs["betas"] = [FALLBACK_BETA]
        kwargs["extra_body"] = {"fallbacks": "default"}
    return kwargs


def friendly_error(e: Exception) -> str:
    if isinstance(e, anthropic.AuthenticationError):
        return "Claude API authentication failed. Check ANTHROPIC_API_KEY in your .env file."
    if isinstance(e, anthropic.PermissionDeniedError):
        return "The Claude API key does not have permission for this model or feature."
    if isinstance(e, anthropic.RateLimitError):
        return "Claude API rate limit reached. Please wait a minute and try again."
    if isinstance(e, anthropic.BadRequestError):
        return f"Claude API rejected the request: {e.message}"
    if isinstance(e, anthropic.APIStatusError):
        return f"Claude API error ({e.status_code}). Please try again later."
    if isinstance(e, anthropic.APIConnectionError):
        return "Could not reach the Claude API. Check the server's internet connection."
    if isinstance(e, LLMError):
        return str(e)
    if "api_key" in str(e).lower() or "authentication" in str(e).lower():
        return "Claude API key is not configured. Set ANTHROPIC_API_KEY in your .env file."
    return f"Unexpected error: {e}"


# ---------------------------------------------------------------- documents


def document_blocks(docs: list[ContractDocument]) -> list[dict]:
    """Render contract documents as content blocks. Deterministic, so replayed turns stay cache-friendly."""
    blocks: list[dict] = []
    for d in docs:
        title = f"{d.filename} [{d.kind}{' – ' + d.label if d.label else ''}]"
        if d.needs_native_pdf and Path(d.storage_path).exists():
            data = base64.standard_b64encode(Path(d.storage_path).read_bytes()).decode()
            blocks.append(
                {
                    "type": "document",
                    "source": {"type": "base64", "media_type": "application/pdf", "data": data},
                    "title": title,
                }
            )
        else:
            blocks.append(
                {
                    "type": "text",
                    "text": f'<document id="{d.id}" filename="{d.filename}" kind="{d.kind}" '
                    f'label="{d.label or ""}" language="{d.language or ""}">\n{d.extracted_text}\n</document>',
                }
            )
    return blocks


# ---------------------------------------------------------------- chat


@dataclass
class ChatResult:
    text: str = ""
    sources: list[dict] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    stop_reason: str | None = None
    model: str | None = None


def _collect_sources(message, seen: set[str], out: list[dict]) -> None:
    for block in message.content:
        btype = getattr(block, "type", None)
        if btype == "text":
            for c in getattr(block, "citations", None) or []:
                url = getattr(c, "url", None)
                if url and url not in seen:
                    seen.add(url)
                    out.append({"url": url, "title": getattr(c, "title", None) or url,
                                "cited_text": getattr(c, "cited_text", None)})
        elif btype == "web_search_tool_result":
            content = getattr(block, "content", None)
            if isinstance(content, list):
                for r in content:
                    url = getattr(r, "url", None)
                    if url and url not in seen:
                        seen.add(url)
                        out.append({"url": url, "title": getattr(r, "title", None) or url, "cited_text": None})


async def stream_chat(
    system: list[dict], messages: list[dict], web_research: bool, result: ChatResult
) -> AsyncIterator[dict]:
    """Stream a chat turn. Yields UI events; fills `result` as it goes."""
    s = get_settings()
    kwargs = _base_kwargs()
    if web_research:
        kwargs["tools"] = [
            {
                "type": "web_search_20260209",
                "name": "web_search",
                "max_uses": 8,
                "allowed_domains": s.legal_domains,
            }
        ]
    # Automatic prompt caching of the conversation prefix (documents are re-sent every turn)
    kwargs["extra_body"] = {**kwargs.get("extra_body", {}), "cache_control": {"type": "ephemeral"}}
    convo = list(messages)
    seen: set[str] = set()

    for _ in range(5):  # resume up to 5 times on pause_turn (long server-tool runs)
        async with client().beta.messages.stream(system=system, messages=convo, **kwargs) as stream:
            async for event in stream:
                if event.type == "text":
                    result.text += event.text
                    yield {"type": "text", "text": event.text}
                elif event.type == "content_block_start":
                    cb = event.content_block
                    if cb.type == "server_tool_use":
                        yield {"type": "status", "message": "Searching official legal sources…"}
                    elif cb.type == "web_search_tool_result":
                        yield {"type": "status", "message": "Reading search results…"}
            final = await stream.get_final_message()

        result.input_tokens += (final.usage.input_tokens or 0) + (final.usage.cache_read_input_tokens or 0) + (
            final.usage.cache_creation_input_tokens or 0
        )
        result.output_tokens += final.usage.output_tokens or 0
        result.stop_reason = final.stop_reason
        result.model = final.model
        _collect_sources(final, seen, result.sources)

        if final.stop_reason == "pause_turn":
            convo.append({"role": "assistant", "content": [b.to_dict() for b in final.content]})
            continue
        break

    if result.stop_reason == "refusal":
        note = "\n\n_The model declined to complete this request. Please rephrase it or contact the administrator._"
        result.text += note
        yield {"type": "text", "text": note}
    elif result.stop_reason == "max_tokens":
        note = "\n\n_The response reached the maximum length and was cut off. Ask to continue._"
        result.text += note
        yield {"type": "text", "text": note}


# ---------------------------------------------------------------- structured review


@dataclass
class ReviewResult:
    data: dict
    input_tokens: int
    output_tokens: int
    model: str


async def run_review(system: list[dict], content: list[dict]) -> ReviewResult:
    kwargs = _base_kwargs({"format": {"type": "json_schema", "schema": REVIEW_SCHEMA}})
    async with client().beta.messages.stream(
        system=system, messages=[{"role": "user", "content": content}], **kwargs
    ) as stream:
        final = await stream.get_final_message()

    if final.stop_reason == "refusal":
        raise LLMError("The model declined to review this document.")
    if final.stop_reason == "max_tokens":
        raise LLMError("The review exceeded the maximum output length. Try reviewing fewer documents at once.")
    text = next((b.text for b in final.content if b.type == "text"), "")
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        raise LLMError(f"Could not parse the structured review: {e}") from e
    u = final.usage
    return ReviewResult(
        data=data,
        input_tokens=(u.input_tokens or 0) + (u.cache_read_input_tokens or 0) + (u.cache_creation_input_tokens or 0),
        output_tokens=u.output_tokens or 0,
        model=final.model,
    )
