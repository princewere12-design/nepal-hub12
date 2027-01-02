/* CloudRig Built-In On-Screen Controller for moonlight-web (v3.9)
 * Default: Moonlight Classic (clean translucent monochrome frosted circles
 * matching the official Moonlight Android built-in controller layout).
 * Optional style toggle: PlayStation DualSense symbols (△ ○ ✕ □).
 *
 * Input reliability guarantees:
 *  - Window-level Touch Events keyed by touch.identifier (never drops on
 *    Android Chrome / iOS Safari lostpointercapture after 1-2s holds).
 *  - Generous floating stick capture zone so thumbs never miss or slip off.
 *  - Multi-touch safe: releasing/cancelling another finger NEVER drops a
 *    held joystick or trigger.
 *  - True radial dead-zone with smooth linear rescaling & sensitivity curve.
 *  - Separate mouse/pen Pointer Event path (zero double-firing).
 *  - Safe release on blur, visibilitychange, pagehide, exit, or reset.
 *  - Clean postMessage bridge with CloudRig's single floating arrow overlay.
 */
(function () {
  "use strict";

  const IS_EMBEDDED = (function () {
    try {
      return window.self !== window.top;
    } catch (_) {
      return true;
    }
  })();

  const ALLOWED_ORIGINS = new Set([
    window.location.origin,
    "https://nepal-hub12.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ]);

  const STORAGE_KEY_SETTINGS = "cr_controller_settings_v3";
  const DEFAULT_SETTINGS = {
    mode: "auto", // "auto" | "touch" | "physical" | "kbm"
    style: "moonlight", // "moonlight" | "dualsense"
    scale: 1.0, // 0.75 - 1.35
    opacity: 0.65, // 0.25 - 1.0
    sensitivity: 1.0, // 0.5 - 1.6
    deadzone: 0.08, // 0.04 - 0.25
    vibration: true,
    mapping: "standard", // "standard" | "swap_xo" | "swap_triggers" | "swap_sticks"
  };

  const isTouchCapable =
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia("(pointer: coarse)").matches;

  const isIOS =
    /iPhone|iPad|iPod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const hasMSE = typeof window.MediaSource === "function";
  const needsWebRTC = isIOS || !hasMSE;

  const URL_PARAMS = (function () {
    try {
      return new URLSearchParams(window.location.search || "");
    } catch (_) {
      return new URLSearchParams();
    }
  })();

  const MIGRATION_KEY_V34 = "cr_ml_v34_migrated";
  const MIGRATION_KEY_V38 = "cr_ml_v38_migrated";
  const MIGRATION_KEY_V39 = "cr_ml_v39_migrated";
  const STORAGE_KEY_FIT = "cr_video_fit_v1";

  function applyVideoFit(mode) {
    const clean = mode === "fill" || mode === "stretch" ? mode : "fit";
    try {
      if (document.body) {
        document.body.setAttribute("data-video-fit", clean);
      }
      localStorage.setItem(STORAGE_KEY_FIT, clean);
    } catch (_) {}
    return clean;
  }

  function loadInitialVideoFit() {
    const param = URL_PARAMS.get("fit");
    if (param === "fit" || param === "fill" || param === "stretch") return param;
    try {
      const saved = localStorage.getItem(STORAGE_KEY_FIT);
      if (saved === "fit" || saved === "fill" || saved === "stretch") return saved;
    } catch (_) {}
    return "fit";
  }

  let currentVideoFit = loadInitialVideoFit();

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (raw) {
        return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
      }
    } catch (_) {}
    return Object.assign({}, DEFAULT_SETTINGS);
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
    } catch (_) {}
  }

  let settings = loadSettings();

  function applyMoonlightSettings(qualityPreset, rendererMode, transportMode, fpsOverride, codecOverride) {
    try {
      const raw = localStorage.getItem("mlSettings");
      let current = {};
      try {
        const parsed = raw ? JSON.parse(raw) : {};
        if (parsed && typeof parsed === "object") current = parsed;
      } catch (_) {
        localStorage.removeItem("mlSettings");
      }
      const next = Object.assign({}, current);

      // Hide moonlight's sidebar toggle when embedded inside CloudRig's iframe
      if (IS_EMBEDDED) next.hideSidebarButton = true;

      // Sanitize any invalid/null values that could make moonlight-web report
      // "video stream: null" or fail to create a video renderer.
      if (!next.videoCodec || typeof next.videoCodec !== "string") {
        next.videoCodec = "h264";
      }
      if (!next.fps || typeof next.fps !== "number" || next.fps < 15) {
        next.fps = 60;
      }
      if (!next.bitrate || typeof next.bitrate !== "number" || next.bitrate < 500) {
        next.bitrate = 10000;
      }
      if (
        !next.videoSize ||
        !["720p", "1080p", "1440p", "4k", "native", "custom"].includes(next.videoSize)
      ) {
        next.videoSize = "1080p";
      }
      if (
        !next.videoSizeCustom ||
        typeof next.videoSizeCustom.width !== "number" ||
        typeof next.videoSizeCustom.height !== "number" ||
        next.videoSizeCustom.width < 320 ||
        next.videoSizeCustom.height < 240
      ) {
        next.videoSizeCustom = { width: 1920, height: 1080 };
      }

      // One-time v3.4 upgrade
      let alreadyMigrated = false;
      try {
        alreadyMigrated = localStorage.getItem(MIGRATION_KEY_V34) === "1";
      } catch (_) {}
      if (!alreadyMigrated) {
        if (!qualityPreset && next.videoSize === "720p" && next.bitrate === 8000) {
          next.videoSize = "1080p";
          next.videoSizeCustom = { width: 1920, height: 1080 };
          next.bitrate = 10000;
          next.fps = 60;
          next.videoCodec = "h264";
        }
        if (needsWebRTC && (!transportMode || transportMode === "websocket")) {
          next.dataTransport = "webrtc";
          next.forceVideoElementRenderer = true;
          next.canvasRenderer = false;
          next.videoCodec = "h264";
        }
        try {
          localStorage.setItem(MIGRATION_KEY_V34, "1");
        } catch (_) {}
      }

      // One-time v3.9 fix: restore "websocket" default on Desktop/Android so
      // streams connect in ~1s instead of hanging on WebRTC ICE candidates when
      // router UDP 50700-50750 port forwarding isn't enabled yet.
      let migrated39 = false;
      try {
        migrated39 = localStorage.getItem(MIGRATION_KEY_V39) === "1";
      } catch (_) {}
      if (!migrated39) {
        if (!needsWebRTC && (!transportMode || transportMode === "auto") && next.dataTransport === "auto") {
          next.dataTransport = "websocket";
        }
        try {
          localStorage.setItem(MIGRATION_KEY_V39, "1");
        } catch (_) {}
      }

      // Transport selection:
      //  - Apple WebKit (iPhone Safari / Chrome / Nexus+) lacks MediaSource ->
      //    always prefer WebRTC + native <video> hardware decoding.
      //  - Desktop/Android default to "websocket" for instant ~1s connect across
      //    every network (Wi-Fi, 4G/5G, Cloudflare Tunnel) with zero ICE stall!
      if (transportMode && ["websocket", "auto", "webrtc"].includes(transportMode)) {
        next.dataTransport = transportMode;
      } else if (needsWebRTC) {
        if (!next.dataTransport || next.dataTransport === "auto" || next.dataTransport === "websocket") {
          next.dataTransport = "webrtc";
        }
      } else if (!next.dataTransport) {
        next.dataTransport = "websocket";
      }

      if (typeof next.hdr !== "boolean") next.hdr = false;
      if (typeof next.forceVideoElementRenderer !== "boolean") {
        next.forceVideoElementRenderer = false;
      }
      if (typeof next.canvasRenderer !== "boolean") {
        next.canvasRenderer = false;
      }

      if (qualityPreset === "low_latency") {
        next.bitrate = 5000;
        next.fps = 60;
        next.videoSize = "720p";
        next.videoSizeCustom = { width: 1280, height: 720 };
        next.hdr = false;
        next.canvasVsync = false;
      } else if (qualityPreset === "balanced") {
        next.bitrate = 8000;
        next.fps = 60;
        next.videoSize = "720p";
        next.videoSizeCustom = { width: 1280, height: 720 };
        next.hdr = false;
        next.canvasVsync = false;
      } else if (qualityPreset === "hd") {
        next.bitrate = 16000;
        next.fps = 60;
        next.videoSize = "1080p";
        next.videoSizeCustom = { width: 1920, height: 1080 };
        next.hdr = false;
        next.canvasVsync = false;
      }

      if (fpsOverride === 60 || fpsOverride === 120) {
        next.fps = fpsOverride;
      }
      if (codecOverride === "h264" || codecOverride === "h265") {
        next.videoCodec = needsWebRTC && codecOverride === "h265" ? "h264" : codecOverride;
      }

      // Renderer selection
      if (next.dataTransport === "webrtc" && needsWebRTC && rendererMode !== "canvas") {
        next.forceVideoElementRenderer = true;
        next.canvasRenderer = false;
        next.videoCodec = "h264";
        next.hdr = false;
      } else if (rendererMode === "video" && next.dataTransport !== "websocket") {
        next.forceVideoElementRenderer = true;
        next.canvasRenderer = false;
      } else if (rendererMode === "canvas") {
        next.forceVideoElementRenderer = false;
        next.canvasRenderer = true;
      } else if (rendererMode === "auto" || next.dataTransport === "websocket") {
        next.forceVideoElementRenderer = false;
        next.canvasRenderer = false;
      }

      // Always keep lowest-latency input polling (every rAF frame) & zero VSync delay
      next.canvasVsync = false;
      next.controllerConfig = Object.assign({}, next.controllerConfig || {}, {
        sendIntervalOverride: null,
      });

      localStorage.setItem("mlSettings", JSON.stringify(next));
    } catch (_) {}
  }

  // Apply URL parameters BEFORE stream.js reads localStorage.mlSettings!
  const initialTransportParam = URL_PARAMS.get("dataTransport");
  const initialQualityParam = URL_PARAMS.get("quality");
  const initialRendererParam = URL_PARAMS.get("renderer");
  const initialFpsParam = Number(URL_PARAMS.get("fps"));
  const initialCodecParam = URL_PARAMS.get("codec");
  applyMoonlightSettings(
    initialQualityParam && ["low_latency", "balanced", "hd"].includes(initialQualityParam)
      ? initialQualityParam
      : null,
    initialRendererParam && ["auto", "video", "canvas"].includes(initialRendererParam)
      ? initialRendererParam
      : null,
    initialTransportParam && ["websocket", "auto", "webrtc"].includes(initialTransportParam)
      ? initialTransportParam
      : null,
    initialFpsParam === 60 || initialFpsParam === 120 ? initialFpsParam : null,
    initialCodecParam === "h264" || initialCodecParam === "h265" ? initialCodecParam : null
  );

  let physicalGamepadName = null;
  let physicalConnected = false;

  const origGetGamepads =
    typeof navigator.getGamepads === "function"
      ? navigator.getGamepads.bind(navigator)
      : function () {
          return [null, null, null, null];
        };

  function scanPhysicalGamepads() {
    let found = null;
    try {
      const raw = origGetGamepads();
      if (raw) {
        for (let i = 0; i < raw.length; i++) {
          const g = raw[i];
          if (g && g.connected && String(g.id || "").indexOf("CloudRig") === -1) {
            found = g;
            break;
          }
        }
      }
    } catch (_) {}
    physicalConnected = Boolean(found);
    physicalGamepadName = found ? String(found.id || "Bluetooth Controller") : null;
    return found;
  }

  function isVirtualActive() {
    if (settings.mode === "touch") return true;
    if (settings.mode === "physical" || settings.mode === "kbm") return false;
    return isTouchCapable && !physicalConnected;
  }

  const rawButtons = Array.from({ length: 17 }, function () {
    return { pressed: false, touched: false, value: 0 };
  });
  const mappedButtons = Array.from({ length: 17 }, function () {
    return { pressed: false, touched: false, value: 0 };
  });
  const rawAxes = [0, 0, 0, 0];
  const mappedAxes = [0, 0, 0, 0];

  let lastTimestamp = performance.now();
  let virtualSlot = null;
  let virtualAnnounced = false;

  const hapticActuator = {
    type: "dual-rumble",
    effects: ["dual-rumble"],
    playEffect: function (_type, params) {
      try {
        if (settings.vibration && navigator.vibrate && params) {
          const strength = Math.max(params.strongMagnitude || 0, params.weakMagnitude || 0);
          if (strength > 0.12) {
            navigator.vibrate(Math.min(120, Math.round((params.duration || 60) * strength)));
          }
        }
      } catch (_) {}
      return Promise.resolve("complete");
    },
    reset: function () {
      try {
        if (navigator.vibrate) navigator.vibrate(0);
      } catch (_) {}
      return Promise.resolve("complete");
    },
  };

  function applyMapping() {
    for (let i = 0; i < 17; i++) {
      mappedButtons[i].pressed = rawButtons[i].pressed;
      mappedButtons[i].touched = rawButtons[i].touched;
      mappedButtons[i].value = rawButtons[i].value;
    }

    if (settings.mapping === "swap_xo") {
      const tmp = { p: rawButtons[0].pressed, t: rawButtons[0].touched, v: rawButtons[0].value };
      mappedButtons[0].pressed = rawButtons[1].pressed;
      mappedButtons[0].touched = rawButtons[1].touched;
      mappedButtons[0].value = rawButtons[1].value;
      mappedButtons[1].pressed = tmp.p;
      mappedButtons[1].touched = tmp.t;
      mappedButtons[1].value = tmp.v;
    } else if (settings.mapping === "swap_triggers") {
      mappedButtons[4].pressed = rawButtons[6].pressed;
      mappedButtons[4].touched = rawButtons[6].touched;
      mappedButtons[4].value = rawButtons[6].value;
      mappedButtons[6].pressed = rawButtons[4].pressed;
      mappedButtons[6].touched = rawButtons[4].touched;
      mappedButtons[6].value = rawButtons[4].value;

      mappedButtons[5].pressed = rawButtons[7].pressed;
      mappedButtons[5].touched = rawButtons[7].touched;
      mappedButtons[5].value = rawButtons[7].value;
      mappedButtons[7].pressed = rawButtons[5].pressed;
      mappedButtons[7].touched = rawButtons[5].touched;
      mappedButtons[7].value = rawButtons[5].value;
    }

    if (settings.mapping === "swap_sticks") {
      mappedAxes[0] = rawAxes[2];
      mappedAxes[1] = rawAxes[3];
      mappedAxes[2] = rawAxes[0];
      mappedAxes[3] = rawAxes[1];
    } else {
      mappedAxes[0] = rawAxes[0];
      mappedAxes[1] = rawAxes[1];
      mappedAxes[2] = rawAxes[2];
      mappedAxes[3] = rawAxes[3];
    }
  }

  function hasActiveInput() {
    for (let i = 0; i < 17; i++) {
      if (rawButtons[i].pressed) return true;
    }
    return (
      Math.abs(rawAxes[0]) > 0.001 ||
      Math.abs(rawAxes[1]) > 0.001 ||
      Math.abs(rawAxes[2]) > 0.001 ||
      Math.abs(rawAxes[3]) > 0.001
    );
  }

  const virtualSnapshot = {
    id: "Xbox 360 Controller (CloudRig Built-in Virtual)",
    index: 0,
    connected: true,
    timestamp: lastTimestamp,
    mapping: "standard",
    axes: mappedAxes,
    buttons: mappedButtons,
    vibrationActuator: hapticActuator,
    hapticActuators: [hapticActuator],
  };

  const cachedList = [null, null, null, null];

  function getStableVirtualSnapshot() {
    applyMapping();
    if (hasActiveInput()) lastTimestamp = performance.now();
    virtualSnapshot.index = virtualSlot === null ? 0 : virtualSlot;
    virtualSnapshot.timestamp = lastTimestamp;
    return virtualSnapshot;
  }

  function patchedGetGamepads() {
    const raw = origGetGamepads();
    cachedList[0] = null;
    cachedList[1] = null;
    cachedList[2] = null;
    cachedList[3] = null;

    let anyPhysical = false;
    let physName = null;

    if (raw) {
      const len = Math.min(4, raw.length);
      for (let i = 0; i < len; i++) {
        const g = raw[i];
        if (g && g.connected && String(g.id || "").indexOf("CloudRig") === -1) {
          cachedList[i] = g;
          if (!anyPhysical) {
            anyPhysical = true;
            physName = String(g.id || "Bluetooth Controller");
          }
        }
      }
    }

    if (anyPhysical !== physicalConnected || physName !== physicalGamepadName) {
      physicalConnected = anyPhysical;
      physicalGamepadName = physName;
      syncVisibility();
      notifyParentStatus();
    }

    if (isVirtualActive()) {
      if (virtualSlot === null || cachedList[virtualSlot]) {
        const freeIdx = cachedList.findIndex(function (g) { return !g; });
        virtualSlot = freeIdx !== -1 ? freeIdx : 0;
      }
      if (!cachedList[virtualSlot]) {
        cachedList[virtualSlot] = getStableVirtualSnapshot();
      }
    }

    return cachedList;
  }

  try {
    Object.defineProperty(navigator, "getGamepads", {
      value: patchedGetGamepads,
      configurable: true,
      writable: true,
    });
  } catch (_) {
    try {
      navigator.getGamepads = patchedGetGamepads;
    } catch (_2) {}
  }

  function dispatchGamepadEvent(type) {
    try {
      const evt = new Event(type);
      const snap =
        type === "gamepadconnected"
          ? getStableVirtualSnapshot()
          : {
              id: virtualSnapshot.id,
              index: virtualSlot === null ? 0 : virtualSlot,
              connected: false,
              timestamp: performance.now(),
              mapping: "standard",
              axes: [0, 0, 0, 0],
              buttons: mappedButtons,
            };
      Object.defineProperty(evt, "gamepad", { value: snap });
      window.dispatchEvent(evt);
    } catch (_) {}
  }

  function announceVirtualIfNeeded(forceReannounce) {
    const active = isVirtualActive();
    if (active && (!virtualAnnounced || forceReannounce)) {
      patchedGetGamepads();
      dispatchGamepadEvent("gamepadconnected");
      virtualAnnounced = true;
    } else if (!active && virtualAnnounced) {
      resetAllInputs();
      dispatchGamepadEvent("gamepaddisconnected");
      virtualAnnounced = false;
    }
  }

  function setButton(idx, pressed, value) {
    const b = rawButtons[idx];
    if (!b) return;
    const v = pressed ? (value !== undefined ? value : 1) : 0;
    if (b.pressed !== pressed || b.value !== v) {
      b.pressed = pressed;
      b.touched = pressed;
      b.value = v;
      lastTimestamp = performance.now();
    }
  }

  function setRadialAxis(xIdx, yIdx, normX, normY) {
    const dzRaw = Number(settings.deadzone);
    const sensRaw = Number(settings.sensitivity);
    const dz = Number.isFinite(dzRaw) ? Math.max(0.02, Math.min(0.3, dzRaw)) : 0.08;
    const sens = Number.isFinite(sensRaw) ? Math.max(0.5, Math.min(1.6, sensRaw)) : 1.0;
    const nx = Number.isFinite(normX) ? normX : 0;
    const ny = Number.isFinite(normY) ? normY : 0;
    const mag = Math.hypot(nx, ny);

    let fx = 0;
    let fy = 0;

    if (mag > dz) {
      const scaled = Math.min(1, ((mag - dz) / (1 - dz)) * sens);
      const ux = nx / mag;
      const uy = ny / mag;
      fx = Math.max(-1, Math.min(1, ux * scaled));
      fy = Math.max(-1, Math.min(1, uy * scaled));
    }

    if (rawAxes[xIdx] !== fx || rawAxes[yIdx] !== fy) {
      rawAxes[xIdx] = fx;
      rawAxes[yIdx] = fy;
      lastTimestamp = performance.now();
    }
  }

  function tapHaptic(ms) {
    try {
      if (settings.vibration && navigator.vibrate) navigator.vibrate(ms || 8);
    } catch (_) {}
  }

  const visualResets = [];

  function resetAllInputs() {
    for (let i = 0; i < rawButtons.length; i++) {
      rawButtons[i].pressed = false;
      rawButtons[i].touched = false;
      rawButtons[i].value = 0;
    }
    rawAxes[0] = 0;
    rawAxes[1] = 0;
    rawAxes[2] = 0;
    rawAxes[3] = 0;
    lastTimestamp = performance.now();
    for (let i = 0; i < visualResets.length; i++) {
      try { visualResets[i](); } catch (_) {}
    }
  }

  function touchListContains(touchList, id) {
    if (!touchList) return false;
    for (let i = 0; i < touchList.length; i++) {
      if (touchList[i].identifier === id) return true;
    }
    return false;
  }

  function bindButton(el, btnIndex, isTrigger) {
    const activeTouches = new Set();
    const activeMouse = new Set();

    const sync = function () {
      const pressed = activeTouches.size > 0 || activeMouse.size > 0;
      el.classList.toggle("pressed", pressed);
      setButton(btnIndex, pressed, isTrigger ? 1.0 : 1);
    };

    visualResets.push(function () {
      activeTouches.clear();
      activeMouse.clear();
      el.classList.remove("pressed");
    });

    // Also ensure button taps re-announce virtual pad if stream.js booted late
    el.addEventListener("touchstart", function (e) {
      e.preventDefault();
      e.stopPropagation();
      announceVirtualIfNeeded(true);
      for (let i = 0; i < e.changedTouches.length; i++) {
        activeTouches.add(e.changedTouches[i].identifier);
      }
      sync();
      tapHaptic(8);
    }, { passive: false });

    const endTouch = function (e) {
      e.preventDefault();
      e.stopPropagation();
      for (let i = 0; i < e.changedTouches.length; i++) {
        activeTouches.delete(e.changedTouches[i].identifier);
      }
      // Safety: also prune any touch IDs no longer present on screen
      if (e.touches) {
        activeTouches.forEach(function (id) {
          if (!touchListContains(e.touches, id)) activeTouches.delete(id);
        });
      }
      sync();
    };
    el.addEventListener("touchend", endTouch, { passive: false });
    el.addEventListener("touchcancel", endTouch, { passive: false });

    el.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "touch") return;
      e.preventDefault();
      e.stopPropagation();
      activeMouse.add(e.pointerId);
      sync();
      tapHaptic(8);
    }, { passive: false });

    window.addEventListener("pointerup", function (e) {
      if (e.pointerType === "touch" || !activeMouse.has(e.pointerId)) return;
      activeMouse.delete(e.pointerId);
      sync();
    });
    window.addEventListener("pointercancel", function (e) {
      if (e.pointerType === "touch" || !activeMouse.has(e.pointerId)) return;
      activeMouse.delete(e.pointerId);
      sync();
    });
  }

  // Unified 8-way Moonlight D-Pad (supports sliding cleanly between directions)
  function bindDpadCluster(dpadEl, btnMap) {
    const activeTouches = new Map();
    let mouseDown = false;
    let mousePos = null;

    const recompute = function () {
      const pressedSet = new Set();
      const rect = dpadEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const minR = rect.width * 0.12;

      const evalPoint = function (x, y) {
        const dx = x - cx;
        const dy = y - cy;
        if (Math.hypot(dx, dy) < minR) return;
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (angle > -67.5 && angle < 67.5) pressedSet.add(15);
        if (angle > 112.5 || angle < -112.5) pressedSet.add(14);
        if (angle > -157.5 && angle < -22.5) pressedSet.add(12);
        if (angle > 22.5 && angle < 157.5) pressedSet.add(13);
      };

      activeTouches.forEach(function (pt) { evalPoint(pt.x, pt.y); });
      if (mouseDown && mousePos) evalPoint(mousePos.x, mousePos.y);

      btnMap.forEach(function (b) {
        const p = pressedSet.has(b.idx);
        b.el.classList.toggle("pressed", p);
        setButton(b.idx, p, 1);
      });
    };

    visualResets.push(function () {
      activeTouches.clear();
      mouseDown = false;
      mousePos = null;
      btnMap.forEach(function (b) { b.el.classList.remove("pressed"); });
    });

    dpadEl.addEventListener("touchstart", function (e) {
      e.preventDefault();
      e.stopPropagation();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
      }
      recompute();
      tapHaptic(6);
    }, { passive: false });

    window.addEventListener("touchmove", function (e) {
      if (activeTouches.size === 0) return;
      let hit = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (activeTouches.has(t.identifier)) {
          activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
          hit = true;
        }
      }
      if (hit) {
        e.preventDefault();
        recompute();
      }
    }, { passive: false });

    const endDpad = function (e) {
      if (activeTouches.size === 0) return;
      let changed = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (activeTouches.delete(e.changedTouches[i].identifier)) changed = true;
      }
      if (changed) recompute();
    };
    window.addEventListener("touchend", endDpad, { passive: false, capture: true });
    window.addEventListener("touchcancel", endDpad, { passive: false, capture: true });

    dpadEl.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "touch") return;
      e.preventDefault();
      e.stopPropagation();
      mouseDown = true;
      mousePos = { x: e.clientX, y: e.clientY };
      recompute();
      tapHaptic(6);
    });
    window.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch" || !mouseDown) return;
      mousePos = { x: e.clientX, y: e.clientY };
      recompute();
    });
    window.addEventListener("pointerup", function (e) {
      if (e.pointerType === "touch" || !mouseDown) return;
      mouseDown = false;
      mousePos = null;
      recompute();
    });
  }

  // Dynamic floating-friendly Moonlight Analog Stick
  // Capture-phase window listeners guarantee neither moonlight-web's Ha()
  // stopPropagation nor adjacent buttons can ever swallow a held joystick drag.
  function findTouchById(touchList, id) {
    if (!touchList) return null;
    for (let i = 0; i < touchList.length; i++) {
      if (touchList[i].identifier === id) return touchList[i];
    }
    return null;
  }

  function bindStick(hitZoneEl, baseEl, nubEl, xAxisIdx, yAxisIdx) {
    let activeTouchId = null;
    let activeMouseId = null;
    let centerX = 0;
    let centerY = 0;
    let maxRadius = 40;
    let visualScale = 1;

    const recalibrate = function (touchX, touchY) {
      const rect = baseEl.getBoundingClientRect();
      const scaleRaw = Number(settings.scale);
      visualScale = Number.isFinite(scaleRaw) && scaleRaw > 0.4 ? scaleRaw : 1;
      const unscaledW = rect.width > 10 ? rect.width / visualScale : 100;
      const baseCx = rect.left + rect.width / 2;
      const baseCy = rect.top + rect.height / 2;
      // Compute travel radius in screen pixels (matches getBoundingClientRect)
      maxRadius = Math.max(24, (rect.width > 10 ? rect.width : unscaledW) * 0.42);
      // Anchor at true ring center when touching inside the stick so pushing to
      // the rim gives an instant 100% (-1.0 / +1.0). Only nudge origin if the
      // thumb started outside the ring inside the outer hit halo.
      const offX = touchX - baseCx;
      const offY = touchY - baseCy;
      const offDist = Math.hypot(offX, offY);
      if (offDist > maxRadius * 1.15) {
        centerX = baseCx + (offX / offDist) * (offDist - maxRadius);
        centerY = baseCy + (offY / offDist) * (offDist - maxRadius);
      } else {
        centerX = baseCx;
        centerY = baseCy;
      }
    };

    const applyClientPoint = function (clientX, clientY) {
      if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
      const dx = clientX - centerX;
      const dy = clientY - centerY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, maxRadius);
      const angle = Math.atan2(dy, dx);
      const px = dist > 0 ? Math.cos(angle) * clamped : 0;
      const py = dist > 0 ? Math.sin(angle) * clamped : 0;

      // Divide visual CSS translate by current scale so the nub stays directly
      // under the thumb at 0.75x - 1.35x button sizes.
      const vx = px / visualScale;
      const vy = py / visualScale;
      nubEl.style.transform =
        "translate3d(" + vx.toFixed(1) + "px, " + vy.toFixed(1) + "px, 0)";
      setRadialAxis(xAxisIdx, yAxisIdx, px / maxRadius, py / maxRadius);
    };

    const releaseStick = function () {
      activeTouchId = null;
      activeMouseId = null;
      baseEl.classList.remove("active");
      nubEl.style.transform = "translate3d(0px, 0px, 0)";
      setRadialAxis(xAxisIdx, yAxisIdx, 0, 0);
    };

    visualResets.push(releaseStick);

    hitZoneEl.addEventListener("touchstart", function (e) {
      e.preventDefault();
      e.stopPropagation();
      announceVirtualIfNeeded(true);
      if (activeTouchId !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      activeTouchId = t.identifier;
      recalibrate(t.clientX, t.clientY);
      baseEl.classList.add("active");
      applyClientPoint(t.clientX, t.clientY);
      tapHaptic(6);
    }, { passive: false });

    const onStickTouchMove = function (e) {
      if (activeTouchId === null) return;
      const t =
        findTouchById(e.changedTouches, activeTouchId) ||
        findTouchById(e.touches, activeTouchId);
      if (!t) return;
      if (e.cancelable) e.preventDefault();
      applyClientPoint(t.clientX, t.clientY);
    };
    window.addEventListener("touchmove", onStickTouchMove, { passive: false, capture: true });

    const onWindowTouchEnd = function (e) {
      if (activeTouchId === null) return;
      if (findTouchById(e.changedTouches, activeTouchId)) {
        releaseStick();
        return;
      }
      // Guard against phantom dropped touches
      if (e.touches && !touchListContains(e.touches, activeTouchId)) {
        releaseStick();
      }
    };
    window.addEventListener("touchend", onWindowTouchEnd, { passive: false, capture: true });
    window.addEventListener("touchcancel", onWindowTouchEnd, { passive: false, capture: true });

    hitZoneEl.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "touch" || activeMouseId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      announceVirtualIfNeeded(true);
      activeMouseId = e.pointerId;
      recalibrate(e.clientX, e.clientY);
      baseEl.classList.add("active");
      applyClientPoint(e.clientX, e.clientY);
    }, { passive: false });

    window.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch" || e.pointerId !== activeMouseId) return;
      if (e.cancelable) e.preventDefault();
      applyClientPoint(e.clientX, e.clientY);
    }, { passive: false, capture: true });

    const onPointerDone = function (e) {
      if (e.pointerType === "touch" || e.pointerId !== activeMouseId) return;
      releaseStick();
    };
    window.addEventListener("pointerup", onPointerDone, { capture: true });
    window.addEventListener("pointercancel", onPointerDone, { capture: true });
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function makeSvg(innerHtml) {
    const span = document.createElement("span");
    span.className = "cr-ps-icon";
    span.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
      innerHtml +
      "</svg>";
    return span;
  }

  let overlayEl = null;
  let toggleBarEl = null;
  let loaderEl = null;
  let refs = {};

  // YouTube-style dark shimmer skeleton loader that hides moonlight-web's
  // technical connection logs ("Waiting for Web Socket to open", ICE, etc.)
  // and fades out automatically once live video starts rendering.
  function buildStreamLoader() {
    if (document.getElementById("cr-stream-loader")) return;
    loaderEl = el("div");
    loaderEl.id = "cr-stream-loader";
    loaderEl.setAttribute("role", "status");
    loaderEl.setAttribute("aria-live", "polite");

    const topBar = el("div", "cr-loader-bar");
    const shimmer = el("div", "cr-loader-shimmer");
    const center = el("div", "cr-loader-center");
    const spinner = el("div", "cr-loader-spinner");
    const title = el("div", "cr-loader-title", "Starting your game...");
    const sub = el("div", "cr-loader-sub", "Preparing low-latency stream");
    const bars = el("div", "cr-loader-bars");
    bars.append(el("div", "cr-loader-ghost w1"), el("div", "cr-loader-ghost w2"));

    const retryBtn = el("button", "cr-loader-retry", "Retry");
    retryBtn.type = "button";
    retryBtn.addEventListener("click", function () {
      window.location.reload();
    });

    center.append(spinner, title, sub, bars, retryBtn);
    loaderEl.append(topBar, shimmer, center);
    document.body.appendChild(loaderEl);

    const startedAt = Date.now();
    let streamReady = false;
    let pollTimer = null;
    let observer = null;

    const hasLiveMedia = function () {
      try {
        const video = document.querySelector("video.video-stream, #root video");
        if (video) {
          // Enforce inline hardware playback & disable AirPlay/remote casting overhead
          if (!video.playsInline) video.playsInline = true;
          if ("disableRemotePlayback" in video && !video.disableRemotePlayback) {
            video.disableRemotePlayback = true;
          }
          if (video.readyState >= 1 && video.videoWidth > 0) return true;
        }
        const modal = document.getElementById("modal-overlay");
        const modalClosed = modal && modal.classList.contains("modal-disabled");
        const mediaEl = document.querySelector("video.video-stream, canvas.video-stream");
        if (modalClosed && mediaEl && mediaEl.getBoundingClientRect().width > 50) return true;
      } catch (_) {}
      return false;
    };

    const hasFatalError = function () {
      try {
        const connectModal = document.querySelector(".modal-video-connect");
        if (!connectModal) return false;
        const p = connectModal.querySelector("p");
        const text = String((p && p.textContent) || "").toLowerCase();
        if (!text) return false;
        // Don't treat "falling back to Web Socket" as fatal
        if (text.includes("falling back")) return false;
        return (
          text.includes("failed") ||
          text.includes("error") ||
          text.includes("unable") ||
          text.includes("unreachable") ||
          text.includes("closed") ||
          text.includes("disconnect") ||
          text.includes("null")
        );
      } catch (_) {}
      return false;
    };

    const markReady = function () {
      if (streamReady) return;
      streamReady = true;
      loaderEl.classList.remove("cr-loader-error");
      loaderEl.classList.add("cr-loader-hidden");
      if (pollTimer) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      try {
        if (IS_EMBEDDED) {
          window.parent.postMessage({ type: "cloudrig:stream-live" }, "*");
        }
      } catch (_) {}
    };

    const checkState = function () {
      if (streamReady || !loaderEl) return;
      if (hasLiveMedia()) {
        markReady();
        return;
      }
      const elapsed = Date.now() - startedAt;
      if (hasFatalError() && elapsed > 1500) {
        loaderEl.classList.add("cr-loader-error");
        title.textContent = "Couldn't connect";
        sub.textContent = "Tap Retry to reconnect your game stream.";
        return;
      }
      if (elapsed > 14000) {
        loaderEl.classList.add("cr-loader-error");
        title.textContent = needsWebRTC ? "Waiting for direct video" : "Taking longer than usual";
        sub.textContent = needsWebRTC
          ? "Connect on the same Wi-Fi or ask admin to forward UDP 50700-50750, then tap Retry."
          : "Tap Retry to reconnect quickly.";
        return;
      }
      if (elapsed > 4500) {
        title.textContent = "Almost ready...";
        sub.textContent = "Connecting to your game screen";
      }
    };

    if (typeof MutationObserver === "function") {
      try {
        observer = new MutationObserver(checkState);
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class"],
        });
      } catch (_) {}
    }

    pollTimer = window.setInterval(checkState, 250);
    window.setTimeout(checkState, 100);
  }

  function applyStyleLabels() {
    if (!overlayEl || !refs.l2) return;
    const isPS = settings.style === "dualsense";
    overlayEl.dataset.style = isPS ? "dualsense" : "moonlight";

    refs.l2.textContent = isPS ? "L2" : "LT";
    refs.l1.textContent = isPS ? "L1" : "LB";
    refs.r2.textContent = isPS ? "R2" : "RT";
    refs.r1.textContent = isPS ? "R1" : "RB";
    refs.l3.textContent = isPS ? "L3" : "LS";
    refs.r3.textContent = isPS ? "R3" : "RS";
    refs.back.textContent = isPS ? "CREATE" : "SELECT";
    refs.home.textContent = isPS ? "PS" : "⌂";
    refs.start.textContent = isPS ? "OPTIONS" : "START";

    refs.tri.innerHTML = "";
    refs.cir.innerHTML = "";
    refs.sq.innerHTML = "";
    refs.cross.innerHTML = "";

    if (isPS) {
      refs.tri.appendChild(makeSvg('<polygon points="12,4 20,19 4,19"/>'));
      refs.sq.appendChild(makeSvg('<rect x="5" y="5" width="14" height="14" rx="1"/>'));
      refs.cir.appendChild(makeSvg('<circle cx="12" cy="12" r="7.5"/>'));
      refs.cross.appendChild(makeSvg('<path d="M6 6l12 12M18 6L6 18"/>'));
    } else {
      refs.tri.textContent = "Y";
      refs.sq.textContent = "X";
      refs.cir.textContent = "B";
      refs.cross.textContent = "A";
    }
  }

  function applyVisualSettings() {
    if (!overlayEl) return;
    overlayEl.style.setProperty("--cr-vc-opacity", String(settings.opacity));
    overlayEl.style.setProperty("--cr-vc-scale", String(settings.scale));
    applyStyleLabels();
    syncVisibility();
  }

  function syncVisibility() {
    if (!overlayEl) return;
    const active = isVirtualActive();
    overlayEl.classList.toggle("cr-vc-hidden", !active);
    if (toggleBarEl) {
      const btn = toggleBarEl.querySelector(".cr-vc-toggle-main");
      if (btn) {
        btn.classList.toggle("active", active);
        btn.textContent = active ? "Controller ON" : "Controller OFF";
      }
    }
    announceVirtualIfNeeded();
  }

  function notifyParentStatus() {
    if (!IS_EMBEDDED) return;
    try {
      window.parent.postMessage(
        {
          type: "cloudrig:status",
          virtualActive: isVirtualActive(),
          physicalConnected: physicalConnected,
          physicalGamepadName: physicalGamepadName,
          mode: settings.mode,
          style: settings.style,
          scale: settings.scale,
          opacity: settings.opacity,
          sensitivity: settings.sensitivity,
          deadzone: settings.deadzone,
          vibration: settings.vibration,
          mapping: settings.mapping,
          touchCapable: isTouchCapable,
          isIOS: isIOS,
          hasMSE: hasMSE,
          videoFit: currentVideoFit,
        },
        "*"
      );
    } catch (_) {}
  }

  function handleParentMessage(event) {
    if (!event || !event.data || typeof event.data !== "object") return;
    if (event.origin && !ALLOWED_ORIGINS.has(event.origin)) {
      if (!/^https:\/\/nepal-hub12[a-z0-9-]*\.vercel\.app$/i.test(event.origin)) return;
    }

    const msg = event.data;
    if (msg.type === "cloudrig:ping") {
      notifyParentStatus();
    } else if (msg.type === "cloudrig:reset") {
      resetAllInputs();
    } else if (msg.type === "cloudrig:settings" && msg.settings) {
      const s = msg.settings;
      if (typeof s.mode === "string") settings.mode = s.mode;
      if (s.style === "moonlight" || s.style === "dualsense") settings.style = s.style;
      if (typeof s.scale === "number") settings.scale = Math.max(0.75, Math.min(1.35, s.scale));
      if (typeof s.opacity === "number") settings.opacity = Math.max(0.25, Math.min(1.0, s.opacity));
      if (typeof s.sensitivity === "number") settings.sensitivity = Math.max(0.5, Math.min(1.6, s.sensitivity));
      if (typeof s.deadzone === "number") settings.deadzone = Math.max(0.04, Math.min(0.25, s.deadzone));
      if (typeof s.vibration === "boolean") settings.vibration = s.vibration;
      if (typeof s.mapping === "string") settings.mapping = s.mapping;
      saveSettings();
      applyVisualSettings();
      notifyParentStatus();
    } else if (msg.type === "cloudrig:quality" && (msg.preset || msg.renderer || msg.transport || msg.fps || msg.codec)) {
      applyMoonlightSettings(
        msg.preset || null,
        msg.renderer || null,
        msg.transport || null,
        msg.fps === 60 || msg.fps === 120 ? msg.fps : null,
        msg.codec === "h264" || msg.codec === "h265" ? msg.codec : null
      );
      try {
        window.parent.postMessage(
          {
            type: "cloudrig:quality-applied",
            preset: msg.preset,
            renderer: msg.renderer,
            transport: msg.transport,
            fps: msg.fps,
            codec: msg.codec,
          },
          "*"
        );
      } catch (_) {}
    } else if (msg.type === "cloudrig:fit" && msg.mode) {
      currentVideoFit = applyVideoFit(msg.mode);
      notifyParentStatus();
    } else if (msg.type === "cloudrig:toggle-sidebar") {
      const btn = document.getElementById("sidebar-button");
      if (btn) btn.click();
    }
  }

  function buildUI() {
    if (document.getElementById("cr-vc-overlay")) return;

    document.addEventListener("contextmenu", function (e) {
      if (isVirtualActive()) e.preventDefault();
    });
    document.addEventListener("selectstart", function (e) {
      if (e.target && e.target.closest && e.target.closest("#cr-vc-overlay")) {
        e.preventDefault();
      }
    });

    overlayEl = el("div");
    overlayEl.id = "cr-vc-overlay";
    overlayEl.dataset.style = settings.style;
    overlayEl.style.setProperty("--cr-vc-opacity", String(settings.opacity));
    overlayEl.style.setProperty("--cr-vc-scale", String(settings.scale));

    // Top-left & top-right shoulders (classic Moonlight horizontal pair!)
    const shLeft = el("div", "cr-vc-zone cr-vc-shoulders-left");
    const l2 = el("div", "cr-vc-interactive cr-vc-shoulder trigger", "LT");
    const l1 = el("div", "cr-vc-interactive cr-vc-shoulder", "LB");
    bindButton(l2, 6, true);
    bindButton(l1, 4, false);
    shLeft.append(l2, l1);

    const shRight = el("div", "cr-vc-zone cr-vc-shoulders-right");
    const r1 = el("div", "cr-vc-interactive cr-vc-shoulder", "RB");
    const r2 = el("div", "cr-vc-interactive cr-vc-shoulder trigger", "RT");
    bindButton(r1, 5, false);
    bindButton(r2, 7, true);
    shRight.append(r1, r2);

    // Left analog stick with generous floating hit zone
    const lsWrap = el("div", "cr-vc-zone cr-vc-stick-wrap-left");
    const l3 = el("div", "cr-vc-interactive cr-vc-mini", "LS");
    bindButton(l3, 10, false);
    const lsHit = el("div", "cr-vc-interactive cr-vc-stick-hit");
    const lsBase = el("div", "cr-vc-stick-base");
    const lsNub = el("div", "cr-vc-stick-nub");
    lsBase.appendChild(lsNub);
    lsHit.appendChild(lsBase);
    bindStick(lsHit, lsBase, lsNub, 0, 1);
    lsWrap.append(l3, lsHit);

    // Right analog stick with generous floating hit zone
    const rsWrap = el("div", "cr-vc-zone cr-vc-stick-wrap-right");
    const r3 = el("div", "cr-vc-interactive cr-vc-mini", "RS");
    bindButton(r3, 11, false);
    const rsHit = el("div", "cr-vc-interactive cr-vc-stick-hit");
    const rsBase = el("div", "cr-vc-stick-base");
    const rsNub = el("div", "cr-vc-stick-nub");
    rsBase.appendChild(rsNub);
    rsHit.appendChild(rsBase);
    bindStick(rsHit, rsBase, rsNub, 2, 3);
    rsWrap.append(r3, rsHit);

    // Unified 8-way D-Pad
    const dpad = el("div", "cr-vc-zone cr-vc-interactive cr-vc-dpad");
    const dUp = el("div", "cr-vc-dpad-btn");
    dUp.appendChild(makeSvg('<path d="M12 7l5 7H7z"/>'));
    const dDown = el("div", "cr-vc-dpad-btn");
    dDown.appendChild(makeSvg('<path d="M12 17l-5-7h10z"/>'));
    const dLeft = el("div", "cr-vc-dpad-btn");
    dLeft.appendChild(makeSvg('<path d="M7 12l7-5v10z"/>'));
    const dRight = el("div", "cr-vc-dpad-btn");
    dRight.appendChild(makeSvg('<path d="M17 12l-7 5V7z"/>'));
    dpad.append(
      el("div"), dUp, el("div"),
      dLeft, el("div", "cr-vc-dpad-hub"), dRight,
      el("div"), dDown, el("div")
    );
    bindDpadCluster(dpad, [
      { idx: 12, el: dUp },
      { idx: 13, el: dDown },
      { idx: 14, el: dLeft },
      { idx: 15, el: dRight },
    ]);

    // Face Buttons (classic Moonlight A/B/X/Y OR PlayStation △/○/✕/□)
    const face = el("div", "cr-vc-zone cr-vc-abxy");
    const btnTri = el("div", "cr-vc-interactive cr-vc-face cr-vc-face-tri");
    const btnSq = el("div", "cr-vc-interactive cr-vc-face cr-vc-face-sq");
    const btnCir = el("div", "cr-vc-interactive cr-vc-face cr-vc-face-cir");
    const btnCross = el("div", "cr-vc-interactive cr-vc-face cr-vc-face-x");
    bindButton(btnTri, 3, false);
    bindButton(btnSq, 2, false);
    bindButton(btnCir, 1, false);
    bindButton(btnCross, 0, false);
    face.append(
      el("div"), btnTri, el("div"),
      btnSq, el("div"), btnCir,
      el("div"), btnCross, el("div")
    );

    // Bottom center: SELECT / HOME / START (or CREATE / PS / OPTIONS)
    const center = el("div", "cr-vc-zone cr-vc-center");
    const backBtn = el("div", "cr-vc-interactive cr-vc-meta", "SELECT");
    const homeBtn = el("div", "cr-vc-interactive cr-vc-meta cr-vc-meta-ps", "⌂");
    const startBtn = el("div", "cr-vc-interactive cr-vc-meta", "START");
    bindButton(backBtn, 8, false);
    bindButton(homeBtn, 16, false);
    bindButton(startBtn, 9, false);
    center.append(backBtn, homeBtn, startBtn);

    refs = { l2, l1, r2, r1, l3, r3, back: backBtn, home: homeBtn, start: startBtn, tri: btnTri, sq: btnSq, cir: btnCir, cross: btnCross };
    applyStyleLabels();

    overlayEl.append(shLeft, shRight, lsWrap, dpad, rsWrap, face, center);
    document.body.appendChild(overlayEl);
    currentVideoFit = applyVideoFit(currentVideoFit);
    buildStreamLoader();

    // Standalone toggle only when opened outside CloudRig's iframe
    if (!IS_EMBEDDED) {
      toggleBarEl = el("div");
      toggleBarEl.id = "cr-vc-toggle-bar";
      const toggleBtn = el("button", "cr-vc-pill-btn cr-vc-toggle-main", "Controller");
      toggleBtn.type = "button";
      toggleBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        settings.mode = isVirtualActive() ? "kbm" : "touch";
        saveSettings();
        syncVisibility();
        tapHaptic(8);
      });
      const styleBtn = el("button", "cr-vc-pill-btn", settings.style === "dualsense" ? "PS5" : "ML");
      styleBtn.type = "button";
      styleBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        settings.style = settings.style === "dualsense" ? "moonlight" : "dualsense";
        styleBtn.textContent = settings.style === "dualsense" ? "PS5" : "ML";
        saveSettings();
        applyVisualSettings();
      });
      toggleBarEl.append(toggleBtn, styleBtn);
      document.body.appendChild(toggleBarEl);
    }

    window.addEventListener("gamepadconnected", function (e) {
      if (e.gamepad && String(e.gamepad.id || "").indexOf("CloudRig") === -1) {
        scanPhysicalGamepads();
        syncVisibility();
        notifyParentStatus();
      }
    });
    window.addEventListener("gamepaddisconnected", function (e) {
      if (e.gamepad && String(e.gamepad.id || "").indexOf("CloudRig") === -1) {
        scanPhysicalGamepads();
        resetAllInputs();
        syncVisibility();
        notifyParentStatus();
      }
    });

    window.addEventListener("blur", resetAllInputs);
    window.addEventListener("pagehide", resetAllInputs);
    window.addEventListener("beforeunload", resetAllInputs);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) resetAllInputs();
    });

    window.addEventListener("message", handleParentMessage);

    scanPhysicalGamepads();
    syncVisibility();

    // Re-announce virtual gamepad reliably across slow mobile boot timing
    window.setTimeout(function () {
      announceVirtualIfNeeded(false);
      notifyParentStatus();
    }, 150);
    window.setTimeout(function () {
      announceVirtualIfNeeded(true);
      notifyParentStatus();
    }, 900);
    window.setTimeout(function () {
      announceVirtualIfNeeded(true);
    }, 2200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", buildUI);
  } else {
    buildUI();
  }
})();
