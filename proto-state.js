/* ==========================================================================
   AtoZ TukGo — Shared Visual Prototype State (No Backend / No Database)
   Coordinates Admin Eligibility (Approve/Block/Unblock/Payment) with
   Driver Dashboard Availability and Customer Map Visibility.
   ========================================================================== */

window.AtoZProtoState = (() => {
  "use strict";

  const STORAGE_KEY = "atoz_tukgo_proto_v1";

  const DEFAULT_DRIVERS = [
    {
      id: "nimal",
      appId: "ATG-000124",
      firstName: "Nimal",
      name: "Nimal Perera",
      serviceName: "Nimal Tuk Service",
      phone: "077 412 8821",
      maskedPhone: "077 XXX XXXX",
      whatsapp: "077 412 8821",
      nic: "198812345678",
      vehicleType: "Tuk",
      regNo: "WP ABC-1234",
      model: "Bajaj RE 4S",
      colour: "Green & Black",
      area: "Colombo 07",
      rating: "4.8",
      distance: "300 m away",
      shortDist: "300m",
      meters: 300,
      photo: "assets/driver-nimal.jpg",
      approval: "approved",       // "pending" | "approved" | "rejected"
      availability: "available",  // "offline" | "available" | "coming"
      blocked: false,
      blockReason: "",
      blockedDate: "",
      paymentStatus: "paid",      // "paid" | "due" | "overdue"
      dueDate: "25 December 2026",
    },
    {
      id: "sunil",
      appId: "ATG-000119",
      firstName: "Sunil",
      name: "Sunil Fernando",
      serviceName: "Sunil Tuk Service",
      phone: "071 835 2204",
      maskedPhone: "071 XXX XXXX",
      whatsapp: "071 835 2204",
      nic: "199104512389",
      vehicleType: "Tuk",
      regNo: "WP XYZ-5678",
      model: "Piaggio Ape",
      colour: "Green & Yellow",
      area: "Colombo 03",
      rating: "4.7",
      distance: "550 m away",
      shortDist: "550m",
      meters: 550,
      photo: "assets/driver-nimal.jpg",
      approval: "approved",
      availability: "available",
      blocked: false,
      blockReason: "",
      blockedDate: "",
      paymentStatus: "overdue",
      dueDate: "10 December 2026",
    },
    {
      id: "kasun",
      appId: "ATG-000112",
      firstName: "Kasun",
      name: "Kasun Silva",
      serviceName: "Kasun Tuk Service",
      phone: "076 290 4419",
      maskedPhone: "076 XXX XXXX",
      whatsapp: "076 290 4419",
      nic: "199308745120",
      vehicleType: "Tuk",
      regNo: "WP BQK-7710",
      model: "Bajaj RE 4S",
      colour: "Blue & Black",
      area: "Colombo 05",
      rating: "4.9",
      distance: "900 m away",
      shortDist: "900m",
      meters: 900,
      photo: "assets/driver-nimal.jpg",
      approval: "approved",
      availability: "available",
      blocked: false,
      blockReason: "",
      blockedDate: "",
      paymentStatus: "due",
      dueDate: "22 December 2026",
    },
    {
      id: "amal",
      appId: "ATG-000108",
      firstName: "Amal",
      name: "Amal Jayawardena",
      serviceName: "Amal Tuk Service",
      phone: "075 618 3302",
      maskedPhone: "075 XXX XXXX",
      whatsapp: "075 618 3302",
      nic: "198611234509",
      vehicleType: "Tuk",
      regNo: "WP CAE-4420",
      model: "TVS King",
      colour: "Red & Black",
      area: "Colombo 08",
      rating: "4.6",
      distance: "1.2 km away",
      shortDist: "1.2 km",
      meters: 1200,
      photo: "assets/driver-nimal.jpg",
      approval: "approved",
      availability: "available",
      blocked: false,
      blockReason: "",
      blockedDate: "",
      paymentStatus: "paid",
      dueDate: "25 December 2026",
    },
    {
      id: "ruwan",
      appId: "ATG-000101",
      firstName: "Ruwan",
      name: "Ruwan Bandara",
      serviceName: "Ruwan Tuk Service",
      phone: "072 511 9087",
      maskedPhone: "072 XXX XXXX",
      whatsapp: "072 511 9087",
      nic: "198905412367",
      vehicleType: "Tuk",
      regNo: "WP BHG-2091",
      model: "Bajaj RE",
      colour: "Green & White",
      area: "Colombo 04",
      rating: "4.8",
      distance: "—",
      shortDist: "—",
      meters: 9999,
      photo: "assets/driver-nimal.jpg",
      approval: "approved",
      availability: "offline",
      blocked: false,
      blockReason: "",
      blockedDate: "",
      paymentStatus: "paid",
      dueDate: "25 December 2026",
    },
    {
      id: "kavinda",
      appId: "ATG-000125",
      firstName: "Kavinda",
      name: "Kavinda Perera",
      serviceName: "Kavinda Tuk Service",
      phone: "077 908 1123",
      maskedPhone: "077 XXX XXXX",
      whatsapp: "077 908 1123",
      nic: "199502348712",
      vehicleType: "Tuk",
      regNo: "WP CBE-8812",
      model: "Bajaj RE 4S",
      colour: "Yellow & Black",
      area: "Colombo 06",
      rating: "New",
      distance: "—",
      shortDist: "—",
      meters: 9999,
      photo: "assets/driver-nimal.jpg",
      approval: "pending",
      availability: "offline",
      blocked: false,
      blockReason: "",
      blockedDate: "",
      paymentStatus: "paid",
      dueDate: "25 December 2026",
    },
    {
      id: "saman",
      appId: "ATG-000094",
      firstName: "Saman",
      name: "Saman Kumara",
      serviceName: "Saman Tuk Service",
      phone: "071 344 7765",
      maskedPhone: "071 XXX XXXX",
      whatsapp: "071 344 7765",
      nic: "198501239845",
      vehicleType: "Tuk",
      regNo: "WP AAZ-3104",
      model: "Piaggio Ape",
      colour: "Black",
      area: "Colombo 10",
      rating: "4.5",
      distance: "—",
      shortDist: "—",
      meters: 9999,
      photo: "assets/driver-nimal.jpg",
      approval: "approved",
      availability: "offline",
      blocked: true,
      blockReason: "Payment overdue",
      blockedDate: "16 December 2026",
      paymentStatus: "overdue",
      dueDate: "05 December 2026",
    },
  ];

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_DRIVERS));
  }

  function loadDrivers() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefaults();
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) return cloneDefaults();
      return parsed;
    } catch {
      return cloneDefaults();
    }
  }

  function saveDrivers(drivers) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(drivers));
    } catch {
      // Ignore storage quota errors in private browsing
    }
  }

  function resetDrivers() {
    const fresh = cloneDefaults();
    saveDrivers(fresh);
    return fresh;
  }

  function getDriver(id) {
    return loadDrivers().find((d) => d.id === id) || null;
  }

  function updateDriver(id, patch) {
    const drivers = loadDrivers();
    const idx = drivers.findIndex((d) => d.id === id);
    if (idx === -1) return null;
    drivers[idx] = { ...drivers[idx], ...patch };
    saveDrivers(drivers);
    return drivers[idx];
  }

  // Critical Business Rule: Customer sees ONLY Approved + Unblocked + Available
  function isCustomerVisible(driver) {
    return Boolean(
      driver &&
      driver.approval === "approved" &&
      !driver.blocked &&
      (driver.availability === "available" || driver.availability === "coming")
    );
  }

  return {
    loadDrivers,
    saveDrivers,
    resetDrivers,
    getDriver,
    updateDriver,
    isCustomerVisible,
  };
})();
