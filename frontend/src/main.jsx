import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { apiRequest, getAuthToken } from "./api/client.js";
import { ErrorBoundary } from "./components/ErrorBoundary.jsx";
import { Logo, NavItem } from "./components/CommonUI.jsx";
import { SponsoredBanners } from "./components/SponsoredBanners.jsx";
import {
  IconActivity,
  IconBell,
  IconClipboard,
  IconClose,
  IconHeart,
  IconHome,
  IconHospital,
  IconMapPin,
  IconMenu,
  IconMessage,
  IconPlusCircle,
  IconShield,
  IconUser,
  IconUsers,
} from "./components/Icons.jsx";
import { AuthPage } from "./pages/AuthPage.jsx";
import { ForcePasswordChangePage } from "./pages/ForcePasswordChangePage.jsx";
import {
  NearbyDonorsPage,
  PatientDonorHome,
  RequestFormPage,
  RequestsListPage,
} from "./pages/PatientDonorDashboard.jsx";
import { HospitalDashboard } from "./pages/HospitalDashboard.jsx";
import { BloodBankDashboard } from "./pages/BloodBankDashboard.jsx";
import { AdminDashboard } from "./pages/AdminDashboard.jsx";
import { NgoDashboard } from "./pages/NgoDashboard.jsx";
import { NotificationsPage } from "./pages/NotificationsPage.jsx";
import { ProfilePage } from "./pages/ProfilePage.jsx";
import { OrganDonationPage } from "./pages/OrganDonationPage.jsx";
import { AssistantPage } from "./pages/AssistantPage.jsx";
import { PrivacyNoticePage } from "./pages/PrivacyNoticePage.jsx";
import { getDirection, LANGUAGES, t } from "./i18n/translations.js";

function deriveUiRole(user) {
  if (!user) return "patient";
  if (user.role) return user.role;
  if (user.is_admin) return "admin";
  if (Array.isArray(user.organizations) && user.organizations.length > 0) {
    const firstOrg = user.organizations[0];
    if (firstOrg.type === "ngo") return "authorized_organization";
    return firstOrg.type;
  }
  return user.active_mode || "patient";
}

function getDefaultPageForRole(uiRole) {
  if (uiRole === "admin") return "admin_dashboard";
  if (uiRole === "hospital") return "hospital_portal";
  if (uiRole === "blood_bank") return "blood_bank";
  if (uiRole === "authorized_organization") return "org_portal";
  return "home";
}

function hasOrgType(user, type) {
  return (
    Array.isArray(user?.organizations) &&
    user.organizations.some(
      (org) => org.type === type && org.status === "verified"
    )
  );
}

