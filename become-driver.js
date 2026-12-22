/* ==========================================================================
   AtoZ TukGo — Become a Driver Multi-Step Registration Script
   ========================================================================== */

(() => {
  "use strict";

  const i18n = window.AtoZI18n;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);
  const tProvince = (name) => (i18n ? i18n.tProvince(name) : name);
  const tDistrict = (name) => (i18n ? i18n.tDistrict(name) : name);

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

  const STEP_TITLE_KEYS = {
    1: "reg.step1Label",
    2: "reg.step2Label",
    3: "reg.step3Label",
    4: "reg.step4Label",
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

    if (label) label.textContent = t(STEP_TITLE_KEYS[stepNum] || "reg.step1Label");
    if (pct) pct.textContent = `${percentVal}%`;
    if (fill) fill.style.width = `${percentVal}%`;

    // Sync Phone Number from Step 1 to Step 4
    const phoneInput = document.getElementById("phoneNumber");
    const accountPhone = document.getElementById("accountPhone");
    if (phoneInput && accountPhone) {
      accountPhone.value = phoneInput.value.trim();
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

  // Exact official mapping: all 9 Sri Lankan Provinces -> all 25 Districts
  const SRI_LANKA_PROVINCE_DISTRICTS = {
    "Western Province": ["Colombo District", "Gampaha District", "Kalutara District"],
    "Central Province": ["Kandy District", "Matale District", "Nuwara Eliya District"],
    "Southern Province": ["Galle District", "Matara District", "Hambantota District"],
    "Northern Province": [
      "Jaffna District",
      "Kilinochchi District",
      "Mannar District",
      "Mullaitivu District",
      "Vavuniya District",
    ],
    "Eastern Province": ["Batticaloa District", "Ampara District", "Trincomalee District"],
    "North Western Province": ["Kurunegala District", "Puttalam District"],
    "North Central Province": ["Anuradhapura District", "Polonnaruwa District"],
    "Uva Province": ["Badulla District", "Monaragala District"],
    "Sabaragamuwa Province": ["Ratnapura District", "Kegalle District"],
  };

  const provinceSelect = document.getElementById("provinceSelect");
  const districtSelect = document.getElementById("districtSelect");
  const cityTownSelect = document.getElementById("cityTownSelect");

  function translateProvinceOptions() {
    if (!provinceSelect) return;
    Array.from(provinceSelect.options).forEach((opt) => {
      if (!opt.value) {
        opt.textContent = t("reg.selectProvince");
      } else {
        opt.textContent = tProvince(opt.value);
      }
    });
  }

  function populateDistrictsForProvince(preserveSelection = false) {
    if (!provinceSelect || !districtSelect) return;
    const prevDistrict = preserveSelection ? districtSelect.value : "";
    const province = provinceSelect.value;
    const districts = SRI_LANKA_PROVINCE_DISTRICTS[province] || [];

    districtSelect.innerHTML = "";

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = t("reg.selectDistrict");
    districtSelect.appendChild(placeholder);

    districts.forEach((dist) => {
      const opt = document.createElement("option");
      opt.value = dist;
      opt.textContent = tDistrict(dist);
      districtSelect.appendChild(opt);
    });

    districtSelect.disabled = districts.length === 0;
    districtSelect.value =
      preserveSelection && districts.includes(prevDistrict) ? prevDistrict : "";
  }

  if (provinceSelect && districtSelect) {
    translateProvinceOptions();
    populateDistrictsForProvince(false);
    provinceSelect.addEventListener("change", () => populateDistrictsForProvince(false));
  }

  document.querySelectorAll("[data-next-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextStep = Number(btn.dataset.nextStep);
      const activePane = document.querySelector(`.wizard-pane[data-pane="${currentStep}"]`);
      if (activePane) {
        const fields = Array.from(activePane.querySelectorAll("input, select"));
        for (const field of fields) {
          if (field === cityTownSelect) {
            field.value = field.value.trim();
          }
          if (!field.disabled && !field.checkValidity()) {
            field.reportValidity();
            return;
          }
        }
      }
      goToStep(nextStep);
    });
  });

  document.querySelectorAll("[data-prev-step]").forEach((btn) => {
    btn.addEventListener("click", () => goToStep(Number(btn.dataset.prevStep)));
  });

  // Real File Selection Feedback for Photo Cards
  function syncUploadCardTexts() {
    document.querySelectorAll("[data-upload-card]").forEach((card) => {
      const fileInput = card.querySelector('input[type="file"]');
      const labelSpan = card.querySelector("span");
      const defaultKey = card.getAttribute("data-default-key") || "";
      const file = fileInput && fileInput.files && fileInput.files[0];
      if (file) {
        card.classList.add("is-uploaded");
        if (labelSpan) labelSpan.textContent = t("reg.selectedFile", { name: file.name });
      } else {
        card.classList.remove("is-uploaded");
        if (labelSpan && defaultKey) labelSpan.textContent = t(defaultKey);
      }
    });
  }

  document.querySelectorAll("[data-upload-card]").forEach((card) => {
    const fileInput = card.querySelector('input[type="file"]');
    if (!fileInput) return;
    fileInput.addEventListener("change", syncUploadCardTexts);
  });

  // Password Visibility Toggle
  function syncPasswordToggleLabels() {
    document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
      const input = document.getElementById(btn.dataset.togglePw);
      const isVisible = input && input.type !== "password";
      btn.textContent = isVisible ? t("reg.hide") : t("reg.show");
    });
  }

  document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.dataset.togglePw);
      if (!input) return;
      const isHidden = input.type === "password";
      input.type = isHidden ? "text" : "password";
      syncPasswordToggleLabels();
    });
  });

  if (i18n) {
    i18n.onChange(() => {
      translateProvinceOptions();
      populateDistrictsForProvince(true);
      syncUploadCardTexts();
      syncPasswordToggleLabels();
      const label = document.getElementById("wizardStepLabel");
      if (label) label.textContent = t(STEP_TITLE_KEYS[currentStep] || "reg.step1Label");
    });
  }

  // Submit Registration -> Registration Submitted View
  const form = document.getElementById("driverRegForm");
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const pw = document.getElementById("accountPassword");
      const confirmPw = document.getElementById("accountConfirmPassword");
      const terms = document.getElementById("termsAgreeCheck");

      if (pw && !pw.checkValidity()) {
        pw.reportValidity();
        return;
      }
      if (confirmPw && pw && confirmPw.value !== pw.value) {
        confirmPw.setCustomValidity(t("reg.errPasswordMismatch"));
        confirmPw.reportValidity();
        confirmPw.setCustomValidity("");
        return;
      }
      if (terms && !terms.checked) {
        terms.setCustomValidity(t("reg.errAgreeTerms"));
        terms.reportValidity();
        terms.setCustomValidity("");
        return;
      }

      if (wizardView) wizardView.style.display = "none";
      if (successView) successView.style.display = "block";
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
})();
