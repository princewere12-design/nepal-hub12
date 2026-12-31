/* CloudRig PS5 DualSense-Inspired Touch Controller for moonlight-web (v2.0)
 *
 * Fixes the 1-2s joystick interruption bug at its root:
 *  1. Uses window-level Touch Events (touchstart/touchmove/touchend/touchcancel)
 *     keyed by touch.identifier instead of relying on element pointercapture
 *     (which Android Chrome & iOS Safari cancel after ~500-1200ms stationary holds).
 *  2. Uses separate mouse/pen Pointer Events (pointerType !== "touch") so there
 *     is zero double-firing or conflicting input.
 *  3. Prevents contextmenu / selectstart / dragstart / accidental gestures on
 *     controller zones and root stream surface.
 *  4. Applies true radial dead-zone with smooth rescaling & sensitivity curve
 *     for buttery 360-degree and diagonal analog movement.
 *  5. Keeps a single stable virtual gamepad slot + live keep-alive timestamp
 *     with NO duplicate 2.5s gamepadconnected reset event.
 *  6. Safely releases all pressed inputs on blur, visibilitychange, pagehide,
 *     mode change, disconnect, or parent postMessage reset.
 *  7. Syncs live settings, quality presets, and controller telemetry with the
 *     CloudRig parent frame via postMessage (strict origin check).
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

  const STORAGE_KEY_SETTINGS = "cr_ps5_controller_settings_v2";
  const DEFAULT_SETTINGS = {
    mode: "auto", // "auto" | "touch" | "physical" | "kbm"
    scale: 1.0, // 0.75 - 1.35
    opacity: 0.72, // 0.25 - 1.0
    sensitivity: 1.0, // 0.5 - 1.6
    deadzone: 0.08, // 0.04 - 0.25
    vibration: true,
    mapping: "standard", // "standard" | "swap_xo" | "swap_triggers" | "swap_sticks"
  };

  const isTouchCapable =
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia("(pointer: coarse)").matches;

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (raw) {
        const parsed = JSON.parse(raw);
        return Object.assign({}, DEFAULT_SETTINGS, parsed);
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

  // Pre-seed low-latency moonlight-web settings BEFORE stream.js parses mlSettings
  function applyMoonlightSettings(qualityPreset) {
    try {
      const raw = localStorage.getItem("mlSettings");
      const current = raw ? JSON.parse(raw) : {};
      const next = Object.assign({}, current);

      // Always hide moonlight's own sidebar button when embedded so only CloudRig's
      // single floating arrow appears during gameplay.
      if (IS_EMBEDDED) {
        next.hideSidebarButton = true;
      }

      if (!current.videoCodec) next.videoCodec = "h264";
      if (!current.fps) next.fps = 60;
      if (!current.bitrate) next.bitrate = 8000;
      if (!current.videoSize) next.videoSize = "custom";
      if (!current.videoSizeCustom) {
        next.videoSizeCustom = { width: 1280, height: 720 };
      }

      if (qualityPreset === "low_latency") {
        next.bitrate = 4500;
        next.fps = 60;
        next.videoCodec = "h264";
        next.videoSize = "custom";
        next.videoSizeCustom = { width: 1280, height: 720 };
      } else if (qualityPreset === "balanced") {
        next.bitrate = 8000;
        next.fps = 60;
        next.videoCodec = "h264";
        next.videoSize = "custom";
        next.videoSizeCustom = { width: 1280, height: 720 };
      } else if (qualityPreset === "hd") {
        next.bitrate = 14000;
        next.fps = 60;
        next.videoCodec = "h264";
        next.videoSize = "custom";
        next.videoSizeCustom = { width: 1920, height: 1080 };
      }

      // Ensure zero extra controller send throttle
      next.controllerConfig = Object.assign({}, next.controllerConfig || {}, {
        sendIntervalOverride: null,
      });

      localStorage.setItem("mlSettings", JSON.stringify(next));
    } catch (_) {}
  }

  applyMoonlightSettings(null);

  // Track physical gamepads cleanly (never conflicting with virtual slot)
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
    // "auto": show DualSense touch overlay on touch devices when no physical pad is connected
    return isTouchCapable && !physicalConnected;
  }

  // Standard 17-button, 4-axis W3C Gamepad state (mutated cleanly in-place)
  const rawButtons = Array.from({ length: 17 }, function () {
    return { pressed: false, touched: false, value: 0 };
  });
  const mappedButtons = Array.from({ length: 17 }, function () {
    return { pressed: false, touched: false, value: 0 };
  });
  const rawAxes = [0, 0, 0, 0];
  const mappedAxes = [0, 0, 0, 0];

  let lastTimestamp = performance.now();
  let virtualSlot = null; // assigned once cleanly and kept stable!
  let virtualAnnounced = false;

  const hapticActuator = {
    type: "dual-rumble",
    effects: ["dual-rumble"],
    playEffect: function (_type, params) {
      try {
        if (settings.vibration && navigator.vibrate && params) {
          const strength = Math.max(
            params.strongMagnitude || 0,
            params.weakMagnitude || 0
          );
          if (strength > 0.12) {
            navigator.vibrate(
              Math.min(120, Math.round((params.duration || 60) * strength))
            );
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
    // Copy buttons first
    for (let i = 0; i < 17; i++) {
      mappedButtons[i].pressed = rawButtons[i].pressed;
      mappedButtons[i].touched = rawButtons[i].touched;
      mappedButtons[i].value = rawButtons[i].value;
    }

    if (settings.mapping === "swap_xo") {
      // Swap Cross (0) <-> Circle (1)
      const tmp = {
        p: rawButtons[0].pressed,
        t: rawButtons[0].touched,
        v: rawButtons[0].value,
      };
      mappedButtons[0].pressed = rawButtons[1].pressed;
      mappedButtons[0].touched = rawButtons[1].touched;
      mappedButtons[0].value = rawButtons[1].value;
      mappedButtons[1].pressed = tmp.p;
      mappedButtons[1].touched = tmp.t;
      mappedButtons[1].value = tmp.v;
    } else if (settings.mapping === "swap_triggers") {
      // Swap L1 (4) <-> L2 (6) and R1 (5) <-> R2 (7)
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

    // Copy axes (with optional stick swap)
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

  // Reusable snapshot object to eliminate GC churn inside 60fps getGamepads() loop
  const virtualSnapshot = {
    id: "DualSense Wireless Controller (CloudRig Virtual)",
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
    // Keep timestamp fresh whenever any control is actively held so downstream
    // pollers never treat a sustained hold as idle/stale.
    if (hasActiveInput()) {
      lastTimestamp = performance.now();
    }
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
      // Pick slot once and keep it stable unless a real physical pad occupies that exact slot
      if (virtualSlot === null || cachedList[virtualSlot]) {
        const freeIdx = cachedList.findIndex(function (g) {
          return !g;
        });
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

  function announceVirtualIfNeeded() {
    const active = isVirtualActive();
    if (active && !virtualAnnounced) {
      // Allocate slot before announcing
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

  // True radial dead-zone with smooth linear rescaling & sensitivity curve
  function setRadialAxis(xIdx, yIdx, normX, normY) {
    const dz = Math.max(0.02, Math.min(0.3, Number(settings.deadzone) || 0.08));
    const sens = Math.max(0.5, Math.min(1.6, Number(settings.sensitivity) || 1.0));
    const mag = Math.hypot(normX, normY);

    let fx = 0;
    let fy = 0;

    if (mag > dz) {
      // Smoothly rescale (dz..1) -> (0..1) so movement starts smoothly with zero jump
      const scaled = Math.min(1, ((mag - dz) / (1 - dz)) * sens);
      const ux = normX / mag;
      const uy = normY / mag;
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
      if (settings.vibration && navigator.vibrate) {
        navigator.vibrate(ms || 10);
      }
    } catch (_) {}
  }

  // Visual cleanup hooks registered by sticks & buttons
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
      try {
        visualResets[i]();
      } catch (_) {}
    }
  }

  // Bind single button with independent Touch & Mouse/Pen tracking (NO lostpointercapture drops!)
  function bindButton(el, btnIndex, isTrigger) {
    const activeTouches = new Set();
    const activeMouse = new Set();

    const sync = () => {
      const pressed = activeTouches.size > 0 || activeMouse.size > 0;
      el.classList.toggle("pressed", pressed);
      setButton(btnIndex, pressed, isTrigger ? 1.0 : 1);
    };

    const reset = () => {
      activeTouches.clear();
      activeMouse.clear();
      el.classList.remove("pressed");
    };
    visualResets.push(reset);

    el.addEventListener(
      "touchstart",
      function (e) {
        e.preventDefault();
        e.stopPropagation();
        for (let i = 0; i < e.changedTouches.length; i++) {
          activeTouches.add(e.changedTouches[i].identifier);
        }
        sync();
        tapHaptic(10);
      },
      { passive: false }
    );

    const endTouch = function (e) {
      e.preventDefault();
      e.stopPropagation();
      for (let i = 0; i < e.changedTouches.length; i++) {
        activeTouches.delete(e.changedTouches[i].identifier);
      }
      sync();
    };
    el.addEventListener("touchend", endTouch, { passive: false });
    el.addEventListener("touchcancel", endTouch, { passive: false });

    // Mouse/pen only (ignore touch pointer events to prevent double-handling)
    el.addEventListener(
      "pointerdown",
      function (e) {
        if (e.pointerType === "touch") return;
        e.preventDefault();
        e.stopPropagation();
        activeMouse.add(e.pointerId);
        sync();
        tapHaptic(10);
      },
      { passive: false }
    );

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

  // Bind D-Pad as a single touch surface so sliding between directions (e.g. Up -> Up+Right) is seamless
  function bindDpadCluster(dpadEl, btnMap) {
    const activeTouches = new Map(); // id -> {x, y}
    let mouseDown = false;
    let mousePos = null;

    const btnEls = btnMap.map(function (b) {
      return { idx: b.idx, el: b.el };
    });

    const recompute = () => {
      const pressedSet = new Set();
      const rect = dpadEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const minR = rect.width * 0.14;

      const evalPoint = function (x, y) {
        const dx = x - cx;
        const dy = y - cy;
        if (Math.hypot(dx, dy) < minR) return;
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI; // -180..180
        // 8-way cone mapping for crisp diagonal D-pad support
        if (angle > -67.5 && angle < 67.5) pressedSet.add(15); // Right
        if (angle > 112.5 || angle < -112.5) pressedSet.add(14); // Left
        if (angle > -157.5 && angle < -22.5) pressedSet.add(12); // Up
        if (angle > 22.5 && angle < 157.5) pressedSet.add(13); // Down
      };

      activeTouches.forEach(function (pt) {
        evalPoint(pt.x, pt.y);
      });
      if (mouseDown && mousePos) evalPoint(mousePos.x, mousePos.y);

      btnEls.forEach(function (b) {
        const p = pressedSet.has(b.idx);
        b.el.classList.toggle("pressed", p);
        setButton(b.idx, p, 1);
      });
    };

    visualResets.push(function () {
      activeTouches.clear();
      mouseDown = false;
      mousePos = null;
      btnEls.forEach(function (b) {
        b.el.classList.remove("pressed");
      });
    });

    dpadEl.addEventListener(
      "touchstart",
      function (e) {
        e.preventDefault();
        e.stopPropagation();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
        }
        recompute();
        tapHaptic(8);
      },
      { passive: false }
    );

    window.addEventListener(
      "touchmove",
      function (e) {
        if (activeTouches.size === 0) return;
        let touched = false;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (activeTouches.has(t.identifier)) {
            activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
            touched = true;
          }
        }
        if (touched) {
          e.preventDefault();
          recompute();
        }
      },
      { passive: false }
    );

    const endDpadTouch = function (e) {
      if (activeTouches.size === 0) return;
      let changed = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (activeTouches.delete(e.changedTouches[i].identifier)) {
          changed = true;
        }
      }
      if (changed) recompute();
    };
    window.addEventListener("touchend", endDpadTouch, { passive: false });
    window.addEventListener("touchcancel", endDpadTouch, { passive: false });

    dpadEl.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "touch") return;
      e.preventDefault();
      e.stopPropagation();
      mouseDown = true;
      mousePos = { x: e.clientX, y: e.clientY };
      recompute();
      tapHaptic(8);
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

  // Bind Analog Joystick using window-level Touch tracking (ZERO 1-2s drops!)
  function bindStick(baseEl, nubEl, xAxisIdx, yAxisIdx) {
    let activeTouchId = null;
    let activeMouseId = null;
    let centerX = 0;
    let centerY = 0;
    let maxRadius = 40;

    const recalibrate = function () {
      const rect = baseEl.getBoundingClientRect();
      centerX = rect.left + rect.width / 2;
      centerY = rect.top + rect.height / 2;
      maxRadius = Math.max(24, rect.width * 0.36);
    };

    const applyClientPoint = function (clientX, clientY) {
      const dx = clientX - centerX;
      const dy = clientY - centerY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, maxRadius);
      const angle = Math.atan2(dy, dx);
      const px = dist > 0 ? Math.cos(angle) * clamped : 0;
      const py = dist > 0 ? Math.sin(angle) * clamped : 0;

      nubEl.style.transform =
        "translate3d(" + px.toFixed(1) + "px, " + py.toFixed(1) + "px, 0)";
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

    // TOUCH PATH (window-level tracking — completely immune to lostpointercapture!)
    baseEl.addEventListener(
      "touchstart",
      function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (activeTouchId !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        activeTouchId = t.identifier;
        recalibrate();
        baseEl.classList.add("active");
        applyClientPoint(t.clientX, t.clientY);
        tapHaptic(8);
      },
      { passive: false }
    );

    window.addEventListener(
      "touchmove",
      function (e) {
        if (activeTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === activeTouchId) {
            e.preventDefault();
            applyClientPoint(t.clientX, t.clientY);
            return;
          }
        }
      },
      { passive: false }
    );

    const onWindowTouchEnd = function (e) {
      if (activeTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === activeTouchId) {
          releaseStick();
          return;
        }
      }
    };
    window.addEventListener("touchend", onWindowTouchEnd, { passive: false });
    window.addEventListener("touchcancel", onWindowTouchEnd, { passive: false });

    // MOUSE / PEN PATH (desktop browser testing)
    baseEl.addEventListener(
      "pointerdown",
      function (e) {
        if (e.pointerType === "touch" || activeMouseId !== null) return;
        e.preventDefault();
        e.stopPropagation();
        activeMouseId = e.pointerId;
        recalibrate();
        baseEl.classList.add("active");
        applyClientPoint(e.clientX, e.clientY);
      },
      { passive: false }
    );

    window.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch" || e.pointerId !== activeMouseId) return;
      e.preventDefault();
      applyClientPoint(e.clientX, e.clientY);
    });

    const onPointerDone = function (e) {
      if (e.pointerType === "touch" || e.pointerId !== activeMouseId) return;
      releaseStick();
    };
    window.addEventListener("pointerup", onPointerDone);
    window.addEventListener("pointercancel", onPointerDone);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function makeSvg(innerHtml, viewBox) {
    const span = document.createElement("span");
    span.className = "cr-ps-icon";
    span.innerHTML =
      '<svg viewBox="' +
      (viewBox || "0 0 24 24") +
      '" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
      innerHtml +
      "</svg>";
    return span;
  }

  let overlayEl = null;
  let toggleBarEl = null;

  function applyVisualSettings() {
    if (!overlayEl) return;
    overlayEl.style.setProperty("--cr-vc-opacity", String(settings.opacity));
    overlayEl.style.setProperty("--cr-vc-scale", String(settings.scale));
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
        btn.textContent = active ? "DualSense ON" : "DualSense OFF";
      }
    }
    announceVirtualIfNeeded();
  }

  function notifyParentStatus() {
    if (!IS_EMBEDDED) return;
    try {
      const payload = {
        type: "cloudrig:status",
        virtualActive: isVirtualActive(),
        physicalConnected: physicalConnected,
        physicalGamepadName: physicalGamepadName,
        mode: settings.mode,
        scale: settings.scale,
        opacity: settings.opacity,
        sensitivity: settings.sensitivity,
        deadzone: settings.deadzone,
        vibration: settings.vibration,
        mapping: settings.mapping,
        touchCapable: isTouchCapable,
      };
      window.parent.postMessage(payload, "*");
    } catch (_) {}
  }

  function handleParentMessage(event) {
    if (!event || !event.data || typeof event.data !== "object") return;
    if (event.origin && !ALLOWED_ORIGINS.has(event.origin)) {
      // Allow same-origin / vercel preview deployments safely
      if (!/^https:\/\/nepal-hub12[a-z0-9-]*\.vercel\.app$/i.test(event.origin)) {
        return;
      }
    }

    const msg = event.data;
    if (msg.type === "cloudrig:ping") {
      notifyParentStatus();
    } else if (msg.type === "cloudrig:reset") {
      resetAllInputs();
    } else if (msg.type === "cloudrig:settings" && msg.settings) {
      const s = msg.settings;
      if (typeof s.mode === "string") settings.mode = s.mode;
      if (typeof s.scale === "number") settings.scale = Math.max(0.75, Math.min(1.35, s.scale));
      if (typeof s.opacity === "number") settings.opacity = Math.max(0.25, Math.min(1.0, s.opacity));
      if (typeof s.sensitivity === "number") settings.sensitivity = Math.max(0.5, Math.min(1.6, s.sensitivity));
      if (typeof s.deadzone === "number") settings.deadzone = Math.max(0.04, Math.min(0.25, s.deadzone));
      if (typeof s.vibration === "boolean") settings.vibration = s.vibration;
      if (typeof s.mapping === "string") settings.mapping = s.mapping;
      saveSettings();
      applyVisualSettings();
      notifyParentStatus();
    } else if (msg.type === "cloudrig:quality" && msg.preset) {
      applyMoonlightSettings(msg.preset);
      try {
        window.parent.postMessage(
          { type: "cloudrig:quality-applied", preset: msg.preset },
          "*"
        );
      } catch (_) {}
    } else if (msg.type === "cloudrig:toggle-sidebar") {
      const btn = document.getElementById("sidebar-button");
      if (btn) btn.click();
    }
  }

  function buildUI() {
    if (document.getElementById("cr-vc-overlay")) return;

    // Prevent browser context menu / long-press selection on stream canvas
    document.addEventListener("contextmenu", function (e) {
      if (isVirtualActive()) e.preventDefault();
    });
    document.addEventListener("selectstart", function (e) {
      if (e.target && e.target.closest && e.target.closest("#cr-vc-overlay")) {
        e.preventDefault();
      }
    });

    // Build PS5 DualSense-inspired overlay
    overlayEl = el("div");
    overlayEl.id = "cr-vc-overlay";
    overlayEl.style.setProperty("--cr-vc-opacity", String(settings.opacity));
    overlayEl.style.setProperty("--cr-vc-scale", String(settings.scale));

    // Left Shoulders: L2 (6), L1 (4)
    const shLeft = el("div", "cr-vc-zone cr-vc-shoulders-left");
    const l2 = el("div", "cr-vc-interactive cr-vc-shoulder trigger", "L2");
    const l1 = el("div", "cr-vc-interactive cr-vc-shoulder", "L1");
    bindButton(l2, 6, true);
    bindButton(l1, 4, false);
    shLeft.append(l2, l1);

    // Right Shoulders: R2 (7), R1 (5)
    const shRight = el("div", "cr-vc-zone cr-vc-shoulders-right");
    const r2 = el("div", "cr-vc-interactive cr-vc-shoulder trigger", "R2");
    const r1 = el("div", "cr-vc-interactive cr-vc-shoulder", "R1");
    bindButton(r2, 7, true);
    bindButton(r1, 5, false);
    shRight.append(r2, r1);

    // Left Analog Stick + L3 (10)
    const lsWrap = el("div", "cr-vc-zone cr-vc-stick-wrap-left");
    const l3 = el("div", "cr-vc-interactive cr-vc-mini", "L3");
    bindButton(l3, 10, false);
    const lsBase = el("div", "cr-vc-interactive cr-vc-stick-base");
    const lsNub = el("div", "cr-vc-stick-nub", "L");
    lsBase.appendChild(lsNub);
    bindStick(lsBase, lsNub, 0, 1);
    lsWrap.append(l3, lsBase);

    // Right Analog Stick + R3 (11)
    const rsWrap = el("div", "cr-vc-zone cr-vc-stick-wrap-right");
    const r3 = el("div", "cr-vc-interactive cr-vc-mini", "R3");
    bindButton(r3, 11, false);
    const rsBase = el("div", "cr-vc-interactive cr-vc-stick-base");
    const rsNub = el("div", "cr-vc-stick-nub", "R");
    rsBase.appendChild(rsNub);
    bindStick(rsBase, rsNub, 2, 3);
    rsWrap.append(r3, rsBase);

    // DualSense D-Pad (unified 8-way diagonal touch surface!)
    const dpad = el("div", "cr-vc-zone cr-vc-interactive cr-vc-dpad");
    const dUp = el("div", "cr-vc-dpad-btn");
    dUp.appendChild(makeSvg('<path d="M12 6l5 8H7z"/>'));
    const dDown = el("div", "cr-vc-dpad-btn");
    dDown.appendChild(makeSvg('<path d="M12 18l-5-8h10z"/>'));
    const dLeft = el("div", "cr-vc-dpad-btn");
    dLeft.appendChild(makeSvg('<path d="M6 12l8-5v10z"/>'));
    const dRight = el("div", "cr-vc-dpad-btn");
    dRight.appendChild(makeSvg('<path d="M18 12l-8 5V7z"/>'));

    dpad.append(
      el("div"),
      dUp,
      el("div"),
      dLeft,
      el("div", "cr-vc-dpad-hub"),
      dRight,
      el("div"),
      dDown,
      el("div")
    );
    bindDpadCluster(dpad, [
      { idx: 12, el: dUp },
      { idx: 13, el: dDown },
      { idx: 14, el: dLeft },
      { idx: 15, el: dRight },
    ]);

    // PlayStation Face Buttons (Triangle=3, Square=2, Circle=1, Cross=0)
    const face = el("div", "cr-vc-zone cr-vc-abxy");
    const btnTri = el("div", "cr-vc-interactive cr-vc-face cr-vc-face-tri");
    btnTri.appendChild(makeSvg('<polygon points="12,4 20,19 4,19"/>'));
    const btnSq = el("div", "cr-vc-interactive cr-vc-face cr-vc-face-sq");
    btnSq.appendChild(makeSvg('<rect x="5" y="5" width="14" height="14" rx="1"/>'));
    const btnCir = el("div", "cr-vc-interactive cr-vc-face cr-vc-face-cir");
    btnCir.appendChild(makeSvg('<circle cx="12" cy="12" r="7.5"/>'));
    const btnCross = el("div", "cr-vc-interactive cr-vc-face cr-vc-face-x");
    btnCross.appendChild(makeSvg('<path d="M6 6l12 12M18 6L6 18"/>'));

    bindButton(btnTri, 3, false);
    bindButton(btnSq, 2, false);
    bindButton(btnCir, 1, false);
    bindButton(btnCross, 0, false);

    face.append(
      el("div"),
      btnTri,
      el("div"),
      btnSq,
      el("div"),
      btnCir,
      el("div"),
      btnCross,
      el("div")
    );

    // Center Create (8), PS (16), Options (9)
    const center = el("div", "cr-vc-zone cr-vc-center");
    const createBtn = el("div", "cr-vc-interactive cr-vc-meta", "CREATE");
    const psBtn = el("div", "cr-vc-interactive cr-vc-meta cr-vc-meta-ps", "PS");
    const optionsBtn = el("div", "cr-vc-interactive cr-vc-meta", "OPTIONS");
    bindButton(createBtn, 8, false);
    bindButton(psBtn, 16, false);
    bindButton(optionsBtn, 9, false);
    center.append(createBtn, psBtn, optionsBtn);

    overlayEl.append(shLeft, shRight, lsWrap, dpad, rsWrap, face, center);
    document.body.appendChild(overlayEl);

    // Only show standalone toggle bar when NOT embedded inside CloudRig iframe
    if (!IS_EMBEDDED) {
      toggleBarEl = el("div");
      toggleBarEl.id = "cr-vc-toggle-bar";
      const toggleBtn = el("button", "cr-vc-pill-btn cr-vc-toggle-main", "DualSense");
      toggleBtn.type = "button";
      toggleBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        settings.mode = isVirtualActive() ? "kbm" : "touch";
        saveSettings();
        syncVisibility();
        tapHaptic(10);
      });
      toggleBarEl.appendChild(toggleBtn);
      document.body.appendChild(toggleBarEl);
    }

    // Listen to physical controller attach/detach (non-virtual only)
    window.addEventListener("gamepadconnected", function (e) {
      const g = e.gamepad;
      if (g && String(g.id || "").indexOf("CloudRig") === -1) {
        scanPhysicalGamepads();
        syncVisibility();
        notifyParentStatus();
      }
    });
    window.addEventListener("gamepaddisconnected", function (e) {
      const g = e.gamepad;
      if (g && String(g.id || "").indexOf("CloudRig") === -1) {
        scanPhysicalGamepads();
        resetAllInputs();
        syncVisibility();
        notifyParentStatus();
      }
    });

    // Safe input release whenever tab loses focus or page closes
    window.addEventListener("blur", resetAllInputs);
    window.addEventListener("pagehide", resetAllInputs);
    window.addEventListener("beforeunload", resetAllInputs);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) resetAllInputs();
    });

    window.addEventListener("message", handleParentMessage);

    // Initial physical scan + ONE clean virtual gamepad announcement
    scanPhysicalGamepads();
    syncVisibility();

    window.setTimeout(function () {
      announceVirtualIfNeeded();
      notifyParentStatus();
    }, 500);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", buildUI);
  } else {
    buildUI();
  }
})();
