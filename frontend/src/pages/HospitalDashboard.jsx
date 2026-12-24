import React, { useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import {
  EmptyState,
  ErrorAlert,
  LoadingState,
  PageTitle,
  Stat,
  StatusBadge,
} from "../components/CommonUI.jsx";
import { IconRefresh } from "../components/Icons.jsx";

export function HospitalDashboard({ user, onRefreshRequests }) {
  const [hospRequests, setHospRequests] = useState([]);
  const [facilities, setFacilities] = useState([]);
  const [stats, setStats] = useState({
    total_requests: 0,
    active: 0,
    critical_urgent: 0,
    fulfilled: 0,
    confirmed_donations: 0,
  });
  const [filterStatus, setFilterStatus] = useState("");
  const [filterBlood, setFilterBlood] = useState("");
  const [filterPriority, setFilterPriority] = useState("");
  const [filterFacility, setFilterFacility] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [updatingId, setUpdatingId] = useState(null);
  const [matchesByReq, setMatchesByReq] = useState({});
  const [loadingMatchesId, setLoadingMatchesId] = useState(null);

  const fetchHospitalData = async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const q = new URLSearchParams();
      if (filterStatus) q.append("status", filterStatus);
      if (filterBlood) q.append("blood_group", filterBlood);
      if (filterPriority) q.append("urgency", filterPriority);
      if (filterFacility) q.append("facility_id", filterFacility);

      const data = await apiRequest(`/api/hospital/requests?${q.toString()}`);
      if (data.success) {
        setHospRequests(data.requests || []);
        setFacilities(data.facilities || []);
        if (data.stats) setStats(data.stats);
      }
    } catch (err) {
      setErrorMsg(err.message || "Failed to load hospital queue.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHospitalData();
  }, [filterStatus, filterBlood, filterPriority, filterFacility]);

  const handleUpdateStatus = async (reqId, newStatus) => {
    setUpdatingId(reqId);
    setErrorMsg("");
    try {
      await apiRequest(`/api/requests/${reqId}/status`, {
        method: "PATCH",
        body: { status: newStatus },
      });
      await fetchHospitalData();
      onRefreshRequests();
    } catch (err) {
      setErrorMsg(err.message || "Failed to update request status.");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleViewMatches = async (reqId) => {
    setLoadingMatchesId(reqId);
    setErrorMsg("");
    try {
      const data = await apiRequest(`/api/hospital/requests/${reqId}/matches`);
      setMatchesByReq((prev) => ({ ...prev, [reqId]: data.matches || [] }));
    } catch (err) {
      setErrorMsg(err.message || "Failed to load matches.");
    } finally {
      setLoadingMatchesId(null);
    }
  };

  const handleConfirmDonation = async (reqId, donorRequestId) => {
    setErrorMsg("");
    try {
      await apiRequest(`/api/notifications/matches/${donorRequestId}/confirm`, {
        method: "PATCH",
      });
      await handleViewMatches(reqId);
      await fetchHospitalData();
    } catch (err) {
      setErrorMsg(err.message || "Failed to confirm donation.");
    }
  };

  const handleConfirmRequest = async (reqId) => {
    setUpdatingId(reqId);
    setErrorMsg("");
    try {
      await apiRequest(`/api/hospital/requests/${reqId}/confirm`, {
        method: "PATCH",
      });
      await fetchHospitalData();
      onRefreshRequests();
    } catch (err) {
      setErrorMsg(err.message || "Failed to confirm blood request.");
    } finally {
      setUpdatingId(null);
    }
  };

  const orgName =
    user?.organizations?.find((o) => o.type === "hospital")?.name ||
    (user?.is_admin
      ? "All Verified Hospitals (Admin View)"
      : "Hospital Organization");

  return (
    <>
      <PageTitle
        title="Hospital Clinical Portal"
        subtitle="Org-scoped blood request triage, donor coordination, and donation confirmation"
        actions={
          <button className="primary-btn small" onClick={fetchHospitalData}>
            <IconRefresh size={14} />
            <span>Refresh Queue</span>
          </button>
        }
      />

      <section className="stat-grid">
        <Stat
          title="Total Requests"
          value={String(stats.total_requests)}
          sub="Scoped to organization"
        />
        <Stat
          title="Active Queue"
          value={String(stats.active)}
          sub={`${stats.critical_urgent} Critical / Urgent`}
        />
        <Stat
          title="Confirmed Donations"
          value={String(stats.confirmed_donations)}
          sub={`${stats.fulfilled} Fulfilled requests`}
        />
      </section>

      <ErrorAlert message={errorMsg} onDismiss={() => setErrorMsg("")} />

      <div className="filter-bar">
        {facilities.length > 0 && (
          <label>
            Facility
            <select
              value={filterFacility}
              onChange={(e) => setFilterFacility(e.target.value)}
            >
              <option value="">All Facilities</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Status
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Fulfilled">Fulfilled</option>
            <option value="Cancelled">Cancelled</option>
            <option value="Closed">Closed</option>
            <option value="Expired">Expired</option>
          </select>
        </label>
        <label>
          Blood Group
          <select
            value={filterBlood}
            onChange={(e) => setFilterBlood(e.target.value)}
          >
            <option value="">All Groups</option>
            <option>O+</option>
            <option>O-</option>
            <option>A+</option>
            <option>A-</option>
            <option>B+</option>
            <option>B-</option>
            <option>AB+</option>
            <option>AB-</option>
          </select>
        </label>
        <label>
          Urgency
          <select
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
          >
            <option value="">All Urgencies</option>
            <option value="Critical">Critical</option>
            <option value="Urgent">Urgent</option>
            <option value="Normal">Normal</option>
          </select>
        </label>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Clinical Queue ({hospRequests.length})</h2>
            <p>{orgName}</p>
          </div>
        </div>

        {loading && <LoadingState message="Loading hospital records..." />}

        {!loading && hospRequests.length === 0 ? (
          <EmptyState
            title="No incoming blood requests"
            description="No requests match your current facility or status filters."
          />
        ) : (
          hospRequests.map((r) => (
            <div className="request-card" key={r.id}>
              <div className="blood-badge">{r.blood_group}</div>
              <div className="request-info">
                <strong>
                  {r.request_code} · {r.units_needed} Unit(s) · {r.urgency}
                </strong>
                <span>
                  Patient: {r.patient_name}
                  {r.patient_phone ? ` · ${r.patient_phone}` : ""}
                </span>
                <span>Facility / Area: {r.facility_name || r.area_name || "N/A"}</span>
                {r.notes && <span>Notes: "{r.notes}"</span>}
                <span style={{ fontSize: "12px" }}>
                  Accepted Donors: {r.accepted_donors_count || 0} · Confirmed:{" "}
                  {r.confirmed_donations_count || 0}
                </span>

                {matchesByReq[r.id] && (
                  <div
                    style={{
                      marginTop: "10px",
                      padding: "12px",
                      background: "var(--bg)",
                      borderRadius: "10px",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <strong style={{ fontSize: "12px" }}>
                      Matched Donors ({matchesByReq[r.id].length})
                    </strong>
                    {matchesByReq[r.id].length === 0 ? (
                      <div className="muted" style={{ fontSize: "12px", marginTop: "4px" }}>
                        No donor matches recorded yet.
                      </div>
                    ) : (
                      matchesByReq[r.id].map((m) => (
                        <div
                          key={m.donor_request_id}
                          className="detail-row"
                          style={{ fontSize: "12px" }}
                        >
                          <span>
                            <strong>{m.donor_name}</strong> ({m.blood_group}) ·{" "}
                            {m.response} / {m.donation_status}
                            {m.donor_phone ? ` · ${m.donor_phone}` : ""}
                          </span>
                          {m.response === "Accepted" &&
                            m.donation_status !== "Confirmed" && (
                              <button
                                className="primary-btn small"
                                onClick={() =>
                                  handleConfirmDonation(r.id, m.donor_request_id)
                                }
                              >
                                Confirm Donation
                              </button>
                            )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                  alignItems: "flex-end",
                }}
              >
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                  <StatusBadge status={r.status} />
                  <StatusBadge
                    status={
                      r.verification_status === "verified"
                        ? "Verified"
                        : r.verification_status === "flagged"
                        ? "Flagged"
                        : "Pending Confirmation"
                    }
                  />
                </div>
                {r.status === "Active" && r.verification_status === "pending_hospital" && (
                  <button
                    className="primary-btn small"
                    disabled={updatingId === r.id}
                    onClick={() => handleConfirmRequest(r.id)}
                  >
                    {updatingId === r.id ? "Confirming..." : "Confirm & Notify Donors"}
                  </button>
                )}
                <button
                  className="secondary-btn small"
                  disabled={loadingMatchesId === r.id}
                  onClick={() => handleViewMatches(r.id)}
                >
                  {loadingMatchesId === r.id ? "Loading..." : "View Matches"}
                </button>
                {r.status === "Active" && (
                  <button
                    className="primary-btn small"
                    disabled={updatingId === r.id}
                    onClick={() => handleUpdateStatus(r.id, "Fulfilled")}
                  >
                    {updatingId === r.id ? "Updating..." : "Mark Fulfilled"}
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </section>
    </>
  );
}
