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
  const tProvince = (name) => (window.AtoZI18n ? window.AtoZI18n.tProvince(name) : name);
  const tDistrict = (name) => (window.AtoZI18n ? window.AtoZI18n.tDistrict(name) : name);
  const tDsDivision = (name) => (window.AtoZI18n ? window.AtoZI18n.tDsDivision(name) : name);
  const tTown = (name) => (window.AtoZI18n ? window.AtoZI18n.tTown(name) : name);
  const tLocationText = (name) => (window.AtoZI18n ? window.AtoZI18n.tLocationText(name) : name);
  const locApi = window.AtoZSriLankaLocations || null;
  const vehicleApi = window.AtoZVehicleTypes;
  const getVehicleCode = (d) =>
    vehicleApi
      ? vehicleApi.normalizeStoredVehicleType(d && (d.vehicleType || d.vehicle_type || d.vehicle))
      : "three_wheel";
  const getVehicleIcon = (d) =>
    vehicleApi ? vehicleApi.getVehicleIcon(getVehicleCode(d)) : "🛺";
  const getVehicleLabel = (d) =>
    vehicleApi ? vehicleApi.getVehicleLabel(getVehicleCode(d), t) : "Three Wheel / Tuk";
  const formatVehicleDisplay = (d) => `${getVehicleIcon(d)} ${getVehicleLabel(d)}`;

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
  let activeStatusFilter = "all";
  let activeVehicleType = "all";
  let searchQuery = "";
  let locationFilters = {
    province: "",
    district: "",
    dsDivision: "",
    town: "",
  };
  let rawNearbyDrivers = [];
  let rawOfflineDrivers = [];
  let nearbyDrivers = [];
  let offlineDrivers = [];
  let selectedDriverId = null;
  let pollTimer = null;
  let activeNearbyAbortController = null;

  const searchToggleBtnEl = document.getElementById("finderSearchToggleBtn");
  const searchBoxEl = document.getElementById("finderSearchBox");
  const searchInputEl = document.getElementById("finderSearchInput");
  const searchBtnEl = document.getElementById("finderSearchBtn");
  const filterProvinceEl = document.getElementById("finderFilterProvince");
  const filterDistrictEl = document.getElementById("finderFilterDistrict");
  const filterDsDivisionEl = document.getElementById("finderFilterDsDivision");
  const filterTownEl = document.getElementById("finderFilterTown");
  const statusFilterButtons = document.querySelectorAll("#finderStatusFilter [data-status-filter]");
  const clearFiltersBtn = document.getElementById("finderClearFiltersBtn");

  function hasLocationFilter() {
    return Boolean(
      locationFilters.province ||
        locationFilters.district ||
        locationFilters.dsDivision ||
        locationFilters.town
    );
  }

  function hasAnyNonDefaultFilter() {
    return (
      hasLocationFilter() ||
      activeStatusFilter !== "all" ||
      activeVehicleType !== "all" ||
      Boolean(searchQuery.trim())
    );
  }

  function canFetchDrivers() {
    return (
      hasSearchCoordinates ||
      hasLocationFilter() ||
      activeStatusFilter === "offline" ||
      activeStatusFilter === "all"
    );
  }

  function matchesSearchFilter(driver) {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const digitsQuery = q.replace(/\D/g, "");
    const phoneDigits = String(driver.phone || "").replace(/\D/g, "");
    const fields = [
      driver.serviceName,
      driver.name,
      driver.fullName,
      driver.id,
      driver.regNo,
      driver.model,
      driver.colour,
      getVehicleCode(driver),
      getVehicleLabel(driver),
      formatVehicleDisplay(driver),
      driver.phone,
      driver.town,
      driver.dsDivision,
      driver.district,
      driver.province,
      driver.town ? tTown(driver.town) : "",
      driver.dsDivision ? tDsDivision(driver.dsDivision) : "",
      driver.district ? tDistrict(driver.district) : "",
      driver.province ? tProvince(driver.province) : "",
      driver.area,
      driver.area ? tLocationText(driver.area) : "",
      driver.registeredArea,
      driver.registeredArea ? tLocationText(driver.registeredArea) : "",
    ];
    if (
      fields.some(
        (val) => typeof val === "string" && val.trim().toLowerCase().includes(q)
      )
    ) {
      return true;
    }
    return Boolean(digitsQuery && digitsQuery.length >= 2 && phoneDigits.includes(digitsQuery));
  }

  function applyClientSearchAndSync() {
    nearbyDrivers = rawNearbyDrivers.filter(matchesSearchFilter);
    offlineDrivers = rawOfflineDrivers.filter(matchesSearchFilter);
    if (!nearbyDrivers.some((d) => d.id === selectedDriverId)) {
      selectedDriverId = null;
    }
  }

  function formatOfflineLocationDetails(driver) {
    const parts = [
      driver.town ? tTown(driver.town) : "",
      driver.dsDivision ? tDsDivision(driver.dsDivision) : "",
      driver.district ? tDistrict(driver.district) : "",
      driver.province ? tProvince(driver.province) : "",
    ]
      .map((val) => (typeof val === "string" ? val.trim() : ""))
      .filter(Boolean);
    if (parts.length > 0) return parts.join(", ");
    const fallbackArea = driver.registeredArea || driver.area || "";
    return fallbackArea ? tLocationText(fallbackArea) : "—";
  }

  function fillFilterSelect(selectEl, items, placeholderText, labelFn, selectedVal, enabled) {
    if (!selectEl) return;
    selectEl.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = placeholderText;
    selectEl.appendChild(placeholder);
    items.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item;
      opt.textContent = labelFn ? labelFn(item) : item;
      selectEl.appendChild(opt);
    });
    selectEl.disabled = !enabled;
    selectEl.value = selectedVal && items.includes(selectedVal) ? selectedVal : "";
  }

  function syncLocationFilterDropdowns() {
    if (!locApi || !filterProvinceEl) return;
    const provinces = locApi.getProvinces();
    if (!provinces.includes(locationFilters.province)) {
      locationFilters.province = "";
    }
    fillFilterSelect(
      filterProvinceEl,
      provinces,
      t("admin.allProvinces"),
      tProvince,
      locationFilters.province,
      provinces.length > 0
    );

    const districts = locationFilters.province ? locApi.getDistricts(locationFilters.province) : [];
    if (!districts.includes(locationFilters.district)) {
      locationFilters.district = "";
    }
    fillFilterSelect(
      filterDistrictEl,
      districts,
      t("admin.allDistricts"),
      tDistrict,
      locationFilters.district,
      Boolean(locationFilters.province) && districts.length > 0
    );

    const dsDivisions =
      locationFilters.province && locationFilters.district
        ? locApi.getDsDivisions(locationFilters.province, locationFilters.district)
        : [];
    if (!dsDivisions.includes(locationFilters.dsDivision)) {
      locationFilters.dsDivision = "";
    }
    fillFilterSelect(
      filterDsDivisionEl,
      dsDivisions,
      t("admin.allDsDivisions"),
      tDsDivision,
      locationFilters.dsDivision,
      Boolean(locationFilters.district) && dsDivisions.length > 0
    );

    const towns =
      locationFilters.province && locationFilters.district && locationFilters.dsDivision
        ? locApi.getTowns(
            locationFilters.province,
            locationFilters.district,
            locationFilters.dsDivision
          )
        : [];
    if (!towns.includes(locationFilters.town)) {
      locationFilters.town = "";
    }
    fillFilterSelect(
      filterTownEl,
      towns,
      t("admin.allTowns"),
      tTown,
      locationFilters.town,
      Boolean(locationFilters.dsDivision) && towns.length > 0
    );

    if (clearFiltersBtn) {
      clearFiltersBtn.disabled = !hasAnyNonDefaultFilter();
    }
  }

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
    const icon = getVehicleIcon(driver);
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

  function buildDriverPopupElement(entry) {
    const driver = entry.driver;
    const wrap = document.createElement("div");
    wrap.className = "tuk-popup-card";
    const statusText = driver.status === "coming" ? t("map.statusComingShort") : t("map.statusAvailable");
    const vehicleDisplay = formatVehicleDisplay(driver);

    wrap.innerHTML = `
      <strong>${escapeHtml(driver.serviceName || driver.name)}</strong>
      <div class="tuk-popup-meta">
        <span>${escapeHtml(vehicleDisplay)}</span>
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
    if (!map) return;

    const mappableDrivers = nearbyDrivers.filter(
      (driver) =>
        driver &&
        driver.isOnline !== false &&
        typeof driver.latitude === "number" &&
        typeof driver.longitude === "number"
    );

    if (mappableDrivers.length === 0) {
      if (hasSearchCoordinates && customerLat !== null && customerLng !== null) {
        map.setView([customerLat, customerLng], CUSTOMER_FOCUS_ZOOM, { animate });
      } else {
        map.setView(SRI_LANKA_CENTER, SRI_LANKA_OVERVIEW_ZOOM, { animate });
      }
      return;
    }

    const initialPoints =
      hasSearchCoordinates && customerLat !== null && customerLng !== null
        ? [[customerLat, customerLng]]
        : [];
    const bounds = window.L.latLngBounds(initialPoints);
    mappableDrivers.forEach((driver) => {
      bounds.extend([driver.latitude, driver.longitude]);
    });

    map.fitBounds(bounds, {
      paddingTopLeft: [76, 62],
      paddingBottomRight: [76, 48],
      maxZoom: CUSTOMER_FOCUS_ZOOM,
      animate,
    });
  }

  function getDriverIconSignature(driver, isSelected) {
    return `${getVehicleCode(driver)}\u0001${driver.name || ""}\u0001${formatShortDist(driver.distanceMeters)}\u0001${isSelected ? "1" : "0"}`;
  }

  function getDriverPopupSignature(driver) {
    return [
      driver.serviceName || driver.name || "",
      formatVehicleDisplay(driver),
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

    // Offline drivers never get live map markers
    const mappableDrivers = nearbyDrivers.filter(
      (d) =>
        d &&
        d.isOnline !== false &&
        typeof d.latitude === "number" &&
        typeof d.longitude === "number"
    );
    const activeIds = new Set(mappableDrivers.map((d) => d.id));
    const displayCoords = computeDisplayCoordsMap(mappableDrivers, map);

    // Remove markers ONLY for drivers no longer returned as online
    for (const [id, entry] of driverMarkersById.entries()) {
      if (!activeIds.has(id)) {
        entry.marker.remove();
        driverMarkersById.delete(id);
      }
    }

    // Reuse existing markers and update ONLY when coords, icon label/selection, or popup changed
    mappableDrivers.forEach((driver) => {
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
    if (canFetchDrivers()) {
      pollTimer = setInterval(() => {
        if (canFetchDrivers()) {
          fetchAndRenderNearbyDrivers();
        }
      }, POLL_INTERVAL_MS);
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

    if (canFetchDrivers()) {
      await fetchAndRenderNearbyDrivers({ fitBounds: false });
    } else {
      rawNearbyDrivers = [];
      rawOfflineDrivers = [];
      nearbyDrivers = [];
      offlineDrivers = [];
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
     Real API Fetch: GET /api/drivers/nearby (GPS + Location + Status + Vehicle)
     ------------------------------------------------------------------------ */
  async function fetchAndRenderNearbyDrivers({ fitBounds = false } = {}) {
    if (!canFetchDrivers()) {
      rawNearbyDrivers = [];
      rawOfflineDrivers = [];
      nearbyDrivers = [];
      offlineDrivers = [];
      selectedDriverId = null;
      lastFinderErrorMsg = "";
      renderDriversAndMarkers();
      return;
    }
    if (activeNearbyAbortController) {
      activeNearbyAbortController.abort();
    }
    const controller = new AbortController();
    activeNearbyAbortController = controller;
    const prevIdsKey = nearbyDrivers.map((d) => d.id).join(",");
    try {
      const params = new URLSearchParams();
      if (hasSearchCoordinates && customerLat !== null && customerLng !== null) {
        params.set("lat", String(customerLat));
        params.set("lng", String(customerLng));
        params.set("radius", String(activeMaxMeters));
      }
      // Without GPS or Location, 'all' still loads registered eligible Offline drivers seamlessly
      const effectiveApiStatus =
        activeStatusFilter === "all" && !hasSearchCoordinates && !hasLocationFilter()
          ? "offline"
          : activeStatusFilter || "all";
      params.set("status", effectiveApiStatus);
      if (activeVehicleType && activeVehicleType !== "all") {
        params.set("vehicleType", activeVehicleType);
      }
      if (locationFilters.province) params.set("province", locationFilters.province);
      if (locationFilters.district) params.set("district", locationFilters.district);
      if (locationFilters.dsDivision) params.set("dsDivision", locationFilters.dsDivision);
      if (locationFilters.town) params.set("town", locationFilters.town);

      const url = `/api/drivers/nearby?${params.toString()}`;
      const res = await fetch(url, { signal: controller.signal });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("map.failedNearby"));
      if (activeNearbyAbortController !== controller) return;

      lastFinderErrorMsg = "";
      const returnedDrivers = Array.isArray(data.drivers) ? data.drivers : [];
      if (Array.isArray(data.onlineDrivers) || Array.isArray(data.offlineDrivers)) {
        rawNearbyDrivers = Array.isArray(data.onlineDrivers) ? data.onlineDrivers : [];
        rawOfflineDrivers = Array.isArray(data.offlineDrivers) ? data.offlineDrivers : [];
      } else {
        rawNearbyDrivers = returnedDrivers.filter((d) => d.isOnline !== false);
        rawOfflineDrivers = returnedDrivers.filter((d) => d.isOnline === false);
      }

      applyClientSearchAndSync();

      const nextIdsKey = nearbyDrivers.map((d) => d.id).join(",");
      const shouldFit = fitBounds || (prevIdsKey !== nextIdsKey && !hasOpenDriverPopup());
      renderDriversAndMarkers(lastFinderErrorMsg, { deferMarkersSync: shouldFit });
      if (shouldFit) {
        fitMapToCustomerAndDrivers({ animate: true });
        syncDriverMarkersOnMap();
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
      rawNearbyDrivers = [];
      rawOfflineDrivers = [];
      nearbyDrivers = [];
      offlineDrivers = [];
      selectedDriverId = null;
      lastFinderErrorMsg = (err && err.message) || "";
      renderDriversAndMarkers(lastFinderErrorMsg);
    } finally {
      if (activeNearbyAbortController === controller) {
        activeNearbyAbortController = null;
      }
    }
  }

  function getDriverLocationMetric(driver) {
    if (driver.isOnline === false) {
      return `📍 ${t("find.registeredAreaValue", { area: formatOfflineLocationDetails(driver) })}`;
    }
    if (typeof driver.distanceMeters === "number" && Number.isFinite(driver.distanceMeters)) {
      return `📍 ${formatDistance(driver.distanceMeters)}`;
    }
    return `📍 ${t("find.registeredAreaValue", { area: formatOfflineLocationDetails(driver) })}`;
  }

  function getDriverStatusLabel(driver) {
    if (driver.isOnline === false || driver.status === "offline") {
      return t("find.statusOfflineBadge");
    }
    return driver.status === "coming" ? t("map.statusComing") : t("find.statusOnlineBadge");
  }

  function createDriverCardEntry(driver) {
    const isOffline = driver.isOnline === false;
    const card = document.createElement("article");
    card.className = `driver-card${!isOffline && driver.id === selectedDriverId ? " is-selected" : ""}`;
    card.dataset.finderCard = driver.id;
    card.dataset.meters = String(driver.distanceMeters ?? "");

    const statusLabel = getDriverStatusLabel(driver);
    const locationMetric = getDriverLocationMetric(driver);
    const callText = t("map.callDriverBtn");
    const displayName = driver.serviceName || driver.name;
    const vehicleIcon = getVehicleIcon(driver);
    const vehicleTypeText = formatVehicleDisplay(driver);
    const subArea = isOffline
      ? formatOfflineLocationDetails(driver)
      : driver.area
        ? tLocationText(driver.area)
        : "—";
    const vehicleText = `${subArea} • ${driver.model} • ${driver.regNo}`;
    const phoneText = driver.phone ? `📞 ${driver.phone}` : "";

    card.innerHTML = `
      <div class="driver-card-top">
        <div class="driver-identity">
          <div class="driver-icon-box">${vehicleIcon}</div>
          <div>
            <h3 class="driver-name">${escapeHtml(displayName)}</h3>
            <span class="driver-vehicle">${escapeHtml(vehicleText)}</span>
          </div>
        </div>
        <span class="status-pill${isOffline ? " status-pill--offline" : ""}">${escapeHtml(statusLabel)}</span>
      </div>
      <div class="driver-metrics">
        <span class="driver-metric driver-vehicle-type-metric">${escapeHtml(vehicleTypeText)}</span>
        <span class="driver-metric tabular">${escapeHtml(locationMetric)}</span>
        <span class="driver-metric driver-phone-metric tabular">${escapeHtml(phoneText)}</span>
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
      iconBoxEl: card.querySelector(".driver-icon-box"),
      nameEl: card.querySelector(".driver-name"),
      vehicleEl: card.querySelector(".driver-vehicle"),
      statusEl: card.querySelector(".status-pill"),
      vehicleTypeEl: metricsEls[0] || null,
      distEl: metricsEls[1] || null,
      phoneEl: metricsEls[2] || null,
      ratingEl: metricsEls[3] || null,
      callEl: card.querySelector("[data-finder-call]"),
      sig: [
        isOffline ? "off" : "on",
        displayName,
        vehicleIcon,
        vehicleTypeText,
        vehicleText,
        statusLabel,
        locationMetric,
        phoneText,
        driver.rating,
        driver.phone,
        callText,
      ].join("\u0001"),
      isSelected: !isOffline && driver.id === selectedDriverId,
    };

    card.addEventListener("click", (e) => {
      if (e.target.closest("[data-finder-call]")) return;
      if (!isOffline) {
        selectDriver(entry.driver.id, { openPopup: true });
      }
    });

    entry.callEl?.addEventListener("click", (e) => {
      handleCallClick(e, entry.driver);
    });

    return entry;
  }

  function updateDriverCardEntry(entry, driver) {
    entry.driver = driver;
    const isOffline = driver.isOnline === false;
    const isSelected = !isOffline && driver.id === selectedDriverId;
    if (entry.isSelected !== isSelected) {
      entry.el.classList.toggle("is-selected", isSelected);
      entry.isSelected = isSelected;
    }

    const statusLabel = getDriverStatusLabel(driver);
    const locationMetric = getDriverLocationMetric(driver);
    const callText = t("map.callDriverBtn");
    const displayName = driver.serviceName || driver.name;
    const vehicleIcon = getVehicleIcon(driver);
    const vehicleTypeText = formatVehicleDisplay(driver);
    const subArea = isOffline
      ? formatOfflineLocationDetails(driver)
      : driver.area
        ? tLocationText(driver.area)
        : "—";
    const vehicleText = `${subArea} • ${driver.model} • ${driver.regNo}`;
    const phoneText = driver.phone ? `📞 ${driver.phone}` : "";

    const nextSig = [
      isOffline ? "off" : "on",
      displayName,
      vehicleIcon,
      vehicleTypeText,
      vehicleText,
      statusLabel,
      locationMetric,
      phoneText,
      driver.rating,
      driver.phone,
      callText,
    ].join("\u0001");

    if (entry.sig === nextSig) return;

    entry.sig = nextSig;
    entry.el.dataset.meters = String(driver.distanceMeters ?? "");
    if (entry.iconBoxEl && entry.iconBoxEl.textContent !== vehicleIcon) {
      entry.iconBoxEl.textContent = vehicleIcon;
    }
    if (entry.nameEl && entry.nameEl.textContent !== displayName) {
      entry.nameEl.textContent = displayName;
    }
    if (entry.vehicleEl && entry.vehicleEl.textContent !== vehicleText) {
      entry.vehicleEl.textContent = vehicleText;
    }
    if (entry.statusEl) {
      entry.statusEl.className = `status-pill${isOffline ? " status-pill--offline" : ""}`;
      if (entry.statusEl.textContent !== statusLabel) {
        entry.statusEl.textContent = statusLabel;
      }
    }
    if (entry.vehicleTypeEl && entry.vehicleTypeEl.textContent !== vehicleTypeText) {
      entry.vehicleTypeEl.textContent = vehicleTypeText;
    }
    if (entry.distEl && entry.distEl.textContent !== locationMetric) {
      entry.distEl.textContent = locationMetric;
    }
    if (entry.phoneEl && entry.phoneEl.textContent !== phoneText) {
      entry.phoneEl.textContent = phoneText;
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

  function syncCardStack(stackEl, driversList, cacheKeyPrefix) {
    if (!stackEl) return;
    const activeKeys = new Set(driversList.map((d) => `${cacheKeyPrefix}:${d.id}`));
    for (const [key, entry] of driverCardEntriesById.entries()) {
      if (key.startsWith(`${cacheKeyPrefix}:`) && !activeKeys.has(key)) {
        entry.el.remove();
        driverCardEntriesById.delete(key);
      }
    }

    driversList.forEach((driver, index) => {
      const key = `${cacheKeyPrefix}:${driver.id}`;
      let entry = driverCardEntriesById.get(key);
      if (!entry) {
        entry = createDriverCardEntry(driver);
        driverCardEntriesById.set(key, entry);
      } else {
        updateDriverCardEntry(entry, driver);
      }

      const currentChildAtIndex = stackEl.children[index];
      if (currentChildAtIndex !== entry.el) {
        stackEl.insertBefore(entry.el, currentChildAtIndex || null);
      }
    });
  }

  function renderDriversListIncremental(listEl) {
    const emptyContainer = document.getElementById("finderEmptyContainer");
    const onlineSection = document.getElementById("finderOnlineSection");
    const onlineStack = document.getElementById("finderOnlineCards") || listEl;
    const onlineCountEl = document.getElementById("finderOnlineCount");
    const offlineSection = document.getElementById("finderOfflineSection");
    const offlineStack = document.getElementById("finderOfflineCards");
    const offlineCountEl = document.getElementById("finderOfflineCount");
    if (!onlineStack) return;

    const totalCount = nearbyDrivers.length + offlineDrivers.length;

    if (totalCount === 0) {
      syncCardStack(onlineStack, [], "on");
      syncCardStack(offlineStack, [], "off");
      if (onlineSection) onlineSection.style.display = "none";
      if (offlineSection) offlineSection.style.display = "none";

      const emptyTitle = t("find.noVehiclesFound");
      const emptyBody =
        lastFinderErrorMsg ||
        (activeStatusFilter === "online" && !hasSearchCoordinates && !hasLocationFilter()
          ? t("find.noOnlineNoLocationGps")
          : searchQuery.trim() || hasLocationFilter() || activeStatusFilter === "offline" || activeVehicleType !== "all"
            ? t("find.noDriversFiltered")
            : hasSearchCoordinates
              ? t("map.noDriversWithGps")
              : t("map.noDriversNoGps"));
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

      const targetEmptyHost = emptyContainer || onlineStack;
      if (emptyNearbyCardEl.parentNode !== targetEmptyHost) {
        targetEmptyHost.appendChild(emptyNearbyCardEl);
      }
      return;
    }

    if (emptyNearbyCardEl && emptyNearbyCardEl.parentNode) {
      emptyNearbyCardEl.remove();
      emptyNearbyCardSig = "";
    }

    if (onlineSection) {
      if (nearbyDrivers.length > 0 && (activeStatusFilter === "online" || activeStatusFilter === "all")) {
        onlineSection.style.display = "flex";
        if (onlineCountEl) onlineCountEl.textContent = String(nearbyDrivers.length);
        syncCardStack(onlineStack, nearbyDrivers, "on");
      } else {
        syncCardStack(onlineStack, [], "on");
        onlineSection.style.display = "none";
      }
    } else {
      syncCardStack(onlineStack, nearbyDrivers, "on");
    }

    if (offlineSection && offlineStack) {
      if (offlineDrivers.length > 0 && (activeStatusFilter === "offline" || activeStatusFilter === "all")) {
        offlineSection.style.display = "flex";
        if (offlineCountEl) offlineCountEl.textContent = String(offlineDrivers.length);
        syncCardStack(offlineStack, offlineDrivers, "off");
      } else {
        syncCardStack(offlineStack, [], "off");
        offlineSection.style.display = "none";
      }
    }
  }

  function renderDriversAndMarkers(errorMsg = lastFinderErrorMsg, { deferMarkersSync = false } = {}) {
    lastFinderErrorMsg = errorMsg || "";
    syncFinderHeaderCopy();

    const activeAreaStatus = document.getElementById("activeAreaStatus");
    if (activeAreaStatus) {
      const selectedLocParts = [
        locationFilters.town ? tTown(locationFilters.town) : "",
        locationFilters.dsDivision ? tDsDivision(locationFilters.dsDivision) : "",
        locationFilters.district ? tDistrict(locationFilters.district) : "",
        locationFilters.province ? tProvince(locationFilters.province) : "",
      ].filter(Boolean);
      const areaLabel = selectedLocParts.length
        ? selectedLocParts.join(" • ")
        : hasSearchCoordinates
          ? t("find.deviceGpsAccuracy", { acc: customerAccuracyM })
          : t("find.sriLankaMap");

      let nextStatusText;
      if (canFetchDrivers()) {
        const total = nearbyDrivers.length + offlineDrivers.length;
        nextStatusText = t("find.combinedSummaryStatus", {
          area: areaLabel,
          online: nearbyDrivers.length,
          offline: offlineDrivers.length,
          total,
        });
      } else {
        nextStatusText = t("find.defaultAreaStatus");
      }
      if (activeAreaStatus.textContent !== nextStatusText) {
        activeAreaStatus.textContent = nextStatusText;
      }
    }

    if (clearFiltersBtn) {
      clearFiltersBtn.disabled = !hasAnyNonDefaultFilter();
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

    const availLabel = driver.status === "coming" ? t("map.statusComingShort") : t("find.statusOnlineShort");
    const vehicleIcon = getVehicleIcon(driver);
    const vehicleTypeText = formatVehicleDisplay(driver);
    const bannerNameText = driver.serviceName || driver.name;
    const bannerDistText =
      typeof driver.distanceMeters === "number"
        ? formatDistance(driver.distanceMeters)
        : formatOfflineLocationDetails(driver);
    const bannerMetaText = `${vehicleTypeText} • ${availLabel} • ${bannerDistText} • 📞 ${driver.phone || ""}`;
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

    const bannerAvatar = document.getElementById("bannerVehicleAvatar");
    const bannerName = document.getElementById("bannerDriverName");
    const bannerMeta = document.getElementById("bannerDriverMeta");
    const bannerCallBtn = document.getElementById("bannerCallBtn");

    if (bannerAvatar) bannerAvatar.textContent = vehicleIcon;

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

    for (const [key, cardEntry] of driverCardEntriesById.entries()) {
      const nextSel = key.startsWith("on:") && cardEntry.driver && cardEntry.driver.id === driverId;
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

  // Vehicle type filter pills
  const vehicleFilterButtons = document.querySelectorAll("#finderVehicleFilter [data-vehicle-type]");
  vehicleFilterButtons.forEach((pill) => {
    pill.addEventListener("click", () => {
      activeVehicleType = pill.dataset.vehicleType || "all";
      vehicleFilterButtons.forEach((p) => p.classList.toggle("is-active", p === pill));
      triggerFilterFetch();
    });
  });

  // Collapsible search icon button + live search input
  function setSearchBoxOpen(open) {
    if (!searchBoxEl || !searchToggleBtnEl) return;
    searchBoxEl.hidden = !open;
    searchToggleBtnEl.classList.toggle("is-active", open);
    searchToggleBtnEl.setAttribute("aria-expanded", String(open));
    if (open && searchInputEl) {
      searchInputEl.focus();
    }
  }

  function handleSearchUpdate() {
    searchQuery = searchInputEl ? searchInputEl.value : "";
    applyClientSearchAndSync();
    renderDriversAndMarkers();
    if (hasSearchCoordinates || hasLocationFilter()) {
      fitMapToCustomerAndDrivers({ animate: false });
      syncDriverMarkersOnMap();
    }
  }

  searchToggleBtnEl?.addEventListener("click", () => {
    const currentlyOpen = Boolean(searchBoxEl && !searchBoxEl.hidden);
    setSearchBoxOpen(!currentlyOpen);
  });

  searchInputEl?.addEventListener("input", handleSearchUpdate);
  searchInputEl?.addEventListener("search", handleSearchUpdate);
  searchInputEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSearchUpdate();
    } else if (e.key === "Escape" && !searchInputEl.value) {
      setSearchBoxOpen(false);
    }
  });
  searchBtnEl?.addEventListener("click", () => {
    handleSearchUpdate();
    searchInputEl?.focus();
  });

  // Location & Status filters
  function triggerFilterFetch() {
    syncLocationFilterDropdowns();
    statusFilterButtons.forEach((pill) => {
      pill.classList.toggle("is-active", pill.dataset.statusFilter === activeStatusFilter);
    });
    if (canFetchDrivers()) {
      fetchAndRenderNearbyDrivers({ fitBounds: true });
      startPolling();
    } else {
      rawNearbyDrivers = [];
      rawOfflineDrivers = [];
      nearbyDrivers = [];
      offlineDrivers = [];
      selectedDriverId = null;
      lastFinderErrorMsg = "";
      renderDriversAndMarkers();
      syncDriverMarkersOnMap();
    }
  }

  filterProvinceEl?.addEventListener("change", () => {
    locationFilters.province = filterProvinceEl.value || "";
    locationFilters.district = "";
    locationFilters.dsDivision = "";
    locationFilters.town = "";
    triggerFilterFetch();
  });

  filterDistrictEl?.addEventListener("change", () => {
    locationFilters.district = filterDistrictEl.value || "";
    locationFilters.dsDivision = "";
    locationFilters.town = "";
    triggerFilterFetch();
  });

  filterDsDivisionEl?.addEventListener("change", () => {
    locationFilters.dsDivision = filterDsDivisionEl.value || "";
    locationFilters.town = "";
    triggerFilterFetch();
  });

  filterTownEl?.addEventListener("change", () => {
    locationFilters.town = filterTownEl.value || "";
    triggerFilterFetch();
  });

  statusFilterButtons.forEach((pill) => {
    pill.addEventListener("click", () => {
      activeStatusFilter = pill.dataset.statusFilter || "all";
      triggerFilterFetch();
    });
  });

  clearFiltersBtn?.addEventListener("click", () => {
    locationFilters = { province: "", district: "", dsDivision: "", town: "" };
    activeStatusFilter = "all";
    activeVehicleType = "all";
    searchQuery = "";
    if (searchInputEl) searchInputEl.value = "";
    setSearchBoxOpen(false);
    vehicleFilterButtons.forEach((p) => p.classList.toggle("is-active", p.dataset.vehicleType === "all"));
    triggerFilterFetch();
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
    const isOffline = driver.isOnline === false;
    if (!isOffline) {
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
    }

    const detailLine = isOffline
      ? `${t("find.registeredAreaValue", { area: driver.registeredArea || driver.area || "—" })} • ⭐ ${driver.rating}`
      : `${driver.area || "—"} • ${typeof driver.distanceMeters === "number" ? formatDistance(driver.distanceMeters) : t("find.registeredAreaValue", { area: driver.registeredArea || driver.area || "—" })} • ⭐ ${driver.rating}`;

    openModal({
      title: t("map.callModalTitle", { name: driver.serviceName || driver.name }),
      bodyHtml: `
        <p>${t("map.callModalBody")}</p>
        <div class="modal-call-box">
          <strong>📞 ${escapeHtml(driver.phone)}</strong>
          <span>${escapeHtml(formatVehicleDisplay(driver))} • ${escapeHtml(detailLine)}</span>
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

  // Boot immediately with real Sri Lanka OpenStreetMap view and location dropdowns
  syncLocationFilterDropdowns();
  enterFinderWorkspace({
    lat: null,
    lng: null,
    zoom: SRI_LANKA_OVERVIEW_ZOOM,
    keepGateVisible: true,
  });

  if (window.AtoZI18n) {
    window.AtoZI18n.onChange(() => {
      syncLocationFilterDropdowns();
      applyClientSearchAndSync();
      renderDriversAndMarkers();
    });
  }

  window.addEventListener("beforeunload", stopPolling);
})();
