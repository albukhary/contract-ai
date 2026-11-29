import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, download, upload, type Contract, type ContractDetail as CD, type ContractDocument, type Conversation } from "../api";
import { useAuth } from "../auth";
import ContractForm from "../components/ContractForm";
import { Empty, ErrorBox, Modal, RiskBadge, Tag } from "../components/ui";
import { CONTRACT_STATUSES, DOC_KINDS, LANGUAGES, PARTIES, fmtDate, fmtSize } from "../constants";

export default function ContractDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [c, setC] = useState<CD | null>(null);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [viewDoc, setViewDoc] = useState<ContractDocument | null>(null);

  const load = useCallback(() => {
    api<CD>(`/contracts/${id}`).then(setC).catch((e) => setError(e.message));
    api<Conversation[]>(`/conversations?contract_id=${id}`).then(setConvs).catch(() => {});
  }, [id]);

  useEffect(load, [load]);

  // Poll while a review is running
  useEffect(() => {
    if (!c?.reviews.some((r) => r.status === "queued" || r.status === "generating")) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [c, load]);

  if (error) return <ErrorBox error={error} />;
  if (!c) return <div className="muted">Loading…</div>;

  const openAssistant = async () => {
    const conv = await api<Conversation>("/conversations", {
      body: { contract_id: c.id, represented_party: c.represented_party, output_language: "ru", title: c.title },
    });
    nav(`/assistant/${conv.id}`);
  };

  const removeDoc = async (d: ContractDocument) => {
    if (!confirm(`Delete ${d.filename}?`)) return;
    await api(`/contracts/${c.id}/documents/${d.id}`, { method: "DELETE" }).catch((e) => setError(e.message));
    load();
  };

  const removeContract = async () => {
    if (!confirm("Delete this contract with all documents and reviews? This cannot be undone.")) return;
    await api(`/contracts/${c.id}`, { method: "DELETE" });
    nav("/contracts");
  };

  return (
    <div>
      <div className="breadcrumbs">
        <Link to="/contracts">Contracts</Link> / {c.title}
      </div>
      <div className="page-head">
        <div>
          <h1>{c.title}</h1>
          <p className="muted">
            {c.contract_type ?? "Type not set"} · {c.counterparty ?? "Counterparty not set"} ·{" "}
            <span className="chip">{CONTRACT_STATUSES[c.status]}</span>
          </p>
        </div>
        <div className="actions">
          {can("edit") && (
            <>
              <button className="btn" onClick={() => setEditing(true)}>
                Edit
              </button>
              <button className="btn" onClick={openAssistant}>
                Ask assistant
              </button>
              <button className="btn primary" onClick={() => setReviewing(true)} disabled={!c.documents.length}>
                Run AI review
              </button>
            </>
          )}
          {can("admin") && (
            <button className="btn danger" onClick={removeContract}>
              Delete
            </button>
          )}
        </div>
      </div>

      <div className="grid-3-1">
        <div>
          <section className="card">
            <div className="card-head">
              <h3>Documents</h3>
              {can("edit") && (
                <button className="btn small" onClick={() => setUploading(true)}>
                  + Upload
                </button>
              )}
            </div>
            {c.documents.length === 0 ? (
              <Empty>Upload the main agreement and all appendices (DOCX, PDF or TXT).</Empty>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Kind</th>
                    <th>Lang</th>
                    <th>Size</th>
                    <th>Extracted</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {c.documents.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <button className="btn-link" onClick={() => api<ContractDocument>(`/contracts/${c.id}/documents/${d.id}`).then(setViewDoc)}>
                          {d.filename}
                        </button>
                        {d.label && <div className="muted small">{d.label}</div>}
                      </td>
                      <td>{DOC_KINDS[d.kind] ?? d.kind}</td>
                      <td>{d.language?.toUpperCase() ?? "—"}</td>
                      <td className="small">{fmtSize(d.size_bytes)}</td>
                      <td className="small">
                        {d.needs_native_pdf ? (
                          <span className="tag tag-info" title="No text layer — Claude will read the PDF pages directly">
                            scanned PDF
                          </span>
                        ) : (
                          `${d.char_count.toLocaleString()} chars`
                        )}
                      </td>
                      <td className="row-actions">
                        <button className="btn-link" onClick={() => download(`/contracts/${c.id}/documents/${d.id}/download`, d.filename)}>
                          Download
                        </button>
                        {can("edit") && (
                          <button className="btn-link danger" onClick={() => removeDoc(d)}>
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="card">
            <h3>AI reviews</h3>
            {c.reviews.length === 0 ? (
              <Empty>No reviews yet.</Empty>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Represented party</th>
                    <th>Status</th>
                    <th>Overall risk</th>
                    <th>Recommendation</th>
                    <th>Human approval</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {c.reviews.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link to={`/reviews/${r.id}`}>#{r.id}</Link>
                      </td>
                      <td className="small">{PARTIES[r.represented_party]}</td>
                      <td>
                        <Tag value={r.status} />
                        {r.status === "generating" && <span className="spinner" />}
                        {r.error && <div className="error-text small">{r.error}</div>}
                      </td>
                      <td>
                        <RiskBadge level={r.overall_risk} />
                      </td>
                      <td>
                        <Tag value={r.final_recommendation} />
                      </td>
                      <td>{r.status === "completed" ? <Tag value={r.approval_status} /> : "—"}</td>
                      <td className="muted small">{fmtDate(r.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>

        <div>
          <section className="card">
            <h3>Details</h3>
            <dl className="dl">
              <dt>We represent</dt>
              <dd>{c.represented_party ? PARTIES[c.represented_party] : <span className="warn-text">Not set</span>}</dd>
              <dt>Contract value</dt>
              <dd>
                {c.contract_value ? `${c.contract_value} ${c.currency ?? ""}` : "—"}
              </dd>
              <dt>Language</dt>
              <dd>{c.language ? LANGUAGES[c.language] : "—"}</dd>
              <dt>Created</dt>
              <dd>{fmtDate(c.created_at)}</dd>
              {c.notes && (
                <>
                  <dt>Notes</dt>
                  <dd className="pre">{c.notes}</dd>
                </>
              )}
            </dl>
          </section>
          <section className="card">
            <h3>Assistant conversations</h3>
            {convs.length === 0 ? (
              <p className="muted small">None yet. Use “Ask assistant” for /CLAUSE, /NEGOTIATE, /CLAIM, /COMPARE and more.</p>
            ) : (
              <ul className="link-list">
                {convs.map((cv) => (
                  <li key={cv.id}>
                    <Link to={`/assistant/${cv.id}`}>{cv.title}</Link>
                    <span className="muted small"> · {fmtDate(cv.updated_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {editing && (
        <Modal title="Edit contract" onClose={() => setEditing(false)}>
          <ContractForm
            initial={c}
            submitLabel="Save"
            onSubmit={async (body) => {
              await api<Contract>(`/contracts/${c.id}`, { method: "PUT", body });
              setEditing(false);
              load();
            }}
          />
        </Modal>
      )}
      {uploading && (
        <UploadModal
          contractId={c.id}
          defaultLang={c.language ?? "ru"}
          hasMain={c.documents.some((d) => d.kind === "main")}
          onClose={() => setUploading(false)}
          onDone={() => {
            setUploading(false);
            load();
          }}
        />
      )}
      {reviewing && (
        <ReviewModal
          contract={c}
          onClose={() => setReviewing(false)}
          onDone={() => {
            setReviewing(false);
            load();
          }}
        />
      )}
      {viewDoc && (
        <Modal title={viewDoc.filename} onClose={() => setViewDoc(null)} wide>
          {viewDoc.needs_native_pdf && (
            <div className="callout">This PDF has no text layer. The AI reads the page images directly.</div>
          )}
          <pre className="doc-text">{viewDoc.extracted_text || "(no text extracted)"}</pre>
        </Modal>
      )}
    </div>
  );
}

function UploadModal({
  contractId,
  defaultLang,
  hasMain,
  onClose,
  onDone,
}: {
  contractId: number;
  defaultLang: string;
  hasMain: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [files, setFiles] = useState<FileList | null>(null);
  const [kind, setKind] = useState(hasMain ? "appendix" : "main");
  const [label, setLabel] = useState("");
  const [lang, setLang] = useState(defaultLang);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("kind", kind);
        if (label) fd.append("label", label);
        fd.append("language", lang);
        await upload(`/contracts/${contractId}/documents`, fd);
      }
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Upload documents" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>
          Files (DOCX, PDF, TXT, MD)
          <input type="file" multiple accept=".docx,.pdf,.txt,.md" onChange={(e) => setFiles(e.target.files)} required />
        </label>
        <div className="form-row">
          <label>
            Kind
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(DOC_KINDS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Language
            <select value={lang} onChange={(e) => setLang(e.target.value)}>
              {Object.entries(LANGUAGES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Label (optional)
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Appendix 2 — Payment schedule" />
        </label>
        <ErrorBox error={error} />
        <div className="form-actions">
          <button className="btn primary" disabled={busy}>
            {busy ? "Uploading…" : "Upload"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ReviewModal({ contract, onClose, onDone }: { contract: CD; onClose: () => void; onDone: () => void }) {
  const [party, setParty] = useState(contract.represented_party ?? "");
  const [lang, setLang] = useState("ru");
  const [docIds, setDocIds] = useState<number[]>(contract.documents.map((d) => d.id));
  const [instructions, setInstructions] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/contracts/${contract.id}/reviews`, {
        body: { represented_party: party, output_language: lang, document_ids: docIds, instructions: instructions || null },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Run comprehensive AI review" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted small">
          Produces the full review: executive summary, critical findings, risk matrix, clause analysis with alternative
          wording, missing provisions, consistency check, negotiation position and final recommendation. Long contracts
          can take several minutes.
        </p>
        <div className="form-row">
          <label>
            Represent *
            <select value={party} onChange={(e) => setParty(e.target.value)} required>
              <option value="">— select the party we represent —</option>
              {Object.entries(PARTIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Report language
            <select value={lang} onChange={(e) => setLang(e.target.value)}>
              {Object.entries(LANGUAGES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset>
          <legend>Documents to include</legend>
          {contract.documents.map((d) => (
            <label key={d.id} className="check">
              <input
                type="checkbox"
                checked={docIds.includes(d.id)}
                onChange={(e) => setDocIds(e.target.checked ? [...docIds, d.id] : docIds.filter((x) => x !== d.id))}
              />
              {d.filename} <span className="muted small">({DOC_KINDS[d.kind]})</span>
            </label>
          ))}
        </fieldset>
        <label>
          Additional instructions (optional)
          <textarea
            rows={3}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="e.g. Focus on payment security and penalty caps; the counterparty is a state enterprise."
          />
        </label>
        <ErrorBox error={error} />
        <div className="form-actions">
          <button className="btn primary" disabled={busy || !docIds.length || !party}>
            {busy ? "Starting…" : "Start review"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
