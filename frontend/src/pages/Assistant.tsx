import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, stream, type Contract, type ContractDetail, type Conversation, type Message, type Source } from "../api";
import { useAuth } from "../auth";
import { Empty, ErrorBox, Markdown, Modal } from "../components/ui";
import { DOC_KINDS, LANGUAGES, PARTIES, fmtDate } from "../constants";

interface Command {
  command: string;
  label: string;
}

export default function Assistant() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [conv, setConv] = useState<Conversation | null>(null);
  const [contract, setContract] = useState<ContractDetail | null>(null);
  const [commands, setCommands] = useState<Command[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // composer
  const [text, setText] = useState("");
  const [command, setCommand] = useState<string | null>(null);
  const [docIds, setDocIds] = useState<number[]>([]);
  const [web, setWeb] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [streaming, setStreaming] = useState<{ text: string; sources: Source[] } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadList = useCallback(() => api<Conversation[]>("/conversations").then(setConvs).catch(() => {}), []);
  useEffect(() => {
    loadList();
    api<Command[]>("/commands").then(setCommands).catch(() => {});
  }, [loadList]);

  const loadConv = useCallback(async () => {
    if (!id) {
      setConv(null);
      setContract(null);
      return;
    }
    try {
      const c = await api<Conversation>(`/conversations/${id}`);
      setConv(c);
      if (c.contract_id) {
        const cd = await api<ContractDetail>(`/contracts/${c.contract_id}`);
        setContract(cd);
        setDocIds((prev) => (prev.length ? prev : cd.documents.map((d) => d.id)));
      } else setContract(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    setDocIds([]);
    setError(null);
    loadConv();
  }, [loadConv]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conv?.messages?.length, streaming?.text]);

  useEffect(() => {
    if (command === "LEGAL") setWeb(true);
  }, [command]);

  const updateConv = async (patch: Partial<Conversation>) => {
    if (!conv) return;
    const u = await api<Conversation>(`/conversations/${conv.id}`, { method: "PATCH", body: patch });
    setConv({ ...conv, ...u });
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!conv || busy || (!text.trim() && !command)) return;
    const optimistic: Message = {
      id: -Date.now(),
      role: "user",
      command,
      content: text,
      document_ids: docIds,
      represented_party: conv.represented_party,
      output_language: conv.output_language,
      web_research: web,
      sources: null,
      model: null,
      input_tokens: null,
      output_tokens: null,
      created_at: new Date().toISOString(),
    };
    setConv({ ...conv, messages: [...(conv.messages ?? []), optimistic] });
    setBusy(true);
    setError(null);
    setStreaming({ text: "", sources: [] });
    setStatus("Thinking…");
    const body = { content: text, command, document_ids: docIds, web_research: web };
    setText("");
    setCommand(null);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      await stream(
        `/conversations/${conv.id}/messages`,
        body,
        (ev) => {
          if (ev.type === "text") {
            setStatus(null);
            setStreaming((s) => ({ text: (s?.text ?? "") + ev.text, sources: s?.sources ?? [] }));
          } else if (ev.type === "status") setStatus(ev.message);
          else if (ev.type === "error") setError(ev.message);
        },
        ac.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError((err as Error).message);
    } finally {
      setBusy(false);
      setStatus(null);
      setStreaming(null);
      abortRef.current = null;
      await loadConv();
      loadList();
    }
  };

  const removeConv = async () => {
    if (!conv || !confirm("Delete this conversation?")) return;
    await api(`/conversations/${conv.id}`, { method: "DELETE" });
    loadList();
    nav("/assistant");
  };

  return (
    <div className="assistant">
      <aside className="conv-list">
        {can("edit") && (
          <button className="btn primary block" onClick={() => setCreating(true)}>
            + New conversation
          </button>
        )}
        <div className="conv-items">
          {convs.map((c) => (
            <Link key={c.id} to={`/assistant/${c.id}`} className={`conv-item ${conv?.id === c.id ? "active" : ""}`}>
              <div className="conv-title">{c.title}</div>
              <div className="muted small">{fmtDate(c.updated_at)}</div>
            </Link>
          ))}
          {convs.length === 0 && <p className="muted small">No conversations yet.</p>}
        </div>
      </aside>

      <section className="chat">
        {!conv ? (
          <div className="chat-empty">
            <h2>AI Contract Assistant</h2>
            <p className="muted">
              Draft, review, redraft, negotiate, translate and research Uzbek legislation. Start a conversation — link it to
              a contract to work with its documents.
            </p>
            <div className="command-grid">
              {commands.map((c) => (
                <div key={c.command} className="command-card">
                  <code>/{c.command}</code>
                  <span>{c.label}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            <header className="chat-head">
              <div className="chat-title">
                <b>{conv.title}</b>
                {contract && (
                  <Link to={`/contracts/${contract.id}`} className="small">
                    {" "}
                    · {contract.title}
                  </Link>
                )}
              </div>
              <div className="chat-settings">
                <select
                  value={conv.represented_party ?? ""}
                  onChange={(e) => updateConv({ represented_party: e.target.value || null })}
                  title="Represented party"
                  className={conv.represented_party ? "" : "warn-border"}
                >
                  <option value="">Represented party: not set</option>
                  {Object.entries(PARTIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  value={conv.output_language}
                  onChange={(e) => updateConv({ output_language: e.target.value })}
                  title="Answer language"
                >
                  {Object.entries(LANGUAGES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                {can("edit") && (
                  <button className="btn-link danger small" onClick={removeConv}>
                    Delete
                  </button>
                )}
              </div>
            </header>

            <div className="messages">
              {(conv.messages ?? []).length === 0 && !streaming && (
                <Empty>
                  Choose a command below or just ask a question.
                  {contract ? " The selected contract documents are attached to your message." : ""}
                </Empty>
              )}
              {(conv.messages ?? []).map((m) => (
                <MessageView key={m.id} m={m} contract={contract} />
              ))}
              {streaming && (
                <div className="msg assistant">
                  {status && (
                    <div className="status-line">
                      <span className="spinner" /> {status}
                    </div>
                  )}
                  {streaming.text && <Markdown>{streaming.text}</Markdown>}
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            <ErrorBox error={error} />

            {can("edit") && (
              <form className="composer" onSubmit={send}>
                <div className="command-chips">
                  {commands.map((c) => (
                    <button
                      type="button"
                      key={c.command}
                      title={c.label}
                      className={`cmd ${command === c.command ? "active" : ""}`}
                      onClick={() => setCommand(command === c.command ? null : c.command)}
                    >
                      /{c.command}
                    </button>
                  ))}
                </div>
                {contract && contract.documents.length > 0 && (
                  <div className="doc-picker">
                    <span className="muted small">Attach:</span>
                    {contract.documents.map((d) => (
                      <label key={d.id} className="check small" title={DOC_KINDS[d.kind]}>
                        <input
                          type="checkbox"
                          checked={docIds.includes(d.id)}
                          onChange={(e) =>
                            setDocIds(e.target.checked ? [...docIds, d.id] : docIds.filter((x) => x !== d.id))
                          }
                        />
                        {d.filename}
                      </label>
                    ))}
                  </div>
                )}
                <div className="composer-row">
                  <textarea
                    rows={3}
                    value={text}
                    placeholder={
                      command
                        ? `/${command} — ${commands.find((c) => c.command === command)?.label}. Add details or paste clause text…`
                        : "Ask a question, paste a clause, or choose a command above…  (Ctrl+Enter to send)"
                    }
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
                    }}
                  />
                  <div className="composer-side">
                    <label className="check small" title={`Search official sources only`}>
                      <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} />
                      Web research (lex.uz)
                    </label>
                    {busy ? (
                      <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>
                        Stop
                      </button>
                    ) : (
                      <button className="btn primary" disabled={!text.trim() && !command}>
                        Send
                      </button>
                    )}
                  </div>
                </div>
              </form>
            )}
          </>
        )}
      </section>

      {creating && <NewConversation onClose={() => setCreating(false)} onCreated={(c) => {
        setCreating(false);
        loadList();
        nav(`/assistant/${c.id}`);
      }} />}
    </div>
  );
}

function MessageView({ m, contract }: { m: Message; contract: ContractDetail | null }) {
  const [copied, setCopied] = useState(false);
  if (m.role === "user") {
    const docs = (m.document_ids ?? []).map((id) => contract?.documents.find((d) => d.id === id)?.filename ?? `#${id}`);
    return (
      <div className="msg user">
        {m.command && <span className="cmd active">/{m.command}</span>}
        <div className="pre">{m.content}</div>
        {(docs.length > 0 || m.web_research) && (
          <div className="msg-meta">
            {docs.length > 0 && <>📎 {docs.join(", ")}</>}
            {m.web_research && <> · 🔎 web research</>}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="msg assistant">
      <Markdown>{m.content}</Markdown>
      {m.sources && m.sources.length > 0 && (
        <div className="sources">
          <div className="muted small">Sources</div>
          <ol>
            {m.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noreferrer noopener">
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="msg-meta">
        <button
          className="btn-link small"
          onClick={() => {
            navigator.clipboard.writeText(m.content);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
        {m.output_tokens ? <span> · {m.output_tokens.toLocaleString()} tokens</span> : null}
        <span> · AI recommendation — requires human review</span>
      </div>
    </div>
  );
}

function NewConversation({ onClose, onCreated }: { onClose: () => void; onCreated: (c: Conversation) => void }) {
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [contractId, setContractId] = useState("");
  const [party, setParty] = useState("");
  const [lang, setLang] = useState("ru");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Contract[]>("/contracts").then(setContracts).catch(() => {});
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const c = contracts.find((x) => String(x.id) === contractId);
      onCreated(
        await api<Conversation>("/conversations", {
          body: {
            contract_id: c ? c.id : null,
            represented_party: party || null,
            output_language: lang,
            title: c ? c.title : null,
          },
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Modal title="New conversation" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>
          Link to contract (optional)
          <select
            value={contractId}
            onChange={(e) => {
              setContractId(e.target.value);
              const c = contracts.find((x) => String(x.id) === e.target.value);
              if (c?.represented_party) setParty(c.represented_party);
            }}
          >
            <option value="">— none (general question, drafting, research) —</option>
            {contracts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        <div className="form-row">
          <label>
            We represent
            <select value={party} onChange={(e) => setParty(e.target.value)}>
              <option value="">— not set —</option>
              {Object.entries(PARTIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Answer language
            <select value={lang} onChange={(e) => setLang(e.target.value)}>
              {Object.entries(LANGUAGES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ErrorBox error={error} />
        <div className="form-actions">
          <button className="btn primary">Start</button>
        </div>
      </form>
    </Modal>
  );
}
