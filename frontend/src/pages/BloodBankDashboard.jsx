import React, { useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import {
  DataTable,
  EmptyState,
  ErrorAlert,
  LoadingState,
  PageTitle,
  Stat,
  StatusBadge,
} from "../components/CommonUI.jsx";
import { IconPlusCircle, IconRefresh } from "../components/Icons.jsx";

export function BloodBankDashboard() {
  const [facilities, setFacilities] = useState([]);
  const [selectedFacilityId, setSelectedFacilityId] = useState("");
  const [inventory, setInventory] = useState([]);
  const [history, setHistory] = useState([]);
  const [stats, setStats] = useState({
    total_units: 0,
    low_stock_groups: 0,
    near_expiry_units: 0,
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [adjustingId, setAdjustingId] = useState(null);
  const [showAddBatch, setShowAddBatch] = useState(false);

  const [batchBlood, setBatchBlood] = useState("O+");
  const [batchUnits, setBatchUnits] = useState(5);
  const [batchExpiry, setBatchExpiry] = useState("");
  const [batchReason, setBatchReason] = useState("Inbound donation batch");

  const fetchInventory = async (facIdOverride = selectedFacilityId) => {
    setLoading(true);
    setErrorMsg("");
    try {
      const qs = facIdOverride ? `?facility_id=${facIdOverride}` : "";
      const data = await apiRequest(`/api/blood-bank/inventory${qs}`);
      if (data.success) {
        const loadedFacs = data.facilities || [];
        setFacilities(loadedFacs);
        if (!facIdOverride && loadedFacs.length > 0) {
          setSelectedFacilityId(String(loadedFacs[0].id));
        }
        setInventory(data.inventory || []);
        setHistory(data.history || []);
        if (data.stats) setStats(data.stats);
      }
    } catch (err) {
      setErrorMsg(err.message || "Failed to load blood bank inventory.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInventory(selectedFacilityId);
  }, [selectedFacilityId]);

  const handleAdjustUnits = async (item, delta) => {
    setAdjustingId(item.id);
    setErrorMsg("");
    try {
      await apiRequest("/api/blood-bank/inventory", {
        method: "POST",
        body: {
          facility_id: item.facility_id,
          blood_group: item.blood_group,
          operation: "delta",
          units: delta,
          reason:
            delta > 0
              ? "Quick stock addition (+1)"
              : "Unit issued / deducted (-1)",
        },
      });
      await fetchInventory(selectedFacilityId);
    } catch (err) {
      setErrorMsg(err.message || "Failed to adjust inventory.");
    } finally {
      setAdjustingId(null);
    }
  };

  const handleAddBatch = async (e) => {
    e.preventDefault();
    const targetFacId = selectedFacilityId || facilities[0]?.id;
    if (!targetFacId) {
      setErrorMsg("No blood bank facility available.");
      return;
    }
    setErrorMsg("");
    try {
      await apiRequest("/api/blood-bank/inventory", {
        method: "POST",
        body: {
          facility_id: Number(targetFacId),
          blood_group: batchBlood,
          operation: "delta",
          units: parseInt(batchUnits, 10) || 1,
          expires_at: batchExpiry || null,
          reason: batchReason.trim() || "Inbound donation batch",
        },
      });
      setShowAddBatch(false);
      await fetchInventory(selectedFacilityId);
    } catch (err) {
      setErrorMsg(err.message || "Failed to save batch.");
    }
  };

  const columns = [
    {
      key: "blood_group",
      label: "Blood Group",
      render: (item) => <div className="blood-badge">{item.blood_group}</div>,
    },
    {
      key: "units_available",
      label: "Available Units",
      render: (item) => (
        <strong>
          {item.units_available} unit{item.units_available !== 1 ? "s" : ""}
        </strong>
      ),
    },
    { key: "facility_name", label: "Facility" },
    {
      key: "expires_at",
      label: "Expiry Date",
      render: (item) =>
        item.expires_at ? new Date(item.expires_at).toLocaleDateString() : "—",
    },
    {
      key: "alert_badge",
      label: "Status",
      render: (item) => <StatusBadge status={item.alert_badge} />,
    },
    {
      key: "actions",
      label: "Adjust",
      align: "right",
      render: (item) => (
        <div style={{ display: "inline-flex", gap: "6px" }}>
          <button
            className="secondary-btn small"
            disabled={adjustingId === item.id || item.units_available <= 0}
            onClick={() => handleAdjustUnits(item, -1)}
            title="Deduct 1 unit"
          >
            -1
          </button>
          <button
            className="primary-btn small"
            disabled={adjustingId === item.id}
            onClick={() => handleAdjustUnits(item, 1)}
            title="Add 1 unit"
          >
            +1
          </button>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageTitle
        title="Blood Bank Inventory"
        subtitle="Org-scoped blood stock by group, expiry alerts, and transactional ledger"
        actions={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              className="primary-btn small"
              onClick={() => setShowAddBatch(!showAddBatch)}
            >
              <IconPlusCircle size={14} />
              <span>{showAddBatch ? "Close Form" : "Record Inbound Batch"}</span>
            </button>
            <button
              className="secondary-btn small"
              onClick={() => fetchInventory(selectedFacilityId)}
            >
              <IconRefresh size={14} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      <section className="stat-grid">
        <Stat
          title="Total Blood Units"
          value={String(stats.total_units)}
          sub="Available across groups"
        />
        <Stat
          title="Low Stock Groups"
          value={String(stats.low_stock_groups)}
          sub="Under 3 units"
        />
        <Stat
          title="Near Expiry (<=5 Days)"
          value={String(stats.near_expiry_units)}
          sub="Priority dispatch"
        />
      </section>

      <ErrorAlert message={errorMsg} onDismiss={() => setErrorMsg("")} />

      {facilities.length > 0 && (
        <div className="filter-bar">
          <label>
            Blood Bank Facility
            <select
              value={selectedFacilityId}
              onChange={(e) => setSelectedFacilityId(e.target.value)}
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {showAddBatch && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Record Inbound Blood Batch</h2>
              <p>Transactional update logged to inventory ledger</p>
            </div>
          </div>
          <form onSubmit={handleAddBatch}>
            <div className="form-grid">
              <label>
                <span>
                  Blood Group <span className="required-star">*</span>
                </span>
                <select
                  value={batchBlood}
                  onChange={(e) => setBatchBlood(e.target.value)}
                >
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
                <span>
                  Units Collected <span className="required-star">*</span>
                </span>
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={batchUnits}
                  onChange={(e) => setBatchUnits(e.target.value)}
                  required
                />
              </label>
              <label>
                Expiry Date (Optional)
                <input
                  type="date"
                  value={batchExpiry}
                  onChange={(e) => setBatchExpiry(e.target.value)}
                />
              </label>
              <label>
                Reason / Batch Note
                <input
                  value={batchReason}
                  onChange={(e) => setBatchReason(e.target.value)}
                  placeholder="e.g. Donation drive batch #42"
                />
              </label>
            </div>
            <button className="primary-btn small" style={{ marginTop: "14px" }}>
              Save Batch to Inventory
            </button>
          </form>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Stock Inventory</h2>
            <p>
              {facilities.find((f) => String(f.id) === String(selectedFacilityId))
                ?.name || "Authorized Facilities"}
            </p>
          </div>
        </div>
        {loading ? (
          <LoadingState message="Loading stock levels..." />
        ) : (
          <DataTable
            columns={columns}
            rows={inventory}
            emptyMessage="No inventory records found."
          />
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Recent Inventory History</h2>
            <p>Transactional stock ledger</p>
          </div>
        </div>
        {history.length === 0 ? (
          <EmptyState title="No inventory changes recorded yet" />
        ) : (
          history.map((h) => (
            <div key={h.id} className="detail-row">
              <span>
                <strong>{h.blood_group}</strong> (
                {h.delta_units >= 0 ? `+${h.delta_units}` : h.delta_units} →{" "}
                {h.units_after} units) · {h.reason || "Update"}
              </span>
              <small className="muted">
                {h.changed_by_name || "Staff"} ·{" "}
                {h.created_at ? new Date(h.created_at).toLocaleString() : ""}
              </small>
            </div>
          ))
        )}
      </section>
    </>
  );
}
