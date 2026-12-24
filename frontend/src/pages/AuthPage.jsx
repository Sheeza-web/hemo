import React, { useState } from "react";
import { apiRequest } from "../api/client.js";
import { ErrorAlert, Logo, SuccessAlert } from "../components/CommonUI.jsx";

export function AuthPage({ onLoginSuccess }) {
  const [isRegister, setIsRegister] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [emailOrPhone, setEmailOrPhone] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regRole, setRegRole] = useState("patient");
  const [regBlood, setRegBlood] = useState("B+");
  const [regLocation, setRegLocation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    setInfoMessage("");
    setLoading(true);
    try {
      const data = await apiRequest("/api/auth/login", {
        method: "POST",
        body: { identifier: emailOrPhone, password },
      });
      onLoginSuccess(data.user, data.token);
    } catch (err) {
      setError(err.message || "Failed to login. Please check credentials.");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError("");
    setInfoMessage("");
    setLoading(true);
    try {
      const payload = {
        name,
        email: emailOrPhone,
        phone: regPhone,
        password,
        role: regRole,
        ...(regRole === "donor"
          ? {
              blood_group: regBlood,
              area_name: regLocation || null,
            }
          : {}),
      };
      const data = await apiRequest("/api/auth/register", {
        method: "POST",
        body: payload,
      });
      onLoginSuccess(data.user, data.token);
    } catch (err) {
      setError(err.message || "Failed to register. Please check input.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setError("");
    setInfoMessage("");
    setLoading(true);
    try {
      const data = await apiRequest("/api/auth/forgot-password", {
        method: "POST",
        body: { identifier: emailOrPhone },
      });
      setInfoMessage(data.message);
    } catch (err) {
      setError(err.message || "Failed to submit password reset request.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <Logo />
        <h1>
          {showForgot ? "Reset Password" : isRegister ? "Create Account" : "Sign In to HEMO"}
        </h1>
        <p className="muted">
          {showForgot
            ? "Enter your email or phone to notify an administrator"
            : isRegister
            ? "Register as a Patient or Donor on one shared account"
            : "Access your clinical coordination workspace"}
        </p>

        <ErrorAlert message={error} onDismiss={() => setError("")} />
        <SuccessAlert message={infoMessage} onDismiss={() => setInfoMessage("")} />

        {showForgot ? (
          <form onSubmit={handleForgotPassword}>
            <label>
              Email or Phone Number <span className="required-star">*</span>
            </label>
            <input
              required
              placeholder="e.g. sara.khan@hemo.local or 03001110001"
              value={emailOrPhone}
              onChange={(e) => setEmailOrPhone(e.target.value)}
            />
            <button
              className="primary-btn wide"
              style={{ marginTop: "16px" }}
              disabled={loading}
            >
              {loading ? "Submitting..." : "Request Password Reset"}
            </button>
            <button
              type="button"
              className="secondary-btn wide"
              style={{ marginTop: "10px" }}
              onClick={() => {
                setShowForgot(false);
                setError("");
                setInfoMessage("");
              }}
            >
              Back to Sign In
            </button>
          </form>
        ) : isRegister ? (
          <form onSubmit={handleRegister}>
            <label>
              Full Name <span className="required-star">*</span>
            </label>
            <input
              required
              placeholder="e.g. Sara Khan"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <label>
              Email Address <span className="required-star">*</span>
            </label>
            <input
              required
              type="email"
              placeholder="e.g. sara@example.com"
              value={emailOrPhone}
              onChange={(e) => setEmailOrPhone(e.target.value)}
            />
            <label>
              Phone Number <span className="required-star">*</span>
            </label>
            <input
              required
              placeholder="e.g. 03001234567"
              value={regPhone}
              onChange={(e) => setRegPhone(e.target.value)}
            />
            <label>
              Password <span className="required-star">*</span>
            </label>
            <input
              required
              minLength={8}
              type="password"
              placeholder="Minimum 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <label>
              Initial Account Mode <span className="required-star">*</span>
            </label>
            <select value={regRole} onChange={(e) => setRegRole(e.target.value)}>
              <option value="patient">Patient (Request blood & coordinate)</option>
              <option value="donor">Donor (Donate blood & respond to alerts)</option>
            </select>
            <p className="muted" style={{ fontSize: "12px", marginTop: "6px" }}>
              Hospitals, Blood Banks, and NGOs are provisioned by a system administrator.
            </p>

            {regRole === "donor" && (
              <>
                <label>
                  Blood Group <span className="required-star">*</span>
                </label>
                <select value={regBlood} onChange={(e) => setRegBlood(e.target.value)}>
                  <option>A+</option>
                  <option>A-</option>
                  <option>B+</option>
                  <option>B-</option>
                  <option>O+</option>
                  <option>O-</option>
                  <option>AB+</option>
                  <option>AB-</option>
                </select>
                <label>City / Area</label>
                <input
                  value={regLocation}
                  onChange={(e) => setRegLocation(e.target.value)}
                  placeholder="e.g. University Town, Peshawar"
                />
                <label className="check" style={{ marginTop: "12px", fontSize: "12px", lineHeight: 1.4 }}>
                  <input type="checkbox" required />
                  <span>
                    I consent to share my blood group, area, and distance band for
                    matching. My phone number is shared with the requester and
                    hospital only after I accept a request.
                  </span>
                </label>
              </>
            )}

            <button
              className="primary-btn wide"
              style={{ marginTop: "18px" }}
              disabled={loading}
            >
              {loading ? "Creating Account..." : "Create Account"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin}>
            <label>
              Email or Phone Number <span className="required-star">*</span>
            </label>
            <input
              required
              placeholder="Email or phone number"
              value={emailOrPhone}
              onChange={(e) => setEmailOrPhone(e.target.value)}
            />
            <label>
              Password <span className="required-star">*</span>
            </label>
            <input
              required
              type="password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="form-row">
              <label className="check">
                <input type="checkbox" defaultChecked /> Remember session
              </label>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setShowForgot(true);
                  setError("");
                  setInfoMessage("");
                }}
              >
                Forgot password?
              </button>
            </div>
            <button className="primary-btn wide" disabled={loading}>
              {loading ? "Signing In..." : "Sign In"}
            </button>
          </form>
        )}

        <p className="switch-text">
          {isRegister ? (
            <>
              Already have an account?{" "}
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setIsRegister(false);
                  setShowForgot(false);
                  setError("");
                }}
              >
                Sign In
              </button>
            </>
          ) : (
            <>
              New to HEMO?{" "}
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setIsRegister(true);
                  setShowForgot(false);
                  setError("");
                }}
              >
                Register Account
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
