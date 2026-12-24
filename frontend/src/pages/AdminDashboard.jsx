import React, { useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import {
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorAlert,
  LoadingState,
  PageTitle,
  Stat,
  StatusBadge,
  SuccessAlert,
} from "../components/CommonUI.jsx";
import { IconPlusCircle, IconRefresh } from "../components/Icons.jsx";

export function AdminDashboard() {
  const [usersList, setUsersList] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [donorsList, setDonorsList] = useState([]);
  const [requestsList, setRequestsList] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [roleFilter, setRoleFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [showCreateOrg, setShowCreateOrg] = useState(false);
  const [confirmUser, setConfirmUser] = useState(null);

  const [orgName, setOrgName] = useState("");
  const [orgType, setOrgType] = useState("hospital");
  const [orgRegNo, setOrgRegNo] = useState("");
  const [facName, setFacName] = useState("");
  const [facArea, setFacArea] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffPass, setStaffPass] = useState("");

  const fetchAdminData = async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const q = new URLSearchParams();
      if (roleFilter !== "all") q.append("role", roleFilter);
      if (search) q.append("search", search);

      const [overviewData, usersData, orgsData, donorsData, reqsData] = await Promise.all([
        apiRequest("/api/admin/overview"),
        apiRequest(`/api/admin/users?${q.toString()}`),
        apiRequest("/api/admin/organizations"),
        apiRequest("/api/admin/donors"),
        apiRequest("/api/admin/requests"),
      ]);

      setMetrics(overviewData.metrics || null);
      setAuditLogs(overviewData.audit_logs || []);
      setUsersList(usersData.users || []);
      setOrganizations(orgsData.organizations || []);
      setDonorsList(donorsData.donors || []);
      setRequestsList(reqsData.requests || []);
    } catch (err) {
      setErrorMsg(err.message || "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminData();
  }, [roleFilter]);

  const handleUserAction = async (userId, action) => {
    setActionLoadingId(userId);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const data = await apiRequest(`/api/admin/users/${userId}/status`, {
        method: "PATCH",
        body: { action },
      });
      setStatusMsg(data.message);
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err.message || "Action not permitted.");
    } finally {
      setActionLoadingId(null);
      setConfirmUser(null);
    }
  };

  const handleOrgStatus = async (orgId, status) => {
    setErrorMsg("");
    setStatusMsg("");
    try {
      const data = await apiRequest(`/api/admin/organizations/${orgId}/status`, {
        method: "PATCH",
        body: { status },
      });
      setStatusMsg(data.message);
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err.message || "Failed to update organization.");
    }
  };

  const handleResetPassword = async (targetUser) => {
    setErrorMsg("");
    setStatusMsg("");
    setActionLoadingId(targetUser.id);
    try {
      const data = await apiRequest(`/api/admin/users/${targetUser.id}/reset-password`, {
        method: "POST",
      });
      setStatusMsg(
        `Password reset for ${targetUser.name} (${targetUser.email}). Temporary password (shown once): ${data.temporary_password}`
      );
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err.message || "Failed to reset user password.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCreateOrg = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    try {
      const data = await apiRequest("/api/admin/organizations", {
        method: "POST",
        body: {
          name: orgName,
          type: orgType,
          registration_number: orgRegNo || null,
          status: "verified",
          facility_name: facName || null,
          facility_area: facArea || null,
          staff_email: staffEmail || null,
          staff_password: staffPass || null,
        },
      });
      setStatusMsg(data.message);
      setOrgName("");
      setOrgRegNo("");
      setFacName("");
      setFacArea("");
      setStaffEmail("");
      setStaffPass("");
      setShowCreateOrg(false);
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err.message || "Failed to create organization.");
    }
  };

  const handleVerifyDonor = async (donorProfileId, nextVal) => {
    setErrorMsg("");
    setStatusMsg("");
    try {
      const data = await apiRequest(`/api/admin/donors/${donorProfileId}/verify`, {
        method: "PATCH",
        body: { is_verified: nextVal },
      });
      setStatusMsg(data.message);
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err.message || "Failed to update donor verification.");
    }
  };

  const handleModerateRequest = async (reqId, action, suspendUser = false) => {
    setErrorMsg("");
    setStatusMsg("");
    try {
      const data = await apiRequest(`/api/admin/requests/${reqId}/moderate`, {
        method: "PATCH",
        body: {
          action,
          suspend_user: suspendUser,
          reason: action === "flag" ? "Flagged during admin review" : undefined,
        },
      });
      setStatusMsg(data.message);
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err.message || "Failed to moderate request.");
    }
  };

  const userColumns = [
    { key: "id", label: "ID", render: (u) => `#${u.id}` },
    { key: "name", label: "Name", render: (u) => <strong>{u.name}</strong> },
    { key: "email", label: "Email" },
    { key: "phone", label: "Phone", render: (u) => u.phone || "—" },
    {
      key: "role",
      label: "Role",
      render: (u) => <StatusBadge status={u.role?.replace("_", " ") || "User"} />,
    },
    {
      key: "status",
      label: "Status",
      render: (u) => (
        <StatusBadge status={u.status === "suspended" ? "Suspended" : "Active"} />
      ),
    },
    {
      key: "actions",
      label: "Actions",
      align: "right",
      render: (u) =>
        u.is_admin ? (
          <StatusBadge status="Protected" />
        ) : (
          <div style={{ display: "inline-flex", gap: "0.5rem", justifyContent: "flex-end" }}>
            <button
              className="secondary-btn small"
              disabled={actionLoadingId === u.id}
              onClick={() => handleResetPassword(u)}
            >
              Reset Password
            </button>
            <button
              className={
                u.status === "suspended" ? "secondary-btn small" : "danger-btn small"
              }
              disabled={actionLoadingId === u.id}
              onClick={() =>
                setConfirmUser({
                  id: u.id,
                  name: u.name,
                  action: u.status === "suspended" ? "activate" : "suspend",
                })
              }
            >
              {actionLoadingId === u.id
                ? "Updating..."
                : u.status === "suspended"
                ? "Reactivate"
                : "Suspend"}
            </button>
          </div>
        ),
    },
  ];

  return (
    <>
      <PageTitle
        title="System Administration"
        subtitle="Organization provisioning, donor verification, user access control, and audit monitoring"
        actions={
          <button className="secondary-btn small" onClick={fetchAdminData}>
            <IconRefresh size={14} />
            <span>Refresh Overview</span>
          </button>
        }
      />

      <section className="stat-grid">
        <Stat
          title="Total Accounts"
          value={String(metrics?.total_users ?? usersList.length)}
          sub={`${metrics?.total_donors ?? 0} Donors (${
            metrics?.unverified_donors ?? 0
          } unverified)`}
        />
        <Stat
          title="Blood Requests"
          value={String(metrics?.total_requests ?? 0)}
          sub={`${metrics?.active_requests ?? 0} Active · ${
            metrics?.fulfilled_requests ?? 0
          } Fulfilled`}
        />
        <Stat
          title="Inventory & Orgs"
          value={String(metrics?.inventory_units_in_stock ?? 0)}
          sub={`Units in stock · ${
            metrics?.total_organizations ?? organizations.length
          } Organizations`}
        />
      </section>

      <SuccessAlert message={statusMsg} onDismiss={() => setStatusMsg("")} />
      <ErrorAlert message={errorMsg} onDismiss={() => setErrorMsg("")} />

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Organizations & Verification ({organizations.length})</h2>
            <p>
              Hospitals, blood banks, and NGOs are created and verified by
              administrators only
            </p>
          </div>
          <button
            className="primary-btn small"
            onClick={() => setShowCreateOrg(!showCreateOrg)}
          >
            <IconPlusCircle size={14} />
            <span>{showCreateOrg ? "Close Form" : "Create Organization"}</span>
          </button>
        </div>

        {showCreateOrg && (
          <form
            onSubmit={handleCreateOrg}
            style={{
              marginBottom: "18px",
              padding: "16px",
              background: "var(--bg)",
              borderRadius: "12px",
              border: "1px solid var(--border)",
            }}
          >
            <div className="form-grid">
              <label>
                <span>
                  Organization Name <span className="required-star">*</span>
                </span>
                <input
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="e.g. Hayatabad Medical Complex"
                />
              </label>
              <label>
                <span>
                  Type <span className="required-star">*</span>
                </span>
                <select
                  value={orgType}
                  onChange={(e) => setOrgType(e.target.value)}
                >
                  <option value="hospital">Hospital</option>
                  <option value="blood_bank">Blood Bank</option>
                  <option value="ngo">NGO (Awareness / Campaigns)</option>
                </select>
              </label>
              <label>
                Registration # (Optional)
                <input
                  value={orgRegNo}
                  onChange={(e) => setOrgRegNo(e.target.value)}
                  placeholder="e.g. KP-HOSP-2026-02"
                />
              </label>
              <label>
                Initial Facility Name (Optional)
                <input
                  value={facName}
                  onChange={(e) => setFacName(e.target.value)}
                  placeholder="e.g. HMC Main Campus"
                />
              </label>
              <label>
                Facility Area (Optional)
                <input
                  value={facArea}
                  onChange={(e) => setFacArea(e.target.value)}
                  placeholder="e.g. Hayatabad Phase 4, Peshawar"
                />
              </label>
              <label>
                Initial Staff Email (Optional)
                <input
                  type="email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="staff@hmc.local"
                />
              </label>
              {staffEmail && (
                <label className="span-2">
                  <span>
                    Initial Staff Password (min 8 chars){" "}
                    <span className="required-star">*</span>
                  </span>
                  <input
                    required
                    minLength={8}
                    type="password"
                    value={staffPass}
                    onChange={(e) => setStaffPass(e.target.value)}
                  />
                </label>
              )}
            </div>
            <button className="primary-btn small" style={{ marginTop: "12px" }}>
              Create & Verify Organization
            </button>
          </form>
        )}

        {organizations.map((org) => (
          <div key={org.id} className="detail-row">
            <span>
              <strong>{org.name}</strong> ({org.type}) · {org.facilities_count}{" "}
              facilities · {org.members_count} staff
              {org.registration_number ? ` · Reg: ${org.registration_number}` : ""}
            </span>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <StatusBadge status={org.status} />
              {org.status !== "verified" && (
                <button
                  className="secondary-btn small"
                  onClick={() => handleOrgStatus(org.id, "verified")}
                >
                  Verify
                </button>
              )}
              {org.status !== "suspended" && (
                <button
                  className="danger-btn small"
                  onClick={() => handleOrgStatus(org.id, "suspended")}
                >
                  Suspend
                </button>
              )}
            </div>
          </div>
        ))}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Donor Verification ({donorsList.length})</h2>
            <p>Verified donors are prioritized in server-side matching</p>
          </div>
        </div>
        {donorsList.length === 0 ? (
          <EmptyState title="No donor profiles found" />
        ) : (
          donorsList.map((d) => (
            <div key={d.donor_profile_id} className="detail-row">
              <span>
                <strong>{d.name}</strong> ({d.blood_group}) · {d.email} ·{" "}
                {d.area_name || "Area N/A"}
              </span>
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <StatusBadge status={d.is_verified ? "Verified" : "Pending"} />
                <button
                  className={
                    d.is_verified ? "secondary-btn small" : "primary-btn small"
                  }
                  onClick={() =>
                    handleVerifyDonor(d.donor_profile_id, !d.is_verified)
                  }
                >
                  {d.is_verified ? "Revoke" : "Verify Donor"}
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>User Account Directory ({usersList.length})</h2>
            <p>Role-based access control and account status enforcement</p>
          </div>
        </div>

        <div className="filter-bar">
          <label>
            Filter Role
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="all">All Roles</option>
              <option value="patient">Patients</option>
              <option value="donor">Donors</option>
              <option value="hospital">Hospitals</option>
              <option value="blood_bank">Blood Banks</option>
              <option value="admin">Administrators</option>
              <option value="authorized_organization">NGOs / Organizations</option>
            </select>
          </label>
          <label style={{ flex: 1, minWidth: "200px" }}>
            Search User
            <input
              placeholder="Search by name, email, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && fetchAdminData()}
            />
          </label>
          <button className="primary-btn small" onClick={fetchAdminData}>
            Search
          </button>
        </div>

        {loading ? (
          <LoadingState message="Loading user directory..." />
        ) : (
          <DataTable
            columns={userColumns}
            rows={usersList}
            emptyMessage="No users match the selected criteria."
          />
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Blood Request Moderation ({requestsList.length})</h2>
            <p>Confirm pending requests or flag/close abusive requests</p>
          </div>
        </div>
        {requestsList.length === 0 ? (
          <EmptyState title="No blood requests found" />
        ) : (
          requestsList.map((r) => (
            <div key={r.id} className="detail-row">
              <span>
                <strong>{r.request_code}</strong> ({r.blood_group} · {r.urgency}) ·{" "}
                {r.patient_name} · {r.location_label || "N/A"}
              </span>
              <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                <StatusBadge status={r.status} />
                <StatusBadge
                  status={
                    r.verification_status === "verified"
                      ? "Verified"
                      : r.verification_status === "flagged"
                      ? "Flagged"
                      : "Pending"
                  }
                />
                {r.status === "Active" && r.verification_status === "pending_hospital" && (
                  <button
                    className="primary-btn small"
                    onClick={() => handleModerateRequest(r.id, "confirm")}
                  >
                    Confirm
                  </button>
                )}
                {r.status === "Active" && (
                  <button
                    className="danger-btn small"
                    onClick={() => handleModerateRequest(r.id, "flag", false)}
                  >
                    Flag & Close
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Security & Audit Log</h2>
            <p>Latest 30 recorded system events</p>
          </div>
        </div>
        {auditLogs.length === 0 ? (
          <EmptyState title="No audit events recorded yet" />
        ) : (
          auditLogs.map((log) => (
            <div key={log.id} className="detail-row">
              <span>
                <strong>{log.action}</strong> · {log.entity_type}
                {log.entity_id ? ` #${log.entity_id}` : ""} (
                {log.actor_name || "System"})
              </span>
              <small className="muted">
                {log.created_at
                  ? new Date(log.created_at).toLocaleString()
                  : ""}
              </small>
            </div>
          ))
        )}
      </section>

      <AdminAdsManager />

      <ConfirmDialog
        open={Boolean(confirmUser)}
        title={
          confirmUser?.action === "suspend"
            ? "Suspend User Account?"
            : "Reactivate User Account?"
        }
        message={
          confirmUser?.action === "suspend"
            ? `Are you sure you want to suspend ${confirmUser?.name}? They will be blocked from signing in.`
            : `Reactivate ${confirmUser?.name}'s account so they can sign in again?`
        }
        confirmLabel={
          confirmUser?.action === "suspend" ? "Suspend Account" : "Reactivate"
        }
        danger={confirmUser?.action === "suspend"}
        onCancel={() => setConfirmUser(null)}
        onConfirm={() => handleUserAction(confirmUser.id, confirmUser.action)}
      />
    </>
  );
}

function AdminAdsManager() {
  const [ads, setAds] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [advertiserName, setAdvertiserName] = useState("");
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [msg, setMsg] = useState("");
  const [errMsg, setErrMsg] = useState("");
  const [report, setReport] = useState(null);

  const loadAds = async () => {
    try {
      const [data, reportData] = await Promise.all([
        apiRequest("/api/ads/admin"),
        apiRequest("/api/ads/admin/report"),
      ]);
      setAds(data.ads || []);
      setReport(reportData || null);
    } catch {
      // ignore
    }
  };

  const handleExportCsv = async () => {
    setErrMsg("");
    try {
      const token = localStorage.getItem("hemo_token");
      const base = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000";
      const res = await fetch(`${base}/api/ads/admin/report?format=csv`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("Failed to export CSV report.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "hemo-ad-report.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrMsg(err.message || "Failed to export CSV.");
    }
  };

  useEffect(() => {
    loadAds();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setMsg("");
    setErrMsg("");
    try {
      const data = await apiRequest("/api/ads/admin", {
        method: "POST",
        body: {
          advertiser_name: advertiserName,
          title,
          subtitle: subtitle || null,
          specialty: specialty || null,
          placement: "sidebar",
        },
      });
      setMsg(data.message);
      setAdvertiserName("");
      setTitle("");
      setSubtitle("");
      setSpecialty("");
      setShowAdd(false);
      await loadAds();
    } catch (err) {
      setErrMsg(err.message || "Failed to create banner.");
    }
  };

  const handleToggle = async (ad) => {
    await apiRequest(`/api/ads/admin/${ad.id}`, {
      method: "PATCH",
      body: { is_active: !ad.is_active },
    });
    await loadAds();
  };

  const handleDelete = async (adId) => {
    await apiRequest(`/api/ads/admin/${adId}`, { method: "DELETE" });
    await loadAds();
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Doctor Advertisement Banners ({ads.length})</h2>
          <p>
            Admin-controlled sponsored banners · Unique events:{" "}
            <strong>{report?.totals?.impressions ?? 0}</strong> impressions ·{" "}
            <strong>{report?.totals?.clicks ?? 0}</strong> clicks ·{" "}
            <strong>{report?.totals?.ctr_percent ?? 0}%</strong> CTR
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="secondary-btn small"
            onClick={handleExportCsv}
          >
            Export CSV
          </button>
          <button className="primary-btn small" onClick={() => setShowAdd(!showAdd)}>
            <IconPlusCircle size={14} />
            <span>{showAdd ? "Close Form" : "Add Doctor Banner"}</span>
          </button>
        </div>
      </div>

      <SuccessAlert message={msg} onDismiss={() => setMsg("")} />
      <ErrorAlert message={errMsg} onDismiss={() => setErrMsg("")} />

      {showAdd && (
        <form
          onSubmit={handleCreate}
          style={{
            marginBottom: "16px",
            padding: "14px",
            background: "var(--bg)",
            borderRadius: "10px",
            border: "1px solid var(--border)",
          }}
        >
          <div className="form-grid">
            <label>
              <span>
                Doctor Name <span className="required-star">*</span>
              </span>
              <input
                required
                value={advertiserName}
                onChange={(e) => setAdvertiserName(e.target.value)}
                placeholder="e.g. Dr Neha Siddique"
              />
            </label>
            <label>
              <span>
                Banner Title <span className="required-star">*</span>
              </span>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Dr Neha Siddique"
              />
            </label>
            <label>
              Specialty / Qualification
              <input
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                placeholder="e.g. Eye Specialist"
              />
            </label>
            <label>
              Institution
              <input
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="e.g. HMC"
              />
            </label>
          </div>
          <button className="primary-btn small" style={{ marginTop: "10px" }}>
            Save Banner
          </button>
        </form>
      )}

      {ads.length === 0 ? (
        <EmptyState title="No advertisement banners configured" />
      ) : (
        ads.map((ad) => (
          <div key={ad.id} className="detail-row">
            <span>
              <strong>{ad.title}</strong> ({ad.specialty || "Specialist"}
              {ad.subtitle ? ` · ${ad.subtitle}` : ""}) · {ad.impressions_count}{" "}
              impressions · {ad.clicks_count} clicks
            </span>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <StatusBadge status={ad.is_active ? "Active" : "Paused"} />
              <button
                className="secondary-btn small"
                onClick={() => handleToggle(ad)}
              >
                {ad.is_active ? "Pause" : "Activate"}
              </button>
              <button
                className="danger-btn small"
                onClick={() => handleDelete(ad.id)}
              >
                Delete
              </button>
            </div>
          </div>
        ))
      )}
    </section>
  );
}
