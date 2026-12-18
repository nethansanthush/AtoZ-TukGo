/* ==========================================================================
   AtoZ TukGo — Admin Driver Management & Approvals Wired to Real Backend API
   Uses:
     - POST /api/auth/admin/login
     - GET  /api/admin/drivers
     - POST /api/admin/drivers/:id/(approve|reject|block|unblock|payment)
   ========================================================================== */

(() => {
  "use strict";

  const ADMIN_TOKEN_KEY = "atoz_admin_token";
  let adminToken = sessionStorage.getItem(ADMIN_TOKEN_KEY) || null;
  let driversCache = [];

  // Mobile Menu Drawer
  const mobileMenuBtn = document.getElementById("mobileMenuBtn");
  const mobileDrawer = document.getElementById("mobileDrawer");
  if (mobileMenuBtn && mobileDrawer) {
    mobileMenuBtn.addEventListener("click", () => {
      const open = !mobileDrawer.classList.contains("is-open");
      mobileDrawer.classList.toggle("is-open", open);
      mobileMenuBtn.setAttribute("aria-expanded", String(open));
      mobileDrawer.setAttribute("aria-hidden", String(!open));
    });
  }

  let activeFilter = "all";
  let searchQuery = "";
  let selectedDriverId = "sunil";
  let activeApplicantId = "kavinda";

  const mgmtListEl = document.getElementById("mgmtDriverList");
  const mgmtDetailEl = document.getElementById("mgmtDetailPanel");
  const searchInput = document.getElementById("driverSearchInput");

  async function adminApi(url, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if ((res.status === 401 || res.status === 403) && url !== "/api/auth/admin/login") {
        adminToken = null;
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        showAdminLoginGate();
      }
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function setAdminWorkspaceLocked(locked) {
    const shell = document.querySelector(".admin-shell");
    if (shell) shell.style.visibility = locked ? "hidden" : "visible";
  }

  function showAdminLoginGate(errorMsg = "") {
    setAdminWorkspaceLocked(true);
    if (!confirmModal || !confirmTitle || !confirmBody || !confirmActions) return;

    if (confirmClose) confirmClose.style.display = "none";
    confirmTitle.textContent = "AtoZ TukGo Admin Login";
    confirmBody.innerHTML = `
      <p style="margin:0 0 14px;color:var(--slate-600);font-size:0.9rem;">
        Sign in with your administrator email and password to access Driver Management and Approvals.
      </p>
      <form id="adminLoginForm" style="display:flex;flex-direction:column;gap:12px;">
        <div class="form-field">
          <label for="adminEmailInput">Admin Email</label>
          <input id="adminEmailInput" class="form-input" type="email" autocomplete="username" placeholder="Enter admin email" required />
        </div>
        <div class="form-field">
          <label for="adminPasswordInput">Password</label>
          <input id="adminPasswordInput" class="form-input" type="password" autocomplete="current-password" placeholder="Enter admin password" required />
        </div>
        <p id="adminLoginError" style="display:${errorMsg ? "block" : "none"};margin:0;color:#B91C1C;font-size:0.85rem;font-weight:700;">${errorMsg}</p>
        <button type="submit" class="btn btn-primary btn-block" id="adminLoginSubmitBtn">Sign In to Admin</button>
      </form>
    `;
    confirmActions.innerHTML = "";
    confirmModal.classList.add("is-open");

    const loginForm = document.getElementById("adminLoginForm");
    loginForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("adminEmailInput")?.value.trim() || "";
      const password = document.getElementById("adminPasswordInput")?.value || "";
      const errEl = document.getElementById("adminLoginError");
      const submitBtn = document.getElementById("adminLoginSubmitBtn");
      if (submitBtn) submitBtn.disabled = true;

      try {
        const res = await fetch("/api/auth/admin/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (errEl) {
            errEl.textContent = data.error || "Invalid email or password.";
            errEl.style.display = "block";
          }
          return;
        }
        adminToken = data.token;
        sessionStorage.setItem(ADMIN_TOKEN_KEY, adminToken);
        if (confirmClose) confirmClose.style.display = "inline-flex";
        closeConfirmModal();
        setAdminWorkspaceLocked(false);
        await loadAllDriversFromApi();
      } catch {
        if (errEl) {
          errEl.textContent = "Unable to connect to authentication server.";
          errEl.style.display = "block";
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  async function loadAllDriversFromApi() {
    if (!adminToken) {
      showAdminLoginGate();
      return;
    }
    const data = await adminApi("/api/admin/drivers");
    driversCache = Array.isArray(data.drivers) ? data.drivers : [];
    setAdminWorkspaceLocked(false);
    refreshAllManagement();
  }

  function statusBadgeHtml(driver) {
    if (driver.blocked) {
      return '<span class="badge-chip badge-blocked">🚫 Blocked</span>';
    }
    if (driver.approvalStatus === "pending") {
      return '<span class="badge-chip badge-pending">🟡 Pending Approval</span>';
    }
    if (driver.approvalStatus === "rejected") {
      return '<span class="badge-chip badge-blocked">❌ Rejected</span>';
    }
    if (driver.availabilityStatus === "available" || driver.availabilityStatus === "coming") {
      return '<span class="badge-chip badge-available">🟢 Available</span>';
    }
    return '<span class="badge-chip badge-offline">⚪ Offline</span>';
  }

  function paymentBadgeHtml(driver) {
    if (driver.paymentStatus === "overdue") {
      return '<span class="badge-chip badge-overdue">🔴 Payment Overdue</span>';
    }
    if (driver.paymentStatus === "due") {
      return '<span class="badge-chip badge-due">⚠️ Payment Due</span>';
    }
    return '<span class="badge-chip badge-available">🟢 Up to Date</span>';
  }

  function updateSummaryCards() {
    const pending = driversCache.filter((d) => d.approvalStatus === "pending").length;
    const available = driversCache.filter(
      (d) =>
        d.approvalStatus === "approved" &&
        !d.blocked &&
        (d.availabilityStatus === "available" || d.availabilityStatus === "coming")
    ).length;
    const offline = driversCache.filter(
      (d) => d.approvalStatus === "approved" && !d.blocked && d.availabilityStatus === "offline"
    ).length;
    const paymentDue = driversCache.filter(
      (d) => d.paymentStatus === "due" || d.paymentStatus === "overdue"
    ).length;
    const blocked = driversCache.filter((d) => d.blocked).length;

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(v);
    };
    setVal("sumPending", pending);
    setVal("sumAvailable", available);
    setVal("sumOffline", offline);
    setVal("sumPaymentDue", paymentDue);
    setVal("sumBlocked", blocked);
    setVal("sidebarPendingBadge", pending);
  }

  function matchesFilter(driver) {
    if (activeFilter === "available") {
      return (
        driver.approvalStatus === "approved" &&
        !driver.blocked &&
        (driver.availabilityStatus === "available" || driver.availabilityStatus === "coming")
      );
    }
    if (activeFilter === "offline") {
      return (
        driver.approvalStatus === "approved" &&
        !driver.blocked &&
        driver.availabilityStatus === "offline"
      );
    }
    if (activeFilter === "pending") return driver.approvalStatus === "pending";
    if (activeFilter === "payment_due") {
      return driver.paymentStatus === "due" || driver.paymentStatus === "overdue";
    }
    if (activeFilter === "blocked") return Boolean(driver.blocked);
    return true;
  }

  function matchesSearch(driver) {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return (
      driver.name.toLowerCase().includes(q) ||
      driver.phone.toLowerCase().includes(q) ||
      driver.regNo.toLowerCase().includes(q) ||
      driver.appId.toLowerCase().includes(q)
    );
  }

  function renderDriverList() {
    if (!mgmtListEl) return;
    const filtered = driversCache.filter((d) => matchesFilter(d) && matchesSearch(d));

    if (filtered.length === 0) {
      mgmtListEl.innerHTML =
        '<div style="padding:20px;text-align:center;color:var(--slate-500);font-weight:700;">No drivers match your current filter or search.</div>';
      return;
    }

    mgmtListEl.innerHTML = filtered
      .map((d) => {
        const isSel = d.id === selectedDriverId ? "is-selected" : "";
        const isBlocked = d.blocked ? "is-blocked-row" : "";
        const actionBtn = d.blocked
          ? `<button type="button" class="btn btn-primary btn-sm" data-action-unblock="${d.id}">✅ UNBLOCK DRIVER</button>`
          : `<button type="button" class="btn btn-danger-outline btn-sm" data-action-block="${d.id}">🚫 BLOCK DRIVER</button>`;

        return `
          <article class="mgmt-driver-card ${isSel} ${isBlocked}" data-mgmt-card="${d.id}">
            <div class="mgmt-driver-head">
              <div>
                <strong style="font-size:1.03125rem;color:var(--black);display:block;">${d.name}</strong>
                <span style="font-size:0.84375rem;font-weight:700;color:var(--slate-600);display:block;">
                  🛺 ${d.vehicleType} — ${d.regNo} • ${d.area} • ⭐ ${d.rating}
                </span>
                <span style="font-size:0.78rem;font-weight:600;color:var(--slate-500);display:block;margin-top:2px;">
                  ID: ${d.appId} • Due Date: ${d.dueDate}
                </span>
              </div>
              <div class="mgmt-driver-badges">
                ${statusBadgeHtml(d)}
                ${paymentBadgeHtml(d)}
              </div>
            </div>
            <div class="mgmt-driver-actions">
              <button type="button" class="btn btn-outline btn-sm" data-action-view="${d.id}">View</button>
              ${actionBtn}
            </div>
          </article>
        `;
      })
      .join("");

    mgmtListEl.querySelectorAll("[data-action-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedDriverId = btn.dataset.actionView;
        renderDriverList();
        renderDetailPanel();
      });
    });

    mgmtListEl.querySelectorAll("[data-action-block]").forEach((btn) => {
      btn.addEventListener("click", () => openBlockModal(btn.dataset.actionBlock));
    });

    mgmtListEl.querySelectorAll("[data-action-unblock]").forEach((btn) => {
      btn.addEventListener("click", () => openUnblockModal(btn.dataset.actionUnblock));
    });
  }

  function renderDetailPanel() {
    if (!mgmtDetailEl) return;
    const d = driversCache.find((item) => item.id === selectedDriverId) || driversCache[0];
    if (!d) return;

    const approvalText =
      d.approvalStatus === "approved"
        ? "✅ Approved"
        : d.approvalStatus === "pending"
          ? "🟡 Pending"
          : "❌ Rejected";

    const availText = d.blocked
      ? "🚫 Blocked (Overrides Available)"
      : d.availabilityStatus === "available" || d.availabilityStatus === "coming"
        ? "🟢 Available"
        : "⚪ Offline";

    const payClass =
      d.paymentStatus === "overdue" ? "is-overdue" : d.paymentStatus === "due" ? "is-due" : "is-paid";
    const payLabel =
      d.paymentStatus === "overdue"
        ? "🔴 Overdue"
        : d.paymentStatus === "due"
          ? "⚠️ Payment Due"
          : "🟢 Paid";

    const gpsText = d.customerVisible
      ? `<span style="color:var(--green-darker);font-weight:800;">🟢 Live GPS (${d.latestLatitude?.toFixed(4)}, ${d.latestLongitude?.toFixed(4)})</span>`
      : `<span style="color:#991B1B;font-weight:800;">🔴 Hidden (${d.blocked ? "Blocked" : d.availabilityStatus === "offline" ? "Offline" : "No fresh GPS"})</span>`;

    const blockedPanelHtml = d.blocked
      ? `
        <div class="blocked-state-panel">
          <h3>🚫 DRIVER BLOCKED</h3>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
            <span class="badge-chip badge-blocked">🚫 Blocked by Admin</span>
            ${paymentBadgeHtml(d)}
          </div>
          <p style="margin:0 0 4px;font-size:0.875rem;font-weight:700;color:var(--black);">
            Reason: ${d.blockReason || "Payment not received by the required date."}
          </p>
          <p style="margin:0 0 12px;font-size:0.8125rem;font-weight:700;color:var(--slate-600);">
            Blocked date: ${d.blockedDate || "18 December 2026"}
          </p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button type="button" class="btn btn-primary btn-sm" id="detailUnblockBtn">✅ UNBLOCK DRIVER</button>
            <a href="driver-dashboard.html?driver=${d.id}" class="btn btn-outline btn-sm">Preview Driver Dashboard →</a>
          </div>
        </div>
      `
      : "";

    const primaryControlHtml = d.blocked
      ? `<button type="button" class="btn btn-primary btn-lg btn-block" id="mainUnblockBtn">✅ UNBLOCK DRIVER</button>`
      : `<button type="button" class="btn btn-danger-outline btn-lg btn-block" id="mainBlockBtn">🚫 BLOCK DRIVER</button>`;

    const markPaidBtnHtml =
      d.paymentStatus !== "paid"
        ? `<button type="button" class="btn btn-primary btn-sm" id="markPaidBtn" style="margin-top:10px;">Mark Payment: 🟢 Paid</button>`
        : "";

    mgmtDetailEl.innerHTML = `
      ${blockedPanelHtml}

      <div class="review-profile-head">
        <img src="${d.photoUrl}" alt="${d.name}" class="driver-avatar-photo" />
        <div>
          <span style="font-size:0.75rem;font-weight:800;color:var(--slate-500);text-transform:uppercase;">Driver Profile Admin View</span>
          <h2 style="margin:2px 0 6px;font-size:1.35rem;">${d.name}</h2>
          <div class="mgmt-driver-badges">
            ${statusBadgeHtml(d)}
            <span class="badge-chip badge-offline">ID: ${d.appId}</span>
          </div>
        </div>
      </div>

      <div class="review-detail-grid">
        <div class="detail-block">
          <h4>Vehicle &amp; Location</h4>
          <ul>
            <li>🛺 Vehicle: <strong>${d.vehicleType} (${d.model})</strong></li>
            <li>Registration: <strong class="tabular">${d.regNo}</strong></li>
            <li>📍 Service Area: <strong>${d.area}</strong></li>
            <li>⭐ Rating: <strong class="tabular">${d.rating}</strong></li>
          </ul>
        </div>
        <div class="detail-block">
          <h4>Eligibility &amp; Availability</h4>
          <ul>
            <li>Approval: <strong>${approvalText}</strong></li>
            <li>Availability: <strong>${availText}</strong></li>
            <li>Phone: <strong class="tabular">${d.phone}</strong></li>
            <li>Customer Map: ${gpsText}</li>
          </ul>
        </div>
      </div>

      <div class="payment-status-box ${payClass}">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
          <strong style="font-size:0.9375rem;color:var(--black);">Driver Payment Status</strong>
          <span style="font-weight:800;font-size:0.875rem;">Current Period: ${payLabel}</span>
        </div>
        <div style="font-size:0.84375rem;font-weight:700;color:var(--slate-700);">
          Due Date: ${d.dueDate}
        </div>
        ${markPaidBtnHtml}
      </div>

      <div class="admin-action-stack">
        ${primaryControlHtml}
        <div class="admin-secondary-actions">
          <a href="find-tuk.html" class="btn btn-outline btn-sm">Open Customer Map →</a>
          <a href="driver-dashboard.html?driver=${d.id}" class="btn btn-outline btn-sm">View ${d.firstName}'s Dashboard →</a>
        </div>
      </div>
    `;

    const bind = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("click", fn);
    };

    bind("mainBlockBtn", () => openBlockModal(d.id));
    bind("mainUnblockBtn", () => openUnblockModal(d.id));
    bind("detailUnblockBtn", () => openUnblockModal(d.id));
    bind("markPaidBtn", async () => {
      await adminApi(`/api/admin/drivers/${d.id}/payment`, {
        method: "POST",
        body: JSON.stringify({ paymentStatus: "paid", dueDate: "25 December 2026" }),
      });
      await loadAllDriversFromApi();
    });
  }

  function refreshAllManagement() {
    updateSummaryCards();
    renderDriverList();
    renderDetailPanel();
    syncApplicantReviewSection();
  }

  document.querySelectorAll("[data-mgmt-filter]").forEach((pill) => {
    pill.addEventListener("click", () => {
      activeFilter = pill.dataset.mgmtFilter;
      document.querySelectorAll("[data-mgmt-filter]").forEach((p) => {
        p.classList.toggle("is-active", p === pill);
      });
      renderDriverList();
    });
  });

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value;
      renderDriverList();
    });
  }

  /* ------------------------------------------------------------------------
     Block / Unblock Confirmation Modals -> Real API
     ------------------------------------------------------------------------ */
  const confirmModal = document.getElementById("adminConfirmModal");
  const confirmTitle = document.getElementById("confirmModalTitle");
  const confirmBody = document.getElementById("confirmModalBody");
  const confirmActions = document.getElementById("confirmModalActions");
  const confirmClose = document.getElementById("confirmModalClose");

  function closeConfirmModal() {
    if (!adminToken) return; // Require authentication before dismissing login gate
    if (confirmModal) confirmModal.classList.remove("is-open");
  }

  confirmClose?.addEventListener("click", closeConfirmModal);
  confirmModal?.addEventListener("click", (e) => {
    if (e.target === confirmModal) closeConfirmModal();
  });

  function openBlockModal(driverId) {
    const d = driversCache.find((x) => x.id === driverId);
    if (!d || !confirmModal || !confirmTitle || !confirmBody || !confirmActions) return;

    const reasonText =
      d.paymentStatus === "overdue" ? "Payment overdue" : "Administrative review";

    confirmTitle.textContent = "Block Driver?";
    confirmBody.innerHTML = `
      <p style="margin:0 0 8px;font-size:1.0625rem;font-weight:800;color:var(--black);">${d.name}</p>
      <p style="margin:0 0 12px;font-size:0.875rem;font-weight:700;color:#991B1B;">
        Reason: ${reasonText}
      </p>
      <p style="margin:0;color:var(--slate-600);">
        This driver will immediately become unavailable to customers and will not be able to switch to Available status until an administrator unblocks the account.
      </p>
    `;
    confirmActions.innerHTML = "";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-go-offline btn-block";
    confirmBtn.style.minHeight = "48px";
    confirmBtn.textContent = "🚫 Confirm Block";
    confirmBtn.addEventListener("click", async () => {
      await adminApi(`/api/admin/drivers/${d.id}/block`, {
        method: "POST",
        body: JSON.stringify({
          reason:
            d.paymentStatus === "overdue"
              ? "Payment not received by the required date."
              : "Blocked by administrator.",
          blockedDate: "18 December 2026",
        }),
      });
      selectedDriverId = d.id;
      closeConfirmModal();
      await loadAllDriversFromApi();
    });

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline btn-block";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", closeConfirmModal);

    confirmActions.appendChild(confirmBtn);
    confirmActions.appendChild(cancelBtn);
    confirmModal.classList.add("is-open");
  }

  function openUnblockModal(driverId) {
    const d = driversCache.find((x) => x.id === driverId);
    if (!d || !confirmModal || !confirmTitle || !confirmBody || !confirmActions) return;

    confirmTitle.textContent = "Unblock Driver?";
    confirmBody.innerHTML = `
      <p style="margin:0 0 10px;font-size:1.0625rem;font-weight:800;color:var(--black);">${d.name}</p>
      <p style="margin:0;color:var(--slate-600);">
        This will allow the driver to use AtoZ TukGo again. The driver will remain <strong>OFFLINE</strong> until they manually choose <strong>GO AVAILABLE</strong>.
      </p>
    `;
    confirmActions.innerHTML = "";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-primary btn-block";
    confirmBtn.textContent = "✅ Confirm Unblock";
    confirmBtn.addEventListener("click", async () => {
      await adminApi(`/api/admin/drivers/${d.id}/unblock`, { method: "POST" });
      selectedDriverId = d.id;
      closeConfirmModal();
      await loadAllDriversFromApi();
    });

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline btn-block";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", closeConfirmModal);

    confirmActions.appendChild(confirmBtn);
    confirmActions.appendChild(cancelBtn);
    confirmModal.classList.add("is-open");
  }

  // Sidebar Navigation
  document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-admin-tab]").forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      const tab = btn.dataset.adminTab;
      if (tab === "blocked") {
        activeFilter = "blocked";
        document.querySelectorAll("[data-mgmt-filter]").forEach((p) => {
          p.classList.toggle("is-active", p.dataset.mgmtFilter === "blocked");
        });
        renderDriverList();
        document.getElementById("driverManagementSection")?.scrollIntoView({ behavior: "smooth" });
      } else if (tab === "applications") {
        document.getElementById("driverApplicationsSection")?.scrollIntoView({ behavior: "smooth" });
      } else if (tab === "management" || tab === "approved") {
        activeFilter = tab === "approved" ? "available" : "all";
        document.querySelectorAll("[data-mgmt-filter]").forEach((p) => {
          p.classList.toggle("is-active", p.dataset.mgmtFilter === activeFilter);
        });
        renderDriverList();
        document.getElementById("driverManagementSection")?.scrollIntoView({ behavior: "smooth" });
      }
    });
  });

  // Refresh from API
  const resetBtn = document.getElementById("resetProtoBtn");
  if (resetBtn) {
    resetBtn.textContent = "↻ Refresh Live Data";
    resetBtn.addEventListener("click", loadAllDriversFromApi);
  }

  /* ------------------------------------------------------------------------
     Pending Applications Review Section (Wired to Real Admin API)
     ------------------------------------------------------------------------ */
  const reviewDetailsState = document.getElementById("reviewDetailsState");
  const approvalSuccessState = document.getElementById("approvalSuccessState");
  const feedbackEl = document.getElementById("secondaryActionFeedback");

  function syncApplicantReviewSection() {
    const app =
      driversCache.find((d) => d.id === activeApplicantId) ||
      driversCache.find((d) => d.approvalStatus === "pending") ||
      driversCache[0];
    if (!app) return;
    activeApplicantId = app.id;

    const setTxt = (elId, val) => {
      const el = document.getElementById(elId);
      if (el) el.textContent = val;
    };

    setTxt("reviewName", app.name);
    setTxt("revFullName", app.name);
    setTxt("revPhone", app.phone);
    setTxt("revWhatsapp", app.whatsapp || app.phone);
    setTxt("revNic", `${app.nic} (Admin Only)`);
    setTxt("revRegNo", app.regNo);
    setTxt("revModel", app.model);
    setTxt("revColour", app.colour);
    setTxt("revArea", app.area);

    const statusPill = document.getElementById("reviewStatusPill");
    if (statusPill) {
      if (app.approvalStatus === "approved") {
        statusPill.textContent = "✅ Approved (Offline)";
        statusPill.style.background = "var(--green-soft)";
        statusPill.style.color = "var(--green-darker)";
      } else if (app.approvalStatus === "rejected") {
        statusPill.textContent = "❌ Rejected";
        statusPill.style.background = "#FEE2E2";
        statusPill.style.color = "#991B1B";
      } else {
        statusPill.textContent = "🟡 Pending Approval";
        statusPill.style.background = "var(--yellow-soft)";
        statusPill.style.color = "var(--yellow-ink)";
      }
    }
  }

  document.querySelectorAll("[data-review-applicant]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeApplicantId = btn.dataset.reviewApplicant;
      if (reviewDetailsState) reviewDetailsState.style.display = "block";
      if (approvalSuccessState) approvalSuccessState.style.display = "none";
      if (feedbackEl) feedbackEl.style.display = "none";
      syncApplicantReviewSection();
    });
  });

  document.getElementById("approveDriverBtn")?.addEventListener("click", async () => {
    await adminApi(`/api/admin/drivers/${activeApplicantId}/approve`, { method: "POST" });
    await loadAllDriversFromApi();
    const app = driversCache.find((d) => d.id === activeApplicantId);
    if (app) {
      const successText = document.getElementById("approvedSuccessText");
      const firstSpan = document.getElementById("approvedDriverFirst");
      if (successText) successText.textContent = `${app.name} has been approved as an AtoZ TukGo driver.`;
      if (firstSpan) firstSpan.textContent = app.firstName;
    }
    if (reviewDetailsState) reviewDetailsState.style.display = "none";
    if (approvalSuccessState) approvalSuccessState.style.display = "block";
  });

  document.getElementById("backToReviewListBtn")?.addEventListener("click", () => {
    if (reviewDetailsState) reviewDetailsState.style.display = "block";
    if (approvalSuccessState) approvalSuccessState.style.display = "none";
  });

  document.getElementById("requestInfoBtn")?.addEventListener("click", () => {
    if (!feedbackEl) return;
    feedbackEl.style.display = "block";
    feedbackEl.style.background = "var(--yellow-soft)";
    feedbackEl.style.color = "var(--yellow-ink)";
    feedbackEl.textContent = `⚠️ Request More Information logged for driver ${activeApplicantId}.`;
  });

  document.getElementById("rejectDriverBtn")?.addEventListener("click", async () => {
    await adminApi(`/api/admin/drivers/${activeApplicantId}/reject`, { method: "POST" });
    await loadAllDriversFromApi();
    if (feedbackEl) {
      feedbackEl.style.display = "block";
      feedbackEl.style.background = "#FEF2F2";
      feedbackEl.style.borderColor = "#FCA5A5";
      feedbackEl.style.color = "#991B1B";
      feedbackEl.textContent = `❌ Driver application rejected.`;
    }
  });

  // Boot
  loadAllDriversFromApi().catch((err) => {
    if (err.status === 401 || err.status === 403) return;
    if (mgmtListEl) {
      mgmtListEl.innerHTML = `<div style="padding:18px;color:#991B1B;font-weight:700;">Failed to load Admin API: ${err.message}</div>`;
    }
  });
})();
