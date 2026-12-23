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

  const t = (key, vars) => (window.AtoZI18n ? window.AtoZI18n.t(key, vars) : key);

  const SRI_LANKA_CENTER = [7.8731, 80.7718];
  const SRI_LANKA_OVERVIEW_ZOOM = 7;
  const CUSTOMER_FOCUS_ZOOM = 15;
  const POLL_INTERVAL_MS = 10000;

  let hasSearchCoordinates = false;
  let customerLat = null;
  let customerLng = null;
  let customerAccuracyM = 0;
  let lastFinderErrorMsg = "";
  let geoNoticeKey = "";
  let isRequestingGps = false;
  let activeMaxMeters = 5000;
  let nearbyDrivers = [];
  let selectedDriverId = null;
  let pollTimer = null;
  let activeNearbyAbortController = null;

  // Leaflet State & Incremental Caches (avoid unnecessary marker/DOM rebuilds)
  let leafletMap = null;
  let customerMarker = null;
  let customerMarkerState = { lat: null, lng: null, labelKeyText: "" };
  const driverMarkersById = new Map();
  const driverCardEntriesById = new Map();
  let emptyNearbyCardEl = null;
  let emptyNearbyCardSig = "";
  let selectedBannerSig = "";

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

  function showGateNotice(msgKey) {
    geoNoticeKey = msgKey || "";
    let notice = document.getElementById("gateGeoNotice");
    if (!geoNoticeKey) {
      if (notice) notice.style.display = "none";
      return;
    }
    if (!notice) {
      notice = document.createElement("p");
      notice.id = "gateGeoNotice";
      notice.style.cssText =
        "margin:14px auto 0;max-width:440px;padding:10px 14px;border-radius:10px;background:#FEF2F2;border:1px solid #FCA5A5;color:#991B1B;font-size:0.85rem;font-weight:700;";
      document.querySelector(".gate-actions")?.insertAdjacentElement("afterend", notice);
    }
    notice.textContent = t(geoNoticeKey);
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

    leafletMap.on("zoomend", () => {
      if (nearbyDrivers.length > 0) {
        syncDriverMarkersOnMap();
      }
    });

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
          <div class="pin-customer-label">${escapeHtml(t("map.youPin"))}</div>
        </div>
      `,
      iconSize: [64, 68],
      iconAnchor: [32, 22],
    });
  }

  function buildDriverDivIcon(driver, isSelected) {
    const label = `${escapeHtml(driver.name)} • ${escapeHtml(formatShortDist(driver.distanceMeters))}`;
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

  function buildDriverPopupElement(entry) {
    const driver = entry.driver;
    const wrap = document.createElement("div");
    wrap.className = "tuk-popup-card";
    const statusText = driver.status === "coming" ? t("map.statusComingShort") : t("map.statusAvailable");

    wrap.innerHTML = `
      <strong>${escapeHtml(driver.serviceName || driver.name)}</strong>
      <div class="tuk-popup-meta">
        <span>${escapeHtml(statusText)}</span>
        <span class="tabular">📍 ${escapeHtml(formatDistance(driver.distanceMeters))}</span>
        <span class="tabular">⭐ ${escapeHtml(driver.rating)}</span>
      </div>
    `;

    const callLink = document.createElement("a");
    callLink.href = toTelHref(driver.phone);
    callLink.className = "btn btn-primary btn-sm";
    callLink.textContent = t("map.callDriverBtn");
    callLink.addEventListener("click", (e) => handleCallClick(e, entry.driver));

    wrap.appendChild(callLink);
    return wrap;
  }

  function sameCoordsApprox(aLat, aLng, bLat, bLng) {
    return (
      typeof aLat === "number" &&
      typeof aLng === "number" &&
      typeof bLat === "number" &&
      typeof bLng === "number" &&
      Math.abs(aLat - bLat) < 1e-8 &&
      Math.abs(aLng - bLng) < 1e-8
    );
  }

  function updateCustomerMarkerOnMap() {
    const map = ensureLeafletMap();
    if (!map) return;

    if (!hasSearchCoordinates || customerLat === null || customerLng === null) {
      if (customerMarker) {
        customerMarker.remove();
        customerMarker = null;
      }
      customerMarkerState = { lat: null, lng: null, labelKeyText: "" };
      return;
    }

    const labelText = t("map.youPin");
    if (customerMarker) {
      if (
        !sameCoordsApprox(
          customerMarkerState.lat,
          customerMarkerState.lng,
          customerLat,
          customerLng
        )
      ) {
        customerMarker.setLatLng([customerLat, customerLng]);
        customerMarkerState.lat = customerLat;
        customerMarkerState.lng = customerLng;
      }
      if (customerMarkerState.labelKeyText !== labelText) {
        customerMarker.setIcon(buildCustomerDivIcon());
        customerMarkerState.labelKeyText = labelText;
      }
    } else {
      customerMarker = window.L.marker([customerLat, customerLng], {
        icon: buildCustomerDivIcon(),
        zIndexOffset: 500,
      }).addTo(map);
      customerMarkerState = {
        lat: customerLat,
        lng: customerLng,
        labelKeyText: labelText,
      };
    }
  }

  function computeDisplayCoordsMap(drivers, map) {
    const coordsMap = new Map();
    const valid = drivers.filter(
      (d) => typeof d.latitude === "number" && typeof d.longitude === "number"
    );
    if (!valid.length) return coordsMap;

    if (!map || typeof map.latLngToLayerPoint !== "function") {
      valid.forEach((d) => coordsMap.set(d.id, [d.latitude, d.longitude]));
      return coordsMap;
    }

    const clusters = [];
    valid.forEach((driver) => {
      const pt = map.latLngToLayerPoint([driver.latitude, driver.longitude]);
      const match = clusters.find(
        (c) => Math.abs(c.anchorPt.x - pt.x) < 125 && Math.abs(c.anchorPt.y - pt.y) < 38
      );
      if (match) {
        match.items.push({ driver, pt });
      } else {
        clusters.push({ anchorPt: pt, items: [{ driver, pt }] });
      }
    });

    clusters.forEach((cluster) => {
      if (cluster.items.length === 1) {
        const d = cluster.items[0].driver;
        coordsMap.set(d.id, [d.latitude, d.longitude]);
        return;
      }
      const stepY = 42;
      cluster.items.forEach((entry, idx) => {
        const offsetY = (idx - (cluster.items.length - 1) / 2) * stepY;
        const shifted = map.layerPointToLatLng(
          window.L.point(cluster.anchorPt.x, cluster.anchorPt.y + offsetY)
        );
        coordsMap.set(entry.driver.id, [shifted.lat, shifted.lng]);
      });
    });

    return coordsMap;
  }

  function hasOpenDriverPopup() {
    for (const entry of driverMarkersById.values()) {
      if (typeof entry.marker.isPopupOpen === "function" && entry.marker.isPopupOpen()) {
        return true;
      }
    }
    return false;
  }

  function fitMapToCustomerAndDrivers({ animate = true } = {}) {
    const map = ensureLeafletMap();
    if (!map || !hasSearchCoordinates || customerLat === null || customerLng === null) return;

    if (nearbyDrivers.length === 0) {
      map.setView([customerLat, customerLng], CUSTOMER_FOCUS_ZOOM, { animate });
      return;
    }

    const bounds = window.L.latLngBounds([[customerLat, customerLng]]);
    nearbyDrivers.forEach((driver) => {
      if (typeof driver.latitude === "number" && typeof driver.longitude === "number") {
        bounds.extend([driver.latitude, driver.longitude]);
      }
    });

    map.fitBounds(bounds, {
      paddingTopLeft: [76, 62],
      paddingBottomRight: [76, 48],
      maxZoom: CUSTOMER_FOCUS_ZOOM,
      animate,
    });
  }

  function getDriverIconSignature(driver, isSelected) {
    return `${driver.name || ""}\u0001${formatShortDist(driver.distanceMeters)}\u0001${isSelected ? "1" : "0"}`;
  }

  function getDriverPopupSignature(driver) {
    return [
      driver.serviceName || driver.name || "",
      driver.status || "",
      formatDistance(driver.distanceMeters),
      driver.rating ?? "",
      driver.phone || "",
      t("map.statusComingShort"),
      t("map.statusAvailable"),
      t("map.callDriverBtn"),
    ].join("\u0001");
  }

  function syncDriverMarkersOnMap() {
    const map = ensureLeafletMap();
    if (!map) return;

    const activeIds = new Set(nearbyDrivers.map((d) => d.id));
    const displayCoords = computeDisplayCoordsMap(nearbyDrivers, map);

    // Remove markers ONLY for drivers no longer returned by API
    for (const [id, entry] of driverMarkersById.entries()) {
      if (!activeIds.has(id)) {
        entry.marker.remove();
        driverMarkersById.delete(id);
      }
    }

    // Reuse existing markers and update ONLY when coords, icon label/selection, or popup changed
    nearbyDrivers.forEach((driver) => {
      const isSelected = driver.id === selectedDriverId;
      const latLng = displayCoords.get(driver.id) || [driver.latitude, driver.longitude];
      const displayLat = latLng[0];
      const displayLng = latLng[1];
      const iconSig = getDriverIconSignature(driver, isSelected);
      const popupSig = getDriverPopupSignature(driver);
      const existing = driverMarkersById.get(driver.id);

      if (existing) {
        existing.driver = driver;
        if (!sameCoordsApprox(existing.displayLat, existing.displayLng, displayLat, displayLng)) {
          existing.marker.setLatLng(latLng);
          existing.displayLat = displayLat;
          existing.displayLng = displayLng;
        }
        if (existing.iconSig !== iconSig) {
          existing.marker.setIcon(buildDriverDivIcon(driver, isSelected));
          existing.iconSig = iconSig;
          existing.isSelected = isSelected;
        }
        if (existing.popupSig !== popupSig && existing.marker.getPopup()) {
          existing.marker.setPopupContent(buildDriverPopupElement(existing));
          existing.popupSig = popupSig;
        }
      } else {
        const entry = {
          marker: null,
          driver,
          displayLat,
          displayLng,
          iconSig,
          popupSig,
          isSelected,
        };
        const marker = window.L.marker(latLng, {
          icon: buildDriverDivIcon(driver, isSelected),
        })
          .bindPopup(buildDriverPopupElement(entry), {
            className: "atoz-leaflet-popup",
            offset: [0, -10],
          })
          .addTo(map);

        entry.marker = marker;
        marker.on("click", () => {
          selectDriver(entry.driver.id, { openPopup: false });
        });

        driverMarkersById.set(driver.id, entry);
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

  function syncFinderHeaderCopy() {
    const headingEl = document.getElementById("activeAreaHeading");
    const insetLabelEl = document.getElementById("finderInsetLabel");
    if (headingEl) {
      headingEl.textContent =
        hasSearchCoordinates && customerLat !== null && customerLng !== null
          ? t("find.yourGpsHeading", { lat: customerLat.toFixed(4), lng: customerLng.toFixed(4) })
          : t("find.sriLankaMap");
    }
    if (insetLabelEl) {
      insetLabelEl.textContent = hasSearchCoordinates ? t("find.insetDeviceLive") : t("map.allSlOsm");
    }
    if (allowLocationBtn) {
      allowLocationBtn.textContent = isRequestingGps ? t("map.requestingGps") : t("map.allowLocation");
    }
    if (geoNoticeKey) showGateNotice(geoNoticeKey);
  }

  async function enterFinderWorkspace({
    lat,
    lng,
    accuracy = 0,
    zoom = CUSTOMER_FOCUS_ZOOM,
    keepGateVisible = false,
  }) {
    hasSearchCoordinates = typeof lat === "number" && typeof lng === "number";
    customerLat = hasSearchCoordinates ? lat : null;
    customerLng = hasSearchCoordinates ? lng : null;
    customerAccuracyM = Math.round(accuracy || 0);

    syncFinderHeaderCopy();

    if (!keepGateVisible) {
      if (gateDefaultContent) gateDefaultContent.style.display = "none";
      if (locatingOverlay) locatingOverlay.classList.add("is-active");
    }

    if (hasSearchCoordinates) {
      await fetchAndRenderNearbyDrivers({ fitBounds: false });
    } else {
      nearbyDrivers = [];
      selectedDriverId = null;
      lastFinderErrorMsg = "";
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
      updateCustomerMarkerOnMap();
      if (hasSearchCoordinates) {
        fitMapToCustomerAndDrivers({ animate: false });
      } else {
        map.setView(SRI_LANKA_CENTER, zoom);
      }
      syncDriverMarkersOnMap();
    }

    updateViewToggleUI(zoom <= 8 ? "island" : "street");
    startPolling();
  }

  function requestRealCustomerLocation() {
    if (!("geolocation" in navigator)) {
      showGateNotice("find.gpsUnsupported");
      return;
    }

    if (allowLocationBtn) {
      isRequestingGps = true;
      allowLocationBtn.disabled = true;
      allowLocationBtn.textContent = t("map.requestingGps");
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        isRequestingGps = false;
        if (allowLocationBtn) {
          allowLocationBtn.disabled = false;
          allowLocationBtn.textContent = t("map.allowLocation");
        }
        const { latitude, longitude, accuracy } = pos.coords;
        await enterFinderWorkspace({
          lat: latitude,
          lng: longitude,
          accuracy,
          zoom: CUSTOMER_FOCUS_ZOOM,
          keepGateVisible: false,
        });
      },
      async (err) => {
        isRequestingGps = false;
        if (allowLocationBtn) {
          allowLocationBtn.disabled = false;
          allowLocationBtn.textContent = t("map.allowLocation");
        }
        showGateNotice(err.code === 1 ? "find.gpsPermDenied" : "find.gpsUnavailable");

        await enterFinderWorkspace({
          lat: null,
          lng: null,
          zoom: SRI_LANKA_OVERVIEW_ZOOM,
          keepGateVisible: true,
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 }
    );
  }

  if (allowLocationBtn) {
    allowLocationBtn.addEventListener("click", requestRealCustomerLocation);
  }

  if (changeLocationBtn) {
    changeLocationBtn.addEventListener("click", () => {
      if (locationGateWrap) {
        locationGateWrap.style.display = "block";
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      requestRealCustomerLocation();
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
        fitMapToCustomerAndDrivers({ animate: true });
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
        fitMapToCustomerAndDrivers({ animate: true });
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
  async function fetchAndRenderNearbyDrivers({ fitBounds = false } = {}) {
    if (!hasSearchCoordinates || customerLat === null || customerLng === null) return;
    if (activeNearbyAbortController) {
      activeNearbyAbortController.abort();
    }
    const controller = new AbortController();
    activeNearbyAbortController = controller;
    const prevIdsKey = nearbyDrivers.map((d) => d.id).join(",");
    try {
      const url = `/api/drivers/nearby?lat=${encodeURIComponent(customerLat)}&lng=${encodeURIComponent(customerLng)}&radius=${encodeURIComponent(activeMaxMeters)}`;
      const res = await fetch(url, { signal: controller.signal });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("map.failedNearby"));
      if (activeNearbyAbortController !== controller) return;

      lastFinderErrorMsg = "";
      nearbyDrivers = Array.isArray(data.drivers) ? data.drivers : [];
      if (!nearbyDrivers.some((d) => d.id === selectedDriverId)) {
        selectedDriverId = null;
      }

      const nextIdsKey = nearbyDrivers.map((d) => d.id).join(",");
      const shouldFit = fitBounds || (prevIdsKey !== nextIdsKey && !hasOpenDriverPopup());
      renderDriversAndMarkers(lastFinderErrorMsg, { deferMarkersSync: shouldFit });
      if (shouldFit) {
        fitMapToCustomerAndDrivers({ animate: true });
        syncDriverMarkersOnMap();
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
      nearbyDrivers = [];
      selectedDriverId = null;
      lastFinderErrorMsg = (err && err.message) || "";
      renderDriversAndMarkers(lastFinderErrorMsg);
    } finally {
      if (activeNearbyAbortController === controller) {
        activeNearbyAbortController = null;
      }
    }
  }

  function createDriverCardEntry(driver) {
    const card = document.createElement("article");
    card.className = `driver-card${driver.id === selectedDriverId ? " is-selected" : ""}`;
    card.dataset.finderCard = driver.id;
    card.dataset.meters = String(driver.distanceMeters);

    const statusLabel =
      driver.status === "coming" ? t("map.statusComing") : t("map.statusAvailable");
    const distText = formatDistance(driver.distanceMeters);
    const callText = t("map.callDriverBtn");
    const displayName = driver.serviceName || driver.name;
    const vehicleText = `${driver.area} • ${driver.model} • ${driver.regNo}`;

    card.innerHTML = `
      <div class="driver-card-top">
        <div class="driver-identity">
          <div class="driver-icon-box">🛺</div>
          <div>
            <h3 class="driver-name">${escapeHtml(displayName)}</h3>
            <span class="driver-vehicle">${escapeHtml(vehicleText)}</span>
          </div>
        </div>
        <span class="status-pill">${escapeHtml(statusLabel)}</span>
      </div>
      <div class="driver-metrics">
        <span class="driver-metric tabular">📍 ${escapeHtml(distText)}</span>
        <span class="driver-metric tabular">⭐ ${escapeHtml(driver.rating)}</span>
      </div>
      <a href="${toTelHref(driver.phone)}" class="btn btn-primary call-driver-btn" data-finder-call="${escapeHtml(driver.id)}">
        ${escapeHtml(callText)}
      </a>
    `;

    const metricsEls = card.querySelectorAll(".driver-metric");
    const entry = {
      el: card,
      driver,
      nameEl: card.querySelector(".driver-name"),
      vehicleEl: card.querySelector(".driver-vehicle"),
      statusEl: card.querySelector(".status-pill"),
      distEl: metricsEls[0] || null,
      ratingEl: metricsEls[1] || null,
      callEl: card.querySelector("[data-finder-call]"),
      sig: [
        displayName,
        vehicleText,
        statusLabel,
        distText,
        driver.rating,
        driver.phone,
        callText,
      ].join("\u0001"),
      isSelected: driver.id === selectedDriverId,
    };

    card.addEventListener("click", (e) => {
      if (e.target.closest("[data-finder-call]")) return;
      selectDriver(entry.driver.id, { openPopup: true });
    });

    entry.callEl?.addEventListener("click", (e) => {
      handleCallClick(e, entry.driver);
    });

    return entry;
  }

  function updateDriverCardEntry(entry, driver) {
    entry.driver = driver;
    const isSelected = driver.id === selectedDriverId;
    if (entry.isSelected !== isSelected) {
      entry.el.classList.toggle("is-selected", isSelected);
      entry.isSelected = isSelected;
    }

    const statusLabel =
      driver.status === "coming" ? t("map.statusComing") : t("map.statusAvailable");
    const distText = formatDistance(driver.distanceMeters);
    const callText = t("map.callDriverBtn");
    const displayName = driver.serviceName || driver.name;
    const vehicleText = `${driver.area} • ${driver.model} • ${driver.regNo}`;

    const nextSig = [
      displayName,
      vehicleText,
      statusLabel,
      distText,
      driver.rating,
      driver.phone,
      callText,
    ].join("\u0001");

    if (entry.sig === nextSig) return;

    entry.sig = nextSig;
    entry.el.dataset.meters = String(driver.distanceMeters);
    if (entry.nameEl && entry.nameEl.textContent !== displayName) {
      entry.nameEl.textContent = displayName;
    }
    if (entry.vehicleEl && entry.vehicleEl.textContent !== vehicleText) {
      entry.vehicleEl.textContent = vehicleText;
    }
    if (entry.statusEl && entry.statusEl.textContent !== statusLabel) {
      entry.statusEl.textContent = statusLabel;
    }
    const nextDistLabel = `📍 ${distText}`;
    if (entry.distEl && entry.distEl.textContent !== nextDistLabel) {
      entry.distEl.textContent = nextDistLabel;
    }
    const nextRatingLabel = `⭐ ${driver.rating}`;
    if (entry.ratingEl && entry.ratingEl.textContent !== nextRatingLabel) {
      entry.ratingEl.textContent = nextRatingLabel;
    }
    if (entry.callEl) {
      const nextHref = toTelHref(driver.phone);
      if (entry.callEl.getAttribute("href") !== nextHref) {
        entry.callEl.href = nextHref;
      }
      if (entry.callEl.textContent !== callText) {
        entry.callEl.textContent = callText;
      }
    }
  }

  function renderDriversListIncremental(listEl) {
    if (!listEl) return;

    if (nearbyDrivers.length === 0) {
      for (const entry of driverCardEntriesById.values()) {
        entry.el.remove();
      }
      driverCardEntriesById.clear();

      const emptyTitle = t("map.noDriversTitle");
      const emptyBody =
        lastFinderErrorMsg ||
        (hasSearchCoordinates ? t("map.noDriversWithGps") : t("map.noDriversNoGps"));
      const emptyCta = t("map.driverDashArrow");
      const nextEmptySig = [emptyTitle, emptyBody, emptyCta].join("\u0001");

      if (!emptyNearbyCardEl) {
        emptyNearbyCardEl = document.createElement("div");
        emptyNearbyCardEl.className = "driver-card empty-nearby-card";
        emptyNearbyCardEl.innerHTML = `
          <h3 class="empty-card-title" style="margin:0 0 8px;font-size:1.125rem;font-weight:800;"></h3>
          <p class="empty-card-body" style="margin:0 0 12px;color:var(--slate-600);font-size:0.9375rem;"></p>
          <a href="driver-dashboard.html" class="btn btn-outline btn-sm empty-card-cta"></a>
        `;
      }

      if (emptyNearbyCardSig !== nextEmptySig) {
        emptyNearbyCardEl.querySelector(".empty-card-title").textContent = emptyTitle;
        emptyNearbyCardEl.querySelector(".empty-card-body").textContent = emptyBody;
        emptyNearbyCardEl.querySelector(".empty-card-cta").textContent = emptyCta;
        emptyNearbyCardSig = nextEmptySig;
      }

      if (emptyNearbyCardEl.parentNode !== listEl) {
        listEl.appendChild(emptyNearbyCardEl);
      }
      return;
    }

    if (emptyNearbyCardEl && emptyNearbyCardEl.parentNode) {
      emptyNearbyCardEl.remove();
      emptyNearbyCardSig = "";
    }

    const activeIds = new Set(nearbyDrivers.map((d) => d.id));
    for (const [id, entry] of driverCardEntriesById.entries()) {
      if (!activeIds.has(id)) {
        entry.el.remove();
        driverCardEntriesById.delete(id);
      }
    }

    nearbyDrivers.forEach((driver, index) => {
      let entry = driverCardEntriesById.get(driver.id);
      if (!entry) {
        entry = createDriverCardEntry(driver);
        driverCardEntriesById.set(driver.id, entry);
      } else {
        updateDriverCardEntry(entry, driver);
      }

      const currentChildAtIndex = listEl.children[index];
      if (currentChildAtIndex !== entry.el) {
        listEl.insertBefore(entry.el, currentChildAtIndex || null);
      }
    });
  }

  function renderDriversAndMarkers(errorMsg = lastFinderErrorMsg, { deferMarkersSync = false } = {}) {
    lastFinderErrorMsg = errorMsg || "";
    syncFinderHeaderCopy();

    const activeAreaStatus = document.getElementById("activeAreaStatus");
    if (activeAreaStatus) {
      const nextStatusText = hasSearchCoordinates
        ? t("find.liveAreaStatus", {
            prefix: t("find.deviceGpsAccuracy", { acc: customerAccuracyM }),
            count: nearbyDrivers.length,
            suffix: nearbyDrivers.length === 1 ? "" : "s",
          })
        : t("find.defaultAreaStatus");
      if (activeAreaStatus.textContent !== nextStatusText) {
        activeAreaStatus.textContent = nextStatusText;
      }
    }

    const filterBar = document.querySelector(".distance-pills");
    if (filterBar) {
      const pills = filterBar.querySelectorAll("[data-max-meters]");
      if (pills[0]) {
        const pill0Text = hasSearchCoordinates
          ? t("map.within5kmCount", { count: nearbyDrivers.length })
          : t("map.within5km");
        if (pills[0].textContent !== pill0Text) pills[0].textContent = pill0Text;
      }
      if (pills[1]) {
        const pill1Text = t("map.within1km");
        if (pills[1].textContent !== pill1Text) pills[1].textContent = pill1Text;
      }
      if (pills[2]) {
        const pill2Text = t("map.within2_5km");
        if (pills[2].textContent !== pill2Text) pills[2].textContent = pill2Text;
      }
    }

    updateCustomerMarkerOnMap();
    if (!deferMarkersSync) {
      syncDriverMarkersOnMap();
    }

    renderDriversListIncremental(document.getElementById("finderDriversList"));
    updateSelectedBanner();
  }

  function updateSelectedBanner() {
    const driver = nearbyDrivers.find((d) => d.id === selectedDriverId) || null;
    const banner = document.getElementById("mapSelectedBanner");
    const mobileStickyCallBtn = document.getElementById("mobileStickyCallBtn");

    if (!driver) {
      selectedBannerSig = "";
      if (banner && banner.style.display !== "none") banner.style.display = "none";
      if (mobileStickyCallBtn) {
        if (mobileStickyCallBtn.style.display !== "none") mobileStickyCallBtn.style.display = "none";
        mobileStickyCallBtn.onclick = null;
      }
      return;
    }

    const availLabel = driver.status === "coming" ? t("map.statusComingShort") : t("map.statusAvailable");
    const bannerNameText = driver.serviceName || driver.name;
    const bannerMetaText = `${availLabel} • ${formatDistance(driver.distanceMeters)} • ⭐ ${driver.rating}`;
    const callBtnText = t("map.callDriverBtn");
    const mobileCallText = t("find.mobileCallDriver");
    const nextSig = [
      driver.id,
      bannerNameText,
      bannerMetaText,
      driver.phone,
      callBtnText,
      mobileCallText,
    ].join("\u0001");

    if (banner && banner.style.display !== "flex") banner.style.display = "flex";
    if (mobileStickyCallBtn && mobileStickyCallBtn.style.display !== "inline-flex") {
      mobileStickyCallBtn.style.display = "inline-flex";
    }

    if (selectedBannerSig === nextSig) return;
    selectedBannerSig = nextSig;

    const bannerName = document.getElementById("bannerDriverName");
    const bannerMeta = document.getElementById("bannerDriverMeta");
    const bannerCallBtn = document.getElementById("bannerCallBtn");

    if (bannerName) bannerName.textContent = bannerNameText;
    if (bannerMeta) bannerMeta.textContent = bannerMetaText;
    if (bannerCallBtn) {
      bannerCallBtn.href = toTelHref(driver.phone);
      bannerCallBtn.textContent = callBtnText;
      bannerCallBtn.onclick = (e) => handleCallClick(e, driver);
    }
    if (mobileStickyCallBtn) {
      mobileStickyCallBtn.textContent = mobileCallText;
      mobileStickyCallBtn.onclick = (e) => handleCallClick(e, driver);
    }
  }

  function selectDriver(driverId, { openPopup = false } = {}) {
    selectedDriverId = driverId;

    for (const [id, cardEntry] of driverCardEntriesById.entries()) {
      const nextSel = id === driverId;
      if (cardEntry.isSelected !== nextSel) {
        cardEntry.el.classList.toggle("is-selected", nextSel);
        cardEntry.isSelected = nextSel;
      }
    }

    for (const [id, markerEntry] of driverMarkersById.entries()) {
      const nextSel = id === driverId;
      const nextIconSig = getDriverIconSignature(markerEntry.driver, nextSel);
      if (markerEntry.iconSig !== nextIconSig) {
        markerEntry.marker.setIcon(buildDriverDivIcon(markerEntry.driver, nextSel));
        markerEntry.iconSig = nextIconSig;
        markerEntry.isSelected = nextSel;
      }
      if (nextSel && openPopup) {
        leafletMap?.panTo(markerEntry.marker.getLatLng(), { animate: true });
        markerEntry.marker.openPopup();
      }
    }

    updateSelectedBanner();
  }

  // Radius filter pills
  const filterButtons = document.querySelectorAll("[data-max-meters]");
  if (filterButtons[0]) filterButtons[0].dataset.maxMeters = "5000";
  if (filterButtons[1]) {
    filterButtons[1].dataset.maxMeters = "1000";
    filterButtons[1].textContent = t("map.within1km");
  }
  if (filterButtons[2]) {
    filterButtons[2].dataset.maxMeters = "2500";
    filterButtons[2].textContent = t("map.within2_5km");
  }

  filterButtons.forEach((pill) => {
    pill.addEventListener("click", () => {
      activeMaxMeters = Number(pill.dataset.maxMeters) || 5000;
      filterButtons.forEach((p) => p.classList.toggle("is-active", p === pill));
      if (hasSearchCoordinates) {
        updateViewToggleUI("street");
      }
      fetchAndRenderNearbyDrivers({ fitBounds: true });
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

  // Boot immediately with real Sri Lanka OpenStreetMap view (zero fake location or fake drivers)
  enterFinderWorkspace({
    lat: null,
    lng: null,
    zoom: SRI_LANKA_OVERVIEW_ZOOM,
    keepGateVisible: true,
  });

  if (window.AtoZI18n) {
    window.AtoZI18n.onChange(() => {
      renderDriversAndMarkers();
    });
  }

  window.addEventListener("beforeunload", stopPolling);
})();
