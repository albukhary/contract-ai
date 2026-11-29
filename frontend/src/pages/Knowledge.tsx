import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, upload, type KnowledgeDoc } from "../api";
import { useAuth } from "../auth";
import { Empty, ErrorBox, Modal, Tag } from "../components/ui";
import { KB_CATEGORIES, fmtDate } from "../constants";

const STATUS_TAG: Record<string, string> = { approved: "approved", draft: "pending", obsolete: "rejected" };

export default function Knowledge() {
  const { can } = useAuth();
  const [cat, setCat] = useState("policy");
  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [stats, setStats] = useState<{ context_chars: number; categories: Record<string, { approved: number; draft: number }> } | null>(null);
  const [editing, setEditing] = useState<KnowledgeDoc | "new" | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<KnowledgeDoc[]>(`/knowledge?category=${cat}`).then(setDocs).catch((e) => setError(e.message));
    api<typeof stats>("/knowledge/stats").then(setStats).catch(() => {});
  }, [cat]);
  useEffect(load, [load]);

  const openEdit = async (d: KnowledgeDoc) => setEditing(await api<KnowledgeDoc>(`/knowledge/${d.id}`));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Knowledge Base</h1>
          <p className="muted">
            Company standards the assistant must follow. <b>Approved</b> documents are treated as company policy;{" "}
            <b>drafts</b> are reference only; <b>obsolete</b> documents are excluded from the AI context.
          </p>
        </div>
        {can("edit") && (
          <div className="actions">
            <button className="btn" onClick={() => setUploading(true)}>
              Upload file
            </button>
            <button className="btn primary" onClick={() => setEditing("new")}>
              + New document
            </button>
          </div>
        )}
      </div>

      <div className="tabs">
        {Object.entries(KB_CATEGORIES).map(([k, v]) => (
          <button key={k} className={`tab ${cat === k ? "active" : ""}`} onClick={() => setCat(k)}>
            {v.label}
            {stats && (
              <span className="tab-count">
                {stats.categories[k]?.approved ?? 0}/{(stats.categories[k]?.approved ?? 0) + (stats.categories[k]?.draft ?? 0)}
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="muted small">{KB_CATEGORIES[cat].hint}</p>
      {stats && (
        <p className="muted small">
          Active AI context: {stats.context_chars.toLocaleString()} characters (≈{Math.round(stats.context_chars / 3.5).toLocaleString()} tokens,
          cached between requests).
        </p>
      )}

      <ErrorBox error={error} />
      {docs.length === 0 ? (
        <Empty>No documents in this category yet.</Empty>
      ) : (
        <div className="card flush">
          <table className="table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Version</th>
                <th>Status</th>
                <th>Effective</th>
                <th>Size</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td>
                    <button className="btn-link" onClick={() => openEdit(d)}>
                      <b>{d.title}</b>
                    </button>
                    {d.notes && <div className="muted small">{d.notes}</div>}
                  </td>
                  <td>{d.version}</td>
                  <td>
                    <Tag value={STATUS_TAG[d.status]} label={d.status} />
                  </td>
                  <td>{d.effective_date ?? "—"}</td>
                  <td className="small">{d.char_count.toLocaleString()} chars</td>
                  <td className="muted small">{fmtDate(d.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <KbEditor
          doc={editing === "new" ? null : editing}
          category={cat}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {uploading && (
        <KbUpload
          category={cat}
          onClose={() => setUploading(false)}
          onSaved={() => {
            setUploading(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function KbEditor({
  doc,
  category,
  onClose,
  onSaved,
}: {
  doc: KnowledgeDoc | null;
  category: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { can } = useAuth();
  const [f, setF] = useState({
    category: doc?.category ?? category,
    title: doc?.title ?? "",
    version: doc?.version ?? "1.0",
    status: doc?.status ?? "draft",
    effective_date: doc?.effective_date ?? "",
    content: doc?.content ?? "",
    notes: doc?.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const readOnly = !can("edit") || (doc?.status === "approved" && !can("approve"));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const body = { ...f, effective_date: f.effective_date || null, notes: f.notes || null };
      if (doc) await api(`/knowledge/${doc.id}`, { method: "PUT", body });
      else await api("/knowledge", { body });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async () => {
    if (!doc || !confirm("Delete this document permanently? Consider marking it obsolete instead.")) return;
    await api(`/knowledge/${doc.id}`, { method: "DELETE" }).catch((e) => setError(e.message));
    onSaved();
  };

  return (
    <Modal title={doc ? doc.title : "New knowledge-base document"} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="form-row">
          <label>
            Title *
            <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required disabled={readOnly} />
          </label>
          <label>
            Category
            <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} disabled={readOnly}>
              {Object.entries(KB_CATEGORIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-row">
          <label>
            Version
            <input value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} disabled={readOnly} />
          </label>
          <label>
            Status
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} disabled={readOnly}>
              <option value="draft">Draft (reference only)</option>
              <option value="approved" disabled={!can("approve")}>
                Approved (company standard){!can("approve") ? " — approver only" : ""}
              </option>
              <option value="obsolete">Obsolete (excluded)</option>
            </select>
          </label>
          <label>
            Effective date
            <input type="date" value={f.effective_date} onChange={(e) => setF({ ...f, effective_date: e.target.value })} disabled={readOnly} />
          </label>
        </div>
        <label>
          Content (Markdown or plain text)
          <textarea
            rows={18}
            className="mono"
            value={f.content}
            onChange={(e) => setF({ ...f, content: e.target.value })}
            disabled={readOnly}
            placeholder={
              "Example (Clause Library):\n\n## Limitation of liability\nPreferred: total liability capped at 100% of the contract price; no liability for indirect losses.\nFallback: cap up to 150%, excluding wilful misconduct.\nUnacceptable: unlimited liability; penalties without a cap.\nRisk if accepted: CRITICAL."
            }
          />
        </label>
        <label>
          Notes / reason for change
          <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} disabled={readOnly} />
        </label>
        <ErrorBox error={error} />
        {!readOnly && (
          <div className="form-actions">
            {doc && can("approve") && (
              <button type="button" className="btn danger" onClick={remove}>
                Delete
              </button>
            )}
            <button className="btn primary">Save</button>
          </div>
        )}
      </form>
    </Modal>
  );
}

function KbUpload({ category, onClose, onSaved }: { category: string; onClose: () => void; onSaved: () => void }) {
  const { can } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [cat, setCat] = useState(category);
  const [title, setTitle] = useState("");
  const [version, setVersion] = useState("1.0");
  const [status, setStatus] = useState("draft");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", cat);
      if (title) fd.append("title", title);
      fd.append("version", version);
      fd.append("status", status);
      await upload("/knowledge/upload", fd);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Upload knowledge-base file" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted small">
          Text is extracted from the file (DOCX, PDF, TXT, MD) and becomes part of the AI's context. Good candidates: your
          preferred contract, a problematic contract with legal comments, your standard subcontract.
        </p>
        <label>
          File
          <input type="file" accept=".docx,.pdf,.txt,.md" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        </label>
        <label>
          Title (defaults to file name)
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="form-row">
          <label>
            Category
            <select value={cat} onChange={(e) => setCat(e.target.value)}>
              {Object.entries(KB_CATEGORIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Version
            <input value={version} onChange={(e) => setVersion(e.target.value)} />
          </label>
          <label>
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="draft">Draft</option>
              {can("approve") && <option value="approved">Approved</option>}
            </select>
          </label>
        </div>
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
