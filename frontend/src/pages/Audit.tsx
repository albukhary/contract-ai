import { useEffect, useState } from "react";
import { api } from "../api";
import { ErrorBox } from "../components/ui";
import { fmtDate } from "../constants";

interface Entry {
  id: number;
  user_email: string | null;
  action: string;
  entity_type: string | null;
  entity_id: number | null;
  details: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}

export default function Audit() {
  const [rows, setRows] = useState<Entry[]>([]);
  const [action, setAction] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Entry[]>(`/audit?limit=500${action ? `&action=${action}` : ""}`).then(setRows).catch((e) => setError(e.message));
  }, [action]);

  const actions = Array.from(new Set(rows.map((r) => r.action))).sort();

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Audit log</h1>
          <p className="muted">Logins, uploads, AI requests, approvals and administrative changes.</p>
        </div>
        <select value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">All actions</option>
          {actions.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </div>
      <ErrorBox error={error} />
      <div className="card flush">
        <table className="table">
          <thead>
            <tr>
              <th>Time</th>
              <th>User</th>
              <th>Action</th>
              <th>Entity</th>
              <th>Details</th>
              <th>IP</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="small nowrap">{fmtDate(r.created_at)}</td>
                <td className="small">{r.user_email ?? "system"}</td>
                <td>
                  <code>{r.action}</code>
                </td>
                <td className="small">{r.entity_type ? `${r.entity_type} #${r.entity_id}` : "—"}</td>
                <td className="small mono">{r.details ? JSON.stringify(r.details) : ""}</td>
                <td className="small muted">{r.ip_address}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
