/* ==========================================================================
   AtoZ TukGo — Visual UI/UX Prototype Interactivity
   (Sample data & visual simulations only — no backend, GPS, or auth yet)
   ========================================================================== */

(() => {
  "use strict";

  const t = (key, vars) => (window.AtoZI18n ? window.AtoZI18n.t(key, vars) : key);
  const tLocationText = (name) => (window.AtoZI18n ? window.AtoZI18n.tLocationText(name) : name);

  const SRI_LANKA_CENTER = [7.8731, 80.7718];
  const SRI_LANKA_OVERVIEW_ZOOM = 7;
  const CUSTOMER_FOCUS_ZOOM = 15;
  const POLL_INTERVAL_MS = 10000;

  let homeHasCoords = false;
  let homeCustomerLat = null;
  let homeCustomerLng = null;
  let homeGeoState = "default"; // "default" | "live" | "denied" | "unsupported"
  let isHomeRequestingGps = false;
  let lastHomeErrorMsg = "";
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
    if (typeof meters !== "number" || !Number.isFinite(meters)) return t("map.distUnavailable");
    if (meters < 1000) return t("map.distMetersAway", { value: Math.round(meters) });
    return t("map.distKmAway", { value: (meters / 1000).toFixed(1) });
  }

  function formatShortDist(meters) {
    if (typeof meters !== "number" || !Number.isFinite(meters)) return "";
    if (meters < 1000) return t("map.distMetersShort", { value: Math.round(meters) });
    return t("map.distKmShort", { value: (meters / 1000).toFixed(1) });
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
          <div class="pin-customer-label">${escapeHtml(t("map.youPin"))}</div>
        </div>
      `,
      iconSize: [64, 68],
      iconAnchor: [32, 22],
    });
  }

  function getDriverVehicleCode(driver) {
    if (window.AtoZVehicleTypes) {
      return window.AtoZVehicleTypes.normalizeStoredVehicleType(
        driver && (driver.vehicleType || driver.vehicle_type || driver.vehicle)
      );
    }
    return "three_wheel";
  }

  function getDriverVehicleIcon(driver) {
    return window.AtoZVehicleTypes
      ? window.AtoZVehicleTypes.getVehicleIcon(getDriverVehicleCode(driver))
      : "🛺";
  }

  function getDriverVehicleDisplay(driver) {
    return window.AtoZVehicleTypes
      ? window.AtoZVehicleTypes.formatVehicleDisplay(getDriverVehicleCode(driver), t)
      : "🛺 Three Wheel / Tuk";
  }

  function buildHomeDriverIcon(driver, isSelected) {
    const icon = getDriverVehicleIcon(driver);
    const label = `${escapeHtml(driver.name)} • ${escapeHtml(formatShortDist(driver.distanceMeters))}`;
    return window.L.divIcon({
      className: "atoz-leaflet-div-icon",
      html: `
        <button type="button" class="pin-tuk-btn${isSelected ? " is-selected" : ""}">
          ${icon} <span class="tabular">${label}</span>
        </button>
      `,
      iconSize: [148, 36],
      iconAnchor: [74, 18],
    });
  }

  function buildHomeDriverPopup(driver) {
    const wrap = document.createElement("div");
    wrap.className = "tuk-popup-card";
    const statusText = driver.status === "coming" ? t("map.statusComingShort") : t("map.statusAvailable");

    wrap.innerHTML = `
      <strong>${escapeHtml(driver.serviceName || driver.name)}</strong>
      <div class="tuk-popup-meta">
        <span>${escapeHtml(getDriverVehicleDisplay(driver))}</span>
        <span>${escapeHtml(statusText)}</span>
        <span class="tabular">📍 ${escapeHtml(formatDistance(driver.distanceMeters))}</span>
        <span class="tabular">⭐ ${escapeHtml(driver.rating)}</span>
      </div>
    `;

    const callLink = document.createElement("a");
    callLink.href = toTelHref(driver.phone);
    callLink.className = "btn btn-primary btn-sm";
    callLink.textContent = t("map.callDriverBtn");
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
      homeCustomerMarker.setIcon(buildHomeCustomerIcon());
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

  function syncHomeMapStatusText() {
    const label = document.getElementById("homeActiveAreaLabel");
    if (label) {
      label.textContent = homeHasCoords
        ? t("map.gpsActiveSummary", {
            count: homeDrivers.length,
            suffix: homeDrivers.length === 1 ? "" : "s",
          })
        : t("map.allSlOsm");
    }
    if (homeMapGeoNote) {
      if (homeGeoState === "live" && homeCustomerLat !== null && homeCustomerLng !== null) {
        homeMapGeoNote.textContent = t("map.liveGpsCoords", {
          lat: homeCustomerLat.toFixed(4),
          lng: homeCustomerLng.toFixed(4),
        });
      } else if (homeGeoState === "denied") {
        homeMapGeoNote.textContent = t("map.gpsPermDeniedHome");
      } else if (homeGeoState === "unsupported") {
        homeMapGeoNote.textContent = t("map.gpsNotSupported");
      } else {
        homeMapGeoNote.textContent = t("map.geoHintDefault");
      }
    }
    if (homeAllowLocationBtn) {
      if (isHomeRequestingGps) {
        homeAllowLocationBtn.textContent = t("map.requestingGps");
      } else if (homeHasCoords) {
        homeAllowLocationBtn.textContent = t("map.locationActive");
      } else {
        homeAllowLocationBtn.textContent = t("map.allowLocation");
      }
    }
  }

  function renderHomeDrivers(errorMsg = lastHomeErrorMsg) {
    lastHomeErrorMsg = errorMsg || "";
    syncHomeMapStatusText();
    syncHomeMapMarkers();

    const panel = document.getElementById("nearbyDriversPanel");
    if (!panel) return;
    panel.querySelectorAll(".driver-card, .empty-nearby-card").forEach((el) => el.remove());

    if (homeDrivers.length === 0) {
      const empty = document.createElement("div");
      empty.className = "driver-card empty-nearby-card";
      empty.innerHTML = `
        <h4 style="margin:0 0 8px;font-size:1.0625rem;font-weight:800;">${escapeHtml(t("map.noDriversTitle"))}</h4>
        <p style="margin:0 0 12px;color:var(--slate-600);font-size:0.9rem;">
          ${escapeHtml(
            lastHomeErrorMsg ||
              (homeHasCoords ? t("map.noDriversWithGps") : t("map.noDriversNoGps"))
          )}
        </p>
        <a href="driver-dashboard.html" class="btn btn-outline btn-sm">${escapeHtml(t("map.driverDashArrow"))}</a>
      `;
      panel.appendChild(empty);
      return;
    }

    homeDrivers.forEach((driver) => {
      const card = document.createElement("article");
      card.className = `driver-card${driver.id === selectedDriverId ? " is-selected" : ""}`;
      card.dataset.homeDriverCard = driver.id;
      const statusLabel = driver.status === "coming" ? t("map.statusComing") : t("map.statusAvailable");

      card.innerHTML = `
        <div class="driver-card-top">
          <div class="driver-identity">
            <div class="driver-icon-box">${getDriverVehicleIcon(driver)}</div>
            <div>
              <h4 class="driver-name">${escapeHtml(driver.serviceName || driver.name)}</h4>
              <span class="driver-vehicle">${escapeHtml(driver.area ? tLocationText(driver.area) : "—")} • ${escapeHtml(driver.model)} • ${escapeHtml(driver.regNo)}</span>
            </div>
          </div>
          <span class="status-pill">${escapeHtml(statusLabel)}</span>
        </div>
        <div class="driver-metrics">
          <span class="driver-metric">${escapeHtml(getDriverVehicleDisplay(driver))}</span>
          <span class="driver-metric tabular">📍 ${escapeHtml(formatDistance(driver.distanceMeters))}</span>
          <span class="driver-metric tabular">📞 ${escapeHtml(driver.phone || "")}</span>
          <span class="driver-metric tabular">⭐ ${escapeHtml(driver.rating)}</span>
        </div>
        <a href="${toTelHref(driver.phone)}" class="btn btn-primary call-driver-btn" data-home-call="${escapeHtml(driver.id)}">
          ${escapeHtml(t("map.callDriverBtn"))}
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
      lastHomeErrorMsg = "";
      renderHomeDrivers();
      return;
    }
    try {
      const url = `/api/drivers/nearby?lat=${encodeURIComponent(homeCustomerLat)}&lng=${encodeURIComponent(homeCustomerLng)}&radius=${encodeURIComponent(homeRadiusMeters)}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("map.failedNearby"));
      lastHomeErrorMsg = "";
      homeDrivers = Array.isArray(data.drivers) ? data.drivers : [];
      if (!homeDrivers.some((d) => d.id === selectedDriverId)) {
        selectedDriverId = homeDrivers[0]?.id || null;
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
      homeGeoState = "unsupported";
      syncHomeMapStatusText();
      return;
    }
    isHomeRequestingGps = true;
    homeAllowLocationBtn.disabled = true;
    syncHomeMapStatusText();

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        isHomeRequestingGps = false;
        homeAllowLocationBtn.disabled = false;
        homeHasCoords = true;
        homeCustomerLat = pos.coords.latitude;
        homeCustomerLng = pos.coords.longitude;
        homeGeoState = "live";
        syncHomeMapStatusText();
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
        isHomeRequestingGps = false;
        homeAllowLocationBtn.disabled = false;
        homeGeoState = "denied";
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
      title: t("map.callModalTitle", { name: driver.serviceName || driver.name }),
      bodyHtml: `
        <p>${t("map.callModalBody")}</p>
        <div class="modal-call-box">
          <strong>📞 ${escapeHtml(driver.phone)}</strong>
          <span>${escapeHtml(driver.area)} • ${escapeHtml(formatDistance(driver.distanceMeters))} • ⭐ ${escapeHtml(driver.rating)}</span>
        </div>
      `,
      actions: [
        {
          label: t("map.dialNow", { phone: driver.phone }),
          className: "btn btn-primary btn-block",
          href: toTelHref(driver.phone),
        },
        {
          label: t("nav.close"),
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
  document.querySelectorAll("[data-modal]").forEach((trigger) => {
    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      setDrawerOpen(false);
      const key = trigger.dataset.modal;
      if (key !== "privacy" && key !== "terms") return;

      openModal({
        title: t(key === "privacy" ? "footer.privacy" : "footer.terms"),
        bodyHtml: t(key === "privacy" ? "legal.privacyBody" : "legal.termsBody"),
        actions: [
          {
            label: t("nav.gotIt"),
            className: "btn btn-dark btn-block",
            onClick: closeModal,
          },
        ],
      });
    });
  });

  if (window.AtoZI18n) {
    window.AtoZI18n.onChange(() => {
      renderHomeDrivers();
    });
  }
})();
