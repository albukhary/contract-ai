import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, download, type Review } from "../api";
import { useAuth } from "../auth";
import { Empty, ErrorBox, RiskBadge, Tag } from "../components/ui";
import { PARTIES, RISK_LEVELS, fmtDate } from "../constants";

const SECTIONS = [
  ["summary", "A. Summary"],
  ["critical", "B. Critical"],
  ["matrix", "C. Risk matrix"],
  ["detail", "D. Clause analysis"],
  ["missing", "E. Missing"],
  ["consistency", "F. Consistency"],
  ["negotiation", "G. Negotiation"],
  ["final", "H. Recommendation"],
] as const;

export default function ReviewView() {
  const { id } = useParams();
  const { can } = useAuth();
  const [r, setR] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [riskFilter, setRiskFilter] = useState<string>("");
  const [comment, setComment] = useState("");
  const [copied, setCopied] = useState<number | null>(null);

  const load = useCallback(() => {
    api<Review>(`/reviews/${id}`).then(setR).catch((e) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (r && (r.status === "queued" || r.status === "generating")) {
      const t = setInterval(load, 4000);
      return () => clearInterval(t);
    }
  }, [r, load]);

  const matrix = useMemo(
    () =>
      (r?.result?.risk_matrix ?? [])
        .filter((x) => !riskFilter || x.risk_level === riskFilter)
        .sort((a, b) => RISK_LEVELS.indexOf(a.risk_level) - RISK_LEVELS.indexOf(b.risk_level)),
    [r, riskFilter],
  );

  if (error) return <ErrorBox error={error} />;
  if (!r) return <div className="muted">Loading…</div>;

  const head = (
    <>
      <div className="breadcrumbs">
        <Link to="/contracts">Contracts</Link> / <Link to={`/contracts/${r.contract_id}`}>Contract #{r.contract_id}</Link> /
        Review #{r.id}
      </div>
    </>
  );

  if (r.status !== "completed" || !r.result) {
    return (
      <div>
        {head}
        <h1>Review #{r.id}</h1>
        {r.status === "failed" ? (
          <ErrorBox error={r.error ?? "Review failed"} />
        ) : (
          <div className="card center">
            <div className="spinner big" />
            <p>The AI is reviewing the contract clause by clause. This can take several minutes for long agreements.</p>
            <p className="muted small">You can leave this page; the review continues in the background.</p>
          </div>
        )}
      </div>
    );
  }

  const res = r.result;
  const es = res.executive_summary;
  const counts = RISK_LEVELS.map((l) => [l, res.risk_matrix.filter((x) => x.risk_level === l).length] as const);

  const decide = async (decision: "approved" | "rejected") => {
    try {
      setR(await api<Review>(`/reviews/${r.id}/decision`, { body: { decision, comment: comment || null } }));
      setComment("");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const copy = (text: string, i: number) => {
    navigator.clipboard.writeText(text);
    setCopied(i);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <div className="review">
      {head}
      <div className="page-head">
        <div>
          <h1>{es.agreement_identification || `Review #${r.id}`}</h1>
          <p className="muted">
            Representing <b>{PARTIES[r.represented_party]}</b> · {fmtDate(r.completed_at)} · {r.model}
          </p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => download(`/reviews/${r.id}/export`, `review-${r.id}.docx`)}>
            Export DOCX
          </button>
        </div>
      </div>

      <div className={`verdict verdict-${(es.overall_risk || "").toLowerCase()}`}>
        <div>
          <div className="verdict-label">Overall risk</div>
          <RiskBadge level={es.overall_risk} />
        </div>
        <div>
          <div className="verdict-label">AI recommendation</div>
          <Tag value={res.final_recommendation} />
        </div>
        <div>
          <div className="verdict-label">Findings</div>
          <div className="chips">
            {counts.map(([l, n]) => (
              <span key={l} className="chip">
                <RiskBadge level={l} /> {n}
              </span>
            ))}
          </div>
        </div>
        <div>
          <div className="verdict-label">Human approval</div>
          <Tag value={r.approval_status} />
          {r.approved_at && <div className="muted small">{fmtDate(r.approved_at)}</div>}
        </div>
      </div>

      <nav className="section-nav">
        {SECTIONS.map(([k, l]) => (
          <a key={k} href={`#${k}`}>
            {l}
          </a>
        ))}
      </nav>

      <section className="card" id="summary">
        <h2>A. Executive summary</h2>
        <dl className="dl two">
          <dt>Classification</dt>
          <dd>{es.contract_classification}</dd>
          <dt>Parties</dt>
          <dd>
            {es.parties.map((p, i) => (
              <div key={i}>
                {p.name} — <span className="muted">{p.role}</span>
              </div>
            ))}
          </dd>
          <dt>Represented party</dt>
          <dd>{es.represented_party}</dd>
          <dt>Contract value</dt>
          <dd>{es.contract_value}</dd>
          <dt>Subject matter</dt>
          <dd>{es.subject_matter}</dd>
          <dt>Governing law</dt>
          <dd>{es.governing_law}</dd>
          <dt>Signing recommendation</dt>
          <dd>
            <b>{es.signing_recommendation}</b>
          </dd>
        </dl>
      </section>

      <section className="card" id="critical">
        <h2>B. Critical findings</h2>
        {res.critical_findings.length === 0 && <Empty>No critical findings.</Empty>}
        <ol className="findings">
          {res.critical_findings.map((f, i) => (
            <li key={i}>
              <div className="finding-head">
                <RiskBadge level={f.risk_level} /> <b>{f.title}</b> <span className="muted">· {f.clause_ref}</span>
              </div>
              <p>{f.description}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="card flush" id="matrix">
        <div className="card-head pad">
          <h2>C. Contract risk matrix</h2>
          <select value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
            <option value="">All risk levels</option>
            {RISK_LEVELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </div>
        <table className="table matrix">
          <thead>
            <tr>
              <th>Clause</th>
              <th>Original wording</th>
              <th>Risk</th>
              <th>Decision</th>
              <th>Finding</th>
              <th>Recommendation</th>
            </tr>
          </thead>
          <tbody>
            {matrix.map((x, i) => (
              <tr key={i}>
                <td>
                  <b>{x.clause_ref}</b>
                  <div className="muted small">{x.checklist_area}</div>
                </td>
                <td className="quote">{x.original_wording}</td>
                <td>
                  <RiskBadge level={x.risk_level} />
                  <div className="muted small">{x.issue_type.replace("_", " ").toLowerCase()}</div>
                </td>
                <td>
                  <Tag value={x.decision} />
                </td>
                <td>{x.finding}</td>
                <td>{x.recommendation}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card" id="detail">
        <h2>D. Detailed clause analysis</h2>
        {res.detailed_analysis.map((d, i) => (
          <article key={i} className="clause">
            <h3>{d.clause_ref}</h3>
            {d.original_wording && <blockquote>{d.original_wording}</blockquote>}
            <div className="grid-2 tight">
              <div>
                <h4>Legal assessment</h4>
                <p>{d.legal_assessment}</p>
              </div>
              <div>
                <h4>Commercial implications</h4>
                <p>{d.commercial_implications}</p>
              </div>
            </div>
            <h4>Justification</h4>
            <p>{d.justification}</p>
            {d.alternative_wording && (
              <div className="alt">
                <div className="alt-head">
                  <h4>Proposed alternative wording</h4>
                  <button className="btn small" onClick={() => copy(d.alternative_wording, i)}>
                    {copied === i ? "Copied" : "Copy"}
                  </button>
                </div>
                <div className="pre">{d.alternative_wording}</div>
              </div>
            )}
            {d.legal_basis.length > 0 && (
              <>
                <h4>Legal basis</h4>
                <ul className="legal">
                  {d.legal_basis.map((lb, j) => (
                    <li key={j}>
                      <b>{lb.legal_act}</b> — {lb.provision}{" "}
                      <span className="tag tag-neutral">{lb.norm_type}</span>{" "}
                      <span className={`tag ${lb.verification === "REQUIRES_VERIFICATION" ? "tag-warn" : "tag-ok"}`}>
                        {lb.verification.replace(/_/g, " ").toLowerCase()}
                      </span>
                      {lb.source_url && (
                        <>
                          {" "}
                          <a href={lb.source_url} target="_blank" rel="noreferrer noopener">
                            source
                          </a>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </article>
        ))}
      </section>

      <section className="card" id="missing">
        <h2>E. Missing provisions</h2>
        {res.missing_provisions.length === 0 ? (
          <Empty>None identified.</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Provision</th>
                <th>Area</th>
                <th>Risk</th>
                <th>Recommendation</th>
              </tr>
            </thead>
            <tbody>
              {res.missing_provisions.map((m, i) => (
                <tr key={i}>
                  <td>{m.provision}</td>
                  <td className="small">{m.checklist_area}</td>
                  <td>
                    <RiskBadge level={m.risk_level} />
                  </td>
                  <td>{m.recommendation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card" id="consistency">
        <h2>F. Document consistency</h2>
        {res.document_consistency.length === 0 ? (
          <Empty>No contradictions identified.</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Issue</th>
                <th>Documents</th>
                <th>Risk</th>
                <th>Recommendation</th>
              </tr>
            </thead>
            <tbody>
              {res.document_consistency.map((m, i) => (
                <tr key={i}>
                  <td>{m.issue}</td>
                  <td className="small">{m.documents_involved}</td>
                  <td>
                    <RiskBadge level={m.risk_level} />
                  </td>
                  <td>{m.recommendation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card" id="negotiation">
        <h2>G. Negotiation position</h2>
        <div className="grid-2 tight">
          <div>
            <h4>Non-negotiable</h4>
            <ul>
              {res.negotiation_position.non_negotiable.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4>Negotiable</h4>
            <ul>
              {res.negotiation_position.negotiable.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </div>
        </div>
        {res.negotiation_position.fallback_positions.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Issue</th>
                <th>Preferred position</th>
                <th>Acceptable fallback</th>
              </tr>
            </thead>
            <tbody>
              {res.negotiation_position.fallback_positions.map((f, i) => (
                <tr key={i}>
                  <td>{f.issue}</td>
                  <td>{f.preferred_position}</td>
                  <td>{f.fallback_position}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {res.assumptions_and_information_gaps.length > 0 && (
          <>
            <h4>Assumptions and information gaps</h4>
            <ul>
              {res.assumptions_and_information_gaps.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card" id="final">
        <h2>H. Final recommendation</h2>
        <p>
          <Tag value={res.final_recommendation} />
        </p>
        <p>{res.final_recommendation_rationale}</p>

        <div className="approval">
          <h3>Human decision</h3>
          {r.approval_status !== "pending" && (
            <p>
              <Tag value={r.approval_status} /> {fmtDate(r.approved_at)}
              {r.approval_comment && <span> — “{r.approval_comment}”</span>}
            </p>
          )}
          {can("approve") ? (
            <>
              <textarea
                rows={2}
                placeholder="Comment (optional) — e.g. approved subject to amendments in clauses 7.2 and 12.1"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              <div className="form-actions">
                <button className="btn danger" onClick={() => decide("rejected")}>
                  Reject recommendation
                </button>
                <button className="btn primary" onClick={() => decide("approved")}>
                  Approve recommendation
                </button>
              </div>
            </>
          ) : (
            <p className="muted small">Only an approver or administrator can approve AI recommendations.</p>
          )}
        </div>
      </section>
      <p className="muted small">
        Tokens: {r.input_tokens?.toLocaleString()} in / {r.output_tokens?.toLocaleString()} out. This review is an AI
        recommendation and does not constitute an approved company position until approved by authorized personnel.
      </p>
    </div>
  );
}
