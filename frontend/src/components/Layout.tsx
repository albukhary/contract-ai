import { NavLink, useNavigate } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "../auth";
import { ROLE_LABELS } from "../constants";

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout, can } = useAuth();
  const nav = useNavigate();
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">CI</div>
          <div>
            <div className="brand-name">Contract Intelligence</div>
            <div className="brand-sub">AI contract assistant · UZ</div>
          </div>
        </div>
        <nav>
          <NavLink to="/" end>Dashboard</NavLink>
          <NavLink to="/contracts">Contracts</NavLink>
          <NavLink to="/assistant">AI Assistant</NavLink>
          <NavLink to="/knowledge">Knowledge Base</NavLink>
          {can("admin") && (
            <>
              <div className="nav-section">Administration</div>
              <NavLink to="/users">Users</NavLink>
              <NavLink to="/audit">Audit log</NavLink>
            </>
          )}
        </nav>
        <div className="sidebar-foot">
          <div className="user-name">{user?.full_name}</div>
          <div className="user-role">{ROLE_LABELS[user?.role ?? ""]}</div>
          <button
            className="btn-link"
            onClick={() => {
              logout();
              nav("/login");
            }}
          >
            Sign out
          </button>
          <div className="disclaimer">
            Recommendations only. Final decisions and approvals are made by authorized personnel.
          </div>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
