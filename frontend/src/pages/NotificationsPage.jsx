import React, { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { apiRequest, getAuthToken } from "../api/client.js";
import {
  EmptyState,
  ErrorAlert,
  LoadingState,
  PageTitle,
  StatusBadge,
} from "../components/CommonUI.jsx";
import { IconBell, IconCheck, IconRefresh } from "../components/Icons.jsx";

export function NotificationsPage({ user }) {
  const [notifs, setNotifs] = useState([]);
  const [matches, setMatches] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [respondingId, setRespondingId] = useState(null);

  const fetchNotifs = async () => {
    if (!getAuthToken()) return;
    setLoading(true);
    try {
      const data = await apiRequest("/api/notifications");
      if (data.success) {
        setNotifs(data.notifications || []);
        setMatches(data.matches || []);
        setUnreadCount(data.unread_count || 0);
      }
    } catch (err) {
      setActionError(err.message || "Failed to load notifications.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifs();
    const token = getAuthToken();
    if (!token) return undefined;

    const apiOrigin = import.meta.env.VITE_API_URL || "http://localhost:5000";
    const socket = io(apiOrigin, { auth: { token } });
    socket.on("notification:new", () => {
      fetchNotifs();
    });
    return () => {
      socket.disconnect();
    };
  }, [user?.id]);

  const handleRespond = async (donorRequestId, response) => {
    setRespondingId(donorRequestId);
    setActionError("");
    try {
      await apiRequest(`/api/notifications/matches/${donorRequestId}/respond`, {
        method: "PATCH",
        body: { response },
      });
      await fetchNotifs();
    } catch (err) {
      setActionError(err.message || "Failed to submit response.");
      await fetchNotifs();
    } finally {
      setRespondingId(null);
    }
  };

  const handleMarkRead = async (notifId) => {
    try {
      await apiRequest(`/api/notifications/${notifId}/read`, { method: "PATCH" });
      await fetchNotifs();
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiRequest("/api/notifications/read-all", { method: "PATCH" });
      await fetchNotifs();
    } catch {
      // ignore
    }
  };

  return (
    <>
      <PageTitle
        title={`Notifications & Match Alerts${unreadCount > 0 ? ` (${unreadCount})` : ""}`}
        subtitle="Real-time Socket.IO alerts and persistent MySQL coordination history"
        actions={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button className="secondary-btn small" onClick={fetchNotifs}>
              <IconRefresh size={14} />
              <span>Refresh</span>
            </button>
            {unreadCount > 0 && (
              <button className="primary-btn small" onClick={handleMarkAllRead}>
                <IconCheck size={14} />
                <span>Mark All Read</span>
              </button>
            )}
          </div>
        }
      />

      <ErrorAlert message={actionError} onDismiss={() => setActionError("")} />

      <div className="location-callout" style={{ marginTop: 0 }}>
        <span>⚠</span>
        <div>
          <strong>Coordination &amp; Emergency Notice</strong>
          <span>
            HEMO is a coordination platform only. Confirm blood compatibility
            and clinical readiness with a licensed hospital or blood bank.{" "}
            {import.meta.env.VITE_EMERGENCY_NUMBER
              ? `Local emergency contact: ${import.meta.env.VITE_EMERGENCY_NUMBER}.`
              : "In a life-threatening emergency, contact your local emergency medical services immediately."}
          </span>
        </div>
      </div>

      {matches.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Incoming Donation Requests</h2>
              <p>
                Accepting schedules coordination only; hospital staff confirm
                completed donations.
              </p>
            </div>
          </div>
          {matches.map((m) => (
            <div key={m.donor_request_id} className="request-card">
              <div className="blood-badge">{m.blood_group}</div>
              <div className="request-info">
                <strong>
                  {m.request_code} · {m.units_needed} unit(s) ({m.urgency})
                </strong>
                <span>
                  {m.location_label || "Location N/A"} ·{" "}
                  {m.distance_km !== null
                    ? `${m.distance_km} km`
                    : "Distance unavailable"}
                </span>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                  <StatusBadge status={`Response: ${m.response}`} />
                  <StatusBadge status={`Donation: ${m.donation_status}`} />
                  <StatusBadge status={m.request_status} />
                </div>
              </div>
              {m.response === "Pending" && m.request_status === "Active" && (
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    className="primary-btn small"
                    disabled={respondingId === m.donor_request_id}
                    onClick={() => handleRespond(m.donor_request_id, "Accepted")}
                  >
                    Accept
                  </button>
                  <button
                    className="secondary-btn small"
                    disabled={respondingId === m.donor_request_id}
                    onClick={() => handleRespond(m.donor_request_id, "Declined")}
                  >
                    Decline
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      <div className="notification-list">
        {loading && <LoadingState message="Loading notifications..." />}
        {notifs.map((n) => (
          <div
            className="notification"
            key={n.id}
            style={{
              opacity: n.is_read ? 0.75 : 1,
              borderInlineStart: n.is_read ? undefined : "4px solid var(--crimson)",
            }}
          >
            <div
              className={
                "notification-icon " +
                (n.type === "donor_accepted" || n.type === "donation_confirmed"
                  ? "green"
                  : "red")
              }
            >
              {n.type === "donor_accepted" || n.type === "donation_confirmed" ? (
                <IconCheck size={16} />
              ) : (
                <IconBell size={16} />
              )}
            </div>
            <div style={{ flex: 1 }}>
              <strong>{n.title}</strong>
              <p>{n.message}</p>
              <small>
                {n.created_at ? new Date(n.created_at).toLocaleString() : "Just now"}
                {n.delivery_status ? ` · Status: ${n.delivery_status}` : ""}
              </small>
            </div>
            {!n.is_read ? (
              <button className="text-btn" onClick={() => handleMarkRead(n.id)}>
                Mark read
              </button>
            ) : (
              <span className="muted" style={{ fontSize: "12px" }}>
                Read
              </span>
            )}
          </div>
        ))}
        {notifs.length === 0 && !loading && (
          <section className="panel">
            <EmptyState
              title="No notifications yet"
              description="Alerts for matched blood requests and donation confirmations will appear here."
            />
          </section>
        )}
      </div>
    </>
  );
}
