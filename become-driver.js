/* ==========================================================================
   AtoZ TukGo — Step 3: Become a Driver & Multi-Step Registration Script
   (Visual prototype only — no real uploads, database, or auth)
   ========================================================================== */

(() => {
  "use strict";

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

  // Views
  const landingView = document.getElementById("driverLandingView");
  const wizardView = document.getElementById("registrationWizardView");
  const successView = document.getElementById("registrationSuccessView");

  const startRegBtn = document.getElementById("startRegBtn");
  const cancelWizardBtn = document.getElementById("cancelWizardBtn");

  const STEP_TITLES = {
    1: "Step 1 of 4 — Personal Details",
    2: "Step 2 of 4 — Vehicle Details",
    3: "Step 3 of 4 — Verification Documents & Service Area",
    4: "Step 4 of 4 — Create Driver Account",
  };

  let currentStep = 1;

  function goToStep(stepNum) {
    currentStep = stepNum;

    document.querySelectorAll(".wizard-pane").forEach((pane) => {
      pane.classList.toggle("is-active", Number(pane.dataset.pane) === stepNum);
    });

    document.querySelectorAll(".wizard-step-tab").forEach((tab) => {
      const n = Number(tab.dataset.tabStep);
      tab.classList.toggle("is-active", n === stepNum);
      tab.classList.toggle("is-done", n < stepNum);
    });

    const label = document.getElementById("wizardStepLabel");
    const pct = document.getElementById("wizardPercent");
    const fill = document.getElementById("wizardProgressFill");
    const percentVal = stepNum * 25;

    if (label) label.textContent = STEP_TITLES[stepNum] || "";
    if (pct) pct.textContent = `${percentVal}%`;
    if (fill) fill.style.width = `${percentVal}%`;

    // Sync Phone Number from Step 1 to Step 4
    const phoneInput = document.getElementById("phoneNumber");
    const accountPhone = document.getElementById("accountPhone");
    if (phoneInput && accountPhone) {
      accountPhone.value = phoneInput.value || "077 412 8821";
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (startRegBtn) {
    startRegBtn.addEventListener("click", () => {
      if (landingView) landingView.style.display = "none";
      if (successView) successView.style.display = "none";
      if (wizardView) wizardView.style.display = "block";
      goToStep(1);
    });
  }

  if (cancelWizardBtn) {
    cancelWizardBtn.addEventListener("click", () => {
      if (wizardView) wizardView.style.display = "none";
      if (landingView) landingView.style.display = "block";
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  document.querySelectorAll("[data-next-step]").forEach((btn) => {
    btn.addEventListener("click", () => goToStep(Number(btn.dataset.nextStep)));
  });

  document.querySelectorAll("[data-prev-step]").forEach((btn) => {
    btn.addEventListener("click", () => goToStep(Number(btn.dataset.prevStep)));
  });

  // Visual Upload Card Toggle (Prototype Simulation Only)
  document.querySelectorAll("[data-upload-card]").forEach((card) => {
    const labelSpan = card.querySelector("span");
    const defaultText = labelSpan ? labelSpan.textContent : "";
    card.addEventListener("click", () => {
      const uploaded = card.classList.toggle("is-uploaded");
      if (labelSpan) {
        labelSpan.textContent = uploaded
          ? "✓ Sample document attached (tap to clear)"
          : defaultText.startsWith("✓")
            ? "Tap to attach sample document"
            : defaultText;
      }
    });
  });

  // Password Visibility Toggle
  document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.dataset.togglePw);
      if (!input) return;
      const isHidden = input.type === "password";
      input.type = isHidden ? "text" : "password";
      btn.textContent = isHidden ? "Hide" : "Show";
    });
  });

  // Submit Registration -> Registration Submitted View
  const form = document.getElementById("driverRegForm");
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (wizardView) wizardView.style.display = "none";
      if (successView) successView.style.display = "block";
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
})();
