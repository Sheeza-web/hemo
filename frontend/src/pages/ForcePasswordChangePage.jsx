import React, { useState } from "react";
import { apiRequest } from "../api/client.js";
import { ErrorAlert, Logo } from "../components/CommonUI.jsx";

export function ForcePasswordChangePage({ user, onSuccess, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("All fields are required.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters long.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest("/api/auth/change-password", {
        method: "POST",
        body: {
          current_password: currentPassword,
          new_password: newPassword,
        },
      });
      if (res?.user) {
        onSuccess(res.user);
      } else {
        onSuccess({ ...user, must_change_password: false });
      }
    } catch (err) {
      setError(err?.message || "Failed to update password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-header">
          <Logo />
          <h1>Password Change Required</h1>
          <p className="muted">
            Hello <strong>{user?.name || user?.email}</strong>. For your
            account&apos;s security, you must set a new password before
            continuing.
          </p>
        </div>

        <ErrorAlert message={error} />

        <form onSubmit={handleSubmit} className="stack-form">
          <div className="form-group">
            <label htmlFor="force-current-password">
              Current / Temporary Password
            </label>
            <input
              id="force-current-password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter your temporary or current password"
              autoComplete="current-password"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="force-new-password">New Password</label>
            <input
              id="force-new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min 8 chars, upper, lower & digit/symbol"
              autoComplete="new-password"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="force-confirm-password">Confirm New Password</label>
            <input
              id="force-confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your new password"
              autoComplete="new-password"
              required
            />
          </div>

          <button
            type="submit"
            className="primary-btn full-width"
            disabled={submitting}
          >
            {submitting ? "Updating Password..." : "Update Password & Continue"}
          </button>

          <button
            type="button"
            className="secondary-btn full-width"
            onClick={onLogout}
            disabled={submitting}
          >
            Sign Out
          </button>
        </form>
      </div>
    </div>
  );
}
