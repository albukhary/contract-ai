import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type Contract } from "../api";
import { useAuth } from "../auth";
import ContractForm from "../components/ContractForm";
import { Empty, ErrorBox, Modal, RiskBadge, Tag } from "../components/ui";
import { CONTRACT_STATUSES, PARTIES, fmtDate } from "../constants";

export default function Contracts() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [items, setItems] = useState<Contract[] | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (status) p.set("status", status);
    const t = setTimeout(() => {
      api<Contract[]>(`/contracts?${p}`).then(setItems).catch((e) => setError(e.message));
    }, 200);
    return () => clearTimeout(t);
  }, [q, status]);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Contracts</h1>
          <p className="muted">Contract registry with documents, AI reviews and approvals.</p>
        </div>
        {can("edit") && (
          <button className="btn primary" onClick={() => setCreating(true)}>
            + New contract
          </button>
        )}
      </div>

      <div className="toolbar">
        <input placeholder="Search title or counterparty…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(CONTRACT_STATUSES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      <ErrorBox error={error} />
      {items === null ? (
        <div className="muted">Loading…</div>
      ) : items.length === 0 ? (
        <Empty>No contracts yet. Create one and upload the agreement with its appendices.</Empty>
      ) : (
        <div className="card flush">
          <table className="table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Counterparty</th>
                <th>We represent</th>
                <th>Docs</th>
                <th>Latest risk</th>
                <th>Recommendation</th>
                <th>Status</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link to={`/contracts/${c.id}`}>
                      <b>{c.title}</b>
                    </Link>
                  </td>
                  <td>{c.contract_type ?? "—"}</td>
                  <td>{c.counterparty ?? "—"}</td>
                  <td className="small">{c.represented_party ? PARTIES[c.represented_party] : "—"}</td>
                  <td>{c.document_count}</td>
                  <td>
                    <RiskBadge level={c.latest_risk} />
                  </td>
                  <td>
                    <Tag value={c.latest_recommendation} />
                  </td>
                  <td>
                    <span className="chip">{CONTRACT_STATUSES[c.status] ?? c.status}</span>
                  </td>
                  <td className="muted small">{fmtDate(c.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creating && (
        <Modal title="New contract" onClose={() => setCreating(false)}>
          <ContractForm
            submitLabel="Create contract"
            onSubmit={async (body) => {
              const c = await api<Contract>("/contracts", { body });
              nav(`/contracts/${c.id}`);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
