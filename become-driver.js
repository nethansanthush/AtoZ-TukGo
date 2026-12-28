/* ==========================================================================
   AtoZ TukGo — Become a Driver Multi-Step Registration Script
   ========================================================================== */

(() => {
  "use strict";

  const i18n = window.AtoZI18n;
  const vehicleApi = window.AtoZVehicleTypes;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);
  const tProvince = (name) => (i18n ? i18n.tProvince(name) : name);
  const tDistrict = (name) => (i18n ? i18n.tDistrict(name) : name);
  const tDsDivision = (name) => (i18n ? i18n.tDsDivision(name) : name);
  const tTown = (name) => (i18n ? i18n.tTown(name) : name);
  const formatVehicleDisplay = (code) =>
    vehicleApi ? vehicleApi.formatVehicleDisplay(code, t) : String(code || "Three Wheel / Tuk");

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

  const locApi = window.AtoZSriLankaLocations || null;
  const provinceSelect = document.getElementById("provinceSelect");
  const districtSelect = document.getElementById("districtSelect");
  const dsDivisionSelect = document.getElementById("dsDivisionSelect");
  const townSelect = document.getElementById("townSelect");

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

  function populateTownsForDsDivision(preserveSelection = false) {
    if (!provinceSelect || !districtSelect || !dsDivisionSelect || !townSelect) return;
    const prevTown = preserveSelection ? townSelect.value : "";
    const province = provinceSelect.value;
    const district = districtSelect.value;
    const dsDivision = dsDivisionSelect.value;
    const towns = locApi ? locApi.getTowns(province, district, dsDivision) : [];

    townSelect.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = t("reg.selectTown");
    townSelect.appendChild(placeholder);

    towns.forEach((town) => {
      const opt = document.createElement("option");
      opt.value = town;
      opt.textContent = tTown(town);
      townSelect.appendChild(opt);
    });

    townSelect.disabled = towns.length === 0;
    townSelect.value = preserveSelection && towns.includes(prevTown) ? prevTown : "";
  }

  function populateDsDivisionsForDistrict(preserveSelection = false) {
    if (!provinceSelect || !districtSelect || !dsDivisionSelect) return;
    const prevDs = preserveSelection ? dsDivisionSelect.value : "";
    const province = provinceSelect.value;
    const district = districtSelect.value;
    const dsDivisions = locApi ? locApi.getDsDivisions(province, district) : [];

    dsDivisionSelect.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = t("reg.selectDsDivision");
    dsDivisionSelect.appendChild(placeholder);

    dsDivisions.forEach((ds) => {
      const opt = document.createElement("option");
      opt.value = ds;
      opt.textContent = tDsDivision(ds);
      dsDivisionSelect.appendChild(opt);
    });

    dsDivisionSelect.disabled = dsDivisions.length === 0;
    dsDivisionSelect.value = preserveSelection && dsDivisions.includes(prevDs) ? prevDs : "";
    populateTownsForDsDivision(preserveSelection);
  }

  function populateDistrictsForProvince(preserveSelection = false) {
    if (!provinceSelect || !districtSelect) return;
    const prevDistrict = preserveSelection ? districtSelect.value : "";
    const province = provinceSelect.value;
    const districts = locApi ? locApi.getDistricts(province) : [];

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
    populateDsDivisionsForDistrict(preserveSelection);
  }

  if (provinceSelect && districtSelect && dsDivisionSelect && townSelect) {
    translateProvinceOptions();
    populateDistrictsForProvince(false);
    provinceSelect.addEventListener("change", () => populateDistrictsForProvince(false));
    districtSelect.addEventListener("change", () => populateDsDivisionsForDistrict(false));
    dsDivisionSelect.addEventListener("change", () => populateTownsForDsDivision(false));
  }

  document.querySelectorAll("[data-next-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextStep = Number(btn.dataset.nextStep);
      const activePane = document.querySelector(`.wizard-pane[data-pane="${currentStep}"]`);
      if (activePane) {
        const fields = Array.from(activePane.querySelectorAll("input, select"));
        for (const field of fields) {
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

  let isSubmitting = false;
  let submittedAppId = "";
  let submittedVehicleType = "";

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error(t("reg.fileReadFailed")));
      reader.readAsDataURL(file);
    });
  }

  async function readCompressedImageFile(fileInput) {
    const file = fileInput && fileInput.files && fileInput.files[0];
    if (!file) return null;
    const rawDataUrl = await readFileAsDataUrl(file);
    if (!rawDataUrl) return null;

    if (typeof Image === "undefined") {
      return rawDataUrl;
    }

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 360;
          const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round((img.width || maxDim) * scale));
          canvas.height = Math.max(1, Math.round((img.height || maxDim) * scale));
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL("image/jpeg", 0.78));
            return;
          }
        } catch {
          // Fall back to original Data URL
        }
        resolve(rawDataUrl);
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    });
  }

  function renderSubmittedAppId() {
    const box = document.getElementById("submittedAppIdBox");
    if (box) {
      if (submittedAppId) {
        box.textContent = `${t("reg.appIdPrefix")} ${submittedAppId}`;
        box.style.display = "inline-block";
      } else {
        box.textContent = "";
        box.style.display = "none";
      }
    }
    const vehBox = document.getElementById("submittedVehicleTypeBox");
    if (vehBox) {
      if (submittedVehicleType) {
        vehBox.textContent = `${t("vehicle.label")}: ${formatVehicleDisplay(submittedVehicleType)}`;
        vehBox.style.display = "inline-block";
      } else {
        vehBox.textContent = "";
        vehBox.style.display = "none";
      }
    }
  }

  if (i18n) {
    i18n.onChange(() => {
      translateProvinceOptions();
      populateDistrictsForProvince(true);
      syncUploadCardTexts();
      renderSubmittedAppId();
      const label = document.getElementById("wizardStepLabel");
      if (label) label.textContent = t(STEP_TITLE_KEYS[currentStep] || "reg.step1Label");
      const submitBtn = document.getElementById("submitRegBtn");
      if (submitBtn) {
        submitBtn.textContent = isSubmitting ? t("reg.submittingBtn") : t("reg.submitBtn");
      }
    });
  }

  // Submit Registration -> Real Backend POST /api/drivers/register
  const form = document.getElementById("driverRegForm");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSubmitting) return;

      const terms = document.getElementById("termsAgreeCheck");
      const submitErr = document.getElementById("regSubmitError");
      const submitBtn = document.getElementById("submitRegBtn");

      if (submitErr) {
        submitErr.textContent = "";
        submitErr.style.display = "none";
      }

      if (terms && !terms.checked) {
        terms.setCustomValidity(t("reg.errAgreeTerms"));
        terms.reportValidity();
        terms.setCustomValidity("");
        return;
      }

      const payload = {
        fullName: document.getElementById("fullName")?.value?.trim() || "",
        nic: document.getElementById("nicNumber")?.value?.trim() || "",
        phone: document.getElementById("phoneNumber")?.value?.trim() || "",
        whatsapp: document.getElementById("whatsappNumber")?.value?.trim() || "",
        email: document.getElementById("emailOptional")?.value?.trim() || "",
        vehicleReg: document.getElementById("vehicleReg")?.value?.trim() || "",
        vehicle_type: document.getElementById("vehicleType")?.value || "",
        vehicleModel: document.getElementById("vehicleModel")?.value?.trim() || "",
        vehicleColour: document.getElementById("vehicleColour")?.value?.trim() || "",
        province: provinceSelect?.value || "",
        district: districtSelect?.value || "",
        dsDivision: dsDivisionSelect?.value || "",
        town: townSelect?.value || "",
        nearbyAreas: Boolean(document.getElementById("nearbyAreasCheck")?.checked),
        agreeTerms: Boolean(terms?.checked),
      };

      isSubmitting = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = t("reg.submittingBtn");
      }

      try {
        const [driverPhotoDataUrl, vehiclePhotoDataUrl] = await Promise.all([
          readCompressedImageFile(document.getElementById("driverPhotoInput")),
          readCompressedImageFile(document.getElementById("vehiclePhotoInput")),
        ]);
        if (driverPhotoDataUrl) payload.driverPhoto = driverPhotoDataUrl;
        if (vehiclePhotoDataUrl) payload.vehiclePhoto = vehiclePhotoDataUrl;

        const res = await fetch("/api/drivers/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.ok || !data.applicationId) {
          throw new Error(data.error || t("reg.submitFailed"));
        }

        submittedAppId = data.applicationId;
        submittedVehicleType =
          (data.driver && (data.driver.vehicle_type || data.driver.vehicleType)) ||
          payload.vehicle_type;
        try {
          sessionStorage.setItem(
            "atoz_last_driver_application",
            JSON.stringify({
              applicationId: submittedAppId,
              vehicleType: submittedVehicleType,
              updatedAt: Date.now(),
            })
          );
        } catch {
          // ignore storage errors
        }
        renderSubmittedAppId();
        if (wizardView) wizardView.style.display = "none";
        if (successView) successView.style.display = "block";
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (err) {
        if (submitErr) {
          submitErr.textContent = err.message || t("reg.submitFailed");
          submitErr.style.display = "block";
        }
      } finally {
        isSubmitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = t("reg.submitBtn");
        }
      }
    });
  }
})();
