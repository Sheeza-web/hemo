import React from "react";
import { PageTitle } from "../components/CommonUI.jsx";

export function PrivacyNoticePage({ onNavigate }) {
  return (
    <>
      <PageTitle
        title="Privacy Notice & Data Protection"
        subtitle="How HEMO protects donor and patient information (SRS 6.3 / NFR-13)"
      />

      <div className="location-callout" style={{ marginTop: 0 }}>
        <div>
          <strong>Coordination Platform — Not a Public Directory</strong>
          <span>
            HEMO minimizes personal data exposure. Donor phone numbers and exact
            coordinates are never exposed in public or patient donor lists.
          </span>
        </div>
      </div>

      <div className="content-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>What Donors Share & When</h2>
              <p>Consent-based disclosure lifecycle</p>
            </div>
          </div>
          <div className="detail-row">
            <span>Discovery & Matching</span>
            <strong>Initials / first name, blood group, area, and distance band only</strong>
          </div>
          <div className="detail-row">
            <span>Phone Number</span>
            <strong>Hidden until the donor explicitly accepts a request</strong>
          </div>
          <div className="detail-row">
            <span>Exact Coordinates</span>
            <strong>Used server-side for distance calculation only; never returned to clients</strong>
          </div>
          <div className="detail-row">
            <span>Verification & Cooldown</span>
            <strong>Admin verification and 90-day donation cooldown protect donor safety</strong>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Clinical & Legal Notice</h2>
              <p>Important pre-deployment disclaimer</p>
            </div>
          </div>
          <p style={{ fontSize: "14px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
            HEMO is a blood donation coordination platform. It does not perform
            medical screening, blood typing, or cross-matching. Final medical
            eligibility and transfusion safety are determined exclusively by
            qualified hospital and blood bank personnel.
          </p>
          {onNavigate && (
            <button
              className="primary-btn small"
              style={{ marginTop: "10px" }}
              onClick={() => onNavigate("home")}
            >
              Back to Dashboard
            </button>
          )}
        </section>
      </div>
    </>
  );
}
