/* ==========================================================================
   AtoZ TukGo — Driver Dashboard (ID / NIC-Only Login + Real API + Real GPS)
   Uses:
     - POST /api/auth/driver/login  { idNumber }
     - GET  /api/drivers/me
     - POST /api/drivers/availability
     - POST /api/drivers/location  (throttled navigator.geolocation.watchPosition)
     - POST /api/driver-requests/:id/accept & /complete
   ========================================================================== */

(() => {
  "use strict";

  const DRIVER_TOKEN_KEY = "atoz_driver_token";
  const GPS_MIN_SEND_INTERVAL_MS = 5000; // Throttle updates to max 1 per 5s
  const LOW_ACCURACY_THRESHOLD_M = 150;

  // Mobile Menu Drawer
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

  document.querySelectorAll(".driver-mobile-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".driver-mobile-tab").forEach((t) => t.classList.remove("is-active"));
      tab.classList.add("is-active");
    });
  });

  // Session & State
  let driverToken = sessionStorage.getItem(DRIVER_TOKEN_KEY) || null;
  let activeDriver = null;
  let activeRequestId = null;
  let completedOnce = false;

  // Real GPS Watcher State
  let gpsWatchId = null;
  let lastGpsSentAt = 0;
  let gpsStatusMessage = "";
  let gpsWarningMessage = "";

  // Login Gate & PIN Setup Elements
  const loginGate = document.getElementById("driverLoginGate");
  const loginMainView = document.getElementById("driverLoginMainView");
  const pinSetupView = document.getElementById("driverPinSetupView");
  const dashboardShell = document.getElementById("driverDashboardShell");
  const loginForm = document.getElementById("driverLoginForm");
  const idInput = document.getElementById("driverIdNumberInput");
  const pinInput = document.getElementById("driverPinInput");
  const loginNoticeEl = document.getElementById("driverLoginNotice");
  const loginErrorEl = document.getElementById("driverLoginError");
  const loginBtn = document.getElementById("driverLoginBtn");
  const openForgotPinBtn = document.getElementById("openForgotPinBtn");
  const openSetPinBtn = document.getElementById("openSetPinBtn");
  const pinSetupHeading = document.getElementById("pinSetupHeading");
  const pinSetupSubtitle = document.getElementById("pinSetupSubtitle");
  const pinSetupForm = document.getElementById("driverPinSetupForm");
  const pinSetupIdInput = document.getElementById("pinSetupIdInput");
  const requestPinChallengeBtn = document.getElementById("requestPinChallengeBtn");
  const pinChallengeNotice = document.getElementById("pinChallengeNotice");
  const pinVerificationCodeInput = document.getElementById("pinVerificationCodeInput");
  const newPinInput = document.getElementById("newPinInput");
  const confirmPinInput = document.getElementById("confirmPinInput");
  const pinSetupError = document.getElementById("pinSetupError");
  const savePinBtn = document.getElementById("savePinBtn");
  const backToLoginBtn = document.getElementById("backToLoginBtn");
  const logoutBtn = document.getElementById("driverLogoutBtn");
  const toggleBlockedBtn = document.getElementById("toggleBlockedPreviewBtn");

  // Dashboard Elements
  const availCard = document.getElementById("dash-availability");
  const bigStatusBadge = document.getElementById("bigStatusBadge");
  const availabilityHeadline = document.getElementById("availabilityHeadline");
  const availabilitySubtext = document.getElementById("availabilitySubtext");
  const mainBtn = document.getElementById("mainAvailabilityBtn");
  const blockedAccountBox = document.getElementById("blockedAccountBox");
  const blockedReasonText = document.getElementById("blockedReasonText");

  const ruleOfflineTile = document.getElementById("ruleOfflineTile");
  const ruleAvailableTile = document.getElementById("ruleAvailableTile");

  const dashRequestCard = document.getElementById("dashRequestCard");
  const requestIncomingState = document.getElementById("requestIncomingState");
  const comingActiveState = document.getElementById("comingActiveState");
  const comingToYouBtn = document.getElementById("comingToYouBtn");
  const notAvailableBtn = document.getElementById("notAvailableBtn");
  const declinedFeedback = document.getElementById("declinedFeedback");
  const arrivedFinishedBtn = document.getElementById("arrivedFinishedBtn");

  const locationStatusCard = document.getElementById("locationStatusCard");
  const locationStatusTitle = document.getElementById("locationStatusTitle");
  const locationStatusDesc = document.getElementById("locationStatusDesc");

  const visibilityStatusCard = document.getElementById("visibilityStatusCard");
  const visibilityTitle = document.getElementById("visibilityTitle");
  const visibilityDesc = document.getElementById("visibilityDesc");

  const todayCurrentStatus = document.getElementById("todayCurrentStatus");
  const todayAvailabilityText = document.getElementById("todayAvailabilityText");

  const customerHiddenView = document.getElementById("customerHiddenView");
  const customerVisibleView = document.getElementById("customerVisibleView");
  const customerCardStatusMeta = document.getElementById("customerCardStatusMeta");
  const customerCardBadge = document.getElementById("customerCardBadge");
  const customerPreviewCallBtn = document.getElementById("customerPreviewCallBtn");

  function openPinSetupMode({ mode = "setup", idNumber = "", subtitle = "", challengeMsg = "" } = {}) {
    if (loginMainView) loginMainView.style.display = "none";
    if (pinSetupView) pinSetupView.style.display = "block";
    if (pinSetupHeading) {
      pinSetupHeading.textContent = mode === "reset" ? "Reset Your 6-Digit PIN" : "Set Your 6-Digit PIN";
    }
    if (pinSetupSubtitle) {
      pinSetupSubtitle.textContent =
        subtitle || "Verify your account ownership and create your private 6-digit numeric PIN.";
    }
    if (pinSetupIdInput && idNumber) {
      pinSetupIdInput.value = idNumber;
    } else if (pinSetupIdInput && idInput?.value?.trim()) {
      pinSetupIdInput.value = idInput.value.trim();
    }
    if (pinSetupError) pinSetupError.style.display = "none";
    if (pinChallengeNotice) {
      pinChallengeNotice.textContent = challengeMsg;
      pinChallengeNotice.style.display = challengeMsg ? "block" : "none";
    }
    if (newPinInput) newPinInput.value = "";
    if (confirmPinInput) confirmPinInput.value = "";
    if (pinVerificationCodeInput) pinVerificationCodeInput.value = "";
  }

  function showLoginGate(message = "", notice = "") {
    stopGpsWatcher();
    driverToken = null;
    activeDriver = null;
    sessionStorage.removeItem(DRIVER_TOKEN_KEY);

    if (loginGate) loginGate.style.display = "block";
    if (loginMainView) loginMainView.style.display = "block";
    if (pinSetupView) pinSetupView.style.display = "none";
    if (dashboardShell) dashboardShell.style.display = "none";
    if (logoutBtn) logoutBtn.style.display = "none";
    if (toggleBlockedBtn) toggleBlockedBtn.style.display = "none";

    if (loginErrorEl) {
      loginErrorEl.textContent = message;
      loginErrorEl.style.display = message ? "block" : "none";
    }
    if (loginNoticeEl) {
      loginNoticeEl.textContent = notice;
      loginNoticeEl.style.display = notice ? "block" : "none";
    }
  }

  function showDashboardShell() {
    if (loginGate) loginGate.style.display = "none";
    if (dashboardShell) dashboardShell.style.display = "block";
    if (logoutBtn) logoutBtn.style.display = "inline-flex";
    if (toggleBlockedBtn) toggleBlockedBtn.style.display = "inline-flex";
    if (loginErrorEl) loginErrorEl.style.display = "none";
  }

  async function apiRequest(url, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (driverToken) headers.Authorization = `Bearer ${driverToken}`;
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function refreshDriverProfile() {
    const data = await apiRequest("/api/drivers/me");
    activeDriver = data.driver;
    return activeDriver;
  }

  function highlightFlowNode(nodeKey) {
    document.querySelectorAll("[data-flow-node]").forEach((el) => {
      el.classList.toggle("is-current", el.dataset.flowNode === nodeKey);
    });
  }

  /* ------------------------------------------------------------------------
     Real Browser GPS Watcher (watchPosition / clearWatch + Throttling)
     ------------------------------------------------------------------------ */
  function stopGpsWatcher() {
    if (gpsWatchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchId);
      gpsWatchId = null;
    }
    lastGpsSentAt = 0;
  }

  async function publishGpsFix(position) {
    if (!activeDriver || activeDriver.blocked || activeDriver.availabilityStatus === "offline") {
      return;
    }
    const { latitude, longitude, accuracy } = position.coords;
    const now = Date.now();

    if (typeof accuracy === "number" && accuracy > LOW_ACCURACY_THRESHOLD_M) {
      gpsWarningMessage = `Low GPS accuracy (±${Math.round(accuracy)}m). Move to an open area for a clearer signal.`;
    } else {
      gpsWarningMessage = "";
    }

    if (now - lastGpsSentAt < GPS_MIN_SEND_INTERVAL_MS) {
      return;
    }
    lastGpsSentAt = now;

    try {
      const resp = await apiRequest("/api/drivers/location", {
        method: "POST",
        body: JSON.stringify({
          latitude,
          longitude,
          accuracy: typeof accuracy === "number" ? Math.round(accuracy) : 0,
        }),
      });
      activeDriver.latestLatitude = resp.latitude;
      activeDriver.latestLongitude = resp.longitude;
      activeDriver.latestAccuracy = resp.accuracy;
      activeDriver.latestLocationAt = now;
      gpsStatusMessage = `Live GPS: ${latitude.toFixed(5)}, ${longitude.toFixed(5)} (±${Math.round(accuracy || 0)}m)`;
      render();
    } catch (err) {
      gpsWarningMessage = err.message || "Could not send GPS location to server.";
      if (err.status === 401 || err.status === 403) {
        showLoginGate(err.message);
        return;
      }
      render();
    }
  }

  function handleGpsError(error) {
    if (!error) return;
    if (error.code === 1) {
      gpsWarningMessage = "Location permission denied. Enable browser location permission to appear to nearby customers.";
    } else if (error.code === 2) {
      gpsWarningMessage = "GPS signal unavailable on this device right now.";
    } else if (error.code === 3) {
      gpsWarningMessage = "GPS request timed out. Retrying when signal improves...";
    } else {
      gpsWarningMessage = "Unable to read device GPS.";
    }
    render();
  }

  function startGpsWatcher() {
    if (!("geolocation" in navigator)) {
      gpsWarningMessage = "Your browser does not support GPS Geolocation.";
      render();
      return;
    }
    if (gpsWatchId !== null) return;

    gpsStatusMessage = "Waiting for device GPS fix...";
    gpsWarningMessage = "";
    render();

    gpsWatchId = navigator.geolocation.watchPosition(publishGpsFix, handleGpsError, {
      enableHighAccuracy: true,
      maximumAge: 10000,
      timeout: 15000,
    });
  }

  /* ------------------------------------------------------------------------
     Render UI from Server Driver State
     ------------------------------------------------------------------------ */
  function renderDriverIdentity(driver) {
    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    setTxt("welcomeGreeting", `Welcome, ${driver.firstName} 👋`);
    setTxt("welcomeFullName", driver.name);
    setTxt("welcomeVehicleReg", `🛺 ${driver.vehicleType} • ${driver.regNo}`);
    setTxt("welcomeRating", `⭐ ${driver.rating} Rating`);
    setTxt(
      "welcomeApprovedBadge",
      driver.blocked ? `🚫 Blocked • ${driver.area}` : `Approved ✓ • ${driver.area}`
    );

    setTxt("profileNameHeading", driver.name);
    setTxt("profileRating", `⭐ ${driver.rating}`);
    setTxt("profileReg", driver.regNo);
    setTxt("profileColour", driver.colour);
    setTxt("profileArea", driver.area);

    const badge = document.getElementById("profileApprovalBadge");
    const statusKv = document.getElementById("profileStatusKv");
    if (badge && statusKv) {
      if (driver.blocked) {
        badge.textContent = "🚫 Blocked";
        badge.style.background = "#FEE2E2";
        badge.style.color = "#991B1B";
        statusKv.textContent = "🚫 Blocked";
      } else {
        badge.textContent = "Approved ✓";
        badge.style.background = "";
        badge.style.color = "";
        statusKv.textContent = "Approved ✓";
      }
    }

    if (toggleBlockedBtn) {
      toggleBlockedBtn.textContent = driver.blocked
        ? "Exit Blocked Preview"
        : "Preview Blocked State";
    }
  }

  function render() {
    if (!activeDriver) return;
    renderDriverIdentity(activeDriver);

    const isBlocked = Boolean(activeDriver.blocked);
    const isPending = activeDriver.approvalStatus !== "approved";
    const status = isBlocked ? "blocked" : activeDriver.availabilityStatus;
    const isOffline = status === "offline";
    const isAvailable = status === "available";
    const isComing = status === "coming";

    if (availCard) {
      availCard.classList.toggle("is-available", isAvailable);
      availCard.classList.toggle("is-coming", isComing);
    }

    if (bigStatusBadge) {
      bigStatusBadge.classList.remove("is-available", "is-coming");
      if (isBlocked) {
        bigStatusBadge.textContent = "🔴 BLOCKED";
      } else if (isPending) {
        bigStatusBadge.textContent = "🟡 PENDING APPROVAL";
      } else if (isOffline) {
        bigStatusBadge.textContent = "🔴 OFFLINE";
      } else if (isAvailable) {
        bigStatusBadge.textContent = "🟢 AVAILABLE";
        bigStatusBadge.classList.add("is-available");
      } else {
        bigStatusBadge.textContent = "🟢 COMING TO YOU";
        bigStatusBadge.classList.add("is-coming");
      }
    }

    if (availabilityHeadline && availabilitySubtext && mainBtn && blockedAccountBox) {
      if (isBlocked) {
        availabilityHeadline.textContent = "🚫 Account Blocked";
        availabilitySubtext.textContent =
          "Blocked drivers cannot go Available or appear on the customer map.";
        mainBtn.style.display = "none";
        blockedAccountBox.style.display = "block";
        if (blockedReasonText) {
          blockedReasonText.textContent = `Reason: ${activeDriver.blockReason || "Payment overdue"}`;
        }
      } else {
        mainBtn.style.display = "inline-flex";
        blockedAccountBox.style.display = "none";

        if (isOffline) {
          availabilityHeadline.textContent = "You are currently offline";
          availabilitySubtext.textContent =
            "Customers cannot see your Tuk on the nearby map.";
          mainBtn.textContent = "🟢 GO AVAILABLE";
          mainBtn.className = "btn btn-primary btn-go-control";
        } else if (isAvailable) {
          availabilityHeadline.textContent = "You are now available";
          availabilitySubtext.textContent =
            "Nearby customers can now discover your Tuk using your live GPS.";
          mainBtn.textContent = "🔴 GO OFFLINE";
          mainBtn.className = "btn btn-go-control btn-go-offline";
        } else {
          availabilityHeadline.textContent = "You are heading to the customer";
          availabilitySubtext.textContent =
            "Your live approach is visible to your customer. Finish when arrived.";
          mainBtn.textContent = "🔴 GO OFFLINE";
          mainBtn.className = "btn btn-go-control btn-go-offline";
        }
      }
    }

    if (ruleOfflineTile) ruleOfflineTile.classList.toggle("is-active-rule", isOffline || isBlocked);
    if (ruleAvailableTile) ruleAvailableTile.classList.toggle("is-active-rule", isAvailable || isComing);

    if (dashRequestCard) {
      dashRequestCard.style.display = isBlocked || isOffline ? "none" : "block";
      dashRequestCard.classList.toggle("is-coming-active", isComing);
    }
    if (requestIncomingState) requestIncomingState.style.display = isAvailable ? "block" : "none";
    if (comingActiveState) comingActiveState.style.display = isComing ? "block" : "none";

    // Real GPS Location Card
    if (locationStatusCard && locationStatusTitle && locationStatusDesc) {
      const locOn = !isOffline && !isBlocked;
      locationStatusCard.classList.toggle("is-on", locOn);
      locationStatusCard.classList.toggle("is-off", !locOn);
      if (!locOn) {
        locationStatusTitle.textContent = "📍 Location Sharing OFF";
        locationStatusDesc.textContent = isBlocked
          ? "Location sharing is disabled while your account is blocked."
          : "Your location is not being used to show you to customers.";
      } else {
        locationStatusTitle.textContent = "📍 Location Sharing ON";
        const detail =
          gpsWarningMessage ||
          gpsStatusMessage ||
          (activeDriver.latestLatitude != null
            ? `Live GPS: ${activeDriver.latestLatitude.toFixed(5)}, ${activeDriver.latestLongitude.toFixed(5)}`
            : "Waiting for device GPS fix...");
        locationStatusDesc.textContent = `${activeDriver.area} — ${detail}`;
      }
    }

    // Customer Visibility Card
    const hasFreshCoords =
      !isBlocked &&
      !isOffline &&
      activeDriver.latestLatitude != null &&
      activeDriver.latestLongitude != null;

    if (visibilityStatusCard && visibilityTitle && visibilityDesc) {
      visibilityStatusCard.classList.toggle("is-on", hasFreshCoords);
      visibilityStatusCard.classList.toggle("is-off", !hasFreshCoords);
      if (isBlocked) {
        visibilityTitle.textContent = "🚫 Hidden from customers (Blocked)";
        visibilityDesc.textContent = "You will not appear in the Nearby Tuk Finder.";
      } else if (isOffline) {
        visibilityTitle.textContent = "🔴 Hidden from customers";
        visibilityDesc.textContent = "You will not appear in the Nearby Tuk Finder.";
      } else if (!hasFreshCoords) {
        visibilityTitle.textContent = "🟡 Waiting for GPS fix...";
        visibilityDesc.textContent =
          "Allow device GPS permission so customers can see your live location.";
      } else {
        visibilityTitle.textContent = "🟢 Visible to nearby customers";
        visibilityDesc.textContent =
          "Customers near your GPS coordinates can see your Tuk and call you directly.";
      }
    }

    if (todayCurrentStatus && todayAvailabilityText) {
      if (isBlocked) {
        todayCurrentStatus.textContent = "🔴 Blocked";
        todayAvailabilityText.textContent = "Availability disabled by Admin";
      } else if (isOffline) {
        todayCurrentStatus.textContent = "🔴 Offline";
        todayAvailabilityText.textContent = "Not accepting calls";
      } else if (isAvailable) {
        todayCurrentStatus.textContent = "🟢 Available";
        todayAvailabilityText.textContent = "Available for nearby rides";
      } else {
        todayCurrentStatus.textContent = "🟢 Coming to You";
        todayAvailabilityText.textContent = "Heading to customer";
      }
    }

    if (customerHiddenView && customerVisibleView) {
      customerHiddenView.style.display = isOffline || isBlocked ? "block" : "none";
      customerVisibleView.style.display = isOffline || isBlocked ? "none" : "block";
    }
    if (customerCardStatusMeta && customerCardBadge) {
      if (isComing) {
        customerCardStatusMeta.textContent = `🟢 Coming to You • ⭐ ${activeDriver.rating}`;
        customerCardBadge.textContent = "🟢 COMING TO YOU";
        customerCardBadge.classList.add("coming");
      } else {
        customerCardStatusMeta.textContent = `🟢 Available • ⭐ ${activeDriver.rating}`;
        customerCardBadge.textContent = "🟢 Available";
        customerCardBadge.classList.remove("coming");
      }
    }

    if (isBlocked || isOffline) {
      highlightFlowNode(completedOnce ? "back-offline" : "offline");
    } else if (isAvailable) {
      highlightFlowNode(completedOnce ? "finished" : "available");
    } else {
      highlightFlowNode("coming");
    }
  }

  /* ------------------------------------------------------------------------
     Driver ID / NIC + 6-Digit PIN Login & Setup / Forgot PIN Handlers
     ------------------------------------------------------------------------ */
  function isSixDigitPinFormat(val) {
    return typeof val === "string" && /^\d{6}$/.test(val);
  }

  openForgotPinBtn?.addEventListener("click", () => {
    openPinSetupMode({
      mode: "reset",
      subtitle: "Request a verification code for your registered phone and choose a new 6-digit PIN.",
    });
  });

  openSetPinBtn?.addEventListener("click", () => {
    openPinSetupMode({
      mode: "setup",
      subtitle: "Please set your 6-digit Driver PIN to continue.",
    });
  });

  backToLoginBtn?.addEventListener("click", () => {
    showLoginGate("", "");
    if (pinSetupIdInput?.value?.trim() && idInput) {
      idInput.value = pinSetupIdInput.value.trim();
    }
  });

  requestPinChallengeBtn?.addEventListener("click", async () => {
    const idNumber = pinSetupIdInput?.value.trim() || "";
    if (!idNumber) {
      if (pinSetupError) {
        pinSetupError.textContent = "Please enter your Driver ID or NIC number first.";
        pinSetupError.style.display = "block";
      }
      return;
    }

    requestPinChallengeBtn.disabled = true;
    if (pinSetupError) pinSetupError.style.display = "none";
    try {
      const resp = await apiRequest("/api/auth/driver/pin/challenge", {
        method: "POST",
        body: JSON.stringify({ idNumber, purpose: "setup" }),
      });
      if (pinChallengeNotice) {
        pinChallengeNotice.textContent = resp.message || `Verification code sent to ${resp.maskedPhone}`;
        pinChallengeNotice.style.display = "block";
      }
    } catch (err) {
      if (pinChallengeNotice) pinChallengeNotice.style.display = "none";
      if (pinSetupError) {
        pinSetupError.textContent = err.message || "Unable to verify account.";
        pinSetupError.style.display = "block";
      }
    } finally {
      requestPinChallengeBtn.disabled = false;
    }
  });

  pinSetupForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const idNumber = pinSetupIdInput?.value.trim() || "";
    const verificationCode = pinVerificationCodeInput?.value.trim() || "";
    const pin = newPinInput?.value || "";
    const confirmPin = confirmPinInput?.value || "";

    if (pinSetupError) pinSetupError.style.display = "none";

    if (!idNumber) {
      if (pinSetupError) {
        pinSetupError.textContent = "Driver ID or NIC number is required.";
        pinSetupError.style.display = "block";
      }
      return;
    }
    if (!isSixDigitPinFormat(verificationCode)) {
      if (pinSetupError) {
        pinSetupError.textContent = "Verification code must be 6 digits (0-9).";
        pinSetupError.style.display = "block";
      }
      return;
    }
    if (!isSixDigitPinFormat(pin)) {
      if (pinSetupError) {
        pinSetupError.textContent = "PIN must be exactly 6 digits (0-9).";
        pinSetupError.style.display = "block";
      }
      return;
    }
    if (pin !== confirmPin) {
      if (pinSetupError) {
        pinSetupError.textContent = "PIN and Confirm PIN do not match.";
        pinSetupError.style.display = "block";
      }
      return;
    }

    if (savePinBtn) {
      savePinBtn.disabled = true;
      savePinBtn.textContent = "Saving PIN...";
    }

    try {
      const resp = await apiRequest("/api/auth/driver/pin/setup", {
        method: "POST",
        body: JSON.stringify({ idNumber, verificationCode, pin, confirmPin }),
      });
      if (idInput) idInput.value = idNumber;
      if (pinInput) pinInput.value = "";
      showLoginGate("", resp.message || "Your 6-digit PIN is set. Please sign in.");
    } catch (err) {
      if (pinSetupError) {
        pinSetupError.textContent = err.message || "Unable to save 6-digit PIN.";
        pinSetupError.style.display = "block";
      }
    } finally {
      if (savePinBtn) {
        savePinBtn.disabled = false;
        savePinBtn.textContent = "SAVE 6-DIGIT PIN";
      }
    }
  });

  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const idNumber = idInput?.value.trim() || "";
      const pin = pinInput?.value || "";
      if (!idNumber) return;

      if (loginErrorEl) loginErrorEl.style.display = "none";
      if (loginNoticeEl) loginNoticeEl.style.display = "none";

      if (!isSixDigitPinFormat(pin)) {
        if (loginErrorEl) {
          loginErrorEl.textContent = "PIN must be exactly 6 digits (0-9).";
          loginErrorEl.style.display = "block";
        }
        return;
      }

      if (loginBtn) {
        loginBtn.disabled = true;
        loginBtn.textContent = "Signing in...";
      }

      try {
        const data = await apiRequest("/api/auth/driver/login", {
          method: "POST",
          body: JSON.stringify({ idNumber, pin }),
        });
        driverToken = data.token;
        activeDriver = data.driver;
        sessionStorage.setItem(DRIVER_TOKEN_KEY, driverToken);
        if (idInput) idInput.value = "";
        if (pinInput) pinInput.value = "";
        showDashboardShell();
        render();
      } catch (err) {
        if (pinInput) pinInput.value = "";
        if (err.data && err.data.code === "PIN_SETUP_REQUIRED") {
          openPinSetupMode({
            mode: "setup",
            idNumber,
            subtitle: err.message || "Please set your 6-digit Driver PIN to continue.",
            challengeMsg: err.data.maskedPhone
              ? `Account phone: ${err.data.maskedPhone}. Click "Verify Account / Request Code" or obtain a setup code from Admin.`
              : "",
          });
          return;
        }
        if (loginErrorEl) {
          loginErrorEl.textContent = err.message || "Unable to sign in.";
          loginErrorEl.style.display = "block";
        }
      } finally {
        if (loginBtn) {
          loginBtn.disabled = false;
          loginBtn.textContent = "LOGIN";
        }
      }
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
      if (driverToken && activeDriver && activeDriver.availabilityStatus !== "offline") {
        apiRequest("/api/drivers/availability", {
          method: "POST",
          body: JSON.stringify({ available: false }),
        }).catch(() => {});
      }
      showLoginGate("");
    });
  }

  /* ------------------------------------------------------------------------
     Availability, Request, and GPS Actions
     ------------------------------------------------------------------------ */
  if (mainBtn) {
    mainBtn.addEventListener("click", async () => {
      if (!activeDriver || activeDriver.blocked) return;
      const goAvailable = activeDriver.availabilityStatus === "offline";
      mainBtn.disabled = true;

      try {
        const data = await apiRequest("/api/drivers/availability", {
          method: "POST",
          body: JSON.stringify({ available: goAvailable }),
        });
        activeDriver = data.driver;
        if (goAvailable) {
          startGpsWatcher();
        } else {
          stopGpsWatcher();
          gpsStatusMessage = "";
          gpsWarningMessage = "";
        }
        render();
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          showLoginGate(err.message);
          return;
        }
        if (declinedFeedback) {
          declinedFeedback.style.display = "block";
          declinedFeedback.textContent = err.message;
        }
        render();
      } finally {
        mainBtn.disabled = false;
      }
    });
  }

  if (comingToYouBtn) {
    comingToYouBtn.addEventListener("click", async () => {
      if (!activeDriver) return;
      try {
        const created = await apiRequest("/api/driver-requests", {
          method: "POST",
          body: JSON.stringify({ driverId: activeDriver.id }),
        });
        activeRequestId = created.request.id;
        const accepted = await apiRequest(`/api/driver-requests/${activeRequestId}/accept`, {
          method: "POST",
        });
        activeDriver = accepted.driver;
        render();
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          showLoginGate(err.message);
          return;
        }
        if (declinedFeedback) {
          declinedFeedback.style.display = "block";
          declinedFeedback.textContent = err.message;
        }
      }
    });
  }

  if (notAvailableBtn && declinedFeedback) {
    notAvailableBtn.addEventListener("click", () => {
      declinedFeedback.style.display = "block";
      declinedFeedback.textContent =
        "Request marked Not Available. Tap 🔴 GO OFFLINE above if you are finished working.";
    });
  }

  if (arrivedFinishedBtn) {
    arrivedFinishedBtn.addEventListener("click", async () => {
      completedOnce = true;
      try {
        if (activeRequestId) {
          const resp = await apiRequest(`/api/driver-requests/${activeRequestId}/complete`, {
            method: "POST",
          });
          activeDriver = resp.driver;
          activeRequestId = null;
        } else {
          const resp = await apiRequest("/api/drivers/availability", {
            method: "POST",
            body: JSON.stringify({ available: true }),
          });
          activeDriver = resp.driver;
        }
        render();
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          showLoginGate(err.message);
          return;
        }
        if (declinedFeedback) {
          declinedFeedback.style.display = "block";
          declinedFeedback.textContent = err.message;
        }
      }
    });
  }

  if (customerPreviewCallBtn) {
    customerPreviewCallBtn.addEventListener("click", () => {
      highlightFlowNode("call");
      dashRequestCard?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  if (toggleBlockedBtn) {
    toggleBlockedBtn.addEventListener("click", () => {
      if (!activeDriver) return;
      activeDriver = {
        ...activeDriver,
        blocked: !activeDriver.blocked,
        blockReason: !activeDriver.blocked ? "Payment overdue" : "",
      };
      if (activeDriver.blocked) {
        stopGpsWatcher();
      }
      render();
    });
  }

  // Boot: Require valid Driver ID / NIC session
  if (!driverToken) {
    showLoginGate("");
  } else {
    refreshDriverProfile()
      .then(() => {
        showDashboardShell();
        if (!activeDriver.blocked && activeDriver.availabilityStatus !== "offline") {
          startGpsWatcher();
        }
        render();
      })
      .catch((err) => {
        showLoginGate(err.status === 403 ? err.message : "");
      });
  }
})();
