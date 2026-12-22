/* ==========================================================================
   AtoZ TukGo — Visual UI/UX Prototype Interactivity
   (Sample data & visual simulations only — no backend, GPS, or auth yet)
   ========================================================================== */

(() => {
  "use strict";

  const SRI_LANKA_CENTER = [7.8731, 80.7718];
  const SRI_LANKA_OVERVIEW_ZOOM = 7;
  const CUSTOMER_FOCUS_ZOOM = 15;
  const POLL_INTERVAL_MS = 10000;

  let homeHasCoords = false;
  let homeCustomerLat = null;
  let homeCustomerLng = null;
  let homeRadiusMeters = 5000;
  let homeDrivers = [];
  let selectedDriverId = null;
  let homePollTimer = null;
  let homeLeafletMap = null;
  let homeCustomerMarker = null;
  const homeDriverMarkers = new Map();

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDistance(meters) {
    if (typeof meters !== "number" || !Number.isFinite(meters)) return "Distance unavailable";
    if (meters < 1000) return `${Math.round(meters)} m away`;
    return `${(meters / 1000).toFixed(1)} km away`;
  }

  function formatShortDist(meters) {
    if (typeof meters !== "number" || !Number.isFinite(meters)) return "";
    if (meters < 1000) return `${Math.round(meters)}m`;
    return `${(meters / 1000).toFixed(1)} km`;
  }

  function toTelHref(phone) {
    const clean = String(phone || "").replace(/[^\d+]/g, "");
    return `tel:${clean}`;
  }

  /* ------------------------------------------------------------------------
     Mobile Navigation Drawer
     ------------------------------------------------------------------------ */
  const mobileMenuBtn = document.getElementById("mobileMenuBtn");
  const mobileDrawer = document.getElementById("mobileDrawer");

  function setDrawerOpen(open) {
    if (!mobileMenuBtn || !mobileDrawer) return;
    mobileDrawer.classList.toggle("is-open", open);
    mobileMenuBtn.setAttribute("aria-expanded", String(open));
    mobileDrawer.setAttribute("aria-hidden", String(!open));
    document.body.style.overflow = open ? "hidden" : "";
  }

  if (mobileMenuBtn && mobileDrawer) {
    mobileMenuBtn.addEventListener("click", () => {
      const isOpen = mobileDrawer.classList.contains("is-open");
      setDrawerOpen(!isOpen);
    });

    mobileDrawer.querySelectorAll(".mobile-nav-link").forEach((link) => {
      link.addEventListener("click", () => setDrawerOpen(false));
    });
  }

  /* ------------------------------------------------------------------------
     Real Interactive Sri Lanka OpenStreetMap (#find-tuk on Homepage)
     ------------------------------------------------------------------------ */
  function ensureHomeLeafletMap() {
    if (homeLeafletMap) return homeLeafletMap;
    const container = document.getElementById("homeSriLankaLeafletMap");
    if (!container || typeof window.L === "undefined") return null;

    homeLeafletMap = window.L.map(container, {
      center: SRI_LANKA_CENTER,
      zoom: SRI_LANKA_OVERVIEW_ZOOM,
      minZoom: 6,
      maxZoom: 19,
      zoomControl: true,
    });

    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(homeLeafletMap);

    return homeLeafletMap;
  }

  function buildHomeCustomerIcon() {
    return window.L.divIcon({
      className: "atoz-leaflet-div-icon",
      html: `
        <div class="pin-customer">
          <div class="pin-customer-pulse"><div class="pin-customer-dot"></div></div>
          <div class="pin-customer-label">📍 YOU</div>
        </div>
      `,
      iconSize: [64, 68],
      iconAnchor: [32, 22],
    });
  }

  function buildHomeDriverIcon(driver, isSelected) {
    const label = `${escapeHtml(driver.name)} • ${formatShortDist(driver.distanceMeters)}`;
    return window.L.divIcon({
      className: "atoz-leaflet-div-icon",
      html: `
        <button type="button" class="pin-tuk-btn${isSelected ? " is-selected" : ""}">
          🛺 <span class="tabular">${label}</span>
        </button>
      `,
      iconSize: [148, 36],
      iconAnchor: [74, 18],
    });
  }

  function buildHomeDriverPopup(driver) {
    const wrap = document.createElement("div");
    wrap.className = "tuk-popup-card";
    const statusText = driver.status === "coming" ? "🟢 Coming to You" : "🟢 Available";

    wrap.innerHTML = `
      <strong>${escapeHtml(driver.serviceName || driver.name)}</strong>
      <div class="tuk-popup-meta">
        <span>${statusText}</span>
        <span class="tabular">📍 ${escapeHtml(formatDistance(driver.distanceMeters))}</span>
        <span class="tabular">⭐ ${escapeHtml(driver.rating)}</span>
      </div>
    `;

    const callLink = document.createElement("a");
    callLink.href = toTelHref(driver.phone);
    callLink.className = "btn btn-primary btn-sm";
    callLink.textContent = "📞 CALL DRIVER";
    callLink.addEventListener("click", (e) => openRealCallModal(e, driver));
    wrap.appendChild(callLink);
    return wrap;
  }

  function syncHomeMapMarkers() {
    const map = ensureHomeLeafletMap();
    if (!map) return;

    if (!homeHasCoords || homeCustomerLat === null || homeCustomerLng === null) {
      if (homeCustomerMarker) {
        homeCustomerMarker.remove();
        homeCustomerMarker = null;
      }
    } else if (homeCustomerMarker) {
      homeCustomerMarker.setLatLng([homeCustomerLat, homeCustomerLng]);
    } else {
      homeCustomerMarker = window.L.marker([homeCustomerLat, homeCustomerLng], {
        icon: buildHomeCustomerIcon(),
        zIndexOffset: 500,
      }).addTo(map);
    }

    const activeIds = new Set(homeDrivers.map((d) => d.id));
    for (const [id, marker] of homeDriverMarkers.entries()) {
      if (!activeIds.has(id)) {
        marker.remove();
        homeDriverMarkers.delete(id);
      }
    }

    homeDrivers.forEach((driver) => {
      const isSelected = driver.id === selectedDriverId;
      const latLng = [driver.latitude, driver.longitude];
      const existing = homeDriverMarkers.get(driver.id);

      if (existing) {
        existing.setLatLng(latLng);
        existing.setIcon(buildHomeDriverIcon(driver, isSelected));
        if (existing.getPopup()) {
          existing.setPopupContent(buildHomeDriverPopup(driver));
        }
      } else {
        const marker = window.L.marker(latLng, {
          icon: buildHomeDriverIcon(driver, isSelected),
        })
          .bindPopup(buildHomeDriverPopup(driver), {
            className: "atoz-leaflet-popup",
            offset: [0, -10],
          })
          .addTo(map);

        marker.on("click", () => selectHomeDriver(driver.id, false));
        homeDriverMarkers.set(driver.id, marker);
      }
    });
  }

  function renderHomeDrivers(errorMsg = "") {
    syncHomeMapMarkers();

    const panel = document.getElementById("nearbyDriversPanel");
    if (!panel) return;
    panel.querySelectorAll(".driver-card, .empty-nearby-card").forEach((el) => el.remove());

    if (homeDrivers.length === 0) {
      const empty = document.createElement("div");
      empty.className = "driver-card empty-nearby-card";
      empty.innerHTML = `
        <h4 style="margin:0 0 8px;font-size:1.0625rem;font-weight:800;">No nearby Tuk drivers available right now.</h4>
        <p style="margin:0 0 12px;color:var(--slate-600);font-size:0.9rem;">
          ${escapeHtml(
            errorMsg ||
              (homeHasCoords
                ? "No Approved, Unblocked, Available Tuk drivers with a fresh GPS location were found within this radius."
                : "Allow location permission above to search for real nearby Tuk drivers.")
          )}
        </p>
        <a href="driver-dashboard.html" class="btn btn-outline btn-sm">Driver Dashboard →</a>
      `;
      panel.appendChild(empty);
      return;
    }

    homeDrivers.forEach((driver) => {
      const card = document.createElement("article");
      card.className = `driver-card${driver.id === selectedDriverId ? " is-selected" : ""}`;
      card.dataset.homeDriverCard = driver.id;
      const statusLabel = driver.status === "coming" ? "🟢 COMING TO YOU" : "🟢 Available";

      card.innerHTML = `
        <div class="driver-card-top">
          <div class="driver-identity">
            <div class="driver-icon-box">🛺</div>
            <div>
              <h4 class="driver-name">${escapeHtml(driver.serviceName || driver.name)}</h4>
              <span class="driver-vehicle">${escapeHtml(driver.area)} • ${escapeHtml(driver.model)} • ${escapeHtml(driver.regNo)}</span>
            </div>
          </div>
          <span class="status-pill">${statusLabel}</span>
        </div>
        <div class="driver-metrics">
          <span class="driver-metric tabular">📍 ${escapeHtml(formatDistance(driver.distanceMeters))}</span>
          <span class="driver-metric tabular">⭐ ${escapeHtml(driver.rating)}</span>
        </div>
        <a href="${toTelHref(driver.phone)}" class="btn btn-primary call-driver-btn" data-home-call="${escapeHtml(driver.id)}">
          📞 CALL DRIVER
        </a>
      `;

      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-home-call]")) return;
        selectHomeDriver(driver.id, true);
      });
      card.querySelector("[data-home-call]")?.addEventListener("click", (e) => {
        openRealCallModal(e, driver);
      });

      panel.appendChild(card);
    });
  }

  function selectHomeDriver(driverId, panAndOpen = false) {
    selectedDriverId = driverId;
    document.querySelectorAll("[data-home-driver-card]").forEach((card) => {
      card.classList.toggle("is-selected", card.dataset.homeDriverCard === driverId);
    });
    homeDrivers.forEach((d) => {
      const marker = homeDriverMarkers.get(d.id);
      if (!marker) return;
      marker.setIcon(buildHomeDriverIcon(d, d.id === driverId));
      if (d.id === driverId && panAndOpen) {
        homeLeafletMap?.panTo([d.latitude, d.longitude], { animate: true });
        marker.openPopup();
      }
    });
  }

  async function fetchHomeNearbyDrivers() {
    if (!homeHasCoords || homeCustomerLat === null || homeCustomerLng === null) {
      homeDrivers = [];
      renderHomeDrivers();
      return;
    }
    try {
      const url = `/api/drivers/nearby?lat=${encodeURIComponent(homeCustomerLat)}&lng=${encodeURIComponent(homeCustomerLng)}&radius=${encodeURIComponent(homeRadiusMeters)}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load nearby drivers.");
      homeDrivers = Array.isArray(data.drivers) ? data.drivers : [];
      if (!homeDrivers.some((d) => d.id === selectedDriverId)) {
        selectedDriverId = homeDrivers[0]?.id || null;
      }
      const label = document.getElementById("homeActiveAreaLabel");
      if (label) {
        label.textContent = `GPS Active • ${homeDrivers.length} nearby driver${homeDrivers.length === 1 ? "" : "s"}`;
      }
      renderHomeDrivers();
    } catch (err) {
      homeDrivers = [];
      renderHomeDrivers(err.message);
    }
  }

  function startHomePolling() {
    if (homePollTimer) clearInterval(homePollTimer);
    if (homeHasCoords) {
      homePollTimer = setInterval(fetchHomeNearbyDrivers, POLL_INTERVAL_MS);
    }
  }

  const homeNearMeViewBtn = document.getElementById("homeNearMeViewBtn");
  const homeIslandViewBtn = document.getElementById("homeIslandViewBtn");
  const homeAllowLocationBtn = document.getElementById("homeAllowLocationBtn");
  const homeRecenterMapBtn = document.getElementById("homeRecenterMapBtn");
  const homeMapGeoNote = document.getElementById("homeMapGeoNote");

  function setHomeViewMode(mode) {
    const isIsland = mode === "island";
    homeNearMeViewBtn?.classList.toggle("is-active", !isIsland);
    homeIslandViewBtn?.classList.toggle("is-active", isIsland);
  }

  homeNearMeViewBtn?.addEventListener("click", () => {
    const map = ensureHomeLeafletMap();
    if (!map) return;
    if (homeHasCoords) {
      map.setView([homeCustomerLat, homeCustomerLng], CUSTOMER_FOCUS_ZOOM, { animate: true });
      setHomeViewMode("near");
    } else {
      homeAllowLocationBtn?.click();
    }
  });

  homeIslandViewBtn?.addEventListener("click", () => {
    const map = ensureHomeLeafletMap();
    if (!map) return;
    map.setView(SRI_LANKA_CENTER, SRI_LANKA_OVERVIEW_ZOOM, { animate: true });
    setHomeViewMode("island");
  });

  homeRecenterMapBtn?.addEventListener("click", () => {
    const map = ensureHomeLeafletMap();
    if (!map) return;
    if (homeHasCoords) {
      map.setView([homeCustomerLat, homeCustomerLng], CUSTOMER_FOCUS_ZOOM, { animate: true });
      setHomeViewMode("near");
    } else {
      map.setView(SRI_LANKA_CENTER, SRI_LANKA_OVERVIEW_ZOOM, { animate: true });
      setHomeViewMode("island");
    }
  });

  document.querySelectorAll("[data-home-radius]").forEach((pill) => {
    pill.addEventListener("click", () => {
      homeRadiusMeters = Number(pill.dataset.homeRadius) || 5000;
      document.querySelectorAll("[data-home-radius]").forEach((p) => {
        p.classList.toggle("is-active", p === pill);
      });
      fetchHomeNearbyDrivers();
    });
  });

  homeAllowLocationBtn?.addEventListener("click", () => {
    if (!("geolocation" in navigator)) {
      if (homeMapGeoNote) homeMapGeoNote.textContent = "Browser GPS is not supported on this device.";
      return;
    }
    homeAllowLocationBtn.disabled = true;
    homeAllowLocationBtn.textContent = "📍 Requesting GPS...";

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        homeAllowLocationBtn.disabled = false;
        homeAllowLocationBtn.textContent = "📍 Location Active";
        homeHasCoords = true;
        homeCustomerLat = pos.coords.latitude;
        homeCustomerLng = pos.coords.longitude;
        if (homeMapGeoNote) {
          homeMapGeoNote.textContent = `Live GPS: ${homeCustomerLat.toFixed(4)}, ${homeCustomerLng.toFixed(4)}`;
        }
        const map = ensureHomeLeafletMap();
        if (map) {
          map.invalidateSize();
          map.setView([homeCustomerLat, homeCustomerLng], CUSTOMER_FOCUS_ZOOM, { animate: true });
        }
        setHomeViewMode("near");
        await fetchHomeNearbyDrivers();
        startHomePolling();
      },
      () => {
        homeAllowLocationBtn.disabled = false;
        homeAllowLocationBtn.textContent = "📍 Allow Location";
        if (homeMapGeoNote) {
          homeMapGeoNote.textContent = "Location permission denied. Allow GPS to view nearby drivers.";
        }
        renderHomeDrivers();
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 }
    );
  });

  // Boot homepage real Sri Lanka map immediately with zero fake customer or driver data
  ensureHomeLeafletMap();
  renderHomeDrivers();

  function openRealCallModal(e, driver) {
    if (e) e.preventDefault();
    selectHomeDriver(driver.id, false);
    openModal({
      title: `Call ${driver.serviceName || driver.name}`,
      bodyHtml: `
        <p>AtoZ TukGo uses <strong>direct phone call only</strong> (no WhatsApp chat or ride commission).</p>
        <div class="modal-call-box">
          <strong>📞 ${escapeHtml(driver.phone)}</strong>
          <span>${escapeHtml(driver.area)} • ${escapeHtml(formatDistance(driver.distanceMeters))} • ⭐ ${escapeHtml(driver.rating)}</span>
        </div>
      `,
      actions: [
        {
          label: `📞 Dial ${driver.phone} Now`,
          className: "btn btn-primary btn-block",
          href: toTelHref(driver.phone),
        },
        {
          label: "Close",
          className: "btn btn-outline btn-block",
          onClick: closeModal,
        },
      ],
    });
  }

  window.addEventListener("beforeunload", () => {
    if (homePollTimer) clearInterval(homePollTimer);
  });

  /* ------------------------------------------------------------------------
     Modal (Direct Phone Call & Legal Info)
     ------------------------------------------------------------------------ */
  const modalBackdrop = document.getElementById("prototypeModal");
  const modalTitle = document.getElementById("modalTitle");
  const modalBody = document.getElementById("modalBody");
  const modalActions = document.getElementById("modalActions");
  const modalCloseBtn = document.getElementById("modalCloseBtn");

  function closeModal() {
    if (!modalBackdrop) return;
    modalBackdrop.classList.remove("is-open");
  }

  function openModal({ title, bodyHtml, actions = [] }) {
    if (!modalBackdrop || !modalTitle || !modalBody || !modalActions) return;
    modalTitle.textContent = title;
    modalBody.innerHTML = bodyHtml;
    modalActions.innerHTML = "";

    actions.forEach((act) => {
      const el = document.createElement(act.href ? "a" : "button");
      if (act.href) {
        el.href = act.href;
      } else {
        el.type = "button";
      }
      el.className = act.className || "btn btn-primary btn-block";
      el.textContent = act.label;
      if (act.onClick) el.addEventListener("click", act.onClick);
      modalActions.appendChild(el);
    });

    modalBackdrop.classList.add("is-open");
  }

  if (modalCloseBtn) modalCloseBtn.addEventListener("click", closeModal);
  if (modalBackdrop) {
    modalBackdrop.addEventListener("click", (e) => {
      if (e.target === modalBackdrop) closeModal();
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeModal();
      setDrawerOpen(false);
    }
  });

  // Legal Modals
  const LEGAL_MODALS = {
    privacy: {
      title: "Privacy Policy",
      bodyHtml:
        "<p>AtoZ TukGo is committed to strict privacy protection for Sri Lankan drivers and passengers.</p><p style='margin:0;'>Private verification details such as <strong>NIC numbers</strong> and home addresses are never exposed publicly on the platform.</p>",
    },
    terms: {
      title: "Terms & Conditions",
      bodyHtml:
        "<p>AtoZ TukGo connects passengers with nearby approved Tuk drivers via direct phone call.</p><p style='margin:0;'>Full Sri Lankan service terms and safety guidelines apply across the platform.</p>",
    },
  };

  document.querySelectorAll("[data-modal]").forEach((trigger) => {
    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      setDrawerOpen(false);
      const key = trigger.dataset.modal;
      const cfg = LEGAL_MODALS[key];
      if (!cfg) return;

      openModal({
        title: cfg.title,
        bodyHtml: cfg.bodyHtml,
        actions: [
          {
            label: "Got it",
            className: "btn btn-dark btn-block",
            onClick: closeModal,
          },
        ],
      });
    });
  });
})();
