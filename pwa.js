(() => {
  "use strict";

  const t = (key, vars) => (window.AtoZI18n ? window.AtoZI18n.t(key, vars) : key);
  let deferredInstallPrompt = null;
  let lastStatusKey = "";
  let lastStatusPositive = false;

  function isStandaloneMode() {
    return (
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true
    );
  }

  function isNativeAndroidApp() {
    return Boolean(window.AtoZAndroidDriver);
  }

  function isIosBrowser() {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent || "");
  }

  function setStatus(el, keyOrText, isPositive, isKey = false) {
    if (!el) return;
    lastStatusKey = isKey ? keyOrText : "";
    lastStatusPositive = isPositive;
    const text = isKey ? t(keyOrText) : keyOrText;
    el.textContent = text;
    el.style.display = text ? "block" : "none";
    if (isPositive) {
      el.style.background = "var(--green-soft)";
      el.style.borderColor = "var(--green-border)";
      el.style.color = "var(--green-darker)";
    } else {
      el.style.background = "var(--surface-muted)";
      el.style.borderColor = "var(--border)";
      el.style.color = "var(--slate-700)";
    }
  }

  function updateInstallUi() {
    const installBtn = document.getElementById("installPwaBtn");
    const statusEl = document.getElementById("pwaInstallStatus");
    const helpEl = document.getElementById("pwaInstallHelp");
    if (!installBtn) return;

    if (isStandaloneMode()) {
      installBtn.textContent = t("pwa.installedAppMode");
      installBtn.disabled = true;
      setStatus(statusEl, "pwa.alreadyStandalone", true, true);
      if (helpEl) helpEl.style.display = "none";
      return;
    }

    if (deferredInstallPrompt) {
      installBtn.textContent = t("pwa.installBtn");
      installBtn.disabled = false;
      setStatus(statusEl, "pwa.readyToInstall", true, true);
      if (helpEl) helpEl.style.display = "none";
    } else {
      installBtn.textContent = t("pwa.installBtn");
      installBtn.disabled = false;
      if (lastStatusKey) {
        setStatus(statusEl, lastStatusKey, lastStatusPositive, true);
      }
    }
  }

  function showManualFallbackHelp() {
    const statusEl = document.getElementById("pwaInstallStatus");
    const helpEl = document.getElementById("pwaInstallHelp");
    if (isIosBrowser()) {
      setStatus(statusEl, "pwa.safariHelp", false, true);
    } else {
      setStatus(statusEl, "pwa.chromeHelpStatus", false, true);
    }
    if (helpEl) helpEl.style.display = "block";
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    updateInstallUi();
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    const installBtn = document.getElementById("installPwaBtn");
    const statusEl = document.getElementById("pwaInstallStatus");
    const helpEl = document.getElementById("pwaInstallHelp");
    if (installBtn) {
      installBtn.textContent = t("pwa.installedDoneBtn");
      installBtn.disabled = true;
    }
    setStatus(statusEl, "pwa.installedSuccess", true, true);
    if (helpEl) helpEl.style.display = "none";
  });

  if (
    "serviceWorker" in navigator &&
    !isNativeAndroidApp() &&
    (window.location.protocol === "https:" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "localhost")
  ) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).catch(() => {});
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    const installBtn = document.getElementById("installPwaBtn");
    if (!installBtn) return;

    updateInstallUi();

    installBtn.addEventListener("click", async () => {
      if (isStandaloneMode()) {
        updateInstallUi();
        return;
      }

      if (deferredInstallPrompt && typeof deferredInstallPrompt.prompt === "function") {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        try {
          await promptEvent.prompt();
          const choice = await promptEvent.userChoice;
          if (choice && choice.outcome === "accepted") {
            setStatus(
              document.getElementById("pwaInstallStatus"),
              "pwa.installing",
              true,
              true
            );
          } else {
            showManualFallbackHelp();
          }
        } catch {
          showManualFallbackHelp();
        }
        return;
      }

      showManualFallbackHelp();
    });
  });

  if (window.AtoZI18n) {
    window.AtoZI18n.onChange(() => updateInstallUi());
  }
})();
