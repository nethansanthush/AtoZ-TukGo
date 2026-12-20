(() => {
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
      showAdminLoginGate(data.error || "Please sign in as AtoZ TukGo Admin.");
      throw new Error(data.error || "Unauthorized");
    }
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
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

  const reviewDetailsState = document.getElementById("reviewDetailsState");
  const approvalSuccessState = document.getElementById("approvalSuccessState");
  const approveDriverBtn = document.getElementById("approveDriverBtn");
  const rejectDriverBtn = document.getElementById("rejectDriverBtn");
  const requestInfoBtn = document.getElementById("requestInfoBtn");
  const backToApplicationsBtn = document.getElementById("backToApplicationsBtn");
  const secondaryActionFeedback = document.getElementById("secondaryActionFeedback");

  const attentionTabs = document.getElementById("attentionTabs");
  const attentionList = document.getElementById("attentionList");
  const attTabBlockedCount = document.getElementById("attTabBlockedCount");
  const attTabPaymentCount = document.getElementById("attTabPaymentCount");

  const refreshBtn = document.getElementById("adminRefreshBtn");
  const signOutBtn = document.getElementById("adminSignOutBtn");

  let activeSection = "dashboard";
  let activeFilter = "all";
  let searchQuery = "";
  let selectedDriverId = "";
  let activeAppTab = "pending";
  let selectedApplicantId = "";
  let activeAttentionTab = "blocked";

  function showAdminLoginGate(errorNote = "") {
    if (!modal || !modalTitle || !modalBody || !modalActions) return;
    modalTitle.textContent = "AtoZ TukGo Admin Sign In";
    modalBody.innerHTML = `
      <p>Sign in with your administrator credentials to manage drivers, approvals, payments, and live status.</p>
      <div class="form-field" style="margin-top:12px;">
        <label for="adminLoginEmail">Admin Email</label>
        <input id="adminLoginEmail" class="form-input" type="email" autocomplete="username" placeholder="Enter admin email" />
      </div>
      <div class="form-field" style="margin-top:10px;">
        <label for="adminLoginPassword">Password</label>
        <input id="adminLoginPassword" class="form-input" type="password" autocomplete="current-password" placeholder="Enter password" />
      </div>
      <p id="adminLoginError" style="margin-top:10px;color:#b91c1c;font-weight:700;font-size:0.9rem;${errorNote ? "" : "display:none;"}">${escapeHtml(errorNote)}</p>
    `;
    modalActions.innerHTML = `<button type="button" class="btn btn-primary" id="adminLoginSubmitBtn">Sign In to Admin Panel</button>`;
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
          throw new Error(data.error || "Invalid email or password.");
        }
        setAdminToken(data.token);
        closeModal(true);
        setAdminWorkspaceLocked(false);
        await loadAllDriversFromApi();
      } catch (err) {
        if (errEl) {
          errEl.textContent = err.message || "Sign in failed.";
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
      return { cls: "badge-blocked", label: "🚫 Blocked" };
    }
    if (driver.approvalStatus === "pending") {
      return { cls: "badge-pending", label: "⏳ Pending" };
    }
    if (driver.approvalStatus === "rejected") {
      return { cls: "badge-blocked", label: "❌ Rejected" };
    }
    if (driver.availabilityStatus === "available") {
      return { cls: "badge-available", label: "🟢 Available" };
    }
    return { cls: "badge-offline", label: "⚪ Offline" };
  }

  function getApprovalChip(driver) {
    if (driver.approvalStatus === "approved") {
      return { cls: "badge-available", label: "✅ Approved" };
    }
    if (driver.approvalStatus === "rejected") {
      return { cls: "badge-blocked", label: "❌ Rejected" };
    }
    return { cls: "badge-pending", label: "⏳ Pending Approval" };
  }

  function getPaymentChip(driver) {
    if (driver.paymentStatus === "overdue") {
      return { cls: "badge-overdue", label: "🔴 Overdue" };
    }
    if (driver.paymentStatus === "due") {
      return { cls: "badge-due", label: "⚠️ Payment Due" };
    }
    return { cls: "badge-available", label: "🟢 Paid" };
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

  function matchesSearch(driver) {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return [driver.id, driver.appId, driver.name, driver.phone, driver.regNo, driver.area]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(q));
  }

  function setDriverFilter(filterValue) {
    activeFilter = filterValue || "all";
    mgmtFilterPills?.querySelectorAll(".mgmt-filter-pill").forEach((pill) => {
      pill.classList.toggle("is-active", pill.dataset.filter === activeFilter);
    });
  }

  function renderDriverList() {
    if (!mgmtDriverList) return;
    const filtered = driversCache.filter((d) => matchesFilter(d) && matchesSearch(d));

    if (mgmtListCount) {
      mgmtListCount.textContent = `${filtered.length} ${filtered.length === 1 ? "driver" : "drivers"}`;
    }

    if (!filtered.length) {
      mgmtDriverList.innerHTML = `<div class="admin-empty-box">No drivers match this filter or search query.</div>`;
      return;
    }

    if (!selectedDriverId || !filtered.some((d) => d.id === selectedDriverId)) {
      selectedDriverId = filtered[0].id;
    }

    mgmtDriverList.innerHTML = filtered
      .map((driver) => {
        const availChip = getStatusChip(driver);
        const approvalChip = getApprovalChip(driver);
        const payChip = getPaymentChip(driver);
        const blockedLabel = driver.blocked ? "🚫 Blocked" : "🟢 Unblocked";
        const isSelected = driver.id === selectedDriverId;

        return `
          <article class="mgmt-driver-card ${isSelected ? "is-selected" : ""}" data-driver-id="${escapeHtml(driver.id)}">
            <div class="mgmt-driver-head">
              <div>
                <strong>${escapeHtml(driver.name)}</strong>
                <div class="mgmt-driver-sub">ID: ${escapeHtml(driver.appId || driver.id)} • 🛺 ${escapeHtml(driver.regNo || "Tuk")}</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" data-view-driver="${escapeHtml(driver.id)}">VIEW</button>
            </div>

            <div class="mgmt-driver-meta-grid">
              <div><strong>Phone:</strong> ${escapeHtml(driver.phone || "—")}</div>
              <div><strong>Area:</strong> 📍 ${escapeHtml(driver.area || "—")}</div>
              <div><strong>Availability:</strong> ${escapeHtml(availChip.label)}</div>
              <div><strong>Access:</strong> ${escapeHtml(blockedLabel)}</div>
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
        approvedTitle.textContent = `${res.driver.name} has been approved as an AtoZ TukGo driver.`;
      }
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
    const driver = driversCache.find((d) => d.id === selectedDriverId) || driversCache[0];
    if (!driver) {
      mgmtDetailPanel.innerHTML = `<div class="admin-empty-box">Select any driver and click <strong>VIEW</strong> to inspect profile and controls.</div>`;
      return;
    }

    const availChip = getStatusChip(driver);
    const approvalChip = getApprovalChip(driver);
    const payChip = getPaymentChip(driver);
    const customerVisible = Boolean(driver.customerVisible);
    const gpsInfo = driver.latestLatitude && driver.latestLongitude
      ? `${Number(driver.latestLatitude).toFixed(4)}, ${Number(driver.latestLongitude).toFixed(4)} (${driver.gpsFresh ? "Fresh GPS" : "Stale GPS"})`
      : "No recent GPS fix";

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
          <div class="blocked-state-title">🚫 DRIVER BLOCKED</div>
          <p><strong>Driver Status:</strong> 🚫 Blocked by Admin</p>
          <p><strong>Reason:</strong> ${escapeHtml(driver.blockReason || "Payment overdue")}</p>
          <p><strong>Blocked Date:</strong> ${escapeHtml(driver.blockedDate || "18 December 2026")}</p>
          <p><strong>Customer Visibility:</strong> ❌ Hidden from Nearby Tuk Finder &amp; Availability Locked</p>
        </div>
      `
          : ""
      }

      <div class="review-detail-grid" style="margin-top:14px;">
        <div class="detail-block">
          <h4>Profile &amp; Registration</h4>
          <p><strong>Driver / App ID:</strong> ${escapeHtml(driver.appId || driver.id)}</p>
          <p><strong>Phone:</strong> ${escapeHtml(driver.phone || "—")}</p>
          <p><strong>WhatsApp:</strong> ${escapeHtml(driver.whatsapp || driver.phone || "—")}</p>
          <p><strong>NIC (Admin Only):</strong> ${escapeHtml(driver.nic || "Hidden from customers")}</p>
          <p><strong>Login PIN Status:</strong> ${driver.hasPin ? "🟢 6-Digit PIN Set (Hidden)" : "🟡 Not Set (Setup Required)"}</p>
        </div>
        <div class="detail-block">
          <h4>Vehicle &amp; GPS Location</h4>
          <p><strong>Vehicle:</strong> ${escapeHtml(driver.vehicleType || "Tuk")} • ${escapeHtml(driver.regNo || "—")}</p>
          <p><strong>Model &amp; Colour:</strong> ${escapeHtml(driver.model || "Bajaj RE")} (${escapeHtml(driver.colour || "Green & Black")})</p>
          <p><strong>Service Area:</strong> 📍 ${escapeHtml(driver.area || "—")} • ⭐ ${escapeHtml(driver.rating || "4.8")}</p>
          <p><strong>Customer Map:</strong> ${customerVisible ? "🟢 Visible to nearby customers" : "⚪ Hidden from customers"}</p>
          <p><strong>Latest GPS:</strong> ${escapeHtml(gpsInfo)}</p>
        </div>
      </div>

      <div class="detail-block" style="margin-top:12px;">
        <h4>Verification Documents</h4>
        <div class="doc-chips-grid">
          <span class="doc-chip">✓ Driver Licence</span>
          <span class="doc-chip">✓ Vehicle Registration</span>
          <span class="doc-chip">✓ Driver Photo</span>
          <span class="doc-chip">✓ Vehicle Photo</span>
        </div>
      </div>

      ${
        driver.approvalStatus !== "approved"
          ? `
        <div class="detail-block" style="margin-top:12px;">
          <h4>Application Decision</h4>
          <div class="admin-payment-controls-row">
            <button type="button" class="btn btn-primary btn-sm" id="detailApproveBtn">✅ APPROVE DRIVER</button>
            ${
              driver.approvalStatus === "pending"
                ? `<button type="button" class="btn btn-danger-outline btn-sm" id="detailRejectBtn">❌ REJECT APPLICATION</button>`
                : ""
            }
          </div>
        </div>
      `
          : ""
      }

      <div class="payment-status-box">
        <div class="payment-box-head">
          <h4>Driver Payment Status</h4>
          <span class="badge-chip ${payChip.cls}">${escapeHtml(payChip.label)}</span>
        </div>
        <p class="payment-meta">Due Date: <strong>${escapeHtml(driver.dueDate || "25 December 2026")}</strong></p>
        <div class="admin-payment-controls-row">
          ${
            driver.paymentStatus !== "paid"
              ? `<button type="button" class="btn btn-primary btn-sm" id="markPaidBtn">Mark Payment: 🟢 Paid</button>`
              : `<button type="button" class="btn btn-outline btn-sm" id="markDueBtn">Set ⚠️ Payment Due</button>`
          }
          ${
            driver.paymentStatus !== "overdue"
              ? `<button type="button" class="btn btn-danger-outline btn-sm" id="markOverdueBtn">Set 🔴 Overdue</button>`
              : ""
          }
        </div>
      </div>

      <div class="admin-action-stack" style="margin-top:14px;">
        ${
          driver.blocked
            ? `<button type="button" class="btn btn-primary btn-full btn-lg" id="detailUnblockBtn">✅ UNBLOCK DRIVER</button>`
            : `<button type="button" class="btn btn-danger-solid btn-full btn-lg" id="detailBlockBtn">🚫 BLOCK DRIVER</button>`
        }
        <button type="button" class="btn btn-outline btn-full" id="detailResetPinBtn">🔑 RESET DRIVER PIN</button>
        <div class="admin-secondary-actions">
          <a href="find-tuk.html" class="btn btn-outline">Check Customer Map →</a>
          <a href="driver-dashboard.html" class="btn btn-outline">Open Driver Dashboard →</a>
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
  }

  function openResetPinModal(driverId) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver || !modal || !modalTitle || !modalBody || !modalActions) return;

    modalTitle.textContent = "Reset Driver PIN?";
    modalBody.innerHTML = `
      <p><strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.appId || driver.id)})</p>
      <p>This will immediately invalidate the driver's existing 6-digit PIN. Admin never sees or sets the driver's PIN — if approved and unblocked, a single-use verification code will be shown once so the driver can set a new private PIN.</p>
    `;
    modalActions.innerHTML = `
      <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      <button type="button" class="btn btn-primary" id="confirmResetPinBtn">🔑 Confirm Reset PIN</button>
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
          modalTitle.textContent = "Driver PIN Invalidated";
          modalBody.innerHTML = `
            <p><strong>${escapeHtml(driver.name)}</strong>'s existing PIN has been cleared.</p>
            <p>Share this single-use verification code with the verified driver (${escapeHtml(res.resetChallenge.maskedPhone)}) so they can set their own new 6-digit PIN:</p>
            <div style="margin:12px 0;padding:14px;border-radius:12px;background:#F0FDF4;border:1.5px solid #86EFAC;text-align:center;">
              <div style="font-size:0.8rem;font-weight:700;color:#166534;">SINGLE-USE VERIFICATION CODE (SHOWN ONCE)</div>
              <div style="font-size:1.75rem;font-weight:800;letter-spacing:0.18em;color:#0F172A;margin-top:4px;">${escapeHtml(res.resetChallenge.verificationCode)}</div>
            </div>
            <p style="font-size:0.85rem;color:#475569;">Expires in ${Math.round((res.resetChallenge.expiresInSeconds || 900) / 60)} minutes. Admin cannot view the driver's chosen PIN.</p>
          `;
          modalActions.innerHTML = `<button type="button" class="btn btn-primary" id="doneResetPinBtn">Done</button>`;
          document.getElementById("doneResetPinBtn")?.addEventListener("click", () => closeModal(true));
        } else {
          closeModal(true);
        }
      } catch (err) {
        alert(err.message || "Could not reset driver PIN.");
      }
    });
  }

  function openBlockModal(driverId) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver || !modal || !modalTitle || !modalBody || !modalActions) return;

    const reasonText =
      driver.paymentStatus === "overdue"
        ? "Payment overdue"
        : driver.paymentStatus === "due"
          ? "Payment due reminder / Admin hold"
          : "Administrative suspension";

    modalTitle.textContent = "Block Driver?";
    modalBody.innerHTML = `
      <p><strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.regNo || "Tuk")})</p>
      <p><strong>Reason:</strong> ${escapeHtml(reasonText)}</p>
      <p class="modal-warning-text">This driver will immediately become unavailable to customers and will not be able to switch to Available status until an administrator unblocks the account.</p>
    `;
    modalActions.innerHTML = `
      <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      <button type="button" class="btn btn-danger-solid" id="confirmBlockBtn">🚫 Confirm Block</button>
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
        alert(err.message || "Could not block driver.");
      }
    });
  }

  function openUnblockModal(driverId) {
    const driver = driversCache.find((d) => d.id === driverId);
    if (!driver || !modal || !modalTitle || !modalBody || !modalActions) return;

    modalTitle.textContent = "Unblock Driver?";
    modalBody.innerHTML = `
      <p><strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.regNo || "Tuk")})</p>
      <p>This will allow the driver to use AtoZ TukGo again. The driver will remain <strong>⚪ OFFLINE</strong> until they manually choose <strong>🟢 GO AVAILABLE</strong>.</p>
    `;
    modalActions.innerHTML = `
      <button type="button" class="btn btn-outline" id="cancelModalBtn">Cancel</button>
      <button type="button" class="btn btn-primary" id="confirmUnblockBtn">✅ Confirm Unblock</button>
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
        alert(err.message || "Could not unblock driver.");
      }
    });
  }

  function renderApplicationsSection() {
    if (!applicationsList) return;
    const filtered = driversCache.filter((d) => d.approvalStatus === activeAppTab);

    const headingMap = {
      pending: "Pending Applications",
      approved: "Approved Applications",
      rejected: "Rejected Applications",
    };

    if (applicationsListHeading) {
      applicationsListHeading.textContent = headingMap[activeAppTab] || "Applications";
    }
    if (applicationsListCount) {
      applicationsListCount.textContent = `${filtered.length} ${filtered.length === 1 ? "application" : "applications"}`;
    }

    if (!filtered.length) {
      applicationsList.innerHTML = `<div class="admin-empty-box">No ${escapeHtml(activeAppTab)} applications found.</div>`;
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
                <p>🛺 ${escapeHtml(driver.vehicleType || "Tuk")} • ${escapeHtml(driver.regNo || "—")} • ${escapeHtml(driver.area || "—")}</p>
                <p>📞 ${escapeHtml(driver.phone || "—")} • ID: ${escapeHtml(driver.appId || driver.id)}</p>
              </div>
              <div class="application-card-side" style="display:flex; flex-direction:column; gap:6px; align-items:flex-end;">
                <span class="badge-chip ${chip.cls}">${escapeHtml(chip.label)}</span>
                <div style="display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end;">
                  <button type="button" class="btn btn-outline btn-sm" data-review-app="${escapeHtml(driver.id)}">VIEW APPLICATION</button>
                  ${
                    driver.approvalStatus !== "approved"
                      ? `<button type="button" class="btn btn-primary btn-sm" data-quick-approve="${escapeHtml(driver.id)}">APPROVE</button>`
                      : ""
                  }
                  ${
                    driver.approvalStatus === "pending"
                      ? `<button type="button" class="btn btn-danger-outline btn-sm" data-quick-reject="${escapeHtml(driver.id)}">REJECT</button>`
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
    }

    syncApplicantReviewPanel();
  }

  function syncApplicantReviewPanel() {
    const driver =
      driversCache.find((d) => d.id === selectedApplicantId) ||
      driversCache.find((d) => d.approvalStatus === activeAppTab) ||
      driversCache[0];

    if (!driver) return;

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

    if (revPhoto) revPhoto.src = driver.photoUrl || "assets/driver-nimal.jpg";
    if (revName) revName.textContent = driver.name;
    if (revAppId) revAppId.textContent = `ID: ${driver.appId || driver.id}`;
    if (revFullName) revFullName.textContent = driver.name;
    if (revPhone) revPhone.textContent = driver.phone || "—";
    if (revWhatsapp) revWhatsapp.textContent = driver.whatsapp || driver.phone || "—";
    if (revNic) revNic.textContent = driver.nic || "—";
    if (revVehicle) revVehicle.textContent = driver.vehicleType || "Tuk / Three-Wheeler";
    if (revReg) revReg.textContent = driver.regNo || "—";
    if (revModel) revModel.textContent = `${driver.model || "Bajaj RE"} (${driver.colour || "Green & Black"})`;
    if (revArea) revArea.textContent = driver.area || "—";

    if (revStatusBadge) {
      revStatusBadge.className = "status-pill";
      if (driver.approvalStatus === "approved") {
        revStatusBadge.classList.add("status-pill-approved");
        revStatusBadge.textContent = "✅ Approved";
      } else if (driver.approvalStatus === "rejected") {
        revStatusBadge.classList.add("status-pill-rejected");
        revStatusBadge.textContent = "❌ Rejected";
      } else {
        revStatusBadge.classList.add("status-pill-pending");
        revStatusBadge.textContent = "🟡 Pending Approval";
      }
    }

    if (approveDriverBtn) {
      approveDriverBtn.disabled = driver.approvalStatus === "approved";
    }
    if (rejectDriverBtn) {
      rejectDriverBtn.disabled = driver.approvalStatus === "rejected";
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
          ? `<div class="admin-empty-box">No blocked drivers right now.</div>`
          : `<div class="admin-empty-box">All drivers have up-to-date payments right now.</div>`;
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
                  <div class="mgmt-driver-sub">ID: ${escapeHtml(driver.appId || driver.id)} • 🛺 ${escapeHtml(driver.regNo || "Tuk")} • 📍 ${escapeHtml(driver.area || "—")}</div>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:6px;">
                  <button type="button" class="btn btn-primary btn-sm" data-att-unblock="${escapeHtml(driver.id)}">✅ UNBLOCK</button>
                  <button type="button" class="btn btn-outline btn-sm" data-att-view="${escapeHtml(driver.id)}">VIEW</button>
                </div>
              </div>
              <div class="mgmt-driver-meta-grid">
                <div><strong>Status:</strong> 🚫 Blocked by Admin</div>
                <div><strong>Blocked Date:</strong> ${escapeHtml(driver.blockedDate || "—")}</div>
                <div><strong>Reason:</strong> ${escapeHtml(driver.blockReason || "Payment overdue")}</div>
                <div><strong>Payment:</strong> ${escapeHtml(payChip.label)}</div>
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
                <button type="button" class="btn btn-primary btn-sm" data-att-paid="${escapeHtml(driver.id)}">Mark Payment: 🟢 Paid</button>
                ${
                  driver.blocked
                    ? `<button type="button" class="btn btn-outline btn-sm" data-att-unblock="${escapeHtml(driver.id)}">✅ UNBLOCK</button>`
                    : `<button type="button" class="btn btn-danger-outline btn-sm" data-att-block="${escapeHtml(driver.id)}">🚫 BLOCK</button>`
                }
                <button type="button" class="btn btn-outline btn-sm" data-att-view="${escapeHtml(driver.id)}">VIEW</button>
              </div>
            </div>
            <div class="mgmt-driver-meta-grid">
              <div><strong>Payment Status:</strong> ${escapeHtml(payChip.label)}</div>
              <div><strong>Due Date:</strong> ${escapeHtml(driver.dueDate || "—")}</div>
              <div><strong>Driver Status:</strong> ${escapeHtml(availChip.label)}</div>
              <div><strong>Phone:</strong> ${escapeHtml(driver.phone || "—")}</div>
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
      switchAdminSection("drivers");
      renderDriverList();
      renderDetailPanel();
    });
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
        secondaryActionFeedback.textContent = err.message || "Could not approve driver.";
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
        secondaryActionFeedback.textContent = "❌ Application rejected and updated in database.";
        secondaryActionFeedback.className = "admin-feedback-msg feedback-danger";
        secondaryActionFeedback.hidden = false;
      }
    } catch (err) {
      if (secondaryActionFeedback) {
        secondaryActionFeedback.textContent = err.message || "Could not reject application.";
        secondaryActionFeedback.className = "admin-feedback-msg feedback-danger";
        secondaryActionFeedback.hidden = false;
      }
    }
  });

  requestInfoBtn?.addEventListener("click", () => {
    if (!secondaryActionFeedback) return;
    const driver = driversCache.find((d) => d.id === selectedApplicantId);
    secondaryActionFeedback.textContent = `⚠️ Follow-up information note recorded for ${driver ? driver.name : "this applicant"}.`;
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
      attentionTabs.querySelectorAll(".admin-subtab-btn").forEach((t) => {
        t.classList.toggle("is-active", t === tab);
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
    showAdminLoginGate("You have signed out of Admin Panel.");
  });

  // Initial load with Admin Auth Gate
  setAdminWorkspaceLocked(true);
  if (!getAdminToken()) {
    showAdminLoginGate();
  } else {
    setAdminWorkspaceLocked(false);
    loadAllDriversFromApi().catch(() => {});
  }
})();
