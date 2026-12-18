/* ==========================================================================
   AtoZ TukGo — Visual UI/UX Prototype Interactivity
   (Sample data & visual simulations only — no backend, GPS, or auth yet)
   ========================================================================== */

(() => {
  "use strict";

  const DRIVERS = {
    nimal: {
      id: "nimal",
      shortName: "Nimal",
      name: "Nimal Tuk Service",
      distance: "300 m away",
      rating: "4.8",
      vehicle: "Bajaj RE • Verified",
      phoneSample: "+94 77 412 •••1",
      areas: {
        colombo: "Colombo 07",
        kandy: "Kandy Town",
        galle: "Galle Fort",
        negombo: "Negombo Beach",
      },
    },
    sunil: {
      id: "sunil",
      shortName: "Sunil",
      name: "Sunil Tuk Service",
      distance: "550 m away",
      rating: "4.7",
      vehicle: "Piaggio Ape • Verified",
      phoneSample: "+94 71 835 •••4",
      areas: {
        colombo: "Colombo 03",
        kandy: "Peradeniya Rd",
        galle: "Unawatuna Jct",
        negombo: "Lewis Place",
      },
    },
    kasun: {
      id: "kasun",
      shortName: "Kasun",
      name: "Kasun Tuk Service",
      distance: "900 m away",
      rating: "4.9",
      vehicle: "Bajaj RE 4S • Verified",
      phoneSample: "+94 76 290 •••9",
      areas: {
        colombo: "Colombo 05",
        kandy: "Kandy Lake",
        galle: "Karapitiya Rd",
        negombo: "Kochchikade",
      },
    },
  };

  const CITIES = {
    colombo: {
      label: "Colombo 07 • Active",
      dotX: 24,
      dotY: 108,
      park: "Viharamahadevi Park",
      lake: "Beira Lake",
      roadWest: "Galle Road (A2)",
      roadMain: "Dharmapala Mawatha",
      roadNorth: "Sir James Peiris Mw",
      roadSouth: "Ananda Coomaraswamy Mw",
    },
    kandy: {
      label: "Kandy City • Active",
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
      label: "Galle Fort • Active",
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
      label: "Negombo • Active",
      dotX: 23,
      dotY: 94,
      park: "Negombo Beach Park",
      lake: "Negombo Lagoon",
      roadWest: "Lewis Place",
      roadMain: "Colombo Road (A3)",
      roadNorth: "Porutota Road",
      roadSouth: "Main Street",
    },
  };

  let activeCity = "colombo";
  let selectedDriverId = "nimal";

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
     Driver Selection Sync (Map Pins <-> Driver Cards)
     ------------------------------------------------------------------------ */
  function selectDriver(driverId) {
    selectedDriverId = driverId;
    document.querySelectorAll("[data-driver-pin]").forEach((pin) => {
      pin.classList.toggle("is-selected", pin.dataset.driverPin === driverId);
    });
    document.querySelectorAll("[data-driver-card]").forEach((card) => {
      card.classList.toggle("is-selected", card.dataset.driverCard === driverId);
    });
  }

  document.querySelectorAll("[data-driver-pin]").forEach((pin) => {
    pin.addEventListener("click", () => {
      selectDriver(pin.dataset.driverPin);
    });
  });

  document.querySelectorAll("[data-driver-card]").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest("[data-call-driver]")) return;
      selectDriver(card.dataset.driverCard);
    });
  });

  /* ------------------------------------------------------------------------
     Sri Lanka City Switcher & Street / Island Map View Toggle
     ------------------------------------------------------------------------ */
  const streetMapLayer = document.getElementById("streetMapLayer");
  const islandMapLayer = document.getElementById("islandMapLayer");
  const mapPinsLayer = document.getElementById("mapPinsLayer");
  const streetViewBtn = document.getElementById("streetViewBtn");
  const islandViewBtn = document.getElementById("islandViewBtn");

  const sriLankaMapSvg = document.getElementById("sriLankaMapSvg");

  function setMapView(mode) {
    const isIsland = mode === "island";
    if (streetMapLayer) streetMapLayer.style.display = isIsland ? "none" : "block";
    if (islandMapLayer) islandMapLayer.style.display = isIsland ? "block" : "none";
    if (mapPinsLayer) mapPinsLayer.style.display = isIsland ? "none" : "block";
    if (sriLankaMapSvg) {
      sriLankaMapSvg.setAttribute(
        "preserveAspectRatio",
        isIsland ? "xMidYMid meet" : "xMidYMid slice"
      );
    }
    if (streetViewBtn) streetViewBtn.classList.toggle("is-active", !isIsland);
    if (islandViewBtn) islandViewBtn.classList.toggle("is-active", isIsland);
  }

  if (streetViewBtn) streetViewBtn.addEventListener("click", () => setMapView("street"));
  if (islandViewBtn) islandViewBtn.addEventListener("click", () => setMapView("island"));

  function applyCity(cityKey) {
    const city = CITIES[cityKey];
    if (!city) return;
    activeCity = cityKey;

    document.querySelectorAll(".city-tab").forEach((tab) => {
      tab.classList.toggle("is-active", tab.dataset.city === cityKey);
    });

    const activeCityLabel = document.getElementById("activeCityLabel");
    const insetCityDot = document.getElementById("insetCityDot");
    if (activeCityLabel) activeCityLabel.textContent = city.label;
    if (insetCityDot) {
      insetCityDot.setAttribute("cx", String(city.dotX));
      insetCityDot.setAttribute("cy", String(city.dotY));
    }

    const textUpdates = {
      landmarkPark: city.park,
      landmarkLake: city.lake,
      roadWestLabel: city.roadWest,
      roadMainLabel: city.roadMain,
      roadNorthLabel: city.roadNorth,
      roadSouthLabel: city.roadSouth,
    };
    Object.entries(textUpdates).forEach(([id, value]) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    });

    // Update driver card area names to match selected Sri Lankan city
    document.querySelectorAll("[data-driver-card]").forEach((card) => {
      const id = card.dataset.driverCard;
      const driver = DRIVERS[id];
      const areaEl = card.querySelector("[data-vehicle-area]");
      if (driver && areaEl) {
        areaEl.textContent = `${driver.areas[cityKey]} • ${driver.vehicle}`;
      }
    });
  }

  document.querySelectorAll(".city-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      applyCity(tab.dataset.city);
      setMapView("street");
    });
  });

  document.querySelectorAll("[data-select-city]").forEach((pin) => {
    pin.addEventListener("click", () => {
      applyCity(pin.dataset.selectCity);
      setMapView("street");
    });
  });

  // Location Allow Toggle Preview
  const simulateLocationBtn = document.getElementById("simulateLocationBtn");
  if (simulateLocationBtn) {
    let locationActive = true;
    simulateLocationBtn.addEventListener("click", () => {
      locationActive = !locationActive;
      simulateLocationBtn.textContent = locationActive
        ? "📍 Location Allowed"
        : "📍 Allow Location (Tap)";
      if (mapPinsLayer) {
        mapPinsLayer.style.opacity = locationActive ? "1" : "0.35";
      }
    });
  }

  /* ------------------------------------------------------------------------
     Road-Following Approach Animation ("Driver Coming to You")
     ------------------------------------------------------------------------ */
  const roadPath = document.getElementById("approachRoadPath");
  const movingMarker = document.getElementById("movingTukMarker");
  const toggleApproachSimBtn = document.getElementById("toggleApproachSimBtn");
  const approachDistancePill = document.getElementById("approachDistancePill");
  const approachEtaPill = document.getElementById("approachEtaPill");
  const conceptDistance = document.getElementById("conceptDistance");
  const conceptEta = document.getElementById("conceptEta");

  let simRunning = false;
  let simRafId = null;
  let simProgress = 0; // 0 = start (450m, ~2 min), 1 = arrived

  function updateApproachPosition(progress) {
    if (!roadPath || !movingMarker) return;
    const totalLen = roadPath.getTotalLength();
    const point = roadPath.getPointAtLength(progress * totalLen);

    // Convert SVG viewBox (640x360) coordinates to percentage positions
    const leftPct = (point.x / 640) * 100;
    const topPct = (point.y / 360) * 100;
    movingMarker.style.left = `${leftPct.toFixed(2)}%`;
    movingMarker.style.top = `${topPct.toFixed(2)}%`;

    const remainingMeters = Math.max(20, Math.round(450 * (1 - progress)));
    const distText = progress >= 0.96 ? "Arriving now" : `${remainingMeters} m away`;
    const etaText = progress >= 0.96 ? "Here" : remainingMeters > 240 ? "~2 min" : "~1 min";

    if (approachDistancePill) approachDistancePill.textContent = distText;
    if (approachEtaPill) approachEtaPill.textContent = etaText;
    if (conceptDistance) conceptDistance.textContent = distText;
    if (conceptEta) conceptEta.textContent = etaText;
  }

  function stepAnimation() {
    if (!simRunning) return;
    simProgress += 0.0035;
    if (simProgress >= 1) {
      simProgress = 1;
      updateApproachPosition(simProgress);
      simRunning = false;
      if (toggleApproachSimBtn) toggleApproachSimBtn.textContent = "↻ Replay Approach";
      return;
    }
    updateApproachPosition(simProgress);
    simRafId = requestAnimationFrame(stepAnimation);
  }

  function startApproachSimulation(resetFirst = true) {
    if (resetFirst || simProgress >= 1) {
      simProgress = 0;
      updateApproachPosition(0);
    }
    simRunning = true;
    if (toggleApproachSimBtn) toggleApproachSimBtn.textContent = "⏸ Pause Simulation";
    if (simRafId) cancelAnimationFrame(simRafId);
    simRafId = requestAnimationFrame(stepAnimation);
  }

  if (toggleApproachSimBtn) {
    toggleApproachSimBtn.addEventListener("click", () => {
      if (simRunning) {
        simRunning = false;
        if (simRafId) cancelAnimationFrame(simRafId);
        toggleApproachSimBtn.textContent = "▶ Resume Approach";
      } else {
        startApproachSimulation(simProgress >= 1);
      }
    });
  }

  // Initialize marker cleanly at start of road path (450 m away / ~2 min)
  updateApproachPosition(0);

  /* ------------------------------------------------------------------------
     8-Step User Flow Stepper
     ------------------------------------------------------------------------ */
  const flowCards = Array.from(document.querySelectorAll("[data-flow-step]"));
  const playFlowBtn = document.getElementById("playFlowBtn");
  let flowTimer = null;

  function highlightFlowStep(stepNum) {
    flowCards.forEach((card) => {
      card.classList.toggle("is-active", Number(card.dataset.flowStep) === stepNum);
    });
  }

  flowCards.forEach((card) => {
    card.addEventListener("click", () => {
      if (flowTimer) clearInterval(flowTimer);
      highlightFlowStep(Number(card.dataset.flowStep));
    });
  });

  if (playFlowBtn) {
    playFlowBtn.addEventListener("click", () => {
      if (flowTimer) clearInterval(flowTimer);
      let current = 1;
      highlightFlowStep(current);
      flowTimer = setInterval(() => {
        current += 1;
        if (current > flowCards.length) {
          clearInterval(flowTimer);
          flowTimer = null;
          return;
        }
        highlightFlowStep(current);
      }, 900);
    });
  }

  /* ------------------------------------------------------------------------
     Prototype Modal (Phone Call Simulation & Info Previews)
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
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = act.className || "btn btn-primary btn-block";
      btn.textContent = act.label;
      btn.addEventListener("click", () => {
        if (act.onClick) act.onClick();
      });
      modalActions.appendChild(btn);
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

  function setDriverComingToYou(driver) {
    // Reset other drivers to Available
    Object.keys(DRIVERS).forEach((id) => {
      const pill = document.querySelector(`[data-driver-status="${id}"]`);
      if (!pill) return;
      if (id === driver.id) {
        pill.textContent = "🟢 COMING TO YOU";
        pill.classList.add("coming");
      } else {
        pill.textContent = "🟢 Available";
        pill.classList.remove("coming");
      }
    });

    const heading = document.getElementById("approachHeading");
    const conceptName = document.getElementById("conceptDriverName");
    const movingLabel = document.getElementById("movingTukLabel");
    const approachCallBtn = document.getElementById("approachCallBtn");

    if (heading) heading.textContent = `${driver.shortName} is coming to you`;
    if (conceptName) conceptName.textContent = driver.shortName;
    if (movingLabel) movingLabel.textContent = driver.shortName;
    if (approachCallBtn) approachCallBtn.dataset.callDriver = driver.id;

    highlightFlowStep(7);
    closeModal();

    const approachSection = document.getElementById("live-approach");
    if (approachSection) {
      approachSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setTimeout(() => {
      highlightFlowStep(8);
      startApproachSimulation(true);
    }, 550);
  }

  // Call Driver Triggers (Phone Call ONLY)
  document.querySelectorAll("[data-call-driver]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const driver = DRIVERS[btn.dataset.callDriver] || DRIVERS.nimal;
      selectDriver(driver.id);
      highlightFlowStep(5);

      openModal({
        title: `Calling ${driver.name}`,
        bodyHtml: `
          <p>In AtoZ TukGo, customers and drivers communicate via <strong>direct phone call only</strong> (no WhatsApp chat or ride commission).</p>
          <div class="modal-call-box">
            <strong>📞 ${driver.phoneSample}</strong>
            <span>${driver.areas[activeCity]} • ${driver.distance} • ⭐ ${driver.rating}</span>
          </div>
          <p style="margin:0;font-size:0.85rem;color:var(--slate-500);">
            <strong>Visual Prototype Note:</strong> Tap below to simulate the driver accepting your call and switching status to <strong>🟢 COMING TO YOU</strong>.
          </p>
        `,
        actions: [
          {
            label: "✓ Simulate Driver Accepts Call → See Approach",
            className: "btn btn-primary btn-block",
            onClick: () => setDriverComingToYou(driver),
          },
          {
            label: "Close Preview",
            className: "btn btn-outline btn-block",
            onClick: closeModal,
          },
        ],
      });
    });
  });

  // Other Prototype Modals (Driver Login, Registration, Legal)
  const PREVIEW_MODALS = {
    "driver-login": {
      title: "Driver Login (Design Preview)",
      bodyHtml:
        "<p>Driver authentication is not implemented in this visual UI/UX phase.</p><p style='margin:0;'>Once approved, drivers will sign in here to toggle <strong>Available / Offline</strong> and update status to <strong>🟢 COMING TO YOU</strong>.</p>",
    },
    "driver-register": {
      title: "Register as a Driver (Design Preview)",
      bodyHtml:
        "<p><strong>Drive with AtoZ TukGo</strong> — zero per-ride commission.</p><p style='margin:0;'>Driver onboarding, vehicle verification, and admin approval will be built in the next development phase after you approve this homepage design.</p>",
    },
    privacy: {
      title: "Privacy Policy (Preview)",
      bodyHtml:
        "<p>AtoZ TukGo is committed to strict privacy protection for Sri Lankan drivers and passengers.</p><p style='margin:0;'>Private verification details such as <strong>NIC numbers</strong> and home addresses are never exposed publicly on the platform.</p>",
    },
    terms: {
      title: "Terms & Conditions (Preview)",
      bodyHtml:
        "<p>AtoZ TukGo connects passengers with nearby approved Tuk drivers via direct phone call.</p><p style='margin:0;'>Full Sri Lankan service terms and safety guidelines will accompany the production launch.</p>",
    },
  };

  document.querySelectorAll("[data-modal]").forEach((trigger) => {
    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      setDrawerOpen(false);
      const key = trigger.dataset.modal;
      const cfg = PREVIEW_MODALS[key];
      if (!cfg) return;
      if (key === "driver-login") {
        openModal({
          title: cfg.title,
          bodyHtml: cfg.bodyHtml,
          actions: [
            {
              label: "Open Driver Dashboard Preview →",
              className: "btn btn-primary btn-block",
              onClick: () => { window.location.href = "driver-dashboard.html"; },
            },
            {
              label: "Open Admin Approval UI →",
              className: "btn btn-outline btn-block",
              onClick: () => { window.location.href = "admin-approval.html"; },
            },
            {
              label: "Close",
              className: "btn btn-dark btn-block",
              onClick: closeModal,
            },
          ],
        });
        return;
      }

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
