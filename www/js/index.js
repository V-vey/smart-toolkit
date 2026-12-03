(function () {
  "use strict";
  var $ = function (id) {
    return document.getElementById(id);
  };
  var deg = function (r) {
    return (r * 180) / Math.PI;
  };

  /* ================= LEVEL (accelerometer) ================= */
  var DIR = 1; // if the bubble moves the wrong way, change to -1
  var accStop = null,
    gotAcc = false,
    tilt = { x: 0, y: 0 },
    cal = { x: 0, y: 0 };

  // Reads the built-in W3C motion event (no plugin). Returns a function that stops watching.
  function watchAcc(cb) {
    var h = function (e) {
      var a = e.accelerationIncludingGravity;
      if (a && a.x !== null && a.x !== undefined) cb(a);
    };
    window.addEventListener("devicemotion", h);
    return function () {
      window.removeEventListener("devicemotion", h);
    };
  }
  function levelStart() {
    if (accStop) return;
    gotAcc = false;
    accStop = watchAcc(onAcc);
    setTimeout(function () {
      if (accStop && !gotAcc)
        $("lvlText").textContent = "No accelerometer data on this device";
    }, 1500);
  }
  function levelStop() {
    if (accStop) accStop();
    accStop = null;
  }
  function onAcc(a) {
    gotAcc = true;
    tilt.x = deg(Math.atan2(a.x, Math.hypot(a.y, a.z)));
    tilt.y = deg(Math.atan2(a.y, Math.hypot(a.x, a.z)));
    var X = tilt.x - cal.x,
      Y = tilt.y - cal.y;
    $("tx").textContent = X.toFixed(1) + "°";
    $("ty").textContent = Y.toFixed(1) + "°";
    var dx = DIR * X * 6,
      dy = -DIR * Y * 6,
      d = Math.hypot(dx, dy);
    if (d > 100) {
      dx *= 100 / d;
      dy *= 100 / d;
    }
    $("bubble").style.transform = "translate(" + dx + "px," + dy + "px)";
    var off = Math.max(Math.abs(X), Math.abs(Y));
    var ok = off <= 3;
    $("dot").className = "dot " + (ok ? "ok" : "warn");
    $("lvlText").textContent =
      off <= 0.5 ? "Level" : ok ? "Almost flat" : "Tilted";
  }
  $("calBtn").addEventListener("click", function () {
    cal.x = tilt.x;
    cal.y = tilt.y;
  });

  /* ================= SPIN (gyroscope via devicemotion) ================= */
  var CIRC = 2 * Math.PI * 100,
    peak = 0,
    chOn = false,
    chPeak = 0,
    motionOn = false,
    gotMotion = false;

  function spinStart() {
    if (motionOn) return;
    var bind = function () {
      window.addEventListener("devicemotion", onMotion);
      motionOn = true;
    };
    if (
      typeof DeviceMotionEvent !== "undefined" &&
      typeof DeviceMotionEvent.requestPermission === "function"
    ) {
      DeviceMotionEvent.requestPermission()
        .then(function (r) {
          if (r === "granted") bind();
        })
        .catch(function () {});
    } else {
      bind();
    }
    setTimeout(function () {
      if (motionOn && !gotMotion)
        $("spinSub").textContent =
          "Gyroscope data not available on this device.";
    }, 1500);
  }
  function spinStop() {
    window.removeEventListener("devicemotion", onMotion);
    motionOn = false;
  }
  function onMotion(e) {
    var r = e.rotationRate;
    if (!r) return;
    gotMotion = true;
    var z = r.alpha || 0,
      x = r.beta || 0,
      y = r.gamma || 0,
      s = Math.hypot(x, y, z);
    var m = Math.max(Math.abs(z), Math.abs(x), Math.abs(y));
    $("spinVal").textContent = Math.round(s);
    $("arc").setAttribute(
      "stroke-dasharray",
      Math.min(s / 360, 1) * CIRC + " " + CIRC,
    );
    $("axis").textContent =
      m === Math.abs(z)
        ? "Z (yaw)"
        : m === Math.abs(x)
          ? "X (pitch)"
          : "Y (roll)";
    if (s > peak) {
      peak = s;
      $("peak").textContent = Math.round(peak) + " °/s";
    }
    if (chOn) {
      chPeak = Math.max(chPeak, s);
      $("chBar").value = Math.min(chPeak / 360, 1);
      if (chPeak >= 360) {
        chOn = false;
        $("chText").textContent = "Challenge complete!";
        $("chBtn").textContent = "Start challenge";
      }
    }
  }
  $("chBtn").addEventListener("click", function () {
    chOn = !chOn;
    chPeak = 0;
    $("chBar").value = 0;
    $("chText").textContent = chOn
      ? "Go! Reach 360 °/s"
      : "Spin challenge: reach 360 °/s";
    $("chBtn").textContent = chOn ? "Stop challenge" : "Start challenge";
  });

  /* ================= COMPASS (magnetometer) ================= */
  var compId = null,
    orientOn = false,
    locked = false,
    targetHdg = 0,
    smoothHdg = 0,
    rafId = null,
    lastTextHdg = -1;

  var SHORT = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  var FULL = [
    "north",
    "northeast",
    "east",
    "southeast",
    "south",
    "southwest",
    "west",
    "northwest",
  ];

  function compassStart() {
    if (orientOn || compId !== null) return;

    // 1. Prefer native browser absolute orientation (60fps, zero plugin bridge lag)
    if ("ondeviceorientationabsolute" in window) {
      $("src").textContent = "Browser (Abs)";
      window.addEventListener("deviceorientationabsolute", onOrient, true);
      orientOn = true;
    } else if ("ondeviceorientation" in window) {
      $("src").textContent = "Browser";
      window.addEventListener("deviceorientation", onOrient, true);
      orientOn = true;
    } else if (navigator.compass) {
      // Fallback to plugin only if browser events aren't supported
      $("src").textContent = "Plugin";
      compId = navigator.compass.watchHeading(
        function (h) {
          targetHdg = h.magneticHeading;
        },
        function () {
          $("hdgSub").textContent = "Compass error";
        },
        { frequency: 30 }, // Faster polling if plugin is used
      );
    }

    // 2. Start 60fps render loop
    if (!rafId) renderCompass();
  }

  function compassStop() {
    if (compId !== null && navigator.compass) {
      navigator.compass.clearWatch(compId);
      compId = null;
    }
    window.removeEventListener("deviceorientationabsolute", onOrient, true);
    window.removeEventListener("deviceorientation", onOrient, true);
    orientOn = false;

    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function onOrient(e) {
    if (e.alpha === null || e.alpha === undefined) return;
    // Handle iOS webkitCompassHeading if present, otherwise standard Android alpha
    var h =
      typeof e.webkitCompassHeading === "number"
        ? e.webkitCompassHeading
        : (360 - e.alpha) % 360;
    targetHdg = h;
  }

  function renderCompass() {
    if (!locked) {
      // Shortest-path angular interpolation (prevents spinning backward across 0°/360°)
      var diff = ((targetHdg - smoothHdg + 540) % 360) - 180;
      smoothHdg = (smoothHdg + diff * 0.2 + 360) % 360;

      // Update SVG needle smoothly every frame
      $("needle").setAttribute(
        "transform",
        "rotate(" + smoothHdg.toFixed(2) + " 130 130)",
      );

      // Only update DOM text when the rounded degree actually changes
      var rounded = Math.round(smoothHdg) % 360;
      if (rounded !== lastTextHdg) {
        lastTextHdg = rounded;
        var i = Math.round(rounded / 45) % 8;
        $("hdg").textContent = rounded + "° " + SHORT[i];
        $("hdgSub").textContent = "Facing " + FULL[i];
      }
    }
    rafId = requestAnimationFrame(renderCompass);
  }

  $("lockBtn").addEventListener("click", function () {
    locked = !locked;
    $("lockVal").textContent = locked ? "On" : "Off";
    $("lockBtn").textContent = locked ? "Unlock heading" : "Lock heading";
  });

  /* ================= POCKET + GUARD (proximity) ================= */
  var NEAR = 1; // value the proximity plugin returns when covered: check on your phone
  var covered = false,
    armed = false,
    alarming = false,
    pollId = null,
    gStop = null,
    base = null;
  var ctx = null,
    osc = null,
    beepTimer = null,
    current = "level";
  let wasInPocket = false;

  function proxNeeded() {
    return current === "pocket" || armed;
  }
  function checkPocket() {
    navigator.proximity.getProximityState(function (s) {
      var isCovered = s === true || s === 1 || s === "1" || s === "true";
      setCovered(isCovered);
    });
  }

  document.addEventListener("visibilitychange", function () {
    if (!armed || !proxNeeded()) return;
    if (document.hidden) {
      // Screen just turned off because proximity sensor was covered
      covered = true;
    } else if (covered) {
      // Screen just woke back up because sensor was uncovered
      setCovered(false);
    }
  });
  function syncProx() {
    const prox = navigator.proximity;

    if (proxNeeded() && pollId === null) {
      if (!prox) {
        $("pSub").textContent = "Proximity plugin unavailable.";
        return;
      }

      prox.enableSensor();

      pollId = setInterval(checkPocket, 300);
    } else if (!proxNeeded() && pollId !== null) {
      clearInterval(pollId);
      pollId = null;

      if (prox) {
        prox.disableSensor();
      }
    }
  }

  function syncGuardAcc() {
    var want = armed && $("tMove").checked;
    if (want && !gStop) {
      base = null;
      gStop = watchAcc(onGuardAcc);
    } else if (!want && gStop) {
      gStop();
      gStop = null;
    }
  }
  function onGuardAcc(a) {
    if (!base) {
      base = { x: a.x, y: a.y, z: a.z };
      return;
    }
    if (
      Math.abs(a.x - base.x) > 1.5 ||
      Math.abs(a.y - base.y) > 1.5 ||
      Math.abs(a.z - base.z) > 1.5
    ) {
      alarmOn("Phone was moved");
    }
  }
  function renderPocket() {
    if (alarming) return;
    $("pState").textContent = covered ? "Covered" : "Uncovered";
    $("pSub").textContent = armed
      ? "Guard is armed"
      : covered
        ? "The sensor is blocked"
        : "The sensor is clear";
  }
  function setCovered(c) {
    if (covered === c) return;
    var was = covered;
    covered = c;
    renderPocket();
    var tLeaveEl = $("tLeave");
    var leaveOn = tLeaveEl ? tLeaveEl.checked !== false : true;
    if (armed && was === true && c === false && leaveOn) {
      alarmOn("Phone left the pocket");
    }
  }
  $("pCard").addEventListener("click", function () {
    unlockAudio();
    if (!navigator.proximity) setCovered(!covered);
  });

  // Unlock Web Audio on the very first touch anywhere in the app
  document.addEventListener("touchstart", unlockAudio, { once: true });

  function unlockAudio() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = ctx || new AC();
    if (ctx.resume) ctx.resume();
  }
  function alarmOn(msg) {
    if (alarming) return;
    alarming = true;
    $("pCard").classList.add("alarm");
    $("pState").textContent = "ALARM!";
    $("pSub").textContent = msg;
    unlockAudio();
    if (ctx) {
      ctx.resume().then(function () {
        osc = ctx.createOscillator();
        osc.type = "square";
        osc.frequency.value = 880;
        osc.connect(ctx.destination);
        osc.start();
        var hi = true;
        beepTimer = setInterval(function () {
          if (osc) osc.frequency.value = hi ? 660 : 880;
          hi = !hi;
        }, 300);
      });
    }
  }

  function alarmOff() {
    alarming = false;
    $("pCard").classList.remove("alarm");
    clearInterval(beepTimer);
    if (osc) {
      osc.stop();
      osc.disconnect();
      osc = null;
    }
    renderPocket();
  }
  $("armBtn").addEventListener("click", function () {
    armed = !armed;
    if (armed) {
      unlockAudio();
    } else {
      alarmOff();
    }
    $("armBtn").textContent = armed ? "Disarm Guard" : "Arm Guard";
    renderPocket();
    syncProx();
    syncGuardAcc();
  });
  $("tMove").addEventListener("ionChange", syncGuardAcc);

  /* ================= TABS (sensors only run on the tab you are viewing) ================= */
  var starts = {
    level: levelStart,
    spin: spinStart,
    compass: compassStart,
    pocket: function () {},
  };
  var stops = {
    level: levelStop,
    spin: spinStop,
    compass: compassStop,
    pocket: function () {},
  };

  function show(id) {
    stops[current]();
    current = id;
    var s = document.querySelectorAll(".screen");
    for (var i = 0; i < s.length; i++) s[i].hidden = s[i].id !== id;
    $("bar").selectedTab = id;
    starts[id]();
    syncProx();
  }
  $("bar").addEventListener("click", function (e) {
    var b = e.target.closest("ion-tab-button");
    if (b) show(b.getAttribute("tab"));
  });

  function init() {
    show("level");
  }
  if (window.cordova) {
    document.addEventListener("deviceready", init, false);
  } else if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
