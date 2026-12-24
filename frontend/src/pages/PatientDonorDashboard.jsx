import React, { useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import {
  EmptyState,
  ErrorAlert,
  LoadingState,
  LocationCoverageCard,
  PageTitle,
  Stat,
  StatusBadge,
} from "../components/CommonUI.jsx";
import {
  IconCheck,
  IconDroplet,
  IconMapPin,
  IconPlusCircle,
  IconRefresh,
} from "../components/Icons.jsx";
import { t } from "../i18n/translations.js";

export function PatientDonorHome({
  nav,
  role,
  lang = "en",
  user,
  donors,
  requests,
  userCoords,
  radius,
  onDetectLocation,
}) {
  const activeRequests = requests.filter((r) => r.status === "Active");
  const bloodGroupDisplay = user?.donor_profile?.blood_group || "Not Set";

  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">{t(lang, "heroEyebrow")}</span>
          <h1>
            {t(lang, "heroHello")}, {user?.name || "Member"}
          </h1>
          <p>
            {t(lang, "heroSubtitle")} (
            <strong style={{ textTransform: "capitalize" }}>
              {role.replace("_", " ")} Mode
            </strong>
            )
          </p>
        </div>
        <div className="hero-actions">
          <button className="primary-btn" onClick={() => nav("request")}>
            <IconPlusCircle size={16} />
            <span>{t(lang, "btnRequestBlood")}</span>
          </button>
          <button className="secondary-btn" onClick={() => nav("nearby")}>
            <IconMapPin size={16} />
            <span>{t(lang, "btnFindDonors")}</span>
          </button>
        </div>
      </section>

      <section className="stat-grid">
        <Stat
          title={t(lang, "statRegisteredDonors")}
          value={String(donors.length)}
          sub="Live verified & active pool"
        />
        <Stat
          title={t(lang, "statActiveRequests")}
          value={String(activeRequests.length)}
          sub={`${requests.length} total visible requests`}
        />
        <Stat
          title={t(lang, "statBloodGroup")}
          value={bloodGroupDisplay}
          sub={role === "donor" ? "Active Donor Mode" : "Patient Mode"}
        />
      </section>

      <div className="content-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Nearby Donors</h2>
              <p>Real-time donor availability from MySQL</p>
            </div>
            <button className="text-btn" onClick={() => nav("nearby")}>
              View All ({donors.length})
            </button>
          </div>
          <LocationCoverageCard
            userCoords={userCoords}
            radius={radius}
            donorsCount={donors.length}
            onDetectLocation={onDetectLocation}
          />
          <div>
            {donors.slice(0, 4).map((d) => (
              <div className="donor-row" key={d.id}>
                <div className="initials">{d.initials}</div>
                <div>
                  <strong>{d.display_name}</strong>
                  <span>
                    {d.blood} · {d.distance_band} ({d.location})
                  </span>
                </div>
                <StatusBadge status={d.available ? "Available" : "Unavailable"} />
              </div>
            ))}
            {donors.length === 0 && (
              <EmptyState title="No donors registered yet" />
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Recent Blood Requests</h2>
              <p>Live requests with unique tracking codes</p>
            </div>
            <button className="text-btn" onClick={() => nav("requests_list")}>
              View All
            </button>
          </div>
          {requests.slice(0, 4).map((r) => (
            <div className="request-card" key={r.id}>
              <div className="blood-badge">{r.blood_group}</div>
              <div className="request-info">
                <strong>
                  {r.request_code} · {r.units_needed} unit
                  {r.units_needed > 1 ? "s" : ""} ({r.urgency})
                </strong>
                <span>
                  {r.facility_name || r.area_name || "Location not specified"}
                </span>
                <span>
                  Requester: {r.patient_name}
                  {r.patient_phone ? ` · ${r.patient_phone}` : ""}
                </span>
              </div>
              <StatusBadge status={r.status} />
            </div>
          ))}
          {requests.length === 0 && (
            <EmptyState
              title="No blood requests yet"
              description="Create a new request to coordinate compatible donors."
            />
          )}
        </section>
      </div>
    </>
  );
}

export function NearbyDonorsPage({
  donors,
  allDonorsCount,
  bloodGroup,
  setBloodGroup,
  radius,
  setRadius,
  loading,
  error,
  userCoords,
  onDetectLocation,
  onRefresh,
}) {
  return (
    <>
      <PageTitle
        title="Nearby Compatible Donors"
        subtitle="Verified and available donors from MySQL with server-side Haversine distance"
        actions={
          <button className="primary-btn small" onClick={onRefresh}>
            <IconRefresh size={14} />
            <span>Refresh Donors</span>
          </button>
        }
      />

      <div className="filter-bar">
        <label>
          Blood Group
          <select value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)}>
            <option value="">All Blood Groups</option>
            <option value="A+">A+</option>
            <option value="A-">A-</option>
            <option value="B+">B+</option>
            <option value="B-">B-</option>
            <option value="O+">O+</option>
            <option value="O-">O-</option>
            <option value="AB+">AB+</option>
            <option value="AB-">AB-</option>
          </select>
        </label>
        <label>
          Search Radius
          <select value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
            <option value="5">5 km</option>
            <option value="10">10 km</option>
            <option value="15">15 km</option>
            <option value="30">30 km</option>
            <option value="100">100 km (Wide)</option>
          </select>
        </label>
        <button type="button" className="secondary-btn small" onClick={onDetectLocation}>
          <IconMapPin size={14} />
          <span>{userCoords ? "Update GPS Location" : "Use My GPS Location"}</span>
        </button>
      </div>

      <ErrorAlert message={error} />
      {loading && <LoadingState message="Loading donors from database..." />}

      <div className="content-grid">
        <section className="panel">
          <LocationCoverageCard
            userCoords={userCoords}
            radius={radius}
            donorsCount={donors.length}
            onDetectLocation={onDetectLocation}
          />
          <p className="muted" style={{ fontSize: "13px", margin: "8px 0 0" }}>
            Showing {donors.length} of {allDonorsCount} registered donor(s).
          </p>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Donor Directory</h2>
              <p>Only real stored coordinates are used for distance sorting</p>
            </div>
          </div>
          {donors.length === 0 && !loading ? (
            <EmptyState
              title="No matching donors"
              description="Try expanding your search radius or clearing the blood group filter."
            />
          ) : (
            donors.map((d) => (
              <div className="donor-card" key={d.id}>
                <div className="initials">{d.initials}</div>
                <div className="donor-main">
                  <strong>{d.display_name}</strong>
                  <span>
                    {d.blood} · {d.location}
                  </span>
                  <span>{d.distance_band}</span>
                </div>
                <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                  <StatusBadge status={d.verified ? "Verified" : "Unverified"} />
                  <StatusBadge status={d.available ? "Available" : "Unavailable"} />
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </>
  );
}

export function RequestFormPage({
  bloodGroup,
  setBloodGroup,
  onRequestCreated,
  recentCreatedRequest,
  nav,
}) {
  const [units, setUnits] = useState(1);
  const [facilities, setFacilities] = useState([]);
  const [selectedFacilityId, setSelectedFacilityId] = useState("");
  const [hospitalCustom, setHospitalCustom] = useState("");
  const [priority, setPriority] = useState("Urgent");
  const [locationName, setLocationName] = useState("");
  const [coords, setCoords] = useState({ latitude: null, longitude: null });
  const [locStatus, setLocStatus] = useState("");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [activeCreatedReq, setActiveCreatedReq] = useState(recentCreatedRequest);
  const [matchedDonors, setMatchedDonors] = useState([]);
  const [matchDisclaimer, setMatchDisclaimer] = useState("");
  const [matchingLoading, setMatchingLoading] = useState(false);

  useEffect(() => {
    apiRequest("/api/requests/facilities")
      .then((data) => {
        if (Array.isArray(data?.facilities)) {
          setFacilities(data.facilities);
          if (data.facilities.length > 0) {
            setSelectedFacilityId(String(data.facilities[0].id));
          }
        }
      })
      .catch(() => {});
  }, []);

  const handleUseBrowserLocation = () => {
    if (!navigator.geolocation) {
      setLocStatus("Geolocation is not supported by your browser.");
      return;
    }
    setLocStatus("Detecting location...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        });
        setLocStatus("Location coordinates captured.");
      },
      () => {
        setLocStatus("Location permission denied. Enter your city/area manually.");
      }
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError("");

    try {
      const areaCombined =
        locationName.trim() || hospitalCustom.trim() || null;
      const payload = {
        blood_group: bloodGroup,
        units_needed: parseInt(units, 10) || 1,
        urgency: priority,
        facility_id: selectedFacilityId ? Number(selectedFacilityId) : null,
        area_name: areaCombined,
        latitude: coords.latitude,
        longitude: coords.longitude,
        notes: notes.trim() || null,
      };

      const data = await apiRequest("/api/requests", {
        method: "POST",
        body: payload,
      });

      setActiveCreatedReq(data.request);
      onRequestCreated(data.request);
      setMatchedDonors(data.matching?.donors || []);
      setMatchDisclaimer(data.matching?.disclaimer || "");
      setSubmitError("");
    } catch (err) {
      setSubmitError(err.message || "Failed to save blood request.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <PageTitle
        title="Request Blood"
        subtitle="Create a verified blood request with a unique tracking code and server-side matching"
      />
      <section className="form-panel">
        {activeCreatedReq ? (
          <div className="success-box">
            <div className="success-icon">
              <IconCheck size={24} />
            </div>
            <h2>Request {activeCreatedReq.request_code} Submitted</h2>
            <p className="muted">
              Request for <strong>{activeCreatedReq.units_needed} unit(s)</strong>{" "}
              of <strong>{activeCreatedReq.blood_group}</strong> (Priority:{" "}
              <strong>{activeCreatedReq.urgency}</strong>) at{" "}
              <strong>
                {activeCreatedReq.facility_name ||
                  activeCreatedReq.area_name ||
                  "Specified location"}
              </strong>{" "}
              returned status: <StatusBadge status={activeCreatedReq.status} />{" "}
              <StatusBadge
                status={
                  activeCreatedReq.verification_status === "verified"
                    ? "Verified"
                    : activeCreatedReq.verification_status === "flagged"
                    ? "Flagged"
                    : "Pending Hospital Confirmation"
                }
              />
            </p>

            <div
              style={{
                marginTop: "20px",
                padding: "16px",
                background: "var(--bg)",
                borderRadius: "12px",
                border: "1px solid var(--border)",
                textAlign: "start",
              }}
            >
              <h3 style={{ margin: "0 0 8px", fontSize: "15px" }}>
                Compatible Donors (Server-Side Matching)
              </h3>
              {activeCreatedReq.verification_status !== "verified" ? (
                <p className="muted" style={{ fontSize: "13px", margin: 0 }}>
                  Your request is queued for hospital or administrator confirmation.
                  Compatible donors will be notified automatically once confirmed.
                </p>
              ) : matchingLoading ? (
                <LoadingState message="Finding compatible donors..." />
              ) : matchedDonors.length > 0 ? (
                matchedDonors.map((md) => (
                  <div
                    key={md.donor_profile_id}
                    className="detail-row"
                    style={{ fontSize: "13px" }}
                  >
                    <div>
                      <strong>{md.display_name}</strong> ({md.blood_group}
                      {md.exact_match ? " · Exact" : " · Compatible"})
                      <div className="muted" style={{ fontSize: "12px" }}>
                        {md.area_name || "Area not set"} · Contact hidden until donor accepts
                      </div>
                    </div>
                    <div style={{ textAlign: "end" }}>
                      <strong>{md.distance_band}</strong>
                      <div>
                        <StatusBadge
                          status={md.is_verified ? "Verified" : "Unverified"}
                        />
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <p className="muted" style={{ fontSize: "13px", margin: 0 }}>
                  No available compatible donors found right now.
                </p>
              )}
              {matchDisclaimer && (
                <p className="muted" style={{ fontSize: "11px", margin: "10px 0 0" }}>
                  {matchDisclaimer}
                </p>
              )}
            </div>

            <div
              style={{
                display: "flex",
                gap: "12px",
                justifyContent: "center",
                marginTop: "20px",
                flexWrap: "wrap",
              }}
            >
              <button className="primary-btn" onClick={() => nav("requests_list")}>
                View Active Requests
              </button>
              <button
                className="secondary-btn"
                onClick={() => {
                  setActiveCreatedReq(null);
                  setNotes("");
                }}
              >
                Create Another Request
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <ErrorAlert message={submitError} onDismiss={() => setSubmitError("")} />
            <div className="form-grid">
              <label>
                <span>
                  Blood Group Needed <span className="required-star">*</span>
                </span>
                <select
                  required
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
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
                  Required Units <span className="required-star">*</span>
                </span>
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={units}
                  onChange={(e) => setUnits(e.target.value)}
                  required
                />
              </label>
              <label className="span-2">
                <span>
                  Hospital / Verified Facility <span className="required-star">*</span>
                </span>
                <select
                  value={selectedFacilityId}
                  onChange={(e) => setSelectedFacilityId(e.target.value)}
                >
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.area_name || f.organization_name})
                    </option>
                  ))}
                  <option value="">Other / Custom Hospital Name</option>
                </select>
              </label>
              {!selectedFacilityId && (
                <label className="span-2">
                  <span>
                    Hospital Name <span className="required-star">*</span>
                  </span>
                  <input
                    required
                    placeholder="e.g. Lady Reading Hospital"
                    value={hospitalCustom}
                    onChange={(e) => setHospitalCustom(e.target.value)}
                  />
                </label>
              )}
              <label>
                <span>
                  Priority <span className="required-star">*</span>
                </span>
                <select
                  required
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="Normal">Normal</option>
                  <option value="Urgent">Urgent</option>
                  <option value="Emergency">Emergency (Critical)</option>
                </select>
              </label>
              <label>
                City / Location
                <input
                  placeholder="e.g. University Town, Peshawar"
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                />
              </label>
              <label className="span-2">
                Additional Clinical Notes
                <textarea
                  placeholder="Ward, patient reference, urgent contact details..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
            </div>
            <div className="location-callout" style={{ justifyContent: "space-between", flexWrap: "wrap", alignItems: "center" }}>
              <div>
                <strong>Optional Browser Geolocation</strong>
                <span>
                  {locStatus ||
                    "Capture your current coordinates or use the selected hospital's coordinates."}
                </span>
              </div>
              <button
                type="button"
                className="secondary-btn small"
                onClick={handleUseBrowserLocation}
              >
                <IconMapPin size={14} />
                <span>Use Current Location</span>
              </button>
            </div>
            <button className="primary-btn wide" disabled={isSubmitting}>
              <IconDroplet size={16} />
              <span>{isSubmitting ? "Submitting Request..." : "Submit Blood Request"}</span>
            </button>
          </form>
        )}
      </section>
    </>
  );
}

export function RequestsListPage({ requests, user, onRefresh, nav }) {
  const [updatingId, setUpdatingId] = useState(null);
  const [statusError, setStatusError] = useState("");
  const [matchesByReq, setMatchesByReq] = useState({});
  const [matchingReqId, setMatchingReqId] = useState(null);

  const handleFindMatches = async (reqId) => {
    setMatchingReqId(reqId);
    setStatusError("");
    try {
      const data = await apiRequest(`/api/matching/requests/${reqId}/run`, {
        method: "POST",
      });
      setMatchesByReq((prev) => ({
        ...prev,
        [reqId]: data,
      }));
    } catch (err) {
      setStatusError(err.message || "Failed to find matching donors.");
    } finally {
      setMatchingReqId(null);
    }
  };

  const handleUpdateStatus = async (reqId, newStatus) => {
    setUpdatingId(reqId);
    setStatusError("");
    try {
      await apiRequest(`/api/requests/${reqId}/status`, {
        method: "PATCH",
        body: { status: newStatus },
      });
      onRefresh();
    } catch (err) {
      setStatusError(err.message || "Failed to update request status.");
    } finally {
      setUpdatingId(null);
    }
  };

  const canManageRequest = (r) => {
    if (user?.is_admin) return true;
    if (r.patient_user_id === user?.id) return true;
    return (
      Array.isArray(user?.organizations) &&
      user.organizations.some(
        (o) => o.status === "verified" && o.id === r.organization_id
      )
    );
  };

  return (
    <>
      <PageTitle
        title="Blood Requests"
        subtitle="Live blood requests with unique tracking codes and status management"
        actions={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button className="primary-btn small" onClick={() => nav("request")}>
              <IconPlusCircle size={14} />
              <span>New Request</span>
            </button>
            <button className="secondary-btn small" onClick={onRefresh}>
              <IconRefresh size={14} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      <ErrorAlert message={statusError} onDismiss={() => setStatusError("")} />

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Requests Directory</h2>
            <p>{requests.length} request(s) visible to your account</p>
          </div>
        </div>
        {requests.length === 0 ? (
          <EmptyState
            title="No blood requests found"
            description="Create a new blood request to begin donor coordination."
          />
        ) : (
          requests.map((r) => (
            <div className="request-card" key={r.id}>
              <div className="blood-badge">{r.blood_group}</div>
              <div className="request-info">
                <strong>
                  {r.request_code} · {r.units_needed} unit
                  {r.units_needed > 1 ? "s" : ""} ({r.urgency})
                </strong>
                <span>
                  {r.facility_name || r.area_name || "Location not specified"}
                </span>
                <span>
                  Requester: <strong>{r.patient_name}</strong>
                  {r.patient_phone ? ` · ${r.patient_phone}` : ""}
                </span>
                {r.notes && (
                  <span style={{ fontStyle: "italic" }}>Notes: "{r.notes}"</span>
                )}
                <span style={{ fontSize: "11px" }}>
                  Created:{" "}
                  {r.created_at ? new Date(r.created_at).toLocaleString() : "—"}
                </span>

                <div
                  style={{
                    marginTop: "8px",
                    display: "flex",
                    gap: "8px",
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <StatusBadge status={r.status} />
                  <StatusBadge
                    status={
                      r.verification_status === "verified"
                        ? "Verified"
                        : r.verification_status === "flagged"
                        ? "Flagged"
                        : "Pending Hospital Confirmation"
                    }
                  />

                  {canManageRequest(r) && r.status === "Active" && (
                    <>
                      <button
                        className="secondary-btn small"
                        disabled={matchingReqId === r.id}
                        onClick={() => handleFindMatches(r.id)}
                      >
                        {matchingReqId === r.id ? "Matching..." : "Find Matching Donors"}
                      </button>
                      <button
                        className="primary-btn small"
                        disabled={updatingId === r.id}
                        onClick={() => handleUpdateStatus(r.id, "Fulfilled")}
                      >
                        {updatingId === r.id ? "Updating..." : "Mark Fulfilled"}
                      </button>
                      <button
                        className="text-btn"
                        disabled={updatingId === r.id}
                        onClick={() => handleUpdateStatus(r.id, "Cancelled")}
                      >
                        Cancel
                      </button>
                      <button
                        className="text-btn"
                        style={{ color: "var(--muted)" }}
                        disabled={updatingId === r.id}
                        onClick={() => handleUpdateStatus(r.id, "Closed")}
                      >
                        Close
                      </button>
                    </>
                  )}
                </div>

                {matchesByReq[r.id] && (
                  <div
                    style={{
                      marginTop: "12px",
                      padding: "12px",
                      background: "var(--bg)",
                      borderRadius: "10px",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <strong style={{ fontSize: "13px" }}>
                      Compatible Donors ({matchesByReq[r.id].donors?.length || 0})
                    </strong>
                    {matchesByReq[r.id].donors?.length > 0 ? (
                      matchesByReq[r.id].donors.map((md) => (
                        <div
                          key={md.donor_profile_id}
                          style={{
                            fontSize: "12px",
                            marginTop: "6px",
                            display: "flex",
                            justifyContent: "space-between",
                            gap: "8px",
                          }}
                        >
                          <span>
                            <strong>{md.display_name}</strong> ({md.blood_group}
                            {md.exact_match ? " · Exact" : " · Compatible"}) ·{" "}
                            {md.area_name || "Area N/A"} ·{" "}
                            {md.phone ? `Phone: ${md.phone}` : "Contact hidden until accepted"}
                          </span>
                          <strong>{md.distance_band}</strong>
                        </div>
                      ))
                    ) : (
                      <div className="muted" style={{ fontSize: "12px", marginTop: "4px" }}>
                        No available compatible donors found.
                      </div>
                    )}
                    <div className="muted" style={{ fontSize: "11px", marginTop: "8px" }}>
                      {matchesByReq[r.id].disclaimer}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </section>
    </>
  );
}