function App() {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem("hemo_user");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [role, setRole] = useState(() => {
    try {
      const saved = localStorage.getItem("hemo_user");
      return saved ? deriveUiRole(JSON.parse(saved)) : "patient";
    } catch {
      return "patient";
    }
  });

  const [page, setPage] = useState(() => {
    try {
      const saved = localStorage.getItem("hemo_user");
      return saved
        ? getDefaultPageForRole(deriveUiRole(JSON.parse(saved)))
        : "home";
    } catch {
      return "home";
    }
  });

  const [bloodGroup, setBloodGroup] = useState("B+");
  const [radius, setRadius] = useState(15);
  const [donors, setDonors] = useState([]);
  const [donorsLoading, setDonorsLoading] = useState(false);
  const [donorsError, setDonorsError] = useState("");
  const [userCoords, setUserCoords] = useState(null);
  const [requests, setRequests] = useState([]);
  const [recentCreatedRequest, setRecentCreatedRequest] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lang, setLang] = useState(() => {
    try {
      const savedUser = localStorage.getItem("hemo_user");
      if (savedUser) {
        const parsed = JSON.parse(savedUser);
        if (parsed?.preferred_language) return parsed.preferred_language;
      }
      return localStorage.getItem("hemo_lang") || "en";
    } catch {
      return "en";
    }
  });

  useEffect(() => {
    document.documentElement.dir = getDirection(lang);
    document.documentElement.lang = lang;
    localStorage.setItem("hemo_lang", lang);
  }, [lang]);

  useEffect(() => {
    if (user) {
      setRole(deriveUiRole(user));
      if (user.preferred_language) {
        setLang(user.preferred_language);
      }
    }
  }, [user]);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) return;
    apiRequest("/api/auth/me")
      .then((data) => {
        if (data?.user) {
          setUser(data.user);
          setRole(deriveUiRole(data.user));
          localStorage.setItem("hemo_user", JSON.stringify(data.user));
        }
      })
      .catch((err) => {
        if (err.status === 401 || err.status === 403) {
          setUser(null);
          localStorage.removeItem("hemo_user");
          localStorage.removeItem("hemo_token");
        }
      });
  }, []);

  const fetchDonors = async (coordsOverride = userCoords) => {
    if (!getAuthToken()) {
      setDonors([]);
      return;
    }
    setDonorsLoading(true);
    setDonorsError("");
    try {
      const qs = new URLSearchParams();
      if (
        coordsOverride?.latitude != null &&
        coordsOverride?.longitude != null
      ) {
        qs.set("lat", String(coordsOverride.latitude));
        qs.set("lon", String(coordsOverride.longitude));
      }
      const query = qs.toString();
      const data = await apiRequest(`/api/donors${query ? `?${query}` : ""}`);
      if (data.success && Array.isArray(data.donors)) {
        const formatted = data.donors.map((d) => {
          const label = d.display_name || "Donor";
          const initials = label
            .split(" ")
            .map((n) => n[0])
            .join("")
            .slice(0, 2)
            .toUpperCase();
          return {
            id: d.id,
            display_name: label,
            blood: d.blood_group,
            location: d.area_name || "Location not set",
            available: Boolean(d.is_available),
            verified: Boolean(d.is_verified),
            distance_band: d.distance_band || "Location unavailable",
            initials,
          };
        });
        setDonors(formatted);
      }
    } catch (err) {
      setDonorsError(err.message || "Could not retrieve donors.");
    } finally {
      setDonorsLoading(false);
    }
  };

  const handleDetectUserLocation = () => {
    if (!navigator.geolocation) {
      setDonorsError("Browser geolocation is not supported.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextCoords = {
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        };
        setUserCoords(nextCoords);
        fetchDonors(nextCoords);
      },
      () => {
        setDonorsError(
          "Location permission denied. Showing donors without distance filtering."
        );
      }
    );
  };

  const fetchRequests = async () => {
    if (!getAuthToken()) {
      setRequests([]);
      return;
    }
    try {
      const data = await apiRequest("/api/requests");
      if (data.success && Array.isArray(data.requests)) {
        setRequests(data.requests);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (user) {
      fetchDonors();
      fetchRequests();
    } else {
      setDonors([]);
      setRequests([]);
    }
  }, [user?.id]);

  const handleUserUpdate = (updatedUser) => {
    setUser(updatedUser);
    setRole(deriveUiRole(updatedUser));
    localStorage.setItem("hemo_user", JSON.stringify(updatedUser));
  };

  const handleLoginSuccess = (userData, token) => {
    const nextRole = deriveUiRole(userData);
    setUser(userData);
    setRole(nextRole);
    setPage(getDefaultPageForRole(nextRole));
    localStorage.setItem("hemo_user", JSON.stringify(userData));
    if (token) localStorage.setItem("hemo_token", token);
  };

  const handleLogout = () => {
    setUser(null);
    setRole("patient");
    localStorage.removeItem("hemo_user");
    localStorage.removeItem("hemo_token");
    setPage("home");
  };

  const filteredDonors = useMemo(() => {
    return donors.filter((d) => {
      const matchesRole = role === "patient" ? true : d.available;
      const matchesBlood = !bloodGroup || d.blood === bloodGroup;
      return matchesRole && matchesBlood;
    });
  }, [donors, role, bloodGroup]);

  const nav = (p) => {
    setPage(p);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const isAdmin = Boolean(user?.is_admin);
  const isHospitalMember = hasOrgType(user, "hospital");
  const isBloodBankMember = hasOrgType(user, "blood_bank");
  const isNgoMember = hasOrgType(user, "ngo");
  const isOrgAccount = isHospitalMember || isBloodBankMember || isNgoMember;

  const handleModeSwitch = async (nextMode) => {
    if (isAdmin || isOrgAccount) return;
    if (nextMode === "donor" && !user?.has_donor_profile) {
      nav("profile");
      return;
    }
    try {
      const data = await apiRequest("/api/account/mode", {
        method: "PATCH",
        body: { active_mode: nextMode },
      });
      if (data?.user) {
        handleUserUpdate(data.user);
      }
    } catch (err) {
      if (err?.data?.code === "DONOR_PROFILE_REQUIRED") {
        nav("profile");
      }
    }
  };

  const handleLanguageChange = async (nextLang) => {
    setLang(nextLang);
    if (!getAuthToken()) return;
    try {
      const data = await apiRequest("/api/account/language", {
        method: "PATCH",
        body: { preferred_language: nextLang },
      });
      if (data?.user) {
        handleUserUpdate(data.user);
      }
    } catch {
      // Keep local language selection
    }
  };

  if (!user) {
    return <AuthPage onLoginSuccess={handleLoginSuccess} />;
  }

  if (user.must_change_password) {
    return (
      <ForcePasswordChangePage
        user={user}
        onSuccess={handleUserUpdate}
        onLogout={handleLogout}
      />
    );
  }

  const navLinks = [];
  if (!isAdmin && !isOrgAccount) {
    navLinks.push(
      { key: "home", label: t(lang, "navHome"), icon: <IconHome /> },
      { key: "nearby", label: t(lang, "navNearby"), icon: <IconMapPin /> },
      { key: "request", label: t(lang, "navRequest"), icon: <IconPlusCircle /> },
      { key: "requests_list", label: t(lang, "navRequestsList"), icon: <IconClipboard /> }
    );
  }
  if (isHospitalMember || isAdmin) {
    navLinks.push({
      key: "hospital_portal",
      label: t(lang, "navHospital"),
      icon: <IconHospital />,
    });
  }
  if (isBloodBankMember || isAdmin) {
    navLinks.push({
      key: "blood_bank",
      label: t(lang, "navBloodBank"),
      icon: <IconActivity />,
    });
  }
  if (isAdmin) {
    navLinks.push({
      key: "admin_dashboard",
      label: t(lang, "navAdmin"),
      icon: <IconShield />,
    });
  }
  if (isNgoMember || isAdmin) {
    navLinks.push({
      key: "org_portal",
      label: t(lang, "navOrg"),
      icon: <IconUsers />,
    });
  }
  navLinks.push(
    { key: "notifications", label: t(lang, "navAlerts"), icon: <IconBell /> },
    { key: "organ_donation", label: t(lang, "navOrganInfo"), icon: <IconHeart /> },
    { key: "assistant", label: t(lang, "navAssistant"), icon: <IconMessage /> },
    { key: "privacy", label: "Privacy", icon: <IconShield /> },
    { key: "profile", label: t(lang, "navProfile"), icon: <IconUser /> }
  );

  const roleBadgeLabel =
    role === "admin"
      ? "Admin View"
      : role === "hospital"
      ? "Hospital View"
      : role === "blood_bank"
      ? "Blood Bank View"
      : role === "authorized_organization"
      ? "NGO / Org View"
      : null;

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary Navigation">
        <button
          type="button"
          className="sidebar-brand"
          onClick={() => nav(getDefaultPageForRole(role))}
        >
          <Logo />
        </button>
        <nav className="sidebar-nav">
          {navLinks.map((item) => (
            <button
              key={item.key}
              type="button"
              className={"sidebar-link " + (page === item.key ? "active" : "")}
              onClick={() => nav(item.key)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--text)" }}>
            {user.name}
          </div>
          <div style={{ fontSize: "11px", color: "var(--muted)" }}>
            {user.email}
          </div>
        </div>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="topbar-brand-mobile"
              onClick={() => nav(getDefaultPageForRole(role))}
            >
              <Logo compact />
            </button>
            <span className="topbar-context">
              {navLinks.find((n) => n.key === page)?.label || "HEMO"}
            </span>
          </div>

          <div className="top-actions">
            <select
              value={lang}
              onChange={(e) => handleLanguageChange(e.target.value)}
              className="select-pill"
              aria-label={t(lang, "languageLabel")}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>

            {roleBadgeLabel ? (
              <span className="role-pill role-pill-locked">{roleBadgeLabel}</span>
            ) : (
              <select
                value={role === "donor" ? "donor" : "patient"}
                onChange={(e) => handleModeSwitch(e.target.value)}
                className="select-pill"
                aria-label="Switch Patient or Donor mode"
              >
                <option value="patient">Patient Mode</option>
                <option value="donor">Donor Mode</option>
              </select>
            )}

            <button
              type="button"
              className="avatar-btn"
              onClick={() => nav("profile")}
              aria-label="Open Profile"
            >
              {user.name ? user.name[0].toUpperCase() : "U"}
            </button>

            <button
              type="button"
              className="hamburger-btn"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <IconClose size={18} /> : <IconMenu size={18} />}
            </button>
          </div>
        </header>

        {mobileMenuOpen && (
          <div
            className="mobile-drawer-backdrop"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div
              className="mobile-drawer"
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ marginBottom: "10px" }}>
                <Logo compact />
              </div>
              {navLinks.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={"sidebar-link " + (page === item.key ? "active" : "")}
                  onClick={() => nav(item.key)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <main className="main">
          <div className="workspace-layout">
            <div className="workspace-content">
              {page === "home" && !isAdmin && !isOrgAccount && (
                <PatientDonorHome
                  nav={nav}
                  role={role}
                  lang={lang}
                  user={user}
                  donors={donors}
                  requests={requests}
                  userCoords={userCoords}
                  radius={radius}
                  onDetectLocation={handleDetectUserLocation}
                />
              )}
              {page === "nearby" && !isAdmin && !isOrgAccount && (
                <NearbyDonorsPage
                  donors={filteredDonors}
                  allDonorsCount={donors.length}
                  bloodGroup={bloodGroup}
                  setBloodGroup={setBloodGroup}
                  radius={radius}
                  setRadius={setRadius}
                  loading={donorsLoading}
                  error={donorsError}
                  userCoords={userCoords}
                  onDetectLocation={handleDetectUserLocation}
                  onRefresh={() => fetchDonors()}
                />
              )}
              {page === "request" && !isAdmin && !isOrgAccount && (
                <RequestFormPage
                  bloodGroup={bloodGroup}
                  setBloodGroup={setBloodGroup}
                  onRequestCreated={(req) => {
                    setRecentCreatedRequest(req);
                    fetchRequests();
                  }}
                  recentCreatedRequest={recentCreatedRequest}
                  nav={nav}
                />
              )}
              {page === "requests_list" && !isAdmin && !isOrgAccount && (
                <RequestsListPage
                  requests={requests}
                  user={user}
                  onRefresh={fetchRequests}
                  nav={nav}
                />
              )}
              {page === "hospital_portal" && (isHospitalMember || isAdmin) && (
                <HospitalDashboard
                  user={user}
                  onRefreshRequests={fetchRequests}
                />
              )}
              {page === "blood_bank" && (isBloodBankMember || isAdmin) && (
                <BloodBankDashboard />
              )}
              {page === "admin_dashboard" && isAdmin && <AdminDashboard />}
              {page === "org_portal" && (isNgoMember || isAdmin) && (
                <NgoDashboard />
              )}
              {page === "notifications" && <NotificationsPage user={user} />}
              {page === "organ_donation" && (
                <OrganDonationPage onNavigate={nav} />
              )}
              {page === "privacy" && <PrivacyNoticePage onNavigate={nav} />}
              {page === "assistant" && <AssistantPage />}
              {page === "profile" && (
                <ProfilePage
                  user={user}
                  role={role}
                  onUserUpdate={handleUserUpdate}
                  onLogout={handleLogout}
                  onDonorUpdate={fetchDonors}
                />
              )}
            </div>
            <SponsoredBanners />
          </div>
        </main>

        <footer className="mobile-nav">
          {!isAdmin && !isOrgAccount ? (
            <>
              <NavItem
                label={t(lang, "navHome")}
                icon={<IconHome size={18} />}
                active={page === "home"}
                onClick={() => nav("home")}
              />
              <NavItem
                label={t(lang, "navNearby")}
                icon={<IconMapPin size={18} />}
                active={page === "nearby"}
                onClick={() => nav("nearby")}
              />
              <NavItem
                label={t(lang, "navRequest")}
                icon={<IconPlusCircle size={18} />}
                active={page === "request"}
                onClick={() => nav("request")}
              />
            </>
          ) : (
            <NavItem
              label={isAdmin ? "Admin" : "Portal"}
              icon={isAdmin ? <IconShield size={18} /> : <IconHospital size={18} />}
              active={page === getDefaultPageForRole(role)}
              onClick={() => nav(getDefaultPageForRole(role))}
            />
          )}
          <NavItem
            label={t(lang, "navAlerts")}
            icon={<IconBell size={18} />}
            active={page === "notifications"}
            onClick={() => nav("notifications")}
          />
          <NavItem
            label={t(lang, "navProfile")}
            icon={<IconUser size={18} />}
            active={page === "profile"}
            onClick={() => nav("profile")}
          />
        </footer>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
