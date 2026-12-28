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

  const t = (key, vars) => (window.AtoZI18n ? window.AtoZI18n.t(key, vars) : key);
  const tLocationText = (name) => (window.AtoZI18n ? window.AtoZI18n.tLocationText(name) : name);
  const vehicleApi = window.AtoZVehicleTypes;
  const formatVehicleDisplay = (code) =>
    vehicleApi ? vehicleApi.formatVehicleDisplay(code, t) : String(code || "Three Wheel / Tuk");

  const DRIVER_TOKEN_KEY = "atoz_driver_token";
  const GPS_MIN_SEND_INTERVAL_MS = 5000; // Throttle updates to max 1 per 5s
  const GPS_HEARTBEAT_CHECK_MS = 5000; // Check foreground staleness every 5s
  const GPS_HEARTBEAT_STALE_MS = 20000; // Refresh GPS if no update sent for ~20s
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

  // Real GPS Watcher State
  let gpsWatchId = null;
  let gpsHeartbeatTimer = null;
  let gpsHeartbeatInFlight = false;
  let lastGpsSentAt = 0;
  let gpsPermissionDenied = false;
  let isForcingOfflineForPermission = false;
  let geoPermissionStatus = null;
  let wakeLockSentinel = null;
  let wakeLockRequestInFlight = false;
  let gpsState = { type: "", lat: 0, lng: 0, acc: 0 };
  let gpsWarnState = { type: "", acc: 0, customMsg: "" };
  let currentPinMode = "setup";
  let currentVerifyMethod = "registered_details";
  let isCustomPinSubtitle = false;
  let isLoggingIn = false;
  let isSavingPin = false;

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
  const pinSelfVerifyFields = document.getElementById("pinSelfVerifyFields");
  const pinOtpVerifyFields = document.getElementById("pinOtpVerifyFields");
  const pinVerifyPhoneInput = document.getElementById("pinVerifyPhoneInput");
  const pinVerifyNicInput = document.getElementById("pinVerifyNicInput");
  const pinVerifyVehicleRegInput = document.getElementById("pinVerifyVehicleRegInput");
  const toggleVerifyMethodBtn = document.getElementById("toggleVerifyMethodBtn");
  const requestPinChallengeBtn = document.getElementById("requestPinChallengeBtn");
  const pinChallengeNotice = document.getElementById("pinChallengeNotice");
  const pinVerificationCodeInput = document.getElementById("pinVerificationCodeInput");
  const newPinInput = document.getElementById("newPinInput");
  const confirmPinInput = document.getElementById("confirmPinInput");
  const pinSetupError = document.getElementById("pinSetupError");
  const savePinBtn = document.getElementById("savePinBtn");
  const backToLoginBtn = document.getElementById("backToLoginBtn");
  const logoutBtn = document.getElementById("driverLogoutBtn");

  // Dashboard Elements
  const availCard = document.getElementById("dash-availability");
  const bigStatusBadge = document.getElementById("bigStatusBadge");
  const availabilityHeadline = document.getElementById("availabilityHeadline");
  const availabilitySubtext = document.getElementById("availabilitySubtext");
  const mainBtn = document.getElementById("mainAvailabilityBtn");
  const availabilityFeedback = document.getElementById("availabilityFeedback");
  const blockedAccountBox = document.getElementById("blockedAccountBox");
  const blockedReasonText = document.getElementById("blockedReasonText");

  const ruleOfflineTile = document.getElementById("ruleOfflineTile");
  const ruleAvailableTile = document.getElementById("ruleAvailableTile");

  const locationStatusCard = document.getElementById("locationStatusCard");
  const locationStatusTitle = document.getElementById("locationStatusTitle");
  const locationStatusDesc = document.getElementById("locationStatusDesc");

  const visibilityStatusCard = document.getElementById("visibilityStatusCard");
  const visibilityTitle = document.getElementById("visibilityTitle");
  const visibilityDesc = document.getElementById("visibilityDesc");

  const todayCurrentStatus = document.getElementById("todayCurrentStatus");
  const todayAvailabilityText = document.getElementById("todayAvailabilityText");

  function getGpsStatusText() {
    if (gpsState.type === "waiting") return t("dash.gpsWaiting");
    if (gpsState.type === "live") {
      return t("dash.gpsLiveCoords", {
        lat: gpsState.lat.toFixed(5),
        lng: gpsState.lng.toFixed(5),
        acc: gpsState.acc,
      });
    }
    return "";
  }

  function getGpsWarnText() {
    if (gpsWarnState.type === "low") return t("dash.gpsLowAccuracy", { acc: gpsWarnState.acc });
    if (gpsWarnState.type === "denied") return t("dash.gpsPermDenied");
    if (gpsWarnState.type === "unavailable") return t("dash.gpsUnavailable");
    if (gpsWarnState.type === "timeout") return t("dash.gpsTimeout");
    if (gpsWarnState.type === "read_err") return t("dash.gpsReadErr");
    if (gpsWarnState.type === "unsupported") return t("dash.gpsBrowserUnsupported");
    if (gpsWarnState.type === "custom") return gpsWarnState.customMsg || "";
    return "";
  }

  function applyVerifyMethodUI(method) {
    currentVerifyMethod = method === "otp" ? "otp" : "registered_details";
    const useOtp = currentVerifyMethod === "otp";
    if (pinSelfVerifyFields) pinSelfVerifyFields.style.display = useOtp ? "none" : "flex";
    if (pinOtpVerifyFields) pinOtpVerifyFields.style.display = useOtp ? "flex" : "none";

    if (pinVerifyPhoneInput) pinVerifyPhoneInput.required = !useOtp;
    if (pinVerifyNicInput) pinVerifyNicInput.required = !useOtp;
    if (pinVerifyVehicleRegInput) pinVerifyVehicleRegInput.required = !useOtp;
    if (pinVerificationCodeInput) pinVerificationCodeInput.required = useOtp;

    if (toggleVerifyMethodBtn) {
      toggleVerifyMethodBtn.style.display = currentPinMode === "setup" ? "inline-block" : "none";
      toggleVerifyMethodBtn.textContent = useOtp
        ? t("dash.useRegisteredDetailsBtn")
        : t("dash.useCodeInsteadBtn");
    }
  }

  function openPinSetupMode({
    mode = "setup",
    idNumber = "",
    subtitle = "",
    challengeMsg = "",
    verifyMethod = "registered_details",
  } = {}) {
    currentPinMode = mode;
    isCustomPinSubtitle = Boolean(subtitle);
    if (loginMainView) loginMainView.style.display = "none";
    if (pinSetupView) pinSetupView.style.display = "block";
    if (pinSetupHeading) {
      pinSetupHeading.textContent = mode === "reset" ? t("dash.resetPinTitle") : t("dash.setPinTitle");
    }
    if (pinSetupSubtitle) {
      pinSetupSubtitle.textContent = subtitle || t("dash.setPinSubtitleDefault");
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
    if (pinVerifyPhoneInput) pinVerifyPhoneInput.value = "";
    if (pinVerifyNicInput) pinVerifyNicInput.value = "";
    if (pinVerifyVehicleRegInput) pinVerifyVehicleRegInput.value = "";
    if (newPinInput) newPinInput.value = "";
    if (confirmPinInput) confirmPinInput.value = "";
    if (pinVerificationCodeInput) pinVerificationCodeInput.value = "";

    applyVerifyMethodUI(mode === "reset" ? "otp" : verifyMethod);
  }

  function showLoginGate(message = "", notice = "") {
    notifyAndroidBridgeStop();
    stopGpsWatcher();
    driverToken = null;
    activeDriver = null;
    sessionStorage.removeItem(DRIVER_TOKEN_KEY);

    if (loginGate) loginGate.style.display = "block";
    if (loginMainView) loginMainView.style.display = "block";
    if (pinSetupView) pinSetupView.style.display = "none";
    if (dashboardShell) dashboardShell.style.display = "none";
    if (logoutBtn) logoutBtn.style.display = "none";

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

  /* ------------------------------------------------------------------------
     Optional Native Android Wrapper Bridge Hook (Phase B / Step 1)
     ------------------------------------------------------------------------ */
  function getAndroidDriverBridge() {
    try {
      const bridge = window && window.AtoZAndroidDriver;
      return bridge && typeof bridge === "object" ? bridge : null;
    } catch {
      return null;
    }
  }

  function isNativeAndroidLocationOwned() {
    const bridge = getAndroidDriverBridge();
    return Boolean(
      bridge &&
        typeof bridge.startTracking === "function" &&
        typeof bridge.stopTracking === "function"
    );
  }

  function getApiBaseUrl() {
    try {
      return window.location && window.location.origin ? window.location.origin : "";
    } catch {
      return "";
    }
  }

  function notifyAndroidBridgeStart() {
    try {
      const bridge = getAndroidDriverBridge();
      if (!bridge || typeof bridge.startTracking !== "function") return;
      if (!driverToken || !isDriverActivelySharing()) return;
      const apiBaseUrl = getApiBaseUrl();
      if (!apiBaseUrl) return;
      bridge.startTracking(driverToken, apiBaseUrl);
    } catch {
      // Bridge failure must never expose tokens or disrupt web dashboard/GPS
    }
  }

  function notifyAndroidBridgeStop() {
    try {
      const bridge = getAndroidDriverBridge();
      if (!bridge || typeof bridge.stopTracking !== "function") return;
      bridge.stopTracking();
    } catch {
      // Bridge failure must never disrupt web dashboard/GPS
    }
  }

  /* ------------------------------------------------------------------------
     Real Browser GPS Watcher + Screen Wake Lock + Foreground Heartbeat
     ------------------------------------------------------------------------ */
  function isDriverActivelySharing() {
    return Boolean(
      driverToken &&
        activeDriver &&
        !activeDriver.blocked &&
        activeDriver.availabilityStatus !== "offline"
    );
  }

  async function requestWakeLock() {
    if (
      !("wakeLock" in navigator) ||
      !navigator.wakeLock ||
      typeof navigator.wakeLock.request !== "function"
    ) {
      return;
    }
    if (document.visibilityState !== "visible" || !isDriverActivelySharing() || gpsPermissionDenied) {
      return;
    }
    if ((wakeLockSentinel && !wakeLockSentinel.released) || wakeLockRequestInFlight) {
      return;
    }

    wakeLockRequestInFlight = true;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (!isDriverActivelySharing() || document.visibilityState !== "visible" || gpsPermissionDenied) {
        if (sentinel && !sentinel.released && typeof sentinel.release === "function") {
          await sentinel.release().catch(() => {});
        }
        return;
      }
      wakeLockSentinel = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeLockSentinel === sentinel) {
          wakeLockSentinel = null;
        }
      });
    } catch {
      // Ignore unsupported/power-saver wake lock errors cleanly
    } finally {
      wakeLockRequestInFlight = false;
    }
  }

  async function releaseWakeLock() {
    const sentinel = wakeLockSentinel;
    wakeLockSentinel = null;
    if (sentinel && !sentinel.released && typeof sentinel.release === "function") {
      await sentinel.release().catch(() => {});
    }
  }

  function clearGpsWatchHandle() {
    if (gpsWatchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchId);
      gpsWatchId = null;
    }
  }

  function stopGpsHeartbeat() {
    if (gpsHeartbeatTimer !== null) {
      clearInterval(gpsHeartbeatTimer);
      gpsHeartbeatTimer = null;
    }
    gpsHeartbeatInFlight = false;
  }

  function stopGpsWatcher() {
    clearGpsWatchHandle();
    stopGpsHeartbeat();
    lastGpsSentAt = 0;
    releaseWakeLock();
  }

  async function checkGeoPermissionState() {
    if (!navigator.permissions || typeof navigator.permissions.query !== "function") {
      return "unknown";
    }
    try {
      const status = await navigator.permissions.query({ name: "geolocation" });
      if (geoPermissionStatus !== status) {
        geoPermissionStatus = status;
        status.onchange = () => {
          if (status.state === "denied") {
            gpsPermissionDenied = true;
            if (isDriverActivelySharing()) {
              handleLocationPermissionDenied();
            }
          } else if (status.state === "granted") {
            gpsPermissionDenied = false;
          }
        };
      }
      gpsPermissionDenied = status.state === "denied";
      return status.state;
    } catch {
      return "unknown";
    }
  }

  async function handleLocationPermissionDenied() {
    gpsPermissionDenied = true;
    notifyAndroidBridgeStop();
    stopGpsWatcher();
    gpsState = { type: "", lat: 0, lng: 0, acc: 0 };
    gpsWarnState = { type: "denied", acc: 0, customMsg: "" };

    if (availabilityFeedback) {
      availabilityFeedback.style.display = "block";
      availabilityFeedback.dataset.i18nNotice = "permDeniedOffline";
      availabilityFeedback.textContent = t("dash.gpsPermDeniedOffline");
    }

    if (isDriverActivelySharing() && !isForcingOfflineForPermission) {
      isForcingOfflineForPermission = true;
      try {
        const data = await apiRequest("/api/drivers/availability", {
          method: "POST",
          body: JSON.stringify({ available: false }),
        });
        if (data && data.driver) {
          activeDriver = data.driver;
        }
      } catch (err) {
        if (err && (err.status === 401 || err.status === 403)) {
          showLoginGate(err.message);
          return;
        }
        if (activeDriver) {
          activeDriver.availabilityStatus = "offline";
        }
      } finally {
        isForcingOfflineForPermission = false;
      }
    }

    render();
  }

  async function publishGpsFix(position) {
    if (!isDriverActivelySharing() || gpsPermissionDenied) {
      return;
    }
    const { latitude, longitude, accuracy } = position.coords;
    const now = Date.now();

    if (typeof accuracy === "number" && accuracy > LOW_ACCURACY_THRESHOLD_M) {
      gpsWarnState = { type: "low", acc: Math.round(accuracy), customMsg: "" };
    } else {
      gpsWarnState = { type: "", acc: 0, customMsg: "" };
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
      gpsState = { type: "live", lat: latitude, lng: longitude, acc: Math.round(accuracy || 0) };
      render();
    } catch (err) {
      gpsWarnState = { type: "custom", acc: 0, customMsg: err.message || t("dash.gpsSendErr") };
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
      handleLocationPermissionDenied();
      return;
    }
    if (error.code === 2) {
      gpsWarnState = { type: "unavailable", acc: 0, customMsg: "" };
    } else if (error.code === 3) {
      gpsWarnState = { type: "timeout", acc: 0, customMsg: "" };
    } else {
      gpsWarnState = { type: "read_err", acc: 0, customMsg: "" };
    }
    render();
  }

  function triggerForegroundGpsHeartbeat() {
    if (
      document.visibilityState !== "visible" ||
      !isDriverActivelySharing() ||
      gpsPermissionDenied ||
      isForcingOfflineForPermission ||
      gpsHeartbeatInFlight ||
      !("geolocation" in navigator)
    ) {
      return;
    }
    if (lastGpsSentAt > 0 && Date.now() - lastGpsSentAt < GPS_HEARTBEAT_STALE_MS) {
      return;
    }

    gpsHeartbeatInFlight = true;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        gpsHeartbeatInFlight = false;
        publishGpsFix(position);
      },
      (error) => {
        gpsHeartbeatInFlight = false;
        handleGpsError(error);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 10000,
        timeout: 15000,
      }
    );
  }

  function startGpsHeartbeat() {
    stopGpsHeartbeat();
    gpsHeartbeatTimer = setInterval(() => {
      triggerForegroundGpsHeartbeat();
    }, GPS_HEARTBEAT_CHECK_MS);
  }

  function attachGeolocationWatch() {
    if (!("geolocation" in navigator) || gpsPermissionDenied || !isDriverActivelySharing()) {
      return;
    }
    clearGpsWatchHandle();
    gpsWatchId = navigator.geolocation.watchPosition(publishGpsFix, handleGpsError, {
      enableHighAccuracy: true,
      maximumAge: 10000,
      timeout: 15000,
    });
  }

  async function startGpsWatcher({ preserveStatus = false } = {}) {
    if (isNativeAndroidLocationOwned()) {
      return;
    }
    if (!("geolocation" in navigator)) {
      gpsWarnState = { type: "unsupported", acc: 0, customMsg: "" };
      render();
      return;
    }

    const permState = await checkGeoPermissionState();
    if (permState === "denied" || gpsPermissionDenied) {
      await handleLocationPermissionDenied();
      return;
    }
    if (!isDriverActivelySharing()) {
      return;
    }

    if (!preserveStatus && gpsWatchId === null) {
      gpsState = { type: "waiting", lat: 0, lng: 0, acc: 0 };
      gpsWarnState = { type: "", acc: 0, customMsg: "" };
      render();
    }

    attachGeolocationWatch();
    startGpsHeartbeat();
    requestWakeLock();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (isNativeAndroidLocationOwned()) {
        if (driverToken) {
          refreshDriverProfile()
            .then(() => {
              if (!isDriverActivelySharing()) {
                notifyAndroidBridgeStop();
              }
              render();
            })
            .catch((err) => {
              if (err && (err.status === 401 || err.status === 403)) {
                showLoginGate(err.message);
              }
            });
        }
        return;
      }
      if (isDriverActivelySharing()) {
        startGpsWatcher({ preserveStatus: true }).then(() => {
          triggerForegroundGpsHeartbeat();
        });
      }
    }
  });

  /* ------------------------------------------------------------------------
     Render UI from Server Driver State
     ------------------------------------------------------------------------ */
  function renderDriverIdentity(driver) {
    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    const vehicleDisplay = formatVehicleDisplay(driver.vehicle_type || driver.vehicleType);
    setTxt("welcomeGreeting", t("dash.welcomeNamed", { name: driver.firstName }));
    setTxt("welcomeFullName", driver.name);
    setTxt("welcomeVehicleReg", `${vehicleDisplay} • ${driver.regNo}`);
    setTxt("welcomeRating", t("dash.ratingSuffix", { rating: driver.rating }));
    const areaDisplay = driver.area ? tLocationText(driver.area) : "—";
    setTxt(
      "welcomeApprovedBadge",
      driver.blocked
        ? t("dash.badgeBlockedArea", { area: areaDisplay })
        : t("dash.badgeApprovedArea", { area: areaDisplay })
    );

    setTxt("profileNameHeading", driver.name);
    setTxt("profileRating", `⭐ ${driver.rating}`);
    setTxt("profileVehicleType", vehicleDisplay);
    setTxt("profileReg", driver.regNo);
    setTxt("profileColour", driver.colour);
    setTxt("profileArea", areaDisplay);

    const welcomeAvatar = document.getElementById("welcomeAvatar");
    const profileAvatar = document.getElementById("profileAvatar");
    if (driver.photoUrl) {
      if (welcomeAvatar) welcomeAvatar.src = driver.photoUrl;
      if (profileAvatar) profileAvatar.src = driver.photoUrl;
    }

    const paymentEl = document.getElementById("profilePaymentStatus");
    if (paymentEl) {
      if (driver.paymentStatus === "overdue") {
        paymentEl.textContent = driver.dueDate
          ? t("dash.payOverdueDate", { date: driver.dueDate })
          : t("dash.payOverdue");
      } else if (driver.paymentStatus === "due") {
        paymentEl.textContent = driver.dueDate
          ? t("dash.payDueDate", { date: driver.dueDate })
          : t("dash.payDue");
      } else {
        paymentEl.textContent = t("dash.payPaid");
      }
    }

    const badge = document.getElementById("profileApprovalBadge");
    const statusKv = document.getElementById("profileStatusKv");
    if (badge && statusKv) {
      if (driver.blocked) {
        badge.textContent = t("dash.blockedBadge");
        badge.style.background = "#FEE2E2";
        badge.style.color = "#991B1B";
        statusKv.textContent = t("dash.blockedBadge");
      } else {
        badge.textContent = t("dash.approvedBadge");
        badge.style.background = "";
        badge.style.color = "";
        statusKv.textContent = t("dash.approvedBadge");
      }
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
        bigStatusBadge.textContent = t("dash.statusBlocked");
      } else if (isPending) {
        bigStatusBadge.textContent = t("dash.statusPending");
      } else if (isOffline) {
        bigStatusBadge.textContent = t("dash.statusOffline");
      } else if (isAvailable) {
        bigStatusBadge.textContent = t("dash.statusAvailable");
        bigStatusBadge.classList.add("is-available");
      } else {
        bigStatusBadge.textContent = t("dash.statusComing");
        bigStatusBadge.classList.add("is-coming");
      }
    }

    if (availabilityHeadline && availabilitySubtext && mainBtn && blockedAccountBox) {
      if (isBlocked) {
        availabilityHeadline.textContent = t("dash.accountBlockedTitle");
        availabilitySubtext.textContent = t("dash.accountBlockedSub");
        mainBtn.style.display = "none";
        blockedAccountBox.style.display = "block";
        if (blockedReasonText) {
          blockedReasonText.textContent = t("dash.blockedReason", {
            reason: activeDriver.blockReason || t("dash.defaultBlockReason"),
          });
        }
      } else {
        mainBtn.style.display = "inline-flex";
        blockedAccountBox.style.display = "none";

        if (isOffline) {
          availabilityHeadline.textContent = t("dash.offlineHeadline");
          availabilitySubtext.textContent = t("dash.offlineSub");
          mainBtn.textContent = t("dash.goAvailableBtn");
          mainBtn.className = "btn btn-primary btn-go-control";
        } else if (isAvailable) {
          availabilityHeadline.textContent = t("dash.availableHeadline");
          availabilitySubtext.textContent = t("dash.availableSub");
          mainBtn.textContent = t("dash.goOfflineBtn");
          mainBtn.className = "btn btn-go-control btn-go-offline";
        } else {
          availabilityHeadline.textContent = t("dash.comingHeadline");
          availabilitySubtext.textContent = t("dash.comingSub");
          mainBtn.textContent = t("dash.goOfflineBtn");
          mainBtn.className = "btn btn-go-control btn-go-offline";
        }
      }
    }

    if (ruleOfflineTile) ruleOfflineTile.classList.toggle("is-active-rule", isOffline || isBlocked);
    if (ruleAvailableTile) ruleAvailableTile.classList.toggle("is-active-rule", isAvailable || isComing);

    // Real GPS Location Card
    if (locationStatusCard && locationStatusTitle && locationStatusDesc) {
      const locOn = !isOffline && !isBlocked;
      locationStatusCard.classList.toggle("is-on", locOn);
      locationStatusCard.classList.toggle("is-off", !locOn);
      if (!locOn) {
        locationStatusTitle.textContent = t("dash.locOffTitle");
        locationStatusDesc.textContent = isBlocked ? t("dash.locOffBlockedDesc") : t("dash.locOffDesc");
      } else {
        locationStatusTitle.textContent = t("dash.locOnTitle");
        const detail =
          getGpsWarnText() ||
          getGpsStatusText() ||
          (activeDriver.latestLatitude != null
            ? t("dash.gpsLiveSimple", {
                lat: activeDriver.latestLatitude.toFixed(5),
                lng: activeDriver.latestLongitude.toFixed(5),
              })
            : t("dash.gpsWaiting"));
        locationStatusDesc.textContent = `${activeDriver.area ? tLocationText(activeDriver.area) : "—"} — ${detail}`;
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
        visibilityTitle.textContent = t("dash.visBlockedTitle");
        visibilityDesc.textContent = t("dash.visHiddenDesc");
      } else if (isOffline) {
        visibilityTitle.textContent = t("dash.visHiddenTitle");
        visibilityDesc.textContent = t("dash.visHiddenDesc");
      } else if (!hasFreshCoords) {
        visibilityTitle.textContent = t("dash.visWaitingTitle");
        visibilityDesc.textContent = t("dash.visWaitingDesc");
      } else {
        visibilityTitle.textContent = t("dash.visVisibleTitle");
        visibilityDesc.textContent = t("dash.visVisibleDesc");
      }
    }

    if (todayCurrentStatus && todayAvailabilityText) {
      if (isBlocked) {
        todayCurrentStatus.textContent = t("dash.todayBlocked");
        todayAvailabilityText.textContent = t("dash.todayBlockedText");
      } else if (isOffline) {
        todayCurrentStatus.textContent = t("dash.todayOffline");
        todayAvailabilityText.textContent = t("dash.todayOfflineText");
      } else if (isAvailable) {
        todayCurrentStatus.textContent = t("dash.todayAvailable");
        todayAvailabilityText.textContent = t("dash.todayAvailableText");
      } else {
        todayCurrentStatus.textContent = t("dash.todayComing");
        todayAvailabilityText.textContent = t("dash.todayComingText");
      }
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
      verifyMethod: "otp",
      subtitle: t("dash.resetPinSubtitle"),
    });
  });

  openSetPinBtn?.addEventListener("click", () => {
    openPinSetupMode({
      mode: "setup",
      verifyMethod: "registered_details",
      subtitle: t("dash.setPinSelfSubtitle"),
    });
  });

  toggleVerifyMethodBtn?.addEventListener("click", () => {
    if (pinSetupError) pinSetupError.style.display = "none";
    if (pinChallengeNotice) pinChallengeNotice.style.display = "none";
    applyVerifyMethodUI(currentVerifyMethod === "otp" ? "registered_details" : "otp");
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
        pinSetupError.textContent = t("dash.errEnterIdFirst");
        pinSetupError.style.display = "block";
      }
      return;
    }

    requestPinChallengeBtn.disabled = true;
    if (pinSetupError) pinSetupError.style.display = "none";
    try {
      const resp = await apiRequest("/api/auth/driver/pin/challenge", {
        method: "POST",
        body: JSON.stringify({
          idNumber,
          purpose: currentPinMode === "reset" ? "reset" : "setup",
        }),
      });
      if (pinChallengeNotice) {
        pinChallengeNotice.textContent =
          resp.message || t("dash.challengeSent", { phone: resp.maskedPhone });
        pinChallengeNotice.style.display = "block";
      }
      if (currentPinMode === "setup" && !resp.smsDelivered && resp.selfVerifyAllowed) {
        applyVerifyMethodUI("registered_details");
      }
    } catch (err) {
      if (pinChallengeNotice) pinChallengeNotice.style.display = "none";
      if (pinSetupError) {
        pinSetupError.textContent = err.message || t("dash.errChallengeSend");
        pinSetupError.style.display = "block";
      }
    } finally {
      requestPinChallengeBtn.disabled = false;
    }
  });

  pinSetupForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const idNumber = pinSetupIdInput?.value.trim() || "";
    const useOtp = currentPinMode === "reset" || currentVerifyMethod === "otp";
    const verificationCode = pinVerificationCodeInput?.value.trim() || "";
    const registeredPhone = pinVerifyPhoneInput?.value.trim() || "";
    const nic = pinVerifyNicInput?.value.trim() || "";
    const vehicleReg = pinVerifyVehicleRegInput?.value.trim() || "";
    const pin = newPinInput?.value || "";
    const confirmPin = confirmPinInput?.value || "";

    if (pinSetupError) pinSetupError.style.display = "none";

    if (!idNumber) {
      if (pinSetupError) {
        pinSetupError.textContent = t("dash.errIdRequired");
        pinSetupError.style.display = "block";
      }
      return;
    }
    if (useOtp) {
      if (!isSixDigitPinFormat(verificationCode)) {
        if (pinSetupError) {
          pinSetupError.textContent = t("dash.errCodeFormat");
          pinSetupError.style.display = "block";
        }
        return;
      }
    } else if (!registeredPhone || !nic || !vehicleReg) {
      if (pinSetupError) {
        pinSetupError.textContent = t("dash.errDetailsRequired");
        pinSetupError.style.display = "block";
      }
      return;
    }
    if (!isSixDigitPinFormat(pin)) {
      if (pinSetupError) {
        pinSetupError.textContent = t("dash.errPinFormat");
        pinSetupError.style.display = "block";
      }
      return;
    }
    if (pin !== confirmPin) {
      if (pinSetupError) {
        pinSetupError.textContent = t("dash.errPinMismatch");
        pinSetupError.style.display = "block";
      }
      return;
    }

    isSavingPin = true;
    if (savePinBtn) {
      savePinBtn.disabled = true;
      savePinBtn.textContent = t("dash.savingPinBtn");
    }

    try {
      const purpose = currentPinMode === "reset" ? "reset" : "setup";
      const payload = useOtp
        ? { idNumber, verificationCode, pin, confirmPin, purpose }
        : {
            idNumber,
            verificationMethod: "registered_details",
            registeredPhone,
            nic,
            vehicleReg,
            pin,
            confirmPin,
            purpose,
          };

      const resp = await apiRequest("/api/auth/driver/pin/setup", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (newPinInput) newPinInput.value = "";
      if (confirmPinInput) confirmPinInput.value = "";
      if (pinVerificationCodeInput) pinVerificationCodeInput.value = "";

      if (resp.token && resp.driver) {
        driverToken = resp.token;
        activeDriver = resp.driver;
        sessionStorage.setItem(DRIVER_TOKEN_KEY, driverToken);
        if (idInput) idInput.value = "";
        if (pinInput) pinInput.value = "";
        showDashboardShell();
        render();
      } else {
        if (idInput) idInput.value = idNumber;
        if (pinInput) pinInput.value = "";
        showLoginGate("", resp.message || t("dash.pinSetSuccess"));
      }
    } catch (err) {
      if (err.data && err.data.code === "OTP_REQUIRED" && currentVerifyMethod !== "otp") {
        applyVerifyMethodUI("otp");
      }
      if (pinSetupError) {
        pinSetupError.textContent = err.message || t("dash.errPinSave");
        pinSetupError.style.display = "block";
      }
    } finally {
      isSavingPin = false;
      if (savePinBtn) {
        savePinBtn.disabled = false;
        savePinBtn.textContent = t("dash.savePinBtn");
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

      if (!pin) {
        if (loginErrorEl) {
          loginErrorEl.textContent = t("dash.errPinOrFirstTime");
          loginErrorEl.style.display = "block";
        }
        pinInput?.focus();
        return;
      }

      if (!isSixDigitPinFormat(pin)) {
        if (loginErrorEl) {
          loginErrorEl.textContent = t("dash.errPinFormat");
          loginErrorEl.style.display = "block";
        }
        return;
      }

      isLoggingIn = true;
      if (loginBtn) {
        loginBtn.disabled = true;
        loginBtn.textContent = t("dash.signingIn");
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
          const allowSelfVerify = err.data.selfVerifyAllowed !== false;
          openPinSetupMode({
            mode: "setup",
            idNumber,
            verifyMethod: allowSelfVerify ? "registered_details" : "otp",
            subtitle: allowSelfVerify
              ? t("dash.setPinSelfSubtitle")
              : err.message || t("dash.setPinSubtitleRequired"),
            challengeMsg:
              !allowSelfVerify && err.data.maskedPhone
                ? t("dash.pinSetupMsgHint", { phone: err.data.maskedPhone })
                : "",
          });
          return;
        }
        if (loginErrorEl) {
          loginErrorEl.textContent = err.message || t("dash.errSignIn");
          loginErrorEl.style.display = "block";
        }
      } finally {
        isLoggingIn = false;
        if (loginBtn) {
          loginBtn.disabled = false;
          loginBtn.textContent = t("dash.loginBtn");
        }
      }
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
      notifyAndroidBridgeStop();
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
     Real Availability & GPS Actions
     ------------------------------------------------------------------------ */
  if (mainBtn) {
    mainBtn.addEventListener("click", async () => {
      if (!activeDriver || activeDriver.blocked) return;
      const goAvailable = activeDriver.availabilityStatus === "offline";
      mainBtn.disabled = true;
      if (availabilityFeedback) {
        availabilityFeedback.style.display = "none";
        delete availabilityFeedback.dataset.i18nNotice;
      }

      try {
        if (goAvailable && !isNativeAndroidLocationOwned()) {
          const permState = await checkGeoPermissionState();
          if (permState === "denied") {
            await handleLocationPermissionDenied();
            return;
          }
          gpsPermissionDenied = false;
        }

        const data = await apiRequest("/api/drivers/availability", {
          method: "POST",
          body: JSON.stringify({ available: goAvailable }),
        });
        activeDriver = data.driver;
        if (goAvailable) {
          if (isNativeAndroidLocationOwned()) {
            gpsWarnState = { type: "", acc: 0, customMsg: "" };
            gpsState =
              activeDriver.latestLatitude != null
                ? { type: "live", lat: activeDriver.latestLatitude, lng: activeDriver.latestLongitude, acc: Math.round(activeDriver.latestAccuracy || 0) }
                : { type: "waiting", lat: 0, lng: 0, acc: 0 };
            notifyAndroidBridgeStart();
          } else {
            await startGpsWatcher();
            if (isDriverActivelySharing()) {
              notifyAndroidBridgeStart();
            }
          }
        } else {
          notifyAndroidBridgeStop();
          stopGpsWatcher();
          gpsState = { type: "", lat: 0, lng: 0, acc: 0 };
          gpsWarnState = { type: "", acc: 0, customMsg: "" };
        }
        render();
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          showLoginGate(err.message);
          return;
        }
        if (availabilityFeedback) {
          availabilityFeedback.style.display = "block";
          availabilityFeedback.textContent = err.message;
        }
        render();
      } finally {
        mainBtn.disabled = false;
      }
    });
  }

  if (window.AtoZI18n) {
    window.AtoZI18n.onChange(() => {
      if (pinSetupHeading) {
        pinSetupHeading.textContent =
          currentPinMode === "reset" ? t("dash.resetPinTitle") : t("dash.setPinTitle");
      }
      if (pinSetupSubtitle && !isCustomPinSubtitle) {
        pinSetupSubtitle.textContent =
          currentPinMode === "reset" ? t("dash.resetPinSubtitle") : t("dash.setPinSubtitleDefault");
      }
      if (loginBtn) loginBtn.textContent = isLoggingIn ? t("dash.signingIn") : t("dash.loginBtn");
      if (savePinBtn) savePinBtn.textContent = isSavingPin ? t("dash.savingPinBtn") : t("dash.savePinBtn");
      if (
        availabilityFeedback &&
        availabilityFeedback.style.display !== "none" &&
        availabilityFeedback.dataset.i18nNotice === "permDeniedOffline"
      ) {
        availabilityFeedback.textContent = t("dash.gpsPermDeniedOffline");
      }
      applyVerifyMethodUI(currentVerifyMethod);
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
        if (isDriverActivelySharing()) {
          if (isNativeAndroidLocationOwned()) {
            gpsWarnState = { type: "", acc: 0, customMsg: "" };
            gpsState =
              activeDriver.latestLatitude != null
                ? { type: "live", lat: activeDriver.latestLatitude, lng: activeDriver.latestLongitude, acc: Math.round(activeDriver.latestAccuracy || 0) }
                : { type: "waiting", lat: 0, lng: 0, acc: 0 };
            notifyAndroidBridgeStart();
          } else {
            startGpsWatcher().then(() => {
              if (isDriverActivelySharing()) {
                notifyAndroidBridgeStart();
              }
            });
          }
        } else {
          notifyAndroidBridgeStop();
        }
        render();
      })
      .catch((err) => {
        showLoginGate(err.status === 403 ? err.message : "");
      });
  }
})();
