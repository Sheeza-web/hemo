import React, { useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import {
  EmptyState,
  ErrorAlert,
  PageTitle,
  StatusBadge,
  SuccessAlert,
} from "../components/CommonUI.jsx";
import { IconMapPin } from "../components/Icons.jsx";

export function ProfilePage({ user, role, onUserUpdate, onLogout, onDonorUpdate }) {
  const donorProfile = user?.donor_profile || null;
  const isAvailable = donorProfile?.is_available ? 1 : 0;
  const [updatingAvailability, setUpdatingAvailability] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [activatingDonor, setActivatingDonor] = useState(false);
  const [donorBloodGroup, setDonorBloodGroup] = useState("O+");
  const [donorArea, setDonorArea] = useState("");
  const [editArea, setEditArea] = useState(donorProfile?.area_name || "");
  const [editCoords, setEditCoords] = useState({
    latitude: donorProfile?.latitude ?? null,
    longitude: donorProfile?.longitude ?? null,
  });
  const [savingLocation, setSavingLocation] = useState(false);
  const [donorHistory, setDonorHistory] = useState([]);
  const [statusMsg, setStatusMsg] = useState("");
  const [statusErr, setStatusErr] = useState("");

  const isAdmin = Boolean(user?.is_admin);
  const isOrgAccount =
    Array.isArray(user?.organizations) && user.organizations.length > 0;
  const canSwitchPatientDonor = !isAdmin && !isOrgAccount;

  useEffect(() => {
    setEditArea(donorProfile?.area_name || "");
    setEditCoords({
      latitude: donorProfile?.latitude ?? null,
      longitude: donorProfile?.longitude ?? null,
    });
  }, [donorProfile?.area_name, donorProfile?.latitude, donorProfile?.longitude]);

  useEffect(() => {
    if (!user?.has_donor_profile) {
      setDonorHistory([]);
      return;
    }
    apiRequest("/api/donors/me/history")
      .then((data) => {
        if (Array.isArray(data?.history)) {
          setDonorHistory(data.history);
        }
      })
      .catch(() => {});
  }, [user?.has_donor_profile]);

  const toggleMode = async () => {
    const nextMode = user?.active_mode === "donor" ? "patient" : "donor";
    setSwitchingMode(true);
    setStatusMsg("");
    setStatusErr("");
    try {
      const data = await apiRequest("/api/account/mode", {
        method: "PATCH",
        body: { active_mode: nextMode },
      });
      if (data?.user) {
        onUserUpdate(data.user);
        setStatusMsg(data.message);
      }
    } catch (err) {
      setStatusErr(err.message || "Could not switch mode.");
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleActivateDonor = async (e) => {
    e.preventDefault();
    setActivatingDonor(true);
    setStatusMsg("");
    setStatusErr("");
    try {
      const data = await apiRequest("/api/account/donor-profile", {
        method: "POST",
        body: {
          blood_group: donorBloodGroup,
          area_name: donorArea || null,
        },
      });
      if (data?.user) {
        onUserUpdate(data.user);
        setStatusMsg(data.message);
        onDonorUpdate();
      }
    } catch (err) {
      setStatusErr(err.message || "Could not activate donor mode.");
    } finally {
      setActivatingDonor(false);
    }
  };

  const toggleAvailability = async () => {
    const nextVal = isAvailable === 1 ? 0 : 1;
    setUpdatingAvailability(true);
    setStatusMsg("");
    setStatusErr("");
    try {
      const data = await apiRequest("/api/account/donor-availability", {
        method: "PATCH",
        body: { is_available: nextVal === 1 },
      });
      if (data?.user) {
        onUserUpdate(data.user);
        setStatusMsg(data.message);
        onDonorUpdate();
      }
    } catch (err) {
      setStatusErr(err.message || "Failed to update availability.");
    } finally {
      setUpdatingAvailability(false);
    }
  };

  const handleCaptureDonorGps = () => {
    if (!navigator.geolocation) {
      setStatusErr("Browser geolocation is not supported.");
      return;
    }
    setStatusErr("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setEditCoords({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        });
        setStatusMsg("GPS coordinates captured. Click 'Save Donor Location' to apply.");
      },
      () => {
        setStatusErr("Location permission denied. You can still update your area manually.");
      }
    );
  };

  const handleSaveDonorLocation = async (e) => {
    e.preventDefault();
    setSavingLocation(true);
    setStatusMsg("");
    setStatusErr("");
    try {
      const data = await apiRequest("/api/donors/me/location", {
        method: "PATCH",
        body: {
          area_name: editArea.trim() || null,
          latitude: editCoords.latitude,
          longitude: editCoords.longitude,
        },
      });
      if (data?.user) {
        onUserUpdate(data.user);
        setStatusMsg(data.message);
        onDonorUpdate();
      }
    } catch (err) {
      setStatusErr(err.message || "Failed to update donor location.");
    } finally {
      setSavingLocation(false);
    }
  };

  return (
    <>
      <PageTitle
        title="My Account & Profile"
        subtitle="Shared identity, Patient/Donor mode controls, and donor credentials"
      />
      <section className="profile-grid">
        <div className="profile-card">
          <div className="profile-avatar">
            {user?.name ? user.name[0].toUpperCase() : "U"}
          </div>
          <h2 style={{ margin: 0 }}>{user?.name}</h2>
          <p className="muted" style={{ margin: 0, fontSize: "13px" }}>
            {user?.email}
          </p>
          <p className="muted" style={{ margin: 0, fontSize: "12px" }}>
            Phone: {user?.phone || "Not provided"}
          </p>
          <StatusBadge
            status={`${role.replace("_", " ")} ${
              canSwitchPatientDonor ? "Mode" : "Account"
            }`}
          />

          {canSwitchPatientDonor && user?.has_donor_profile && (
            <button
              className="secondary-btn small wide"
              onClick={toggleMode}
              disabled={switchingMode}
            >
              {switchingMode
                ? "Switching..."
                : user?.active_mode === "donor"
                ? "Switch to Patient Mode"
                : "Switch to Donor Mode"}
            </button>
          )}
          <button className="text-btn" onClick={onLogout}>
            Sign out
          </button>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div>
              <h2>Account & Donor Credentials</h2>
              <p>Persisted directly in MySQL</p>
            </div>
          </div>

          <SuccessAlert message={statusMsg} onDismiss={() => setStatusMsg("")} />
          <ErrorAlert message={statusErr} onDismiss={() => setStatusErr("")} />

          {user?.has_donor_profile ? (
            <>
              <div className="detail-row">
                <span>Blood Group</span>
                <strong>{donorProfile?.blood_group}</strong>
              </div>
              <div className="detail-row">
                <span>Area / Location</span>
                <strong>{donorProfile?.area_name || "Not set"}</strong>
              </div>
              <div className="detail-row">
                <span>Donor Verification</span>
                <StatusBadge
                  status={
                    donorProfile?.is_verified
                      ? "Verified"
                      : "Pending Admin Verification"
                  }
                />
              </div>
              <div className="detail-row">
                <span>Availability Status</span>
                <StatusBadge
                  status={isAvailable === 1 ? "Available" : "Unavailable"}
                />
              </div>
              <div style={{ marginTop: "14px" }}>
                <button
                  className="secondary-btn small"
                  onClick={toggleAvailability}
                  disabled={updatingAvailability}
                >
                  {updatingAvailability
                    ? "Updating..."
                    : isAvailable === 1
                    ? "Set Unavailable"
                    : "Set Available to Donate"}
                </button>
              </div>

              <form
                onSubmit={handleSaveDonorLocation}
                style={{
                  marginTop: "20px",
                  paddingTop: "16px",
                  borderTop: "1px solid var(--border)",
                }}
              >
                <h3 style={{ margin: "0 0 10px", fontSize: "15px" }}>
                  Update Donor Location
                </h3>
                <label className="field-label">
                  Area / Neighborhood
                  <input
                    placeholder="e.g. University Town, Peshawar"
                    value={editArea}
                    onChange={(e) => setEditArea(e.target.value)}
                  />
                </label>
                <div
                  style={{
                    display: "flex",
                    gap: "10px",
                    marginTop: "10px",
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    className="secondary-btn small"
                    onClick={handleCaptureDonorGps}
                  >
                    <IconMapPin size={14} />
                    <span>Use Current GPS</span>
                  </button>
                  <button
                    type="submit"
                    className="primary-btn small"
                    disabled={savingLocation}
                  >
                    {savingLocation ? "Saving..." : "Save Donor Location"}
                  </button>
                </div>
              </form>

              <div
                style={{
                  marginTop: "20px",
                  paddingTop: "16px",
                  borderTop: "1px solid var(--border)",
                }}
              >
                <h3 style={{ margin: "0 0 10px", fontSize: "15px" }}>
                  Donation & Response History
                </h3>
                {donorHistory.length === 0 ? (
                  <EmptyState title="No blood request responses recorded yet" />
                ) : (
                  donorHistory.map((h) => (
                    <div key={h.id} className="detail-row">
                      <span>
                        {h.request_code} ({h.blood_group}) ·{" "}
                        {h.location_label || "Area N/A"}
                      </span>
                      <StatusBadge
                        status={`${h.response} / ${h.donation_status}`}
                      />
                    </div>
                  ))
                )}
              </div>
            </>
          ) : canSwitchPatientDonor ? (
            <form onSubmit={handleActivateDonor} style={{ marginTop: "8px" }}>
              <p className="muted" style={{ fontSize: "13px", marginBottom: "12px" }}>
                You are currently in Patient Mode. Activate Donor Mode on this
                same account to respond to compatible blood requests.
              </p>
              <div className="form-grid">
                <label>
                  <span>
                    Blood Group <span className="required-star">*</span>
                  </span>
                  <select
                    value={donorBloodGroup}
                    onChange={(e) => setDonorBloodGroup(e.target.value)}
                  >
                    <option>A+</option>
                    <option>A-</option>
                    <option>B+</option>
                    <option>B-</option>
                    <option>O+</option>
                    <option>O-</option>
                    <option>AB+</option>
                    <option>AB-</option>
                  </select>
                </label>
                <label>
                  Area / Neighborhood
                  <input
                    placeholder="e.g. University Town, Peshawar"
                    value={donorArea}
                    onChange={(e) => setDonorArea(e.target.value)}
                  />
                </label>
              </div>
              <label className="check" style={{ marginTop: "12px", fontSize: "12px", lineHeight: 1.4 }}>
                <input type="checkbox" required />
                <span>
                  I consent to share my blood group, area, and distance band for
                  matching. My phone number is shared only after I accept a request.
                </span>
              </label>
              <button
                className="primary-btn wide"
                style={{ marginTop: "14px" }}
                disabled={activatingDonor}
              >
                {activatingDonor ? "Activating..." : "Activate Donor Mode"}
              </button>
            </form>
          ) : (
            <div className="detail-row">
              <span>Account Role</span>
              <strong style={{ textTransform: "capitalize" }}>
                {role.replace("_", " ")}
              </strong>
            </div>
          )}

          <div className="detail-row">
            <span>Database User ID</span>
            <strong>#{user?.id}</strong>
          </div>
        </div>
      </section>

      <ProfilePasswordSection onUserUpdate={onUserUpdate} user={user} />
    </>
  );
}

function ProfilePasswordSection({ user, onUserUpdate }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const [pwdMsg, setPwdMsg] = useState("");
  const [saving, setSaving] = useState(false);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwdErr("");
    setPwdMsg("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPwdErr("All password fields are required.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdErr("New password and confirmation do not match.");
      return;
    }
    if (newPassword.length < 8) {
      setPwdErr("New password must be at least 8 characters long.");
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest("/api/auth/change-password", {
        method: "POST",
        body: {
          current_password: currentPassword,
          new_password: newPassword,
        },
      });
      setPwdMsg(res?.message || "Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      if (res?.user && onUserUpdate) {
        onUserUpdate(res.user);
      } else if (user && onUserUpdate) {
        onUserUpdate({ ...user, must_change_password: false });
      }
    } catch (err) {
      setPwdErr(err?.message || "Failed to update password.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card" style={{ marginTop: "1.5rem" }}>
      <div className="card-header">
        <div>
          <h2>Security &amp; Password</h2>
          <p className="muted">
            Change your account password. Use at least 8 characters with
            uppercase, lowercase, and a number or symbol.
          </p>
        </div>
      </div>

      <ErrorAlert message={pwdErr} />
      <SuccessAlert message={pwdMsg} />

      <form onSubmit={handleChangePassword} className="stack-form">
        <div className="form-group">
          <label htmlFor="profile-current-password">Current Password</label>
          <input
            id="profile-current-password"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>
        <div className="form-group">
          <label htmlFor="profile-new-password">New Password</label>
          <input
            id="profile-new-password"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            placeholder="Min 8 chars, upper, lower & digit/symbol"
            required
          />
        </div>
        <div className="form-group">
          <label htmlFor="profile-confirm-password">Confirm New Password</label>
          <input
            id="profile-confirm-password"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
        </div>
        <div>
          <button type="submit" className="primary-btn" disabled={saving}>
            {saving ? "Updating..." : "Update Password"}
          </button>
        </div>
      </form>
    </section>
  );
}
