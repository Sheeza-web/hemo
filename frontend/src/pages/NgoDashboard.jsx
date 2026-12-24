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
import { IconPlusCircle, IconRefresh } from "../components/Icons.jsx";

export function NgoDashboard() {
  const [campaigns, setCampaigns] = useState([]);
  const [stats, setStats] = useState({
    active_campaigns: 0,
    target_units: 0,
    units_collected: 0,
    available_community_donors: 0,
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [showAddCamp, setShowAddCamp] = useState(false);

  const [campName, setCampName] = useState("");
  const [campLocation, setCampLocation] = useState("");
  const [campTarget, setCampTarget] = useState(50);
  const [campDesc, setCampDesc] = useState("");

  const fetchOrgData = async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const d = await apiRequest("/api/ngo/campaigns");
      if (d.success) {
        setCampaigns(d.campaigns || []);
        if (d.stats) setStats(d.stats);
      }
    } catch (err) {
      setErrorMsg(err.message || "Failed to load NGO campaigns.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrgData();
  }, []);

  const handleCreateCampaign = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    try {
      await apiRequest("/api/ngo/campaigns", {
        method: "POST",
        body: {
          title: campName,
          location_name: campLocation,
          target_units: parseInt(campTarget, 10) || 50,
          description: campDesc || null,
        },
      });
      setCampName("");
      setCampLocation("");
      setCampDesc("");
      setShowAddCamp(false);
      await fetchOrgData();
    } catch (err) {
      setErrorMsg(err.message || "Failed to launch campaign.");
    }
  };

  const handleUpdateCampaign = async (id, patch) => {
    setErrorMsg("");
    try {
      await apiRequest(`/api/ngo/campaigns/${id}`, {
        method: "PATCH",
        body: patch,
      });
      await fetchOrgData();
    } catch (err) {
      setErrorMsg(err.message || "Failed to update campaign.");
    }
  };

  return (
    <>
      <PageTitle
        title="NGO Awareness & Campaigns"
        subtitle="Coordinate blood donation drives and community awareness campaigns (non-clinical)"
        actions={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              className="primary-btn small"
              onClick={() => setShowAddCamp(!showAddCamp)}
            >
              <IconPlusCircle size={14} />
              <span>{showAddCamp ? "Close Form" : "Launch Awareness Drive"}</span>
            </button>
            <button className="secondary-btn small" onClick={fetchOrgData}>
              <IconRefresh size={14} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      <section className="stat-grid">
        <Stat
          title="Active Donation Drives"
          value={String(stats.active_campaigns)}
          sub="Coordinated campaigns"
        />
        <Stat
          title="Units Pledged / Collected"
          value={String(stats.units_collected)}
          sub={`Goal: ${stats.target_units} Units`}
        />
        <Stat
          title="Verified Community Donors"
          value={String(stats.available_community_donors)}
          sub="Available in network"
        />
      </section>

      <ErrorAlert message={errorMsg} onDismiss={() => setErrorMsg("")} />

      {showAddCamp && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Launch Blood Donation Awareness Drive</h2>
            </div>
          </div>
          <form onSubmit={handleCreateCampaign}>
            <div className="form-grid">
              <label className="span-2">
                <span>
                  Campaign Title <span className="required-star">*</span>
                </span>
                <input
                  required
                  placeholder="e.g. University Campus Blood Awareness Drive"
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                />
              </label>
              <label>
                <span>
                  Venue / Location <span className="required-star">*</span>
                </span>
                <input
                  required
                  placeholder="e.g. Peshawar University"
                  value={campLocation}
                  onChange={(e) => setCampLocation(e.target.value)}
                />
              </label>
              <label>
                Target Units
                <input
                  type="number"
                  min="1"
                  max="5000"
                  value={campTarget}
                  onChange={(e) => setCampTarget(e.target.value)}
                />
              </label>
              <label className="span-2">
                Description (Optional)
                <textarea
                  placeholder="Awareness goals, partner blood bank, schedule..."
                  value={campDesc}
                  onChange={(e) => setCampDesc(e.target.value)}
                />
              </label>
            </div>
            <button className="primary-btn small" style={{ marginTop: "14px" }}>
              Publish Awareness Campaign
            </button>
          </form>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Donation Drives & Awareness Campaigns ({campaigns.length})</h2>
            <p>
              NGO scope is limited to awareness & community mobilization;
              clinical matching and inventory remain restricted to hospitals and
              blood banks.
            </p>
          </div>
        </div>

        {loading && <LoadingState message="Loading campaigns..." />}

        {!loading && campaigns.length === 0 ? (
          <EmptyState title="No awareness campaigns launched yet" />
        ) : (
          campaigns.map((c) => (
            <div key={c.id} className="request-card" style={{ flexDirection: "column" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  width: "100%",
                  gap: "8px",
                }}
              >
                <strong>{c.title}</strong>
                <StatusBadge status={c.status} />
              </div>
              <span className="muted" style={{ fontSize: "13px" }}>
                {c.location_name} · {c.organization_name} · Starts:{" "}
                {c.starts_at
                  ? new Date(c.starts_at).toLocaleDateString()
                  : "TBD"}
              </span>
              {c.description && (
                <p style={{ margin: "2px 0", fontSize: "13px", color: "var(--text-secondary)" }}>
                  {c.description}
                </p>
              )}
              <div style={{ fontSize: "12px", color: "var(--text-secondary)", width: "100%" }}>
                Progress: <strong>{c.units_collected}</strong> of{" "}
                <strong>{c.target_units}</strong> units
                <div
                  style={{
                    height: "7px",
                    background: "var(--surface-subtle)",
                    borderRadius: "999px",
                    overflow: "hidden",
                    marginTop: "6px",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      background: "var(--crimson)",
                      width: `${Math.min(
                        100,
                        Math.round(
                          (c.units_collected / (c.target_units || 1)) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
              {c.status === "Active" && (
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    className="secondary-btn small"
                    onClick={() =>
                      handleUpdateCampaign(c.id, {
                        units_collected: Number(c.units_collected) + 5,
                      })
                    }
                  >
                    +5 Units Collected
                  </button>
                  <button
                    className="primary-btn small"
                    onClick={() =>
                      handleUpdateCampaign(c.id, { status: "Completed" })
                    }
                  >
                    Mark Completed
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </section>
    </>
  );
}
