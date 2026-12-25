(() => {
  "use strict";

  let deferredInstallPrompt = null;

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

  function setStatus(el, text, isPositive) {
    if (!el) return;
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
      installBtn.textContent = "Installed — Running in App Mode";
      installBtn.disabled = true;
      setStatus(
        statusEl,
        "AtoZ TukGo is already installed and running as a standalone app.",
        true
      );
      if (helpEl) helpEl.style.display = "none";
      return;
    }

    if (deferredInstallPrompt) {
      installBtn.textContent = "Install App";
      installBtn.disabled = false;
      setStatus(
        statusEl,
        "Ready to install. Tap \"Install App\" to add AtoZ TukGo to your Home Screen.",
        true
      );
      if (helpEl) helpEl.style.display = "none";
    } else {
      installBtn.textContent = "Install App";
      installBtn.disabled = false;
    }
  }

  function showManualFallbackHelp() {
    const statusEl = document.getElementById("pwaInstallStatus");
    const helpEl = document.getElementById("pwaInstallHelp");
    if (isIosBrowser()) {
      setStatus(
        statusEl,
        "Use Safari's Share menu and tap \"Add to Home Screen\" to install AtoZ TukGo.",
        false
      );
    } else {
      setStatus(
        statusEl,
        "Your browser did not open an automatic install prompt. Follow the \"Add to Home screen\" steps below in Chrome.",
        false
      );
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
      installBtn.textContent = "AtoZ TukGo Installed";
      installBtn.disabled = true;
    }
    setStatus(
      statusEl,
      "AtoZ TukGo was added to your Home Screen. Open it anytime from your Home Screen.",
      true
    );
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
              "Installing AtoZ TukGo to your Home Screen...",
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
})();
