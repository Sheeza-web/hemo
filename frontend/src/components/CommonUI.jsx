import React from "react";
import { IconAlert, IconCheck, IconDroplet, IconMapPin } from "./Icons.jsx";

export function Logo({ compact = false }) {
  return (
    <div className={"logo " + (compact ? "compact" : "")}>
      <div className="logo-mark" aria-hidden="true">
        <IconDroplet size={compact ? 18 : 22} />
      </div>
      <div>
        <div className="logo-name">HEMO</div>
        {!compact && (
          <div className="logo-tag">Smart Blood Donor Network</div>
        )}
      </div>
    </div>
  );
}

export function PageTitle({ title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div>
        <span className="eyebrow">HEMO CLINICAL COORDINATION</span>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </div>
  );
}

export function Stat({ title, value, sub, tone = "default" }) {
  return (
    <div className={`stat-card tone-${tone}`}>
      <span className="stat-label">{title}</span>
      <strong className="stat-value">{value}</strong>
      {sub && <small className="stat-sub">{sub}</small>}
    </div>
  );
}

export function StatusBadge({ status }) {
  const normalized = String(status || "").toLowerCase();
  let variant = "neutral";
  if (
    ["fulfilled", "verified", "active", "healthy", "confirmed", "accepted"].includes(
      normalized
    )
  ) {
    variant = "success";
  } else if (["critical", "suspended", "expired", "declined", "cancelled"].includes(normalized)) {
    variant = "danger";
  } else if (["urgent", "pending", "low stock", "scheduled"].includes(normalized) || normalized.startsWith("expires")) {
    variant = "warning";
  } else if (["normal", "planned", "completed"].includes(normalized)) {
    variant = "info";
  }

  return <span className={`badge badge-${variant}`}>{status}</span>;
}

export function ErrorAlert({ message, onDismiss }) {
  if (!message) return null;
  return (
    <div className="alert alert-error" role="alert">
      <IconAlert size={16} />
      <span className="alert-text">{message}</span>
      {onDismiss && (
        <button type="button" className="alert-close" onClick={onDismiss} aria-label="Dismiss error">
          ×
        </button>
      )}
    </div>
  );
}

export function SuccessAlert({ message, onDismiss }) {
  if (!message) return null;
  return (
    <div className="alert alert-success" role="status">
      <IconCheck size={16} />
      <span className="alert-text">{message}</span>
      {onDismiss && (
        <button type="button" className="alert-close" onClick={onDismiss} aria-label="Dismiss notice">
          ×
        </button>
      )}
    </div>
  );
}

export function LoadingState({ message = "Loading records..." }) {
  return (
    <div className="state-box" role="status" aria-live="polite">
      <div className="spinner" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({ title = "No records found", description, action }) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {action && <div style={{ marginTop: "12px" }}>{action}</div>}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  onConfirm,
  onCancel,
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="modal-card">
        <h3 id="confirm-title">{title}</h3>
        <p>{message}</p>
        <div className="modal-actions">
          <button type="button" className="secondary-btn small" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? "danger-btn small" : "primary-btn small"}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DataTable({ columns, rows, emptyMessage = "No records available." }) {
  if (!rows || rows.length === 0) {
    return <EmptyState title={emptyMessage} />;
  }
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} style={col.align === "right" ? { textAlign: "right" } : undefined}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={row.id ?? row.donor_profile_id ?? idx}>
              {columns.map((col) => (
                <td key={col.key} style={col.align === "right" ? { textAlign: "right" } : undefined}>
                  {col.render ? col.render(row) : row[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function NavItem({ label, icon, active, onClick }) {
  return (
    <button type="button" className={"nav-item " + (active ? "active" : "")} onClick={onClick}>
      <span className="nav-item-icon">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

export function LocationCoverageCard({ userCoords, radius, donorsCount, onDetectLocation }) {
  return (
    <div className="coverage-card">
      <div className="coverage-badge">
        <IconMapPin size={14} />
        <span>{userCoords ? "GPS Location Active" : "Location Optional"}</span>
      </div>
      <h3>Server-Side Haversine Distance</h3>
      <p>
        {userCoords
          ? `Calculating straight-line distances from your coordinates (${userCoords.latitude}, ${userCoords.longitude}) within ${radius} km.`
          : "Enable browser geolocation to sort compatible donors by real straight-line distance. Donors without coordinates are labeled 'Location unavailable'."}
      </p>
      <div className="coverage-meta">
        <span>
          Registered donor pool: <strong>{donorsCount ?? 0}</strong>
        </span>
        {onDetectLocation && (
          <button type="button" className="secondary-btn small" onClick={onDetectLocation}>
            <IconMapPin size={14} />
            <span>{userCoords ? "Recalibrate GPS" : "Use My GPS Location"}</span>
          </button>
        )}
      </div>
    </div>
  );
}
