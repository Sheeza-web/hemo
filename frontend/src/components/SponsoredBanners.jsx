import React, { useEffect, useState } from "react";
import { apiRequest } from "../api/client.js";
import { IconCheck } from "./Icons.jsx";

function getOrCreateAdSessionId() {
  const key = "hemo_ad_session_id";
  try {
    let existing = window.sessionStorage.getItem(key);
    if (!existing) {
      existing =
        typeof window.crypto?.randomUUID === "function"
          ? window.crypto.randomUUID()
          : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem(key, existing);
    }
    return existing;
  } catch {
    return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function SponsoredBanners() {
  const [ads, setAds] = useState([]);
  const [clickedId, setClickedId] = useState(null);
  const [sessionId] = useState(() => getOrCreateAdSessionId());

  useEffect(() => {
    apiRequest("/api/ads?placement=sidebar")
      .then((data) => {
        const list = data.ads || [];
        setAds(list);
        list.forEach((ad) => {
          apiRequest(`/api/ads/${ad.id}/impression`, {
            method: "POST",
            body: { session_id: sessionId },
          }).catch(() => {});
        });
      })
      .catch(() => {});
  }, [sessionId]);

  if (ads.length === 0) return null;

  const handleAdClick = (ad) => {
    setClickedId(ad.id);
    apiRequest(`/api/ads/${ad.id}/click`, {
      method: "POST",
      body: { session_id: sessionId },
    }).catch(() => {});
  };

  return (
    <aside className="sponsored-sidebar" aria-label="Sponsored Healthcare Partner Banners">
      <div className="sponsored-header">
        <div>
          <span className="eyebrow">HEALTHCARE PARTNERS</span>
          <h3>Specialist Directory</h3>
        </div>
        <span className="sponsored-tag">Sponsored</span>
      </div>
      <div className="sponsored-list">
        {ads.map((ad) => (
          <article key={ad.id} className="sponsored-card">
            <div className="sponsored-meta">
              <span className="sponsored-specialty">{ad.specialty || "Medical Specialist"}</span>
              {ad.subtitle && <span className="sponsored-org">{ad.subtitle}</span>}
            </div>
            <strong className="sponsored-name">{ad.title}</strong>
            {ad.target_url ? (
              <a
                href={ad.target_url}
                target="_blank"
                rel="noopener noreferrer"
                className="secondary-btn small wide"
                onClick={() => handleAdClick(ad)}
              >
                {clickedId === ad.id ? (
                  <>
                    <IconCheck size={14} />
                    <span>Opened</span>
                  </>
                ) : (
                  <span>Visit Website</span>
                )}
              </a>
            ) : (
              <button
                type="button"
                className="secondary-btn small wide"
                onClick={() => handleAdClick(ad)}
              >
                {clickedId === ad.id ? (
                  <>
                    <IconCheck size={14} />
                    <span>Interest Noted</span>
                  </>
                ) : (
                  <span>Learn More</span>
                )}
              </button>
            )}
          </article>
        ))}
      </div>
    </aside>
  );
}
