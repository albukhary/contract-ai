import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Bar, Empty, ErrorBox, RiskBadge, Tag } from "../components/ui";
import { CONTRACT_STATUSES, RISK_LEVELS, fmtDate } from "../constants";

interface Analytics {
  totals: { contracts: number; reviews_completed: number; reviews_pending_approval: number; kb_approved: number };
  contracts_by_status: Record<string, number>;
  reviews_by_overall_risk: Record<string, number>;
  reviews_by_recommendation: Record<string, number>;
  findings_by_risk: Record<string, number>;
  findings_by_issue_type: Record<string, number>;
  top_risk_areas: { area: string; count: number; high_or_critical: number }[];
  top_missing_areas: { area: string; count: number }[];
  recent_reviews: {
    id: number;
    contract_id: number;
    contract_title: string;
    overall_risk: string | null;
    final_recommendation: string | null;
    approval_status: string;
    completed_at: string;
  }[];
}

export default function Dashboard() {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Analytics>("/analytics").then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <div className="muted">Loading…</div>;

  const maxArea = Math.max(1, ...data.top_risk_areas.map((a) => a.count));
  const maxFind = Math.max(1, ...Object.values(data.findings_by_risk));
  const maxMissing = Math.max(1, ...data.top_missing_areas.map((a) => a.count));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted">Contract portfolio and recurring risk patterns across completed AI reviews.</p>
        </div>
        <Link to="/contracts" className="btn primary">
          + New contract
        </Link>
      </div>

      <div className="stats">
        <div className="stat">
          <div className="stat-value">{data.totals.contracts}</div>
          <div className="stat-label">Contracts</div>
        </div>
        <div className="stat">
          <div className="stat-value">{data.totals.reviews_completed}</div>
          <div className="stat-label">Completed reviews</div>
        </div>
        <div className="stat">
          <div className="stat-value">{data.totals.reviews_pending_approval}</div>
          <div className="stat-label">Awaiting human approval</div>
        </div>
        <div className="stat">
          <div className="stat-value">{data.totals.kb_approved}</div>
          <div className="stat-label">Approved KB documents</div>
        </div>
      </div>

      {data.totals.kb_approved === 0 && (
        <div className="callout">
          <strong>Next step:</strong> add your <Link to="/knowledge">Company Contracting Policy</Link> to the
          knowledge base. Without company standards the assistant falls back to general practice instead of
          representing your company's positions.
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <h3>Findings by risk level</h3>
          {RISK_LEVELS.map((l) => (
            <Bar key={l} label={l} value={data.findings_by_risk[l] ?? 0} max={maxFind} cls={`risk-${l.toLowerCase()}`} />
          ))}
        </section>
        <section className="card">
          <h3>Reviews by overall risk</h3>
          {RISK_LEVELS.map((l) => (
            <Bar
              key={l}
              label={l}
              value={data.reviews_by_overall_risk[l] ?? 0}
              max={Math.max(1, ...Object.values(data.reviews_by_overall_risk))}
              cls={`risk-${l.toLowerCase()}`}
            />
          ))}
          <h4>Contracts by status</h4>
          <div className="chips">
            {Object.entries(data.contracts_by_status).map(([k, v]) => (
              <span key={k} className="chip">
                {CONTRACT_STATUSES[k] ?? k}: <b>{v}</b>
              </span>
            ))}
            {Object.keys(data.contracts_by_status).length === 0 && <span className="muted">No contracts yet</span>}
          </div>
        </section>
        <section className="card">
          <h3>Most frequent risk areas</h3>
          {data.top_risk_areas.length === 0 && <Empty>No completed reviews yet.</Empty>}
          {data.top_risk_areas.map((a) => (
            <Bar key={a.area} label={`${a.area} (${a.high_or_critical} high+)`} value={a.count} max={maxArea} />
          ))}
        </section>
        <section className="card">
          <h3>Most frequently missing provisions</h3>
          {data.top_missing_areas.length === 0 && <Empty>No data yet.</Empty>}
          {data.top_missing_areas.map((a) => (
            <Bar key={a.area} label={a.area} value={a.count} max={maxMissing} cls="risk-medium" />
          ))}
        </section>
      </div>

      <section className="card">
        <h3>Recent reviews</h3>
        {data.recent_reviews.length === 0 ? (
          <Empty>No reviews yet. Open a contract, upload the documents and run a review.</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Contract</th>
                <th>Overall risk</th>
                <th>Recommendation</th>
                <th>Approval</th>
                <th>Completed</th>
              </tr>
            </thead>
            <tbody>
              {data.recent_reviews.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={`/reviews/${r.id}`}>{r.contract_title}</Link>
                  </td>
                  <td>
                    <RiskBadge level={r.overall_risk} />
                  </td>
                  <td>
                    <Tag value={r.final_recommendation} />
                  </td>
                  <td>
                    <Tag value={r.approval_status} />
                  </td>
                  <td className="muted">{fmtDate(r.completed_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
