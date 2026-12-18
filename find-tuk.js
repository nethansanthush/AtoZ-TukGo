/* ==========================================================================
   AtoZ TukGo — Real Interactive Sri Lanka OpenStreetMap (Leaflet)
   Uses:
     - Leaflet + OpenStreetMap tiles
     - Browser navigator.geolocation for customer location
     - GET /api/drivers/nearby?lat=...&lng=...&radius=... (10s polling)
     - Direct phone call ONLY (tel:<driver-phone-number>)
   ========================================================================== */

(() => {
  "use strict";

  const SRI_LANKA_CENTER = [7.8731, 80.7718];
  const SRI_LANKA_OVERVIEW_ZOOM = 7;
  const CUSTOMER_FOCUS_ZOOM = 15;
  const POLL_INTERVAL_MS = 10000;

  const MANUAL_CITIES = {
    colombo: { heading: "Colombo 07, Sri Lanka", label: "Colombo 07 • Live", lat: 6.9147, lng: 79.8612 },
    colombo3: { heading: "Colombo 03 (Kollupitiya), Sri Lanka", label: "Colombo 03 • Live", lat: 6.9061, lng: 79.852 },
    kandy: { heading: "Kandy City, Sri Lanka", label: "Kandy • Live", lat: 7.2906, lng: 80.6337 },
    galle: { heading: "Galle Fort, Sri Lanka", label: "Galle • Live", lat: 6.0329, lng: 80.2168 },
    negombo: { heading: "Negombo, Sri Lanka", label: "Negombo • Live", lat: 7.2008, lng: 79.8737 },
    matara: { heading: "Matara Town, Sri Lanka", label: "Matara • Live", lat: 5.9549, lng: 80.555 },
  };

  let hasSearchCoordinates = false;
  let customerLat = null;
  let customerLng = null;
  let locationSourceLabel = "";
  let activeMaxMeters = 5000;
  let nearbyDrivers = [];
  let selectedDriverId = null;
  let pollTimer = null;

  // Leaflet State
  let leafletMap = null;
  let customerMarker = null;
  const driverMarkersById = new Map();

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
      setDrawerOpen(!mobileDrawer.classList.contains("is-open"));
    });
    mobileDrawer.querySelectorAll(".mobile-nav-link").forEach((link) => {
      link.addEventListener("click", () => setDrawerOpen(false));
    });
  }

  /* ------------------------------------------------------------------------
     Formatting & Security Helpers
     ------------------------------------------------------------------------ */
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

  function showGateNotice(msg) {
    let notice = document.getElementById("gateGeoNotice");
    if (!notice) {
      notice = document.createElement("p");
      notice.id = "gateGeoNotice";
      notice.style.cssText =
        "margin:14px auto 0;max-width:440px;padding:10px 14px;border-radius:10px;background:#FEF2F2;border:1px solid #FCA5A5;color:#991B1B;font-size:0.85rem;font-weight:700;";
      document.querySelector(".gate-actions")?.insertAdjacentElement("afterend", notice);
    }
    notice.textContent = msg;
    notice.style.display = "block";
  }

  /* ------------------------------------------------------------------------
     Leaflet Map Initialization (OpenStreetMap Tiles)
     ------------------------------------------------------------------------ */
  function ensureLeafletMap() {
    if (leafletMap) return leafletMap;
    const container = document.getElementById("sriLankaLeafletMap");
    if (!container || typeof window.L === "undefined") {
      return null;
    }

    leafletMap = window.L.map(container, {
      center: SRI_LANKA_CENTER,
      zoom: SRI_LANKA_OVERVIEW_ZOOM,
      minZoom: 6,
      maxZoom: 19,
      zoomControl: true,
    });

    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(leafletMap);

    return leafletMap;
  }

  function buildCustomerDivIcon() {
    return window.L.divIcon({
      className: "atoz-leaflet-div-icon",
      html: `
        <div class="pin-customer">
          <div class="pin-customer-pulse">
            <div class="pin-customer-dot"></div>
          </div>
          <div class="pin-customer-label">📍 YOU</div>
        </div>
      `,
      iconSize: [64, 68],
      iconAnchor: [32, 22],
    });
  }

  function buildDriverDivIcon(driver, isSelected) {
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

  function buildDriverPopupElement(driver) {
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
    callLink.addEventListener("click", (e) => handleCallClick(e, driver));

    wrap.appendChild(callLink);
    return wrap;
  }

  function updateCustomerMarkerOnMap() {
    const map = ensureLeafletMap();
    if (!map) return;

    if (!hasSearchCoordinates || customerLat === null || customerLng === null) {
      if (customerMarker) {
        customerMarker.remove();
        customerMarker = null;
      }
      return;
    }

    if (customerMarker) {
      customerMarker.setLatLng([customerLat, customerLng]);
    } else {
      customerMarker = window.L.marker([customerLat, customerLng], {
        icon: buildCustomerDivIcon(),
        zIndexOffset: 500,
      }).addTo(map);
    }
  }

  function syncDriverMarkersOnMap() {
    const map = ensureLeafletMap();
    if (!map) return;

    const activeIds = new Set(nearbyDrivers.map((d) => d.id));

    // Remove markers for drivers no longer returned by API
    for (const [id, marker] of driverMarkersById.entries()) {
      if (!activeIds.has(id)) {
        marker.remove();
        driverMarkersById.delete(id);
      }
    }

    // Create or update markers for live drivers returned by API (no duplicates)
    nearbyDrivers.forEach((driver) => {
      const isSelected = driver.id === selectedDriverId;
      const latLng = [driver.latitude, driver.longitude];
      const existing = driverMarkersById.get(driver.id);

      if (existing) {
        existing.setLatLng(latLng);
        existing.setIcon(buildDriverDivIcon(driver, isSelected));
        if (existing.getPopup()) {
          existing.setPopupContent(buildDriverPopupElement(driver));
        }
      } else {
        const marker = window.L.marker(latLng, {
          icon: buildDriverDivIcon(driver, isSelected),
        })
          .bindPopup(buildDriverPopupElement(driver), {
            className: "atoz-leaflet-popup",
            offset: [0, -10],
          })
          .addTo(map);

        marker.on("click", () => {
          selectDriver(driver.id, { openPopup: false });
        });

        driverMarkersById.set(driver.id, marker);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Stage 1 <-> Stage 2 Transitions (Real GPS / Manual Sri Lanka / Denied Fallback)
     ------------------------------------------------------------------------ */
  const locationGateWrap = document.getElementById("locationGateWrap");
  const gateDefaultContent = document.getElementById("gateDefaultContent");
  const locatingOverlay = document.getElementById("locatingOverlay");
  const finderWorkspace = document.getElementById("finderWorkspace");
  const allowLocationBtn = document.getElementById("allowLocationBtn");
  const chooseManualBtn = document.getElementById("chooseManualBtn");
  const manualPickerPanel = document.getElementById("manualPickerPanel");
  const changeLocationBtn = document.getElementById("changeLocationBtn");
  const recenterMapBtn = document.getElementById("recenterMapBtn");
  const finderStreetBtn = document.getElementById("finderStreetBtn");
  const finderIslandBtn = document.getElementById("finderIslandBtn");

  function startPolling() {
    if (pollTimer) clearInterval(pollTimer);
    if (hasSearchCoordinates) {
      pollTimer = setInterval(fetchAndRenderNearbyDrivers, POLL_INTERVAL_MS);
    }
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function enterFinderWorkspace({
    heading,
    insetLabel,
    lat,
    lng,
    labelPrefix,
    zoom = CUSTOMER_FOCUS_ZOOM,
    keepGateVisible = false,
  }) {
    hasSearchCoordinates = typeof lat === "number" && typeof lng === "number";
    customerLat = hasSearchCoordinates ? lat : null;
    customerLng = hasSearchCoordinates ? lng : null;
    locationSourceLabel = labelPrefix;

    const headingEl = document.getElementById("activeAreaHeading");
    const insetLabelEl = document.getElementById("finderInsetLabel");
    if (headingEl) headingEl.textContent = heading;
    if (insetLabelEl) insetLabelEl.textContent = insetLabel;

    if (!keepGateVisible) {
      if (gateDefaultContent) gateDefaultContent.style.display = "none";
      if (locatingOverlay) locatingOverlay.classList.add("is-active");
    }

    if (hasSearchCoordinates) {
      await fetchAndRenderNearbyDrivers();
    } else {
      nearbyDrivers = [];
      selectedDriverId = null;
      renderDriversAndMarkers();
    }

    if (!keepGateVisible && locationGateWrap) {
      locationGateWrap.style.display = "none";
    }
    if (locatingOverlay) locatingOverlay.classList.remove("is-active");
    if (gateDefaultContent) gateDefaultContent.style.display = "block";
    if (finderWorkspace) finderWorkspace.classList.add("is-active");

    const map = ensureLeafletMap();
    if (map) {
      map.invalidateSize();
      const targetCenter = hasSearchCoordinates ? [customerLat, customerLng] : SRI_LANKA_CENTER;
      map.setView(targetCenter, zoom);
      updateCustomerMarkerOnMap();
      syncDriverMarkersOnMap();
    }

    updateViewToggleUI(zoom <= 8 ? "island" : "street");
    startPolling();
  }

  if (allowLocationBtn) {
    allowLocationBtn.addEventListener("click", () => {
      if (!("geolocation" in navigator)) {
        showGateNotice(
          "Browser GPS is not supported. Showing Sri Lanka map below — please choose an area manually."
        );
        manualPickerPanel?.classList.add("is-open");
        enterFinderWorkspace({
          heading: "Sri Lanka Overview",
          insetLabel: "All Sri Lanka • OpenStreetMap",
          lat: null,
          lng: null,
          labelPrefix: "📍 Allow location or choose a Sri Lankan city",
          zoom: SRI_LANKA_OVERVIEW_ZOOM,
          keepGateVisible: true,
        });
        return;
      }

      allowLocationBtn.disabled = true;
      allowLocationBtn.textContent = "📍 Requesting GPS...";

      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          allowLocationBtn.disabled = false;
          allowLocationBtn.textContent = "📍 Allow Location";
          const { latitude, longitude, accuracy } = pos.coords;
          await enterFinderWorkspace({
            heading: `Your GPS Location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`,
            insetLabel: "Device GPS • Live",
            lat: latitude,
            lng: longitude,
            labelPrefix: `🟢 Device GPS (±${Math.round(accuracy || 0)}m)`,
            zoom: CUSTOMER_FOCUS_ZOOM,
            keepGateVisible: false,
          });
        },
        async (err) => {
          allowLocationBtn.disabled = false;
          allowLocationBtn.textContent = "📍 Allow Location";
          const msg =
            err.code === 1
              ? "Location permission denied. Allow GPS in your browser or choose a Sri Lankan location manually below."
              : "Device GPS unavailable right now. Please choose a Sri Lankan location manually below.";
          showGateNotice(msg);
          manualPickerPanel?.classList.add("is-open");
          chooseManualBtn?.setAttribute("aria-expanded", "true");

          await enterFinderWorkspace({
            heading: "Sri Lanka Overview",
            insetLabel: "All Sri Lanka • OpenStreetMap",
            lat: null,
            lng: null,
            labelPrefix: "📍 Location permission needed — choose an area to search nearby Tuks",
            zoom: SRI_LANKA_OVERVIEW_ZOOM,
            keepGateVisible: true,
          });
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 }
      );
    });
  }

  if (chooseManualBtn && manualPickerPanel) {
    chooseManualBtn.addEventListener("click", () => {
      const open = !manualPickerPanel.classList.contains("is-open");
      manualPickerPanel.classList.toggle("is-open", open);
      chooseManualBtn.setAttribute("aria-expanded", String(open));
    });
  }

  document.querySelectorAll("[data-manual-city]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const city = MANUAL_CITIES[btn.dataset.manualCity] || MANUAL_CITIES.colombo;
      enterFinderWorkspace({
        heading: city.heading,
        insetLabel: city.label,
        lat: city.lat,
        lng: city.lng,
        labelPrefix: "📍 Manual Sri Lanka location",
        zoom: CUSTOMER_FOCUS_ZOOM,
        keepGateVisible: false,
      });
    });
  });

  if (changeLocationBtn) {
    changeLocationBtn.addEventListener("click", () => {
      stopPolling();
      if (finderWorkspace) finderWorkspace.classList.remove("is-active");
      if (locationGateWrap) locationGateWrap.style.display = "block";
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  function updateViewToggleUI(mode) {
    const isIsland = mode === "island";
    finderStreetBtn?.classList.toggle("is-active", !isIsland);
    finderIslandBtn?.classList.toggle("is-active", isIsland);
  }

  if (recenterMapBtn) {
    recenterMapBtn.addEventListener("click", () => {
      const map = ensureLeafletMap();
      if (!map) return;
      if (hasSearchCoordinates) {
        map.setView([customerLat, customerLng], CUSTOMER_FOCUS_ZOOM, { animate: true });
        updateViewToggleUI("street");
      } else {
        map.setView(SRI_LANKA_CENTER, SRI_LANKA_OVERVIEW_ZOOM, { animate: true });
        updateViewToggleUI("island");
      }
    });
  }

  if (finderStreetBtn) {
    finderStreetBtn.addEventListener("click", () => {
      const map = ensureLeafletMap();
      if (!map) return;
      if (hasSearchCoordinates) {
        map.setView([customerLat, customerLng], CUSTOMER_FOCUS_ZOOM, { animate: true });
      }
      updateViewToggleUI("street");
    });
  }

  if (finderIslandBtn) {
    finderIslandBtn.addEventListener("click", () => {
      const map = ensureLeafletMap();
      if (!map) return;
      map.setView(SRI_LANKA_CENTER, SRI_LANKA_OVERVIEW_ZOOM, { animate: true });
      updateViewToggleUI("island");
    });
  }

  /* ------------------------------------------------------------------------
     Real API Fetch: GET /api/drivers/nearby?lat=...&lng=...&radius=...
     ------------------------------------------------------------------------ */
  async function fetchAndRenderNearbyDrivers() {
    if (!hasSearchCoordinates || customerLat === null || customerLng === null) return;
    try {
      const url = `/api/drivers/nearby?lat=${encodeURIComponent(customerLat)}&lng=${encodeURIComponent(customerLng)}&radius=${encodeURIComponent(activeMaxMeters)}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load nearby drivers.");

      nearbyDrivers = Array.isArray(data.drivers) ? data.drivers : [];
      if (!nearbyDrivers.some((d) => d.id === selectedDriverId)) {
        selectedDriverId = nearbyDrivers[0]?.id || null;
      }

      renderDriversAndMarkers();
    } catch (err) {
      nearbyDrivers = [];
      renderDriversAndMarkers(err.message);
    }
  }

  function renderDriversAndMarkers(errorMsg = "") {
    const activeAreaStatus = document.getElementById("activeAreaStatus");
    if (activeAreaStatus) {
      activeAreaStatus.textContent = hasSearchCoordinates
        ? `${locationSourceLabel} • ${nearbyDrivers.length} live GPS driver${nearbyDrivers.length === 1 ? "" : "s"} nearby`
        : locationSourceLabel;
    }

    const filterBar = document.querySelector(".distance-pills");
    if (filterBar) {
      const pills = filterBar.querySelectorAll("[data-max-meters]");
      if (pills[0]) pills[0].textContent = `Within 5 km (${nearbyDrivers.length})`;
    }

    updateCustomerMarkerOnMap();
    syncDriverMarkersOnMap();

    const listEl = document.getElementById("finderDriversList");
    if (listEl) {
      listEl.querySelectorAll(".driver-card, .empty-nearby-card").forEach((el) => el.remove());

      if (nearbyDrivers.length === 0) {
        const empty = document.createElement("div");
        empty.className = "driver-card empty-nearby-card";
        empty.innerHTML = `
          <h3 style="margin:0 0 8px;font-size:1.125rem;font-weight:800;">No Live GPS Drivers Nearby</h3>
          <p style="margin:0 0 12px;color:var(--slate-600);font-size:0.9375rem;">
            ${escapeHtml(
              errorMsg ||
                (hasSearchCoordinates
                  ? "No Approved, Unblocked, Available Tuk drivers with a fresh GPS location were found within this radius."
                  : "Allow location permission or choose a Sri Lankan city above to find nearby drivers.")
            )}
          </p>
          <a href="driver-dashboard.html" class="btn btn-outline btn-sm">Open Driver Dashboard to Turn On Live GPS →</a>
        `;
        listEl.appendChild(empty);
      } else {
        nearbyDrivers.forEach((driver) => {
          const card = document.createElement("article");
          card.className = `driver-card${driver.id === selectedDriverId ? " is-selected" : ""}`;
          card.dataset.finderCard = driver.id;
          card.dataset.meters = String(driver.distanceMeters);

          const statusLabel =
            driver.status === "coming" ? "🟢 COMING TO YOU" : "🟢 Available";

          card.innerHTML = `
            <div class="driver-card-top">
              <div class="driver-identity">
                <div class="driver-icon-box">🛺</div>
                <div>
                  <h3 class="driver-name">${escapeHtml(driver.serviceName || driver.name)}</h3>
                  <span class="driver-vehicle">${escapeHtml(driver.area)} • ${escapeHtml(driver.model)} • ${escapeHtml(driver.regNo)}</span>
                </div>
              </div>
              <span class="status-pill">${statusLabel}</span>
            </div>
            <div class="driver-metrics">
              <span class="driver-metric tabular">📍 ${escapeHtml(formatDistance(driver.distanceMeters))}</span>
              <span class="driver-metric tabular">⭐ ${escapeHtml(driver.rating)}</span>
            </div>
            <a href="${toTelHref(driver.phone)}" class="btn btn-primary call-driver-btn" data-finder-call="${escapeHtml(driver.id)}">
              📞 CALL DRIVER
            </a>
          `;

          card.addEventListener("click", (e) => {
            if (e.target.closest("[data-finder-call]")) return;
            selectDriver(driver.id, { openPopup: true });
          });

          card.querySelector("[data-finder-call]")?.addEventListener("click", (e) => {
            handleCallClick(e, driver);
          });

          listEl.appendChild(card);
        });
      }
    }

    updateSelectedBanner();
  }

  function updateSelectedBanner() {
    const driver = nearbyDrivers.find((d) => d.id === selectedDriverId) || null;
    const banner = document.getElementById("mapSelectedBanner");
    const mobileStickyCallBtn = document.getElementById("mobileStickyCallBtn");

    if (!driver) {
      if (banner) banner.style.display = "none";
      if (mobileStickyCallBtn) mobileStickyCallBtn.onclick = null;
      return;
    }

    if (banner) banner.style.display = "flex";

    const bannerName = document.getElementById("bannerDriverName");
    const bannerMeta = document.getElementById("bannerDriverMeta");
    const bannerCallBtn = document.getElementById("bannerCallBtn");

    if (bannerName) bannerName.textContent = driver.serviceName || driver.name;
    if (bannerMeta) {
      bannerMeta.textContent = `🟢 Available • ${formatDistance(driver.distanceMeters)} • ⭐ ${driver.rating}`;
    }
    if (bannerCallBtn) {
      bannerCallBtn.href = toTelHref(driver.phone);
      bannerCallBtn.onclick = (e) => handleCallClick(e, driver);
    }
    if (mobileStickyCallBtn) {
      mobileStickyCallBtn.onclick = (e) => handleCallClick(e, driver);
    }
  }

  function selectDriver(driverId, { openPopup = false } = {}) {
    selectedDriverId = driverId;

    document.querySelectorAll("[data-finder-card]").forEach((card) => {
      card.classList.toggle("is-selected", card.dataset.finderCard === driverId);
    });

    nearbyDrivers.forEach((d) => {
      const marker = driverMarkersById.get(d.id);
      if (!marker) return;
      marker.setIcon(buildDriverDivIcon(d, d.id === driverId));
      if (d.id === driverId && openPopup) {
        leafletMap?.panTo([d.latitude, d.longitude], { animate: true });
        marker.openPopup();
      }
    });

    updateSelectedBanner();
  }

  // Radius filter pills
  const filterButtons = document.querySelectorAll("[data-max-meters]");
  if (filterButtons[0]) filterButtons[0].dataset.maxMeters = "5000";
  if (filterButtons[1]) {
    filterButtons[1].dataset.maxMeters = "1000";
    filterButtons[1].textContent = "Within 1 km";
  }
  if (filterButtons[2]) {
    filterButtons[2].dataset.maxMeters = "2500";
    filterButtons[2].textContent = "Within 2.5 km";
  }

  filterButtons.forEach((pill) => {
    pill.addEventListener("click", () => {
      activeMaxMeters = Number(pill.dataset.maxMeters) || 5000;
      filterButtons.forEach((p) => p.classList.toggle("is-active", p === pill));
      fetchAndRenderNearbyDrivers();
    });
  });

  /* ------------------------------------------------------------------------
     Direct Phone Call Modal (tel: link ONLY — zero WhatsApp chat)
     ------------------------------------------------------------------------ */
  const modalBackdrop = document.getElementById("prototypeModal");
  const modalTitle = document.getElementById("modalTitle");
  const modalBody = document.getElementById("modalBody");
  const modalActions = document.getElementById("modalActions");
  const modalCloseBtn = document.getElementById("modalCloseBtn");

  function closeModal() {
    if (modalBackdrop) modalBackdrop.classList.remove("is-open");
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

  function handleCallClick(e, driver) {
    if (e) e.preventDefault();
    selectDriver(driver.id);

    fetch("/api/driver-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        driverId: driver.id,
        customerLatitude: customerLat,
        customerLongitude: customerLng,
      }),
    }).catch(() => {});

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

  window.addEventListener("beforeunload", stopPolling);
})();
