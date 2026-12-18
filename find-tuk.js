/* ==========================================================================
   AtoZ TukGo — Step 5: Nearby Tuk Finder (Real GPS + Real Nearby API)
   Preserves the Sri Lanka Map UI while replacing static data with
   GET /api/drivers/nearby?lat=...&lng=...&radius=...
   ========================================================================== */

(() => {
  "use strict";

  const LOCATIONS = {
    colombo: {
      heading: "Colombo 07, Sri Lanka",
      inset: "Colombo 07 • Active",
      lat: 6.9147,
      lng: 79.8612,
      dotX: 24,
      dotY: 108,
      park: "Viharamahadevi Park",
      lake: "Beira Lake",
      roadWest: "Galle Road (A2)",
      roadMain: "Dharmapala Mawatha",
      roadNorth: "Sir James Peiris Mw",
      roadSouth: "Ananda Coomaraswamy Mw",
    },
    colombo3: {
      heading: "Colombo 03 (Kollupitiya), Sri Lanka",
      inset: "Colombo 03 • Active",
      lat: 6.9061,
      lng: 79.852,
      dotX: 24,
      dotY: 111,
      park: "Galle Face Green",
      lake: "Beira Lake",
      roadWest: "Galle Road (A2)",
      roadMain: "Kollupitiya Lane",
      roadNorth: "Duplication Road",
      roadSouth: "Marine Drive",
    },
    kandy: {
      heading: "Kandy City, Sri Lanka",
      inset: "Kandy • Active",
      lat: 7.2906,
      lng: 80.6337,
      dotX: 54,
      dotY: 95,
      park: "Udawattakele Reserve",
      lake: "Kandy Lake",
      roadWest: "Peradeniya Road (A1)",
      roadMain: "Dalada Veediya",
      roadNorth: "Sangaraja Mawatha",
      roadSouth: "William Gopallawa Mw",
    },
    galle: {
      heading: "Galle Fort, Sri Lanka",
      inset: "Galle • Active",
      lat: 6.0329,
      lng: 80.2168,
      dotX: 40,
      dotY: 145,
      park: "Galle Fort Ramparts",
      lake: "Galle Harbour",
      roadWest: "Matara Road (A2)",
      roadMain: "Wakwella Road",
      roadNorth: "Church Street",
      roadSouth: "Lighthouse Street",
    },
    negombo: {
      heading: "Negombo, Sri Lanka",
      inset: "Negombo • Active",
      lat: 7.2008,
      lng: 79.8737,
      dotX: 23,
      dotY: 94,
      park: "Negombo Beach Park",
      lake: "Negombo Lagoon",
      roadWest: "Lewis Place",
      roadMain: "Colombo Road (A3)",
      roadNorth: "Porutota Road",
      roadSouth: "Main Street",
    },
    matara: {
      heading: "Matara Town, Sri Lanka",
      inset: "Matara • Active",
      lat: 5.9549,
      lng: 80.555,
      dotX: 53,
      dotY: 151,
      park: "Matara Beach Park",
      lake: "Nilwala River",
      roadWest: "Tangalle Road (A2)",
      roadMain: "Anagarika Dharmapala Mw",
      roadNorth: "Hakmana Road",
      roadSouth: "Fort Road",
    },
  };

  let activeCity = "colombo";
  let customerLat = LOCATIONS.colombo.lat;
  let customerLng = LOCATIONS.colombo.lng;
  let locationSourceLabel = "Location allowed";
  let activeMaxMeters = 5000;
  let nearbyDrivers = [];
  let selectedDriverId = null;
  let pollTimer = null;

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
     Helpers
     ------------------------------------------------------------------------ */
  function formatDistance(meters) {
    if (meters < 1000) return `${meters} m away`;
    return `${(meters / 1000).toFixed(1)} km away`;
  }

  function formatShortDist(meters) {
    if (meters < 1000) return `${meters}m`;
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
        "margin:14px auto 0;max-width:420px;padding:10px 14px;border-radius:10px;background:#FEF2F2;border:1px solid #FCA5A5;color:#991B1B;font-size:0.85rem;font-weight:700;";
      document.querySelector(".gate-actions")?.insertAdjacentElement("afterend", notice);
    }
    notice.textContent = msg;
    notice.style.display = "block";
  }

  /* ------------------------------------------------------------------------
     Stage 1 <-> Stage 2 Transitions (Real GPS / Manual Sri Lanka Location)
     ------------------------------------------------------------------------ */
  const locationGateWrap = document.getElementById("locationGateWrap");
  const gateDefaultContent = document.getElementById("gateDefaultContent");
  const locatingOverlay = document.getElementById("locatingOverlay");
  const finderWorkspace = document.getElementById("finderWorkspace");
  const allowLocationBtn = document.getElementById("allowLocationBtn");
  const chooseManualBtn = document.getElementById("chooseManualBtn");
  const manualPickerPanel = document.getElementById("manualPickerPanel");
  const changeLocationBtn = document.getElementById("changeLocationBtn");

  async function enterFinderWorkspace(cityKey, lat, lng, labelPrefix) {
    applyCity(cityKey);
    customerLat = lat;
    customerLng = lng;
    locationSourceLabel = labelPrefix;

    if (gateDefaultContent) gateDefaultContent.style.display = "none";
    if (locatingOverlay) locatingOverlay.classList.add("is-active");

    await fetchAndRenderNearbyDrivers();

    if (locationGateWrap) locationGateWrap.style.display = "none";
    if (locatingOverlay) locatingOverlay.classList.remove("is-active");
    if (gateDefaultContent) gateDefaultContent.style.display = "block";
    if (finderWorkspace) finderWorkspace.classList.add("is-active");
    syncPinPositions();

    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(fetchAndRenderNearbyDrivers, 10000);
  }

  if (allowLocationBtn) {
    allowLocationBtn.addEventListener("click", () => {
      if (!("geolocation" in navigator)) {
        showGateNotice("Browser GPS is not supported. Please choose a Sri Lankan area manually.");
        manualPickerPanel?.classList.add("is-open");
        return;
      }

      allowLocationBtn.disabled = true;
      allowLocationBtn.textContent = "📍 Requesting GPS...";

      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          allowLocationBtn.disabled = false;
          allowLocationBtn.textContent = "📍 Allow Location";
          const { latitude, longitude, accuracy } = pos.coords;
          const headingEl = document.getElementById("activeAreaHeading");
          await enterFinderWorkspace(
            "colombo",
            latitude,
            longitude,
            `🟢 Device GPS (${latitude.toFixed(4)}, ${longitude.toFixed(4)} • ±${Math.round(accuracy || 0)}m)`
          );
          if (headingEl) {
            headingEl.textContent = `Your GPS Location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`;
          }
        },
        (err) => {
          allowLocationBtn.disabled = false;
          allowLocationBtn.textContent = "📍 Allow Location";
          const msg =
            err.code === 1
              ? "Location permission denied. Allow GPS in your browser or choose a Sri Lankan location manually below."
              : "Device GPS unavailable right now. Please choose a Sri Lankan location manually below.";
          showGateNotice(msg);
          manualPickerPanel?.classList.add("is-open");
          chooseManualBtn?.setAttribute("aria-expanded", "true");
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
      const cityKey = btn.dataset.manualCity;
      const city = LOCATIONS[cityKey] || LOCATIONS.colombo;
      enterFinderWorkspace(cityKey, city.lat, city.lng, "📍 Manual Sri Lanka location");
    });
  });

  if (changeLocationBtn) {
    changeLocationBtn.addEventListener("click", () => {
      if (pollTimer) clearInterval(pollTimer);
      if (finderWorkspace) finderWorkspace.classList.remove("is-active");
      if (locationGateWrap) locationGateWrap.style.display = "block";
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  /* ------------------------------------------------------------------------
     Real API Fetch: GET /api/drivers/nearby?lat=...&lng=...&radius=...
     ------------------------------------------------------------------------ */
  async function fetchAndRenderNearbyDrivers() {
    try {
      const url = `/api/drivers/nearby?lat=${encodeURIComponent(customerLat)}&lng=${encodeURIComponent(customerLng)}&radius=${encodeURIComponent(activeMaxMeters)}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load nearby drivers.");

      nearbyDrivers = Array.isArray(data.drivers) ? data.drivers : [];
      if (!nearbyDrivers.some((d) => d.id === selectedDriverId)) {
        selectedDriverId = nearbyDrivers[0]?.id || null;
      }

      renderDriversAndPins();
    } catch (err) {
      nearbyDrivers = [];
      renderDriversAndPins(err.message);
    }
  }

  function driverSvgPoint(driver) {
    // Map real relative GPS delta (customer -> driver) cleanly around customer SVG point (418, 280)
    const dLat = driver.latitude - customerLat;
    const dLng = driver.longitude - customerLng;
    const scale = 12000; // ~0.01 deg -> 120px
    const x = Math.max(220, Math.min(620, Math.round(418 + dLng * scale)));
    const y = Math.max(120, Math.min(440, Math.round(280 - dLat * scale)));
    return { x, y };
  }

  function renderDriversAndPins(errorMsg = "") {
    const activeAreaStatus = document.getElementById("activeAreaStatus");
    if (activeAreaStatus) {
      activeAreaStatus.textContent = `${locationSourceLabel} • ${nearbyDrivers.length} live GPS driver${nearbyDrivers.length === 1 ? "" : "s"} nearby`;
    }

    // Update filter pills labels cleanly
    const filterBar = document.querySelector(".distance-pills");
    if (filterBar) {
      const pills = filterBar.querySelectorAll("[data-max-meters]");
      if (pills[0]) pills[0].textContent = `Within 5 km (${nearbyDrivers.length})`;
    }

    // Render Map Pins (keeping 📍 YOU)
    const finderPinsLayer = document.getElementById("finderPinsLayer");
    if (finderPinsLayer) {
      finderPinsLayer.querySelectorAll("[data-pin-wrap]").forEach((el) => el.remove());

      nearbyDrivers.forEach((driver) => {
        const pt = driverSvgPoint(driver);
        driver._svgPt = pt;
        driver._routePath = `M${pt.x} ${pt.y} L${pt.x} 280 L418 280`;

        const wrap = document.createElement("div");
        wrap.className = "map-pin";
        wrap.dataset.pinWrap = driver.id;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `pin-tuk-btn${driver.id === selectedDriverId ? " is-selected" : ""}`;
        btn.dataset.finderPin = driver.id;
        btn.innerHTML = `🛺 <span class="tabular">${driver.name} • ${formatShortDist(driver.distanceMeters)}</span>`;
        btn.addEventListener("click", () => selectDriver(driver.id));

        wrap.appendChild(btn);
        finderPinsLayer.appendChild(wrap);
      });
    }

    // Render Nearby Driver Cards
    const listEl = document.getElementById("finderDriversList");
    if (listEl) {
      listEl.querySelectorAll(".driver-card, .empty-nearby-card").forEach((el) => el.remove());

      if (nearbyDrivers.length === 0) {
        const empty = document.createElement("div");
        empty.className = "driver-card empty-nearby-card";
        empty.innerHTML = `
          <h3 style="margin:0 0 8px;font-size:1.125rem;font-weight:800;">No Live GPS Drivers Nearby</h3>
          <p style="margin:0 0 12px;color:var(--slate-600);font-size:0.9375rem;">
            ${errorMsg || "No Approved, Unblocked, Available Tuk drivers with a fresh GPS location were found within this radius."}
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
                  <h3 class="driver-name">${driver.serviceName}</h3>
                  <span class="driver-vehicle">${driver.area} • ${driver.model} • ${driver.regNo}</span>
                </div>
              </div>
              <span class="status-pill">${statusLabel}</span>
            </div>
            <div class="driver-metrics">
              <span class="driver-metric tabular">📍 ${formatDistance(driver.distanceMeters)}</span>
              <span class="driver-metric tabular">⭐ ${driver.rating}</span>
            </div>
            <a href="${toTelHref(driver.phone)}" class="btn btn-primary call-driver-btn" data-finder-call="${driver.id}">
              📞 CALL DRIVER
            </a>
          `;

          card.addEventListener("click", (e) => {
            if (e.target.closest("[data-finder-call]")) return;
            selectDriver(driver.id);
          });

          card.querySelector("[data-finder-call]")?.addEventListener("click", (e) => {
            handleCallClick(e, driver);
          });

          listEl.appendChild(card);
        });
      }
    }

    // Update Bottom Map Selected Driver Bar & Route Line
    updateSelectedBanner();
    syncPinPositions();
  }

  function updateSelectedBanner() {
    const driver = nearbyDrivers.find((d) => d.id === selectedDriverId) || null;
    const banner = document.getElementById("mapSelectedBanner");
    const routeLine = document.getElementById("finderRouteLine");
    const mobileStickyCallBtn = document.getElementById("mobileStickyCallBtn");

    if (!driver) {
      if (banner) banner.style.display = "none";
      if (routeLine) routeLine.setAttribute("d", "M418 280 L418 280");
      return;
    }

    if (banner) banner.style.display = "flex";
    if (routeLine && driver._routePath) routeLine.setAttribute("d", driver._routePath);

    const bannerName = document.getElementById("bannerDriverName");
    const bannerMeta = document.getElementById("bannerDriverMeta");
    const bannerCallBtn = document.getElementById("bannerCallBtn");

    if (bannerName) bannerName.textContent = driver.serviceName;
    if (bannerMeta) {
      bannerMeta.textContent = `🟢 Available • ${formatDistance(driver.distanceMeters)} • ⭐ ${driver.rating}`;
    }
    if (bannerCallBtn) {
      bannerCallBtn.dataset.finderCall = driver.id;
      bannerCallBtn.onclick = (e) => handleCallClick(e, driver);
    }
    if (mobileStickyCallBtn) {
      mobileStickyCallBtn.onclick = (e) => handleCallClick(e, driver);
    }
  }

  function selectDriver(driverId) {
    selectedDriverId = driverId;
    document.querySelectorAll("[data-finder-pin]").forEach((pin) => {
      pin.classList.toggle("is-selected", pin.dataset.finderPin === driverId);
    });
    document.querySelectorAll("[data-finder-card]").forEach((card) => {
      card.classList.toggle("is-selected", card.dataset.finderCard === driverId);
    });
    updateSelectedBanner();
  }

  /* ------------------------------------------------------------------------
     Sync HTML Map Pins to SVG Coordinates
     ------------------------------------------------------------------------ */
  const finderMapSvg = document.getElementById("finderMapSvg");
  const finderPinsLayer = document.getElementById("finderPinsLayer");

  function syncPinPositions() {
    if (!finderMapSvg || !finderPinsLayer) return;
    const svgRect = finderMapSvg.getBoundingClientRect();
    if (svgRect.width === 0 || svgRect.height === 0) return;
    const ctm = finderMapSvg.getScreenCTM();
    if (!ctm) return;

    const placePin = (el, svgX, svgY) => {
      if (!el) return;
      const pt = finderMapSvg.createSVGPoint();
      pt.x = svgX;
      pt.y = svgY;
      const screenPt = pt.matrixTransform(ctm);
      let leftPx = screenPt.x - svgRect.left;
      let topPx = screenPt.y - svgRect.top;

      const halfW = (el.offsetWidth || 100) / 2 + 8;
      const halfH = (el.offsetHeight || 34) / 2 + 8;
      leftPx = Math.max(halfW, Math.min(svgRect.width - halfW, leftPx));
      topPx = Math.max(90, Math.min(svgRect.height - halfH, topPx));

      el.style.left = `${leftPx.toFixed(1)}px`;
      el.style.top = `${topPx.toFixed(1)}px`;
    };

    placePin(finderPinsLayer.querySelector(".pin-customer"), 418, 280);

    nearbyDrivers.forEach((driver) => {
      if (!driver._svgPt) return;
      const wrap = finderPinsLayer.querySelector(`[data-pin-wrap="${driver.id}"]`);
      placePin(wrap, driver._svgPt.x, driver._svgPt.y);
    });
  }

  window.addEventListener("resize", syncPinPositions);

  /* ------------------------------------------------------------------------
     City / Map View Switcher
     ------------------------------------------------------------------------ */
  const finderStreetLayer = document.getElementById("finderStreetLayer");
  const finderIslandLayer = document.getElementById("finderIslandLayer");
  const finderStreetBtn = document.getElementById("finderStreetBtn");
  const finderIslandBtn = document.getElementById("finderIslandBtn");
  const mapSelectedBanner = document.getElementById("mapSelectedBanner");

  function setFinderMapView(mode) {
    const isIsland = mode === "island";
    if (finderStreetLayer) finderStreetLayer.style.display = isIsland ? "none" : "block";
    if (finderIslandLayer) finderIslandLayer.style.display = isIsland ? "block" : "none";
    if (finderPinsLayer) finderPinsLayer.style.display = isIsland ? "none" : "block";
    if (mapSelectedBanner) {
      mapSelectedBanner.style.display = isIsland || nearbyDrivers.length === 0 ? "none" : "flex";
    }
    if (finderMapSvg) {
      finderMapSvg.setAttribute(
        "preserveAspectRatio",
        isIsland ? "xMidYMid meet" : "xMidYMid slice"
      );
    }
    if (finderStreetBtn) finderStreetBtn.classList.toggle("is-active", !isIsland);
    if (finderIslandBtn) finderIslandBtn.classList.toggle("is-active", isIsland);
    if (!isIsland) requestAnimationFrame(syncPinPositions);
  }

  if (finderStreetBtn) finderStreetBtn.addEventListener("click", () => setFinderMapView("street"));
  if (finderIslandBtn) finderIslandBtn.addEventListener("click", () => setFinderMapView("island"));

  function applyCity(cityKey) {
    const city = LOCATIONS[cityKey] || LOCATIONS.colombo;
    activeCity = LOCATIONS[cityKey] ? cityKey : "colombo";

    const updates = {
      activeAreaHeading: city.heading,
      finderInsetLabel: city.inset,
      finderParkLabel: city.park,
      finderLakeLabel: city.lake,
      finderRoadWest: city.roadWest,
      finderRoadMain: city.roadMain,
      finderRoadNorth: city.roadNorth,
      finderRoadSouth: city.roadSouth,
    };

    Object.entries(updates).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    });

    const insetDot = document.getElementById("finderInsetDot");
    if (insetDot) {
      insetDot.setAttribute("cx", String(city.dotX));
      insetDot.setAttribute("cy", String(city.dotY));
    }
  }

  document.querySelectorAll("[data-island-city]").forEach((pin) => {
    pin.addEventListener("click", () => {
      const key = pin.dataset.islandCity;
      const city = LOCATIONS[key] || LOCATIONS.colombo;
      applyCity(key);
      customerLat = city.lat;
      customerLng = city.lng;
      setFinderMapView("street");
      fetchAndRenderNearbyDrivers();
    });
  });

  // Radius filter pills (remap cleanly to real meter radii)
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
    // On desktop browsers, show direct tel: modal + create request record on server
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
      title: `Call ${driver.serviceName}`,
      bodyHtml: `
        <p>AtoZ TukGo uses <strong>direct phone call only</strong> (no WhatsApp chat or ride commission).</p>
        <div class="modal-call-box">
          <strong>📞 ${driver.phone}</strong>
          <span>${driver.area} • ${formatDistance(driver.distanceMeters)} • ⭐ ${driver.rating}</span>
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
})();
