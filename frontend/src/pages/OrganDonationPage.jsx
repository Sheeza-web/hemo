import React from "react";
import { PageTitle } from "../components/CommonUI.jsx";

export function OrganDonationPage({ onNavigate }) {
  return (
    <>
      <PageTitle
        title="Organ Donation Awareness & Information"
        subtitle="Educational guide on deceased and living organ donation, legal consent, and hospital coordination"
      />

      <div className="location-callout" style={{ marginTop: 0 }}>
        <span>⚕</span>
        <div>
          <strong>Informational Resource Only (SRS FR-34–36 / NFR-08)</strong>
          <span>
            HEMO provides educational awareness on organ donation. HEMO does not register, match,
            or process organ transplants. All clinical evaluations and legal consents are handled
            strictly by authorized transplant hospitals and regulatory authorities.
          </span>
        </div>
      </div>

      <div className="content-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>How Organ Donation Works</h2>
              <p>Key medical and ethical principles</p>
            </div>
          </div>
          <div className="detail-row">
            <span>Living Donation</span>
            <strong>Kidney or partial liver from a medically screened, consenting adult</strong>
          </div>
          <div className="detail-row">
            <span>Deceased Donation</span>
            <strong>Corneas, kidneys, liver, heart, and lungs after brain-death certification</strong>
          </div>
          <div className="detail-row">
            <span>Family Consent</span>
            <strong>Inform your family of your donor pledge so your wishes are honored</strong>
          </div>
          <div className="detail-row" style={{ borderBottom: 0 }}>
            <span>No Commercial Exchange</span>
            <strong>Ethical organ donation is strictly voluntary and non-commercial</strong>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Official Registration & Next Steps</h2>
              <p>Verified clinical pathways in Pakistan</p>
            </div>
          </div>
          <p style={{ color: "#526071", fontSize: "14px", lineHeight: 1.6 }}>
            If you wish to pledge your organs or learn about living-donor evaluation, consult a
            licensed transplant center or the Human Organ Transplant Authority (HOTA) / Sindh
            Institute of Urology and Transplantation (SIUT) / local tertiary teaching hospital.
          </p>
          <ul style={{ color: "#526071", fontSize: "14px", lineHeight: 1.7, paddingLeft: "18px" }}>
            <li>Discuss your decision with your primary physician and immediate family.</li>
            <li>Carry an official donor pledge card issued by an accredited transplant authority.</li>
            <li>Never rely on unverified intermediaries for organ or blood coordination.</li>
          </ul>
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
