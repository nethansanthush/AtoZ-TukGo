(() => {
  const t = (key, vars) => (window.AtoZI18n ? window.AtoZI18n.t(key, vars) : key);
  const tProvince = (name) => (window.AtoZI18n ? window.AtoZI18n.tProvince(name) : name);
  const tDistrict = (name) => (window.AtoZI18n ? window.AtoZI18n.tDistrict(name) : name);
  const tDsDivision = (name) => (window.AtoZI18n ? window.AtoZI18n.tDsDivision(name) : name);
  const tTown = (name) => (window.AtoZI18n ? window.AtoZI18n.tTown(name) : name);
  const tLocationText = (name) => (window.AtoZI18n ? window.AtoZI18n.tLocationText(name) : name);
  const locApi = window.AtoZSriLankaLocations || null;
  const vehicleApi = window.AtoZVehicleTypes || null;
  const getVehicleCode = (d) =>
    vehicleApi
      ? vehicleApi.normalizeStoredVehicleType(d && (d.vehicleType || d.vehicle_type))
      : "three_wheel";
  const formatVehicleDisplay = (d) =>
    vehicleApi ? vehicleApi.formatVehicleDisplay(getVehicleCode(d), t) : "🛺 Three Wheel / Tuk";
  const getVehicleLabel = (d) =>
    vehicleApi ? vehicleApi.getVehicleLabel(getVehicleCode(d), t) : "Three Wheel / Tuk";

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

  const ADMIN_TOKEN_KEY = "atoz_admin_token";
  let driversCache = [];

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getAdminToken() {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function setAdminToken(token) {
    try {
      if (token) sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
      else sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {
      // ignore storage failure
    }
  }

  function setAdminWorkspaceLocked(locked) {
    const shell = document.querySelector(".admin-shell");
    if (shell) {
      shell.style.visibility = locked ? "hidden" : "visible";
      shell.style.pointerEvents = locked ? "none" : "auto";
    }
  }

  async function adminApi(path, opts = {}) {
    const token = getAdminToken();
    const res = await fetch(path, {
      ...opts,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opts.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) {
      setAdminToken("");
      setAdminWorkspaceLocked(true);
      showAdminLoginGate(data.error || t("admin.signInDesc"));
      throw new Error(data.error || t("admin.errUnauthorized"));
    }
    if (!res.ok) {
      throw new Error(data.error || t("admin.errRequestFailed", { status: res.status }));
    }
    return data;
  }

  // Elements
  const modal = document.getElementById("adminConfirmModal");
  const modalTitle = document.getElementById("confirmModalTitle");
  const modalBody = document.getElementById("confirmModalBody");
  const modalActions = document.getElementById("confirmModalActions");
  const modalClose = document.getElementById("confirmModalClose");

  const sectionPanels = {
    dashboard: document.getElementById("adminSectionDashboard"),
    drivers: document.getElementById("adminSectionDrivers"),
    applications: document.getElementById("adminSectionApplications"),
    attention: document.getElementById("adminSectionAttention"),
  };

  const mgmtDriverList = document.getElementById("mgmtDriverList");
  const mgmtDetailPanel = document.getElementById("mgmtDetailPanel");
  const mgmtSearchInput = document.getElementById("mgmtSearchInput");
  const mgmtFilterProvince = document.getElementById("mgmtFilterProvince");
  const mgmtFilterDistrict = document.getElementById("mgmtFilterDistrict");
  const mgmtFilterDsDivision = document.getElementById("mgmtFilterDsDivision");
  const mgmtFilterTown = document.getElementById("mgmtFilterTown");
  const mgmtClearLocationFiltersBtn = document.getElementById("mgmtClearLocationFiltersBtn");
  const mgmtFilterVehicleType = document.getElementById("mgmtFilterVehicleType");
  const mgmtFilterPills = document.getElementById("mgmtFilterPills");
  const mgmtListCount = document.getElementById("mgmtListCount");

  const kpiPendingCount = document.getElementById("kpiPendingCount");
  const kpiAvailableCount = document.getElementById("kpiAvailableCount");
  const kpiOfflineCount = document.getElementById("kpiOfflineCount");
  const kpiPaymentDueCount = document.getElementById("kpiPaymentDueCount");
  const kpiBlockedCount = document.getElementById("kpiBlockedCount");
  const navPendingBadge = document.getElementById("navPendingBadge");
  const navAttentionBadge = document.getElementById("navAttentionBadge");

  const appStatusTabs = document.getElementById("appStatusTabs");
  const applicationsList = document.getElementById("applicationsList");
  const applicationsListHeading = document.getElementById("applicationsListHeading");
  const applicationsListCount = document.getElementById("applicationsListCount");
  const appTabPendingCount = document.getElementById("appTabPendingCount");
  const appTabApprovedCount = document.getElementById("appTabApprovedCount");
  const appTabRejectedCount = document.getElementById("appTabRejectedCount");

  const reviewEmptyState = document.getElementById("reviewEmptyState");
  const reviewDetailsState = document.getElementById("reviewDetailsState");
  const approvalSuccessState = document.getElementById("approvalSuccessState");
  const approveDriverBtn = document.getElementById("approveDriverBtn");
  const rejectDriverBtn = document.getElementById("rejectDriverBtn");
  const reviewPermDeleteBtn = document.getElementById("reviewPermDeleteBtn");
  const requestInfoBtn = document.getElementById("requestInfoBtn");
  const backToApplicationsBtn = document.getElementById("backToApplicationsBtn");
  const secondaryActionFeedback = document.getElementById("secondaryActionFeedback");
  const appDeleteBanner = document.getElementById("appDeleteBanner");
  let appDeleteNotice = { type: "", text: "" };

  const attentionTabs = document.getElementById("attentionTabs");
  const attentionList = document.getElementById("attentionList");
  const attTabBlockedCount = document.getElementById("attTabBlockedCount");
  const attTabPaymentCount = document.getElementById("attTabPaymentCount");

  const refreshBtn = document.getElementById("adminRefreshBtn");
  const signOutBtn = document.getElementById("adminSignOutBtn");

  let activeSection = "dashboard";
  let activeFilter = "all";
  let activeVehicleTypeFilter = "";
  let searchQuery = "";
  let locationFilters = {
    province: "",
    district: "",
    dsDivision: "",
    town: "",
  };
  let selectedDriverId = "";
  let activeAppTab = "pending";
  let selectedApplicantId = "";
  let activeAttentionTab = "blocked";

  let activeModalKind = ""; // "" | "login"

  function showAdminLoginGate(errorNote = "") {
    if (!modal || !modalTitle || !modalBody || !modalActions) return;
    activeModalKind = "login";
    modalTitle.textContent = t("admin.signInTitle");
    modalBody.innerHTML = `
      <p id="adminLoginDesc">${escapeHtml(t("admin.signInDesc"))}</p>
      <div class="form-field" style="margin-top:12px;">
        <label for="adminLoginEmail" id="adminLoginEmailLabel">${escapeHtml(t("admin.emailLabel"))}</label>
        <input id="adminLoginEmail" class="form-input" type="email" autocomplete="username" placeholder="${escapeHtml(t("admin.emailPh"))}" />
      </div>
      <div class="form-field" style="margin-top:10px;">
        <label for="adminLoginPassword" id="adminLoginPasswordLabel">${escapeHtml(t("admin.passwordLabel"))}</label>
        <input id="adminLoginPassword" class="form-input" type="password" autocomplete="current-password" placeholder="${escapeHtml(t("admin.passwordPh"))}" />
      </div>
      <p id="adminLoginError" style="margin-top:10px;color:#b91c1c;font-weight:700;font-size:0.9rem;${errorNote ? "" : "display:none;"}">${escapeHtml(errorNote)}</p>
    `;
    modalActions.innerHTML = `<button type="button" class="btn btn-primary" id="adminLoginSubmitBtn">${escapeHtml(t("admin.signInBtn"))}</button>`;
    modal.classList.add("is-open");

    const submitLogin = async () => {
      const email = document.getElementById("adminLoginEmail")?.value?.trim() || "";
      const password = document.getElementById("adminLoginPassword")?.value || "";
      const errEl = document.getElementById("adminLoginError");
      const btn = document.getElementById("adminLoginSubmitBtn");
      if (btn) btn.disabled = true;
      try {
        const res = await fetch("/api/auth/admin/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.token) {
          throw new Error(data.error || t("admin.errSignInInvalid"));
        }
        setAdminToken(data.token);
        closeModal(true);
        setAdminWorkspaceLocked(false);
        await loadAllDriversFromApi();
      } catch (err) {
        if (errEl) {
          errEl.textContent = err.message || t("admin.errSignInFailed");
          errEl.style.display = "block";
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    };

    document.getElementById("adminLoginSubmitBtn")?.addEventListener("click", submitLogin);
    document.getElementById("adminLoginPassword")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submitLogin();
    });
  }

  function closeModal(force = false) {
    if (!force && !getAdminToken()) return;
    activeModalKind = "";
    modal?.classList.remove("is-open");
  }

  modalClose?.addEventListener("click", () => closeModal(false));
  modal?.addEventListener("click", (e) => {
    if (e.target === modal) closeModal(false);
  });

  function switchAdminSection(sectionName) {
    if (!sectionPanels[sectionName]) return;
    activeSection = sectionName;

    Object.entries(sectionPanels).forEach(([key, panel]) => {
      panel?.classList.toggle("is-active", key === sectionName);
    });

    document.querySelectorAll("#adminSidebarNav .admin-nav-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.section === sectionName);
    });
  }

  function getStatusChip(driver) {
    if (driver.blocked) {
      return { cls: "badge-blocked", label: t("admin.chipBlocked") };
    }
    if (driver.approvalStatus === "pending") {
      return { cls: "badge-pending", label: t("admin.chipPending") };
    }
    if (driver.approvalStatus === "rejected") {
      return { cls: "badge-blocked", label: t("admin.chipRejected") };
    }
    if (driver.availabilityStatus === "available") {
      return { cls: "badge-available", label: t("admin.chipAvailable") };
    }
    return { cls: "badge-offline", label: t("admin.chipOffline") };
  }

  function getApprovalChip(driver) {
    if (driver.approvalStatus === "approved") {
      return { cls: "badge-available", label: t("admin.chipApproved") };
    }
    if (driver.approvalStatus === "rejected") {
      return { cls: "badge-blocked", label: t("admin.chipRejected") };
    }
    return { cls: "badge-pending", label: t("admin.chipPendingApproval") };
  }

  function getPaymentChip(driver) {
    if (driver.paymentStatus === "overdue") {
      return { cls: "badge-overdue", label: t("admin.chipOverdue") };
    }
    if (driver.paymentStatus === "due") {
      return { cls: "badge-due", label: t("admin.chipPaymentDue") };
    }
    return { cls: "badge-available", label: t("admin.chipPaid") };
  }

  function updateSummaryCards() {
    const pendingList = driversCache.filter((d) => d.approvalStatus === "pending");
    const approvedList = driversCache.filter((d) => d.approvalStatus === "approved");
    const rejectedList = driversCache.filter((d) => d.approvalStatus === "rejected");
    const blockedList = driversCache.filter((d) => d.blocked);
    const availableList = driversCache.filter(
      (d) => d.approvalStatus === "approved" && !d.blocked && d.availabilityStatus === "available"
    );
    const offlineList = driversCache.filter(
      (d) => d.approvalStatus === "approved" && !d.blocked && d.availabilityStatus !== "available"
    );
    const paymentDueList = driversCache.filter(
      (d) => d.paymentStatus === "due" || d.paymentStatus === "overdue"
    );
    const attentionUniqueCount = driversCache.filter(
      (d) => d.blocked || d.paymentStatus === "due" || d.paymentStatus === "overdue"
    ).length;

    if (kpiPendingCount) kpiPendingCount.textContent = String(pendingList.length);
    if (kpiAvailableCount) kpiAvailableCount.textContent = String(availableList.length);
    if (kpiOfflineCount) kpiOfflineCount.textContent = String(offlineList.length);
    if (kpiPaymentDueCount) kpiPaymentDueCount.textContent = String(paymentDueList.length);
    if (kpiBlockedCount) kpiBlockedCount.textContent = String(blockedList.length);

    if (navPendingBadge) navPendingBadge.textContent = String(pendingList.length);
    if (navAttentionBadge) navAttentionBadge.textContent = String(attentionUniqueCount);

    if (appTabPendingCount) appTabPendingCount.textContent = String(pendingList.length);
    if (appTabApprovedCount) appTabApprovedCount.textContent = String(approvedList.length);
    if (appTabRejectedCount) appTabRejectedCount.textContent = String(rejectedList.length);

    if (attTabBlockedCount) attTabBlockedCount.textContent = String(blockedList.length);
    if (attTabPaymentCount) attTabPaymentCount.textContent = String(paymentDueList.length);
  }

  function matchesFilter(driver) {
    if (activeFilter === "all") return true;
    if (activeFilter === "available") {
      return driver.approvalStatus === "approved" && !driver.blocked && driver.availabilityStatus === "available";
    }
    if (activeFilter === "offline") {
      return driver.approvalStatus === "approved" && !driver.blocked && driver.availabilityStatus !== "available";
    }
    if (activeFilter === "pending") {
      return driver.approvalStatus === "pending";
    }
    if (activeFilter === "payment_due") {
      return driver.paymentStatus === "due" || driver.paymentStatus === "overdue";
    }
    if (activeFilter === "blocked") {
      return Boolean(driver.blocked);
    }
    return true;
  }

  function hasStructuredLocation(driver) {
    return Boolean(
      driver && driver.province && driver.district && driver.dsDivision && driver.town
    );
  }

  function formatStructuredLocation(driver) {
    if (!hasStructuredLocation(driver)) return t("admin.locationNotAssigned");
    return `${tProvince(driver.province)} → ${tDistrict(driver.district)} → ${tDsDivision(driver.dsDivision)} → ${tTown(driver.town)}`;
  }

  function fillSelectOptions(selectEl, items, placeholderText, labelFn, selectedVal, enabled) {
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
    if (!locApi || !mgmtFilterProvince) return;
    const provinces = locApi.getProvinces();
    if (!provinces.includes(locationFilters.province)) {
      locationFilters.province = "";
    }
    fillSelectOptions(
      mgmtFilterProvince,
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
    fillSelectOptions(
      mgmtFilterDistrict,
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
    fillSelectOptions(
      mgmtFilterDsDivision,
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
    fillSelectOptions(
      mgmtFilterTown,
      towns,
      t("admin.allTowns"),
      tTown,
      locationFilters.town,
      Boolean(locationFilters.dsDivision) && towns.length > 0
    );

    if (mgmtClearLocationFiltersBtn) {
      const hasAnyLocationFilter = Boolean(
        locationFilters.province ||
          locationFilters.district ||
          locationFilters.dsDivision ||
          locationFilters.town ||
          activeVehicleTypeFilter
      );
      mgmtClearLocationFiltersBtn.disabled = !hasAnyLocationFilter;
    }
  }

  function clearLocationFilters(shouldRender = true) {
    locationFilters = { province: "", district: "", dsDivision: "", town: "" };
    activeVehicleTypeFilter = "";
    if (mgmtFilterVehicleType) mgmtFilterVehicleType.value = "";
    syncLocationFilterDropdowns();
    if (shouldRender) {
      renderDriverList();
      renderDetailPanel();
    }
  }

  function matchesLocationFilters(driver) {
    if (locationFilters.province && driver.province !== locationFilters.province) return false;
    if (locationFilters.district && driver.district !== locationFilters.district) return false;
    if (locationFilters.dsDivision && driver.dsDivision !== locationFilters.dsDivision) return false;
    if (locationFilters.town && driver.town !== locationFilters.town) return false;
    if (activeVehicleTypeFilter && getVehicleCode(driver) !== activeVehicleTypeFilter) return false;
    return true;
  }

  function matchesSearch(driver) {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return [
      driver.id,
      driver.appId,
      driver.name,
      driver.phone,
      driver.regNo,
      driver.vehicleType,
      getVehicleLabel(driver),
      driver.area,
      driver.province,
      driver.district,
      driver.dsDivision,
      driver.town,
    ]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(q));
  }

  function setDriverFilter(filterValue) {
    activeFilter = filterValue || "all";
    mgmtFilterPills?.querySelectorAll(".mgmt-filter-pill").forEach((pill) => {
      pill.classList.toggle("is-active", pill.dataset.filter === activeFilter);
    });
  }

  function renderDriverList({ preserveEmptySelection = false } = {}) {
    if (!mgmtDriverList) return;
    const filtered = driversCache.filter(
      (d) => matchesFilter(d) && matchesSearch(d) && matchesLocationFilters(d)
    );

    if (mgmtListCount) {
      const unit = filtered.length === 1 ? t("admin.driverSingular") : t("admin.driverPlural");
      mgmtListCount.textContent = t("admin.driverCount", { count: filtered.length, unit });
    }

    if (!filtered.length) {
      selectedDriverId = "";
      mgmtDriverList.innerHTML = `<div class="admin-empty-box">${escapeHtml(t("admin.emptyDrivers"))}</div>`;
      return;
    }

    if (!preserveEmptySelection && (!selectedDriverId || !filtered.some((d) => d.id === selectedDriverId))) {
      selectedDriverId = filtered[0].id;
    }

    mgmtDriverList.innerHTML = filtered
      .map((driver) => {
        const availChip = getStatusChip(driver);
        const approvalChip = getApprovalChip(driver);
        const payChip = getPaymentChip(driver);
        const blockedLabel = driver.blocked ? t("admin.chipBlocked") : t("admin.unblocked");
        const isSelected = driver.id === selectedDriverId;

        return `
          <article class="mgmt-driver-card ${isSelected ? "is-selected" : ""}" data-driver-id="${escapeHtml(driver.id)}">
            <div class="mgmt-driver-head">
              <div>
                <strong>${escapeHtml(driver.name)}</strong>
                <div class="mgmt-driver-sub">${escapeHtml(t("admin.idPrefix"))} ${escapeHtml(driver.appId || driver.id)} • ${escapeHtml(formatVehicleDisplay(driver))} • ${escapeHtml(driver.regNo || "—")}</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" data-view-driver="${escapeHtml(driver.id)}">${escapeHtml(t("admin.viewBtn"))}</button>
            </div>

            <div class="mgmt-driver-meta-grid">
              <div><strong>${escapeHtml(t("admin.phone"))}</strong> ${escapeHtml(driver.phone || "—")}</div>
              <div><strong>${escapeHtml(t("admin.serviceAreaLabel"))}</strong> 📍 ${escapeHtml(driver.area ? tLocationText(driver.area) : "—")}</div>
              <div><strong>${escapeHtml(t("admin.availabilityLabel"))}</strong> ${escapeHtml(availChip.label)}</div>
              <div><strong>${escapeHtml(t("admin.accessLabel"))}</strong> ${escapeHtml(blockedLabel)}</div>
            </div>

            <div class="mgmt-driver-loc-note ${hasStructuredLocation(driver) ? "" : "is-unassigned"}">
              🗺️ ${escapeHtml(formatStructuredLocation(driver))}
            </div>

            <div class="mgmt-driver-badges">
              <span class="badge-chip ${approvalChip.cls}">${escapeHtml(approvalChip.label)}</span>
              <span class="badge-chip ${availChip.cls}">${escapeHtml(availChip.label)}</span>
              <span class="badge-chip ${payChip.cls}">${escapeHtml(payChip.label)}</span>
            </div>
          </article>
        `;
      })
      .join("");

    mgmtDriverList.querySelectorAll("[data-view-driver]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        selectedDriverId = btn.dataset.viewDriver;
        renderDriverList();
        renderDetailPanel();
        if (window.innerWidth <= 960) {
          mgmtDetailPanel?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });
  }

  async function updatePaymentStatus(driverId, statusValue) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver) return;
    await adminApi(`/api/admin/drivers/${encodeURIComponent(driverId)}/payment`, {
      method: "POST",
      body: JSON.stringify({
        paymentStatus: statusValue,
        dueDate: statusValue === "paid" ? "25 January 2027" : driver.dueDate,
      }),
    });
    await loadAllDriversFromApi();
  }

  async function approveDriverById(driverId, showSuccessPanel = false) {
    const res = await adminApi(`/api/admin/drivers/${encodeURIComponent(driverId)}/approve`, {
      method: "POST",
    });
    await loadAllDriversFromApi();
    if (showSuccessPanel && approvalSuccessState && reviewDetailsState) {
      const approvedTitle = document.getElementById("approvedTitle");
      if (approvedTitle && res.driver) {
        approvedTitle.textContent = t("admin.approvedNamedTitle", { name: res.driver.name });
      }
      if (reviewEmptyState) reviewEmptyState.hidden = true;
      reviewDetailsState.hidden = true;
      approvalSuccessState.hidden = false;
    }
  }

  async function rejectDriverById(driverId) {
    await adminApi(`/api/admin/drivers/${encodeURIComponent(driverId)}/reject`, {
      method: "POST",
    });
    await loadAllDriversFromApi();
  }

  function renderDetailPanel() {
    if (!mgmtDetailPanel) return;
    const driver = selectedDriverId ? driversCache.find((d) => d.id === selectedDriverId) : null;
    if (!driver) {
      mgmtDetailPanel.innerHTML = `<div class="admin-empty-box">${t("admin.selectDriverPrompt")}</div>`;
      return;
    }

    const availChip = getStatusChip(driver);
    const approvalChip = getApprovalChip(driver);
    const payChip = getPaymentChip(driver);
    const customerVisible = Boolean(driver.customerVisible);
    const gpsInfo = driver.latestLatitude && driver.latestLongitude
      ? `${Number(driver.latestLatitude).toFixed(4)}, ${Number(driver.latestLongitude).toFixed(4)} (${driver.gpsFresh ? t("admin.freshGps") : t("admin.staleGps")})`
      : t("admin.noRecentGps");

    mgmtDetailPanel.innerHTML = `
      <div class="review-profile-head">
        <img src="${escapeHtml(driver.photoUrl || "assets/driver-nimal.jpg")}" alt="${escapeHtml(driver.name)}" class="driver-avatar-photo" />
        <div>
          <h3>${escapeHtml(driver.name)}</h3>
          <div class="review-subline">
            <span class="badge-chip ${approvalChip.cls}">${escapeHtml(approvalChip.label)}</span>
            <span class="badge-chip ${availChip.cls}">${escapeHtml(availChip.label)}</span>
            <span class="badge-chip ${payChip.cls}">${escapeHtml(payChip.label)}</span>
          </div>
        </div>
      </div>

      ${
        driver.blocked
          ? `
        <div class="blocked-state-panel">
          <div class="blocked-state-title">${escapeHtml(t("admin.driverBlockedBanner"))}</div>
          <p><strong>${escapeHtml(t("admin.driverStatusLabel"))}</strong> ${escapeHtml(t("admin.blockedByAdmin"))}</p>
          <p><strong>${escapeHtml(t("admin.reasonLabel"))}</strong> ${escapeHtml(driver.blockReason || t("admin.blockReasonOverdue"))}</p>
          <p><strong>${escapeHtml(t("admin.blockedDateLabel"))}</strong> ${escapeHtml(driver.blockedDate || "18 December 2026")}</p>
          <p><strong>${escapeHtml(t("admin.customerVisLabel"))}</strong> ${escapeHtml(t("admin.hiddenLocked"))}</p>
        </div>
      `
          : ""
      }

      <div class="review-detail-grid" style="margin-top:14px;">
        <div class="detail-block">
          <h4>${escapeHtml(t("admin.profileRegHeading"))}</h4>
          <p><strong>${escapeHtml(t("admin.driverAppId"))}</strong> ${escapeHtml(driver.appId || driver.id)}</p>
          <p><strong>${escapeHtml(t("admin.phone"))}</strong> ${escapeHtml(driver.phone || "—")}</p>
          <p><strong>${escapeHtml(t("admin.whatsapp"))}</strong> ${escapeHtml(driver.whatsapp || driver.phone || "—")}</p>
          <p><strong>${escapeHtml(t("admin.nicAdminOnly"))}</strong> ${escapeHtml(driver.nic || t("admin.hiddenFromCust"))}</p>
          <p><strong>${escapeHtml(t("admin.loginPinStatus"))}</strong> ${escapeHtml(driver.hasPin ? t("admin.pinSetHidden") : t("admin.pinNotSet"))}</p>
        </div>
        <div class="detail-block">
          <h4>${escapeHtml(t("admin.vehicleGpsHeading"))}</h4>
          <p><strong>${escapeHtml(t("admin.vehicleLabel"))}</strong> ${escapeHtml(formatVehicleDisplay(driver))} • ${escapeHtml(driver.regNo || "—")}</p>
          <p><strong>${escapeHtml(t("admin.modelColour"))}</strong> ${escapeHtml(driver.model || "Bajaj RE")} (${escapeHtml(driver.colour || "Green & Black")})</p>
          <p><strong>${escapeHtml(t("admin.serviceAreaLabel"))}</strong> 📍 ${escapeHtml(driver.area ? tLocationText(driver.area) : "—")} • ⭐ ${escapeHtml(driver.rating || "4.8")}</p>
          <p><strong>${escapeHtml(t("admin.filterProvince"))}:</strong> ${escapeHtml(driver.province ? tProvince(driver.province) : t("admin.notAssigned"))}</p>
          <p><strong>${escapeHtml(t("admin.filterDistrict"))}:</strong> ${escapeHtml(driver.district ? tDistrict(driver.district) : t("admin.notAssigned"))}</p>
          <p><strong>${escapeHtml(t("admin.filterDsDivision"))}:</strong> ${escapeHtml(driver.dsDivision ? tDsDivision(driver.dsDivision) : t("admin.notAssigned"))}</p>
          <p><strong>${escapeHtml(t("admin.filterTown"))}:</strong> ${escapeHtml(driver.town ? tTown(driver.town) : t("admin.notAssigned"))}</p>
          <p><strong>${escapeHtml(t("admin.customerMapLabel"))}</strong> ${escapeHtml(customerVisible ? t("admin.visibleCustMap") : t("admin.hiddenCustMap"))}</p>
          <p><strong>${escapeHtml(t("admin.latestGpsLabel"))}</strong> ${escapeHtml(gpsInfo)}</p>
          <button type="button" class="btn btn-outline btn-sm" id="detailAssignLocationBtn" style="margin-top:8px;">
            ${escapeHtml(hasStructuredLocation(driver) ? t("admin.updateLocationBtn") : t("admin.assignLocationBtn"))}
          </button>
        </div>
      </div>

      <div class="detail-block" style="margin-top:12px;">
        <h4>${escapeHtml(t("admin.verifDocs"))}</h4>
        <div class="doc-chips-grid">
          <span class="doc-chip">${escapeHtml(t("admin.docLicence"))}</span>
          <span class="doc-chip">${escapeHtml(t("admin.docReg"))}</span>
          <span class="doc-chip">${escapeHtml(t("admin.docDriverPhoto"))}</span>
          <span class="doc-chip">${escapeHtml(t("admin.docVehiclePhoto"))}</span>
        </div>
      </div>

      ${
        driver.approvalStatus !== "approved"
          ? `
        <div class="detail-block" style="margin-top:12px;">
          <h4>${escapeHtml(t("admin.appDecisionHeading"))}</h4>
          <div class="admin-payment-controls-row">
            <button type="button" class="btn btn-primary btn-sm" id="detailApproveBtn">${escapeHtml(t("admin.approveBtn"))}</button>
            ${
              driver.approvalStatus === "pending"
                ? `<button type="button" class="btn btn-danger-outline btn-sm" id="detailRejectBtn">${escapeHtml(t("admin.rejectBtn"))}</button>`
                : ""
            }
          </div>
        </div>
      `
          : ""
      }

      <div class="payment-status-box">
        <div class="payment-box-head">
          <h4>${escapeHtml(t("admin.paymentStatusHeading"))}</h4>
          <span class="badge-chip ${payChip.cls}">${escapeHtml(payChip.label)}</span>
        </div>
        <p class="payment-meta">${escapeHtml(t("admin.dueDateLabel"))} <strong>${escapeHtml(driver.dueDate || "25 December 2026")}</strong></p>
        <div class="admin-payment-controls-row">
          ${
            driver.paymentStatus !== "paid"
              ? `<button type="button" class="btn btn-primary btn-sm" id="markPaidBtn">${escapeHtml(t("admin.markPaidBtn"))}</button>`
              : `<button type="button" class="btn btn-outline btn-sm" id="markDueBtn">${escapeHtml(t("admin.setDueBtn"))}</button>`
          }
          ${
            driver.paymentStatus !== "overdue"
              ? `<button type="button" class="btn btn-danger-outline btn-sm" id="markOverdueBtn">${escapeHtml(t("admin.setOverdueBtn"))}</button>`
              : ""
          }
        </div>
      </div>

      <div class="admin-action-stack" style="margin-top:14px;">
        ${
          driver.blocked
            ? `<button type="button" class="btn btn-primary btn-full btn-lg" id="detailUnblockBtn">${escapeHtml(t("admin.unblockDriverBtn"))}</button>`
            : `<button type="button" class="btn btn-danger-solid btn-full btn-lg" id="detailBlockBtn">${escapeHtml(t("admin.blockDriverBtn"))}</button>`
        }
        ${
          driver.approvalStatus === "approved"
            ? `<button type="button" class="btn btn-danger-outline btn-full" id="detailPermDeleteBtn">${escapeHtml(t("admin.deletePermBtn"))}</button>`
            : ""
        }
        <button type="button" class="btn btn-outline btn-full" id="detailResetPinBtn">${escapeHtml(t("admin.resetPinBtn"))}</button>
        <div class="admin-secondary-actions">
          <a href="find-tuk.html" class="btn btn-outline">${escapeHtml(t("admin.checkMapBtn"))}</a>
          <a href="driver-dashboard.html" class="btn btn-outline">${escapeHtml(t("admin.openDriverDashBtn"))}</a>
        </div>
      </div>
    `;

    document.getElementById("detailApproveBtn")?.addEventListener("click", () => {
      approveDriverById(driver.id, false);
    });

    document.getElementById("detailRejectBtn")?.addEventListener("click", () => {
      rejectDriverById(driver.id);
    });

    document.getElementById("markPaidBtn")?.addEventListener("click", () => {
      updatePaymentStatus(driver.id, "paid");
    });

    document.getElementById("markDueBtn")?.addEventListener("click", () => {
      updatePaymentStatus(driver.id, "due");
    });

    document.getElementById("markOverdueBtn")?.addEventListener("click", () => {
      updatePaymentStatus(driver.id, "overdue");
    });

    document.getElementById("detailBlockBtn")?.addEventListener("click", () => {
      openBlockModal(driver.id);
    });

    document.getElementById("detailUnblockBtn")?.addEventListener("click", () => {
      openUnblockModal(driver.id);
    });

    document.getElementById("detailResetPinBtn")?.addEventListener("click", () => {
      openResetPinModal(driver.id);
    });

    document.getElementById("detailAssignLocationBtn")?.addEventListener("click", () => {
      openAssignLocationModal(driver.id);
    });

    document.getElementById("detailPermDeleteBtn")?.addEventListener("click", () => {
      openApprovedPermDeleteModal(driver.id);
    });
  }

  function openAssignLocationModal(driverId) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver || !modal || !modalTitle || !modalBody || !modalActions || !locApi) return;
    activeModalKind = "action";

    modalTitle.textContent = t("admin.assignLocationTitle");
    modalBody.innerHTML = `
      <p><strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.appId || driver.id)})</p>
      <p style="font-size:0.875rem;color:#475569;">${escapeHtml(t("admin.assignLocationDesc", { name: driver.name }))}</p>
      <div class="form-field" style="margin-top:10px;">
        <label for="assignLocProvince">${escapeHtml(t("admin.filterProvince"))}</label>
        <select id="assignLocProvince" class="form-select"></select>
      </div>
      <div class="form-field" style="margin-top:10px;">
        <label for="assignLocDistrict">${escapeHtml(t("admin.filterDistrict"))}</label>
        <select id="assignLocDistrict" class="form-select" disabled></select>
      </div>
      <div class="form-field" style="margin-top:10px;">
        <label for="assignLocDsDivision">${escapeHtml(t("admin.filterDsDivision"))}</label>
        <select id="assignLocDsDivision" class="form-select" disabled></select>
      </div>
      <div class="form-field" style="margin-top:10px;">
        <label for="assignLocTown">${escapeHtml(t("admin.filterTown"))}</label>
        <select id="assignLocTown" class="form-select" disabled></select>
      </div>
      <p id="assignLocError" style="display:none;margin:10px 0 0;color:#b91c1c;font-weight:700;font-size:0.875rem;"></p>
    `;
    modalActions.innerHTML = `
      <button type="button" class="btn btn-outline" id="cancelModalBtn">${escapeHtml(t("nav.cancel"))}</button>
      <button type="button" class="btn btn-primary" id="saveAssignLocBtn">${escapeHtml(t("admin.saveLocationBtn"))}</button>
    `;
    modal.classList.add("is-open");

    const provEl = document.getElementById("assignLocProvince");
    const distEl = document.getElementById("assignLocDistrict");
    const dsEl = document.getElementById("assignLocDsDivision");
    const townEl = document.getElementById("assignLocTown");
    const errEl = document.getElementById("assignLocError");
    const saveBtn = document.getElementById("saveAssignLocBtn");

    function syncAssignDropdowns(seedFromDriver) {
      const provinces = locApi.getProvinces();
      const selProv = seedFromDriver && driver.province ? driver.province : provEl.value;
      fillSelectOptions(provEl, provinces, t("reg.selectProvince"), tProvince, selProv, true);

      const districts = provEl.value ? locApi.getDistricts(provEl.value) : [];
      const selDist = seedFromDriver && driver.district ? driver.district : distEl.value;
      fillSelectOptions(
        distEl,
        districts,
        t("reg.selectDistrict"),
        tDistrict,
        selDist,
        Boolean(provEl.value) && districts.length > 0
      );

      const dsList = provEl.value && distEl.value ? locApi.getDsDivisions(provEl.value, distEl.value) : [];
      const selDs = seedFromDriver && driver.dsDivision ? driver.dsDivision : dsEl.value;
      fillSelectOptions(
        dsEl,
        dsList,
        t("reg.selectDsDivision"),
        tDsDivision,
        selDs,
        Boolean(distEl.value) && dsList.length > 0
      );

      const towns =
        provEl.value && distEl.value && dsEl.value
          ? locApi.getTowns(provEl.value, distEl.value, dsEl.value)
          : [];
      const selTown = seedFromDriver && driver.town ? driver.town : townEl.value;
      fillSelectOptions(
        townEl,
        towns,
        t("reg.selectTown"),
        tTown,
        selTown,
        Boolean(dsEl.value) && towns.length > 0
      );
    }

    syncAssignDropdowns(true);

    provEl?.addEventListener("change", () => {
      distEl.value = "";
      dsEl.value = "";
      townEl.value = "";
      syncAssignDropdowns(false);
    });
    distEl?.addEventListener("change", () => {
      dsEl.value = "";
      townEl.value = "";
      syncAssignDropdowns(false);
    });
    dsEl?.addEventListener("change", () => {
      townEl.value = "";
      syncAssignDropdowns(false);
    });

    document.getElementById("cancelModalBtn")?.addEventListener("click", () => closeModal(true));
    saveBtn?.addEventListener("click", async () => {
      const province = provEl?.value || "";
      const district = distEl?.value || "";
      const dsDivision = dsEl?.value || "";
      const town = townEl?.value || "";

      if (!province || !district || !dsDivision || !town) {
        if (errEl) {
          errEl.textContent = t("admin.errAssignLocation");
          errEl.style.display = "block";
        }
        return;
      }

      if (errEl) errEl.style.display = "none";
      saveBtn.disabled = true;
      saveBtn.textContent = t("admin.savingLocationBtn");

      try {
        await adminApi(`/api/admin/drivers/${encodeURIComponent(driver.id)}/location`, {
          method: "POST",
          body: JSON.stringify({ province, district, dsDivision, town }),
        });
        closeModal(true);
        await loadAllDriversFromApi();
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.textContent = t("admin.saveLocationBtn");
        if (errEl) {
          errEl.textContent = err.message || t("admin.errAssignLocation");
          errEl.style.display = "block";
        }
      }
    });
  }

  function openApprovedPermDeleteModal(driverId) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver || !modal || !modalTitle || !modalBody || !modalActions) return;
    if (driver.approvalStatus !== "approved") {
      alert(t("admin.deleteOnlyApproved"));
      return;
    }

    activeModalKind = "action";
    modalTitle.textContent = t("admin.deleteApprovedModalTitle");
    modalBody.innerHTML = `
      <p><strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.appId || driver.id)})</p>
      <p><strong>${escapeHtml(t("admin.areYouSure"))}</strong> ${escapeHtml(t("admin.deleteApprovedQuestion"))}</p>
      <p class="modal-warning-text">${escapeHtml(t("admin.cannotUndo"))}</p>
      <p id="permDeleteApprovedModalError" style="display:none;margin:10px 0 0;color:#b91c1c;font-weight:700;font-size:0.875rem;"></p>
    `;
    modalActions.innerHTML = `
      <button type="button" class="btn btn-outline" id="cancelModalBtn">${escapeHtml(t("nav.cancel"))}</button>
      <button type="button" class="btn btn-danger-solid" id="confirmApprovedPermDeleteBtn">${escapeHtml(t("admin.deleteWord"))}</button>
    `;
    modal.classList.add("is-open");

    document.getElementById("cancelModalBtn")?.addEventListener("click", () => closeModal(true));
    document.getElementById("confirmApprovedPermDeleteBtn")?.addEventListener("click", async () => {
      const btn = document.getElementById("confirmApprovedPermDeleteBtn");
      const errEl = document.getElementById("permDeleteApprovedModalError");
      if (btn) btn.disabled = true;
      if (errEl) errEl.style.display = "none";

      try {
        await adminApi(`/api/admin/drivers/${encodeURIComponent(driver.id)}/permanent-approved`, {
          method: "DELETE",
        });
        driversCache = driversCache.filter((d) => d.id !== driver.id);
        selectedDriverId = "";
        if (selectedApplicantId === driver.id) selectedApplicantId = "";
        closeModal(true);
        updateSummaryCards();
        renderDriverList({ preserveEmptySelection: true });
        renderDetailPanel();
        renderApplicationsSection();
        renderAttentionSection();
      } catch (err) {
        if (btn) btn.disabled = false;
        const msg = err.message || t("admin.deleteApprovedFailed");
        if (errEl) {
          errEl.textContent = msg;
          errEl.style.display = "block";
        }
      }
    });
  }

  function renderAppDeleteBanner() {
    if (!appDeleteBanner) return;
    if (!appDeleteNotice.type) {
      appDeleteBanner.hidden = true;
      appDeleteBanner.textContent = "";
      return;
    }
    appDeleteBanner.hidden = false;
    if (appDeleteNotice.type === "success") {
      appDeleteBanner.textContent = t("admin.deletePermSuccess");
      appDeleteBanner.style.background = "#F0FDF4";
      appDeleteBanner.style.border = "1px solid #86EFAC";
      appDeleteBanner.style.color = "#166534";
    } else {
      appDeleteBanner.textContent = appDeleteNotice.text || t("admin.deletePermFailed");
      appDeleteBanner.style.background = "#FEF2F2";
      appDeleteBanner.style.border = "1px solid #FCA5A5";
      appDeleteBanner.style.color = "#991B1B";
    }
  }

  function openPermDeleteModal(driverId) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver || !modal || !modalTitle || !modalBody || !modalActions) return;
    if (driver.approvalStatus !== "rejected" || driver.blocked) {
      appDeleteNotice = { type: "error", text: t("admin.deleteOnlyRejected") };
      renderAppDeleteBanner();
      return;
    }

    activeModalKind = "action";
    modalTitle.textContent = t("admin.deletePermModalTitle");
    modalBody.innerHTML = `
      <p><strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.appId || driver.id)})</p>
      <p><strong>${escapeHtml(t("admin.areYouSure"))}</strong> ${escapeHtml(t("admin.deletePermQuestion"))}</p>
      <p class="modal-warning-text">${escapeHtml(t("admin.cannotUndo"))}</p>
      <p id="permDeleteModalError" style="display:none;margin:10px 0 0;color:#b91c1c;font-weight:700;font-size:0.875rem;"></p>
    `;
    modalActions.innerHTML = `
      <button type="button" class="btn btn-outline" id="cancelModalBtn">${escapeHtml(t("nav.cancel"))}</button>
      <button type="button" class="btn btn-danger-solid" id="confirmPermDeleteBtn">${escapeHtml(t("admin.deleteWord"))}</button>
    `;
    modal.classList.add("is-open");

    document.getElementById("cancelModalBtn")?.addEventListener("click", () => closeModal(true));
    document.getElementById("confirmPermDeleteBtn")?.addEventListener("click", async () => {
      const btn = document.getElementById("confirmPermDeleteBtn");
      const errEl = document.getElementById("permDeleteModalError");
      if (btn) btn.disabled = true;
      if (errEl) errEl.style.display = "none";

      try {
        await adminApi(`/api/admin/drivers/${encodeURIComponent(driver.id)}/permanent`, {
          method: "DELETE",
        });
        if (selectedApplicantId === driver.id) selectedApplicantId = "";
        if (selectedDriverId === driver.id) selectedDriverId = "";
        closeModal(true);
        appDeleteNotice = { type: "success", text: "" };
        renderAppDeleteBanner();
        await loadAllDriversFromApi();
      } catch (err) {
        if (btn) btn.disabled = false;
        const msg = err.message || t("admin.deletePermFailed");
        if (errEl) {
          errEl.textContent = msg;
          errEl.style.display = "block";
        }
        appDeleteNotice = { type: "error", text: msg };
        renderAppDeleteBanner();
      }
    });
  }

  function openResetPinModal(driverId) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver || !modal || !modalTitle || !modalBody || !modalActions) return;
    activeModalKind = "action";

    modalTitle.textContent = t("admin.resetPinModalTitle");
    modalBody.innerHTML = `
      <p><strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.appId || driver.id)})</p>
      <p>${escapeHtml(t("admin.resetPinModalDesc"))}</p>
    `;
    modalActions.innerHTML = `
      <button type="button" class="btn btn-outline" id="cancelModalBtn">${escapeHtml(t("nav.cancel"))}</button>
      <button type="button" class="btn btn-primary" id="confirmResetPinBtn">${escapeHtml(t("admin.confirmResetPinBtn"))}</button>
    `;
    modal.classList.add("is-open");

    document.getElementById("cancelModalBtn")?.addEventListener("click", () => closeModal(true));
    document.getElementById("confirmResetPinBtn")?.addEventListener("click", async () => {
      const btn = document.getElementById("confirmResetPinBtn");
      if (btn) btn.disabled = true;
      try {
        const res = await adminApi(`/api/admin/drivers/${encodeURIComponent(driver.id)}/reset-pin`, {
          method: "POST",
        });
        await loadAllDriversFromApi();
        if (res.resetChallenge && res.resetChallenge.verificationCode) {
          modalTitle.textContent = t("admin.pinInvalidatedTitle");
          modalBody.innerHTML = `
            <p>${t("admin.pinClearedDesc", { name: escapeHtml(driver.name) })}</p>
            <p>${escapeHtml(t("admin.shareCodeDesc", { phone: res.resetChallenge.maskedPhone }))}</p>
            <div style="margin:12px 0;padding:14px;border-radius:12px;background:#F0FDF4;border:1.5px solid #86EFAC;text-align:center;">
              <div style="font-size:0.8rem;font-weight:700;color:#166534;">${escapeHtml(t("admin.singleUseCodeBadge"))}</div>
              <div style="font-size:1.75rem;font-weight:800;letter-spacing:0.18em;color:#0F172A;margin-top:4px;">${escapeHtml(res.resetChallenge.verificationCode)}</div>
            </div>
            <p style="font-size:0.85rem;color:#475569;">${escapeHtml(t("admin.codeExpiresDesc", { mins: Math.round((res.resetChallenge.expiresInSeconds || 900) / 60) }))}</p>
          `;
          modalActions.innerHTML = `<button type="button" class="btn btn-primary" id="doneResetPinBtn">${escapeHtml(t("nav.done"))}</button>`;
          document.getElementById("doneResetPinBtn")?.addEventListener("click", () => closeModal(true));
        } else {
          closeModal(true);
        }
      } catch (err) {
        alert(err.message || t("admin.errResetPin"));
      }
    });
  }

  function openBlockModal(driverId) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver || !modal || !modalTitle || !modalBody || !modalActions) return;
    activeModalKind = "action";

    const reasonText =
      driver.paymentStatus === "overdue"
        ? t("admin.blockReasonOverdue")
        : driver.paymentStatus === "due"
          ? t("admin.blockReasonDue")
          : t("admin.blockReasonAdmin");

    modalTitle.textContent = t("admin.blockModalTitle");
    modalBody.innerHTML = `
      <p><strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.regNo || "Tuk")})</p>
      <p><strong>${escapeHtml(t("admin.reasonLabel"))}</strong> ${escapeHtml(reasonText)}</p>
      <p class="modal-warning-text">${escapeHtml(t("admin.blockModalWarn"))}</p>
    `;
    modalActions.innerHTML = `
      <button type="button" class="btn btn-outline" id="cancelModalBtn">${escapeHtml(t("nav.cancel"))}</button>
      <button type="button" class="btn btn-danger-solid" id="confirmBlockBtn">${escapeHtml(t("admin.confirmBlockBtn"))}</button>
    `;
    modal.classList.add("is-open");

    document.getElementById("cancelModalBtn")?.addEventListener("click", () => closeModal(true));
    document.getElementById("confirmBlockBtn")?.addEventListener("click", async () => {
      const btn = document.getElementById("confirmBlockBtn");
      if (btn) btn.disabled = true;
      try {
        await adminApi(`/api/admin/drivers/${encodeURIComponent(driver.id)}/block`, {
          method: "POST",
          body: JSON.stringify({
            reason:
              driver.paymentStatus === "overdue"
                ? "Payment overdue — not received by the required date."
                : reasonText,
            blockedDate: "18 December 2026",
          }),
        });
        closeModal(true);
        await loadAllDriversFromApi();
      } catch (err) {
        alert(err.message || t("admin.errBlock"));
      }
    });
  }

  function openUnblockModal(driverId) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver || !modal || !modalTitle || !modalBody || !modalActions) return;
    activeModalKind = "action";

    modalTitle.textContent = t("admin.unblockModalTitle");
    modalBody.innerHTML = `
      <p><strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.regNo || "Tuk")})</p>
      <p>${t("admin.unblockModalDesc")}</p>
    `;
    modalActions.innerHTML = `
      <button type="button" class="btn btn-outline" id="cancelModalBtn">${escapeHtml(t("nav.cancel"))}</button>
      <button type="button" class="btn btn-primary" id="confirmUnblockBtn">${escapeHtml(t("admin.confirmUnblockBtn"))}</button>
    `;
    modal.classList.add("is-open");

    document.getElementById("cancelModalBtn")?.addEventListener("click", () => closeModal(true));
    document.getElementById("confirmUnblockBtn")?.addEventListener("click", async () => {
      const btn = document.getElementById("confirmUnblockBtn");
      if (btn) btn.disabled = true;
      try {
        await adminApi(`/api/admin/drivers/${encodeURIComponent(driver.id)}/unblock`, {
          method: "POST",
        });
        closeModal(true);
        await loadAllDriversFromApi();
      } catch (err) {
        alert(err.message || t("admin.errUnblock"));
      }
    });
  }

  function renderApplicationsSection() {
    if (!applicationsList) return;
    const filtered = driversCache.filter((d) => d.approvalStatus === activeAppTab);

    const headingMap = {
      pending: t("admin.appsPendingHeading"),
      approved: t("admin.appsApprovedHeading"),
      rejected: t("admin.appsRejectedHeading"),
    };
    const statusLabelMap = {
      pending: t("admin.filterPending"),
      approved: t("admin.tabApproved").replace(/^✅\s*/, ""),
      rejected: t("admin.tabRejected").replace(/^❌\s*/, ""),
    };

    if (applicationsListHeading) {
      applicationsListHeading.textContent = headingMap[activeAppTab] || t("admin.appsDefaultHeading");
    }
    if (applicationsListCount) {
      const unit = filtered.length === 1 ? t("admin.appSingular") : t("admin.appPlural");
      applicationsListCount.textContent = t("admin.appCount", { count: filtered.length, unit });
    }

    if (!filtered.length) {
      applicationsList.innerHTML = `<div class="admin-empty-box">${escapeHtml(t("admin.emptyApps", { status: statusLabelMap[activeAppTab] || activeAppTab }))}</div>`;
    } else {
      if (!selectedApplicantId || !filtered.some((d) => d.id === selectedApplicantId)) {
        selectedApplicantId = filtered[0].id;
      }

      applicationsList.innerHTML = filtered
        .map((driver) => {
          const chip = getApprovalChip(driver);
          const isSelected = driver.id === selectedApplicantId;
          return `
            <article class="application-card ${isSelected ? "is-selected" : ""}" data-applicant-id="${escapeHtml(driver.id)}">
              <div class="application-card-main">
                <h4>${escapeHtml(driver.name)}</h4>
                <p>${escapeHtml(formatVehicleDisplay(driver))} • ${escapeHtml(driver.regNo || "—")} • ${escapeHtml(driver.area ? tLocationText(driver.area) : "—")}</p>
                <p>📞 ${escapeHtml(driver.phone || "—")} • ${escapeHtml(t("admin.idPrefix"))} ${escapeHtml(driver.appId || driver.id)}</p>
              </div>
              <div class="application-card-side" style="display:flex; flex-direction:column; gap:6px; align-items:flex-end;">
                <span class="badge-chip ${chip.cls}">${escapeHtml(chip.label)}</span>
                <div style="display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end;">
                  <button type="button" class="btn btn-outline btn-sm" data-review-app="${escapeHtml(driver.id)}">${escapeHtml(t("admin.viewAppBtn"))}</button>
                  ${
                    driver.approvalStatus !== "approved"
                      ? `<button type="button" class="btn btn-primary btn-sm" data-quick-approve="${escapeHtml(driver.id)}">${escapeHtml(t("admin.quickApproveBtn"))}</button>`
                      : ""
                  }
                  ${
                    driver.approvalStatus === "pending"
                      ? `<button type="button" class="btn btn-danger-outline btn-sm" data-quick-reject="${escapeHtml(driver.id)}">${escapeHtml(t("admin.quickRejectBtn"))}</button>`
                      : ""
                  }
                  ${
                    driver.approvalStatus === "rejected" && !driver.blocked
                      ? `<button type="button" class="btn btn-danger-outline btn-sm" data-perm-delete="${escapeHtml(driver.id)}">${escapeHtml(t("admin.deletePermBtn"))}</button>`
                      : ""
                  }
                </div>
              </div>
            </article>
          `;
        })
        .join("");

      applicationsList.querySelectorAll("[data-review-app]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedApplicantId = btn.dataset.reviewApp;
          renderApplicationsSection();
          syncApplicantReviewPanel();
          if (window.innerWidth <= 960) {
            document.getElementById("adminReviewPanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        });
      });

      applicationsList.querySelectorAll("[data-quick-approve]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedApplicantId = btn.dataset.quickApprove;
          approveDriverById(btn.dataset.quickApprove, true);
        });
      });

      applicationsList.querySelectorAll("[data-quick-reject]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedApplicantId = btn.dataset.quickReject;
          rejectDriverById(btn.dataset.quickReject);
        });
      });

      applicationsList.querySelectorAll("[data-perm-delete]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedApplicantId = btn.dataset.permDelete;
          openPermDeleteModal(btn.dataset.permDelete);
        });
      });
    }

    syncApplicantReviewPanel();
  }

  function syncApplicantReviewPanel() {
    const filteredInTab = driversCache.filter((d) => d.approvalStatus === activeAppTab);
    const driver =
      filteredInTab.find((d) => d.id === selectedApplicantId) ||
      filteredInTab[0] ||
      null;

    const revPhoto = document.getElementById("revPhoto");
    const revName = document.getElementById("revName");
    const revAppId = document.getElementById("revAppId");
    const revFullName = document.getElementById("revFullName");
    const revPhone = document.getElementById("revPhone");
    const revWhatsapp = document.getElementById("revWhatsapp");
    const revNic = document.getElementById("revNic");
    const revVehicle = document.getElementById("revVehicle");
    const revReg = document.getElementById("revReg");
    const revModel = document.getElementById("revModel");
    const revArea = document.getElementById("revArea");
    const revStatusBadge = document.getElementById("revStatusBadge");

    const showingSuccess = Boolean(approvalSuccessState && !approvalSuccessState.hidden);

    if (!driver) {
      if (!showingSuccess) {
        if (reviewDetailsState) reviewDetailsState.hidden = true;
        if (reviewEmptyState) reviewEmptyState.hidden = false;
      }
      if (revPhoto) revPhoto.src = "assets/driver-nimal.jpg";
      if (revName) revName.textContent = t("admin.selectApplicant");
      if (revAppId) revAppId.textContent = `${t("admin.idPrefix")} —`;
      if (revFullName) revFullName.textContent = "—";
      if (revPhone) revPhone.textContent = "—";
      if (revWhatsapp) revWhatsapp.textContent = "—";
      if (revNic) revNic.textContent = "—";
      if (revVehicle) revVehicle.textContent = "—";
      if (revReg) revReg.textContent = "—";
      if (revModel) revModel.textContent = "—";
      if (revArea) revArea.textContent = "—";
      if (revStatusBadge) {
        revStatusBadge.className = "status-pill status-pill-pending";
        revStatusBadge.textContent = t("admin.revPendingBadge");
      }
      if (approveDriverBtn) approveDriverBtn.disabled = true;
      if (rejectDriverBtn) rejectDriverBtn.disabled = true;
      if (reviewPermDeleteBtn) {
        reviewPermDeleteBtn.hidden = true;
        reviewPermDeleteBtn.style.display = "none";
      }
      if (secondaryActionFeedback) secondaryActionFeedback.hidden = true;
      return;
    }

    if (!showingSuccess) {
      if (reviewEmptyState) reviewEmptyState.hidden = true;
      if (reviewDetailsState) reviewDetailsState.hidden = false;
    }

    if (revPhoto) revPhoto.src = driver.photoUrl || "assets/driver-nimal.jpg";
    if (revName) revName.textContent = driver.name;
    if (revAppId) revAppId.textContent = `${t("admin.idPrefix")} ${driver.appId || driver.id}`;
    if (revFullName) revFullName.textContent = driver.name;
    if (revPhone) revPhone.textContent = driver.phone || "—";
    if (revWhatsapp) revWhatsapp.textContent = driver.whatsapp || driver.phone || "—";
    if (revNic) revNic.textContent = driver.nic || "—";
    if (revVehicle) revVehicle.textContent = formatVehicleDisplay(driver);
    if (revReg) revReg.textContent = driver.regNo || "—";
    if (revModel) revModel.textContent = `${driver.model || "Bajaj RE"} (${driver.colour || "Green & Black"})`;
    if (revArea) {
      revArea.textContent = hasStructuredLocation(driver)
        ? formatStructuredLocation(driver)
        : driver.area
          ? tLocationText(driver.area)
          : t("admin.locationNotAssigned");
    }

    if (revStatusBadge) {
      revStatusBadge.className = "status-pill";
      if (driver.approvalStatus === "approved") {
        revStatusBadge.classList.add("status-pill-approved");
        revStatusBadge.textContent = t("admin.chipApproved");
      } else if (driver.approvalStatus === "rejected") {
        revStatusBadge.classList.add("status-pill-rejected");
        revStatusBadge.textContent = t("admin.chipRejected");
      } else {
        revStatusBadge.classList.add("status-pill-pending");
        revStatusBadge.textContent = t("admin.revPendingBadge");
      }
    }

    if (approveDriverBtn) {
      approveDriverBtn.disabled = driver.approvalStatus === "approved";
    }
    if (rejectDriverBtn) {
      rejectDriverBtn.disabled = driver.approvalStatus === "rejected";
    }
    if (reviewPermDeleteBtn) {
      const showPermDelete = driver.approvalStatus === "rejected" && !driver.blocked;
      reviewPermDeleteBtn.hidden = !showPermDelete;
      reviewPermDeleteBtn.style.display = showPermDelete ? "" : "none";
    }
    if (secondaryActionFeedback) {
      secondaryActionFeedback.hidden = true;
    }
  }

  function renderAttentionSection() {
    if (!attentionList) return;

    const list =
      activeAttentionTab === "blocked"
        ? driversCache.filter((d) => d.blocked)
        : driversCache.filter((d) => d.paymentStatus === "due" || d.paymentStatus === "overdue");

    if (!list.length) {
      attentionList.innerHTML =
        activeAttentionTab === "blocked"
          ? `<div class="admin-empty-box">${escapeHtml(t("admin.emptyBlocked"))}</div>`
          : `<div class="admin-empty-box">${escapeHtml(t("admin.emptyPayment"))}</div>`;
      return;
    }

    attentionList.innerHTML = list
      .map((driver) => {
        const payChip = getPaymentChip(driver);
        const availChip = getStatusChip(driver);

        if (activeAttentionTab === "blocked") {
          return `
            <article class="mgmt-driver-card">
              <div class="mgmt-driver-head">
                <div>
                  <strong>${escapeHtml(driver.name)}</strong>
                  <div class="mgmt-driver-sub">${escapeHtml(t("admin.idPrefix"))} ${escapeHtml(driver.appId || driver.id)} • ${escapeHtml(formatVehicleDisplay(driver))} • ${escapeHtml(driver.regNo || "—")} • 📍 ${escapeHtml(driver.area ? tLocationText(driver.area) : "—")}</div>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:6px;">
                  <button type="button" class="btn btn-primary btn-sm" data-att-unblock="${escapeHtml(driver.id)}">${escapeHtml(t("admin.unblockBtn"))}</button>
                  <button type="button" class="btn btn-outline btn-sm" data-att-view="${escapeHtml(driver.id)}">${escapeHtml(t("admin.viewBtn"))}</button>
                </div>
              </div>
              <div class="mgmt-driver-meta-grid">
                <div><strong>${escapeHtml(t("admin.statusLabel"))}</strong> ${escapeHtml(t("admin.blockedByAdmin"))}</div>
                <div><strong>${escapeHtml(t("admin.blockedDateLabel"))}</strong> ${escapeHtml(driver.blockedDate || "—")}</div>
                <div><strong>${escapeHtml(t("admin.reasonLabel"))}</strong> ${escapeHtml(driver.blockReason || t("admin.blockReasonOverdue"))}</div>
                <div><strong>${escapeHtml(t("admin.paymentLabel"))}</strong> ${escapeHtml(payChip.label)}</div>
              </div>
            </article>
          `;
        }

        return `
          <article class="mgmt-driver-card">
            <div class="mgmt-driver-head">
              <div>
                <strong>${escapeHtml(driver.name)}</strong>
                <div class="mgmt-driver-sub">ID: ${escapeHtml(driver.appId || driver.id)} • 🛺 ${escapeHtml(driver.regNo || "Tuk")} • 📍 ${escapeHtml(driver.area || "—")}</div>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:6px;">
                <button type="button" class="btn btn-primary btn-sm" data-att-paid="${escapeHtml(driver.id)}">${escapeHtml(t("admin.markPaidBtn"))}</button>
                ${
                  driver.blocked
                    ? `<button type="button" class="btn btn-outline btn-sm" data-att-unblock="${escapeHtml(driver.id)}">${escapeHtml(t("admin.unblockBtn"))}</button>`
                    : `<button type="button" class="btn btn-danger-outline btn-sm" data-att-block="${escapeHtml(driver.id)}">${escapeHtml(t("admin.blockBtn"))}</button>`
                }
                <button type="button" class="btn btn-outline btn-sm" data-att-view="${escapeHtml(driver.id)}">${escapeHtml(t("admin.viewBtn"))}</button>
              </div>
            </div>
            <div class="mgmt-driver-meta-grid">
              <div><strong>${escapeHtml(t("admin.payStatusLabel"))}</strong> ${escapeHtml(payChip.label)}</div>
              <div><strong>${escapeHtml(t("admin.dueDateLabel"))}</strong> ${escapeHtml(driver.dueDate || "—")}</div>
              <div><strong>${escapeHtml(t("admin.driverStatusLabel"))}</strong> ${escapeHtml(availChip.label)}</div>
              <div><strong>${escapeHtml(t("admin.phone"))}</strong> ${escapeHtml(driver.phone || "—")}</div>
            </div>
          </article>
        `;
      })
      .join("");

    attentionList.querySelectorAll("[data-att-unblock]").forEach((btn) => {
      btn.addEventListener("click", () => openUnblockModal(btn.dataset.attUnblock));
    });
    attentionList.querySelectorAll("[data-att-block]").forEach((btn) => {
      btn.addEventListener("click", () => openBlockModal(btn.dataset.attBlock));
    });
    attentionList.querySelectorAll("[data-att-paid]").forEach((btn) => {
      btn.addEventListener("click", () => updatePaymentStatus(btn.dataset.attPaid, "paid"));
    });
    attentionList.querySelectorAll("[data-att-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedDriverId = btn.dataset.attView;
        setDriverFilter("all");
        clearLocationFilters(false);
        switchAdminSection("drivers");
        renderDriverList();
        renderDetailPanel();
      });
    });
  }

  function renderAllViews() {
    updateSummaryCards();
    renderDriverList();
    renderDetailPanel();
    renderApplicationsSection();
    renderAttentionSection();
  }

  async function loadAllDriversFromApi() {
    const data = await adminApi("/api/admin/drivers");
    driversCache = Array.isArray(data.drivers) ? data.drivers : [];
    renderAllViews();
  }

  // Sidebar navigation
  document.querySelectorAll("#adminSidebarNav .admin-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetSection = btn.dataset.section || "dashboard";
      switchAdminSection(targetSection);
    });
  });

  // Dashboard clickable summary cards
  document.querySelectorAll("[data-dash-target]").forEach((card) => {
    card.addEventListener("click", () => {
      const target = card.dataset.dashTarget || "drivers";
      const filter = card.dataset.dashFilter || "all";

      if (target === "applications") {
        activeAppTab = filter || "pending";
        appStatusTabs?.querySelectorAll(".admin-subtab-btn").forEach((tab) => {
          tab.classList.toggle("is-active", tab.dataset.appTab === activeAppTab);
        });
        switchAdminSection("applications");
        renderApplicationsSection();
        return;
      }

      setDriverFilter(filter);
      clearLocationFilters(false);
      switchAdminSection("drivers");
      renderDriverList();
      renderDetailPanel();
    });
  });

  // Drivers section location cascading filters
  syncLocationFilterDropdowns();

  mgmtFilterProvince?.addEventListener("change", () => {
    locationFilters.province = mgmtFilterProvince.value;
    locationFilters.district = "";
    locationFilters.dsDivision = "";
    locationFilters.town = "";
    syncLocationFilterDropdowns();
    renderDriverList();
    renderDetailPanel();
  });

  mgmtFilterDistrict?.addEventListener("change", () => {
    locationFilters.district = mgmtFilterDistrict.value;
    locationFilters.dsDivision = "";
    locationFilters.town = "";
    syncLocationFilterDropdowns();
    renderDriverList();
    renderDetailPanel();
  });

  mgmtFilterDsDivision?.addEventListener("change", () => {
    locationFilters.dsDivision = mgmtFilterDsDivision.value;
    locationFilters.town = "";
    syncLocationFilterDropdowns();
    renderDriverList();
    renderDetailPanel();
  });

  mgmtFilterTown?.addEventListener("change", () => {
    locationFilters.town = mgmtFilterTown.value;
    syncLocationFilterDropdowns();
    renderDriverList();
    renderDetailPanel();
  });

  mgmtClearLocationFiltersBtn?.addEventListener("click", () => {
    clearLocationFilters(true);
  });

  mgmtFilterVehicleType?.addEventListener("change", () => {
    activeVehicleTypeFilter = mgmtFilterVehicleType.value || "";
    syncLocationFilterDropdowns();
    renderDriverList();
    renderDetailPanel();
  });

  // Drivers section filter & search
  mgmtFilterPills?.querySelectorAll(".mgmt-filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      setDriverFilter(pill.dataset.filter || "all");
      renderDriverList();
      renderDetailPanel();
    });
  });

  mgmtSearchInput?.addEventListener("input", () => {
    searchQuery = mgmtSearchInput.value.trim();
    renderDriverList();
    renderDetailPanel();
  });

  // Applications sub-tabs
  appStatusTabs?.querySelectorAll(".admin-subtab-btn").forEach((tab) => {
    tab.addEventListener("click", () => {
      activeAppTab = tab.dataset.appTab || "pending";
      appDeleteNotice = { type: "", text: "" };
      renderAppDeleteBanner();
      appStatusTabs.querySelectorAll(".admin-subtab-btn").forEach((t) => {
        t.classList.toggle("is-active", t === tab);
      });
      if (reviewDetailsState && approvalSuccessState) {
        reviewDetailsState.hidden = false;
        approvalSuccessState.hidden = true;
      }
      renderApplicationsSection();
    });
  });

  // Applications review panel buttons
  approveDriverBtn?.addEventListener("click", async () => {
    const targetId = selectedApplicantId;
    if (!targetId) return;
    try {
      await approveDriverById(targetId, true);
    } catch (err) {
      if (secondaryActionFeedback) {
        secondaryActionFeedback.textContent = err.message || t("admin.errApprove");
        secondaryActionFeedback.className = "admin-feedback-msg feedback-danger";
        secondaryActionFeedback.hidden = false;
      }
    }
  });

  rejectDriverBtn?.addEventListener("click", async () => {
    const targetId = selectedApplicantId;
    if (!targetId) return;
    try {
      await rejectDriverById(targetId);
      if (secondaryActionFeedback) {
        secondaryActionFeedback.textContent = t("admin.msgRejected");
        secondaryActionFeedback.className = "admin-feedback-msg feedback-danger";
        secondaryActionFeedback.hidden = false;
      }
    } catch (err) {
      if (secondaryActionFeedback) {
        secondaryActionFeedback.textContent = err.message || t("admin.errReject");
        secondaryActionFeedback.className = "admin-feedback-msg feedback-danger";
        secondaryActionFeedback.hidden = false;
      }
    }
  });

  reviewPermDeleteBtn?.addEventListener("click", () => {
    if (!selectedApplicantId) return;
    openPermDeleteModal(selectedApplicantId);
  });

  requestInfoBtn?.addEventListener("click", () => {
    if (!secondaryActionFeedback) return;
    const driver = driversCache.find((d) => d.id === selectedApplicantId);
    secondaryActionFeedback.textContent = t("admin.msgReqInfo", {
      name: driver ? driver.name : t("admin.thisApplicant"),
    });
    secondaryActionFeedback.className = "admin-feedback-msg feedback-warn";
    secondaryActionFeedback.hidden = false;
  });

  backToApplicationsBtn?.addEventListener("click", () => {
    if (reviewDetailsState && approvalSuccessState) {
      reviewDetailsState.hidden = false;
      approvalSuccessState.hidden = true;
    }
    renderApplicationsSection();
  });

  // Blocked / Payment tabs
  attentionTabs?.querySelectorAll(".admin-subtab-btn").forEach((tab) => {
    tab.addEventListener("click", () => {
      activeAttentionTab = tab.dataset.attentionTab || "blocked";
      attentionTabs.querySelectorAll(".admin-subtab-btn").forEach((tEl) => {
        tEl.classList.toggle("is-active", tEl === tab);
      });
      renderAttentionSection();
    });
  });

  // Utility actions
  refreshBtn?.addEventListener("click", () => {
    loadAllDriversFromApi().catch(() => {});
  });

  signOutBtn?.addEventListener("click", () => {
    setAdminToken("");
    setAdminWorkspaceLocked(true);
    showAdminLoginGate(t("admin.signOutMsg"));
  });

  if (window.AtoZI18n) {
    window.AtoZI18n.onChange(() => {
      if (activeModalKind === "login" && modal?.classList.contains("is-open")) {
        if (modalTitle) modalTitle.textContent = t("admin.signInTitle");
        const desc = document.getElementById("adminLoginDesc");
        const emailLbl = document.getElementById("adminLoginEmailLabel");
        const emailInp = document.getElementById("adminLoginEmail");
        const pwLbl = document.getElementById("adminLoginPasswordLabel");
        const pwInp = document.getElementById("adminLoginPassword");
        const btn = document.getElementById("adminLoginSubmitBtn");
        if (desc) desc.textContent = t("admin.signInDesc");
        if (emailLbl) emailLbl.textContent = t("admin.emailLabel");
        if (emailInp) emailInp.placeholder = t("admin.emailPh");
        if (pwLbl) pwLbl.textContent = t("admin.passwordLabel");
        if (pwInp) pwInp.placeholder = t("admin.passwordPh");
        if (btn) btn.textContent = t("admin.signInBtn");
      }
      syncLocationFilterDropdowns();
      renderAppDeleteBanner();
      renderAllViews();
    });
  }

  // Initial load with Admin Auth Gate
  setAdminWorkspaceLocked(true);
  if (!getAdminToken()) {
    showAdminLoginGate();
  } else {
    setAdminWorkspaceLocked(false);
    loadAllDriversFromApi().catch(() => {});
  }
})();
