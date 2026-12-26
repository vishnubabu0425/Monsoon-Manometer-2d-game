(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const hudLevel = document.getElementById("hudLevel");
  const hudTimer = document.getElementById("hudTimer");
  const hudPeak = document.getElementById("hudPeak");
  const levelNameEl = document.getElementById("levelName");
  const levelHintEl = document.getElementById("levelHint");

  const startOverlay = document.getElementById("startOverlay");
  const endOverlay = document.getElementById("endOverlay");
  const endTitle = document.getElementById("endTitle");
  const endMessage = document.getElementById("endMessage");
  const btnStart = document.getElementById("btnStart");
  const btnReset = document.getElementById("btnReset");
  const btnPause = document.getElementById("btnPause");
  const btnRetry = document.getElementById("btnRetry");
  const btnNext = document.getElementById("btnNext");

  const GATE_STATES = [
    { label: "CLOSED", factor: 0, color: "#64748b" },
    { label: "HALF", factor: 0.55, color: "#f59e0b" },
    { label: "OPEN", factor: 1.0, color: "#34d399" }
  ];

  // Hand-crafted Easy levels introducing the terrace-sluice manometer mechanic
  const LEVELS = [
    {
      name: "Level 1: First Sluice",
      hint: "Click the sluice gates to balance rain between the middle basins and drain safely.",
      duration: 35,
      basins: [
        { id: "A", label: "Upper", x: 390, y: 110, w: 180, h: 74, pressure: 42, inflow: 15.5, cap: 100 },
        { id: "B", label: "West",  x: 170, y: 290, w: 180, h: 74, pressure: 22, inflow: 0,    cap: 100 },
        { id: "C", label: "East",  x: 610, y: 290, w: 180, h: 74, pressure: 22, inflow: 0,    cap: 100 }
      ],
      gates: [
        { from: "A", to: "B", state: 0, maxFlow: 14 },
        { from: "A", to: "C", state: 0, maxFlow: 14 },
        { from: "B", to: "DRAIN", state: 1, maxFlow: 12 },
        { from: "C", to: "DRAIN", state: 0, maxFlow: 12 }
      ]
    },
    {
      name: "Level 2: Twin Spillways",
      hint: "Keep both middle terraces steady before feeding the lower reservoir.",
      duration: 42,
      basins: [
        { id: "A", label: "Ridge", x: 390, y: 80,  w: 180, h: 68, pressure: 48, inflow: 19, cap: 100 },
        { id: "B", label: "West",  x: 150, y: 235, w: 170, h: 68, pressure: 30, inflow: 0,  cap: 100 },
        { id: "C", label: "East",  x: 640, y: 235, w: 170, h: 68, pressure: 30, inflow: 0,  cap: 100 },
        { id: "D", label: "Valley",x: 390, y: 385, w: 180, h: 68, pressure: 18, inflow: 0,  cap: 100 }
      ],
      gates: [
        { from: "A", to: "B", state: 1, maxFlow: 15 },
        { from: "A", to: "C", state: 0, maxFlow: 15 },
        { from: "B", to: "D", state: 0, maxFlow: 14 },
        { from: "C", to: "D", state: 1, maxFlow: 14 },
        { from: "D", to: "DRAIN", state: 0, maxFlow: 24 }
      ]
    },
    {
      name: "Level 3: Grand Cascade",
      hint: "Two upper terraces catch heavy rain. Route flows evenly to avoid any blowout.",
      duration: 50,
      basins: [
        { id: "A1", label: "North",  x: 190, y: 80,  w: 170, h: 66, pressure: 45, inflow: 13.5, cap: 100 },
        { id: "A2", label: "South",  x: 600, y: 80,  w: 170, h: 66, pressure: 45, inflow: 13.5, cap: 100 },
        { id: "B1", label: "West",   x: 140, y: 235, w: 170, h: 66, pressure: 25, inflow: 0,    cap: 100 },
        { id: "B2", label: "East",   x: 650, y: 235, w: 170, h: 66, pressure: 25, inflow: 0,    cap: 100 },
        { id: "C",  label: "Cistern",x: 395, y: 385, w: 170, h: 66, pressure: 20, inflow: 0,    cap: 100 }
      ],
      gates: [
        { from: "A1", to: "B1", state: 1, maxFlow: 14 },
        { from: "A1", to: "C",  state: 0, maxFlow: 11 },
        { from: "A2", to: "B2", state: 0, maxFlow: 14 },
        { from: "A2", to: "C",  state: 0, maxFlow: 11 },
        { from: "B1", to: "C",  state: 1, maxFlow: 14 },
        { from: "B2", to: "C",  state: 0, maxFlow: 14 },
        { from: "C",  to: "DRAIN", state: 1, maxFlow: 32 }
      ]
    }
  ];

  // Runtime state
  let currentLevelIdx = 0;
  let basins = [];
  let gates = [];
  let timeLeft = 35;
  let state = "start"; // start | playing | paused | win | lose
  let blowOutBasin = null;
  let lastTime = 0;
  let rainDrops = [];
  let flowPhase = 0;
  let hoveredGateIdx = -1;

  // Rain streaks
  for (let i = 0; i < 85; i++) {
    rainDrops.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      len: 10 + Math.random() * 14,
      speed: 260 + Math.random() * 180
    });
  }

  function loadLevel(idx) {
    currentLevelIdx = idx;
    const def = LEVELS[idx];
    basins = def.basins.map((b) => ({ ...b }));
    gates = def.gates.map((g) => ({ ...g }));
    timeLeft = def.duration;
    blowOutBasin = null;

    hudLevel.textContent = `${idx + 1} / ${LEVELS.length}`;
    levelNameEl.textContent = def.name;
    levelHintEl.textContent = def.hint;
    updateHud();
  }

  function getBasin(id) {
    if (id === "DRAIN") {
      return { x: canvas.width / 2 - 90, y: 525, w: 180, h: 36, isDrain: true };
    }
    return basins.find((b) => b.id === id);
  }

  function getGateEndpoints(gate) {
    const src = getBasin(gate.from);
    const dst = getBasin(gate.to);
    const x1 = src.x + src.w / 2;
    const y1 = src.y + src.h;
    const x2 = dst.x + dst.w / 2;
    const y2 = dst.y;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    return { x1, y1, x2, y2, mx, my };
  }

  function pressureColor(p) {
    if (p < 35) return "#3b82f6";
    if (p < 65) return "#34d399";
    if (p < 85) return "#f59e0b";
    return "#ef4444";
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r.toString().padStart(2, "0")}`;
  }

  function updateHud() {
    hudTimer.textContent = formatTime(timeLeft);
    const peak = basins.reduce((max, b) => Math.max(max, b.pressure), 0);
    hudPeak.textContent = `${Math.round(peak)}%`;
    hudPeak.style.color = pressureColor(peak);
  }

  function stepSimulation(dt) {
    flowPhase += dt * 45;

    // Animate rain
    for (const d of rainDrops) {
      d.x -= dt * 45;
      d.y += dt * d.speed;
      if (d.y > canvas.height) {
        d.y = -20;
        d.x = Math.random() * (canvas.width + 120);
      }
    }

    if (state !== "playing") return;

    timeLeft -= dt;

    // 1. Add monsoon inflow (gentle variation so the storm feels alive)
    const wave = 0.88 + 0.24 * Math.sin(flowPhase * 0.04);
    for (const b of basins) {
      if (b.inflow > 0) {
        b.pressure += b.inflow * wave * dt;
      }
    }

    // 2. Calculate sluice transfers
    const delta = Object.fromEntries(basins.map((b) => [b.id, 0]));
    for (const g of gates) {
      const factor = GATE_STATES[g.state].factor;
      if (factor <= 0) continue;

      const src = getBasin(g.from);
      if (src.pressure <= 0.5) continue;

      // Flow scales gently with source pressure head
      const headBoost = 0.65 + (src.pressure / 100) * 0.7;
      const flow = Math.min(src.pressure, g.maxFlow * factor * headBoost * dt);
      delta[src.id] -= flow;

      if (g.to !== "DRAIN") {
        delta[g.to] += flow;
      }
    }

    // 3. Apply pressure changes & check for blowouts
    for (const b of basins) {
      b.pressure = Math.max(0, b.pressure + delta[b.id]);
      if (b.pressure >= b.cap) {
        b.pressure = b.cap;
        blowOutBasin = b;
        state = "lose";
        showEndScreen(
          false,
          `Pressure Blowout in "${b.label}" Terrace!`,
          "The manometer hit 100% critical pressure. Open sluice gates sooner to redistribute the monsoon surge."
        );
        return;
      }
    }

    // 4. Win check
    if (timeLeft <= 0) {
      timeLeft = 0;
      state = "win";
      const isLast = currentLevelIdx === LEVELS.length - 1;
      showEndScreen(
        true,
        isLast ? "All Terraces Saved!" : "Storm Survived!",
        isLast
          ? "You mastered the monsoon manometers with zero pressure blowouts across every level."
          : "Every terrace stayed safely below blowout pressure. Ready for the next cascade?"
      );
    }

    updateHud();
  }

  function showEndScreen(won, title, message) {
    endTitle.textContent = title;
    endTitle.style.color = won ? "#34d399" : "#ef4444";
    endMessage.textContent = message;
    const hasNext = won && currentLevelIdx < LEVELS.length - 1;
    btnNext.style.display = hasNext ? "inline-block" : "none";
    endOverlay.classList.remove("hidden");
  }

  function drawBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0, "#0f2233");
    grad.addColorStop(0.55, "#153042");
    grad.addColorStop(1, "#0b1a26");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle stepped hillside silhouettes
    ctx.fillStyle = "rgba(18, 42, 58, 0.55)";
    ctx.fillRect(0, 170, canvas.width, 140);
    ctx.fillStyle = "rgba(13, 32, 46, 0.65)";
    ctx.fillRect(0, 310, canvas.width, 150);
    ctx.fillStyle = "rgba(8, 22, 33, 0.75)";
    ctx.fillRect(0, 460, canvas.width, 120);

    // Rain streaks
    ctx.strokeStyle = "rgba(148, 210, 255, 0.18)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (const d of rainDrops) {
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - 4, d.y + d.len);
    }
    ctx.stroke();
  }

  function drawDrain() {
    const d = getBasin("DRAIN");
    ctx.fillStyle = "#102838";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(d.x, d.y, d.w, d.h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#bae6fd";
    ctx.font = "700 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("OUTFLOW DRAIN", d.x + d.w / 2, d.y + d.h / 2);
  }

  function drawPipesAndGates() {
    gates.forEach((g, idx) => {
      const { x1, y1, x2, y2, mx, my } = getGateEndpoints(g);
      const st = GATE_STATES[g.state];

      // Pipe casing
      ctx.strokeStyle = "#1f3a4f";
      ctx.lineWidth = 12;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Animated water stream if open
      if (st.factor > 0) {
        ctx.strokeStyle = st.factor === 1 ? "#38bdf8" : "#7dd3fc";
        ctx.lineWidth = st.factor === 1 ? 6 : 3.5;
        ctx.setLineDash([10, 10]);
        ctx.lineDashOffset = -flowPhase * (st.factor === 1 ? 1.2 : 0.7);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Gate valve button
      const isHover = idx === hoveredGateIdx && state === "playing";
      const r = isHover ? 27 : 24;

      ctx.fillStyle = "#0e1e2b";
      ctx.strokeStyle = isHover ? "#e0f2fe" : st.color;
      ctx.lineWidth = isHover ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.roundRect(mx - r - 8, my - 15, (r + 8) * 2, 30, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = st.color;
      ctx.font = "800 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(st.label, mx, my + 0.5);
    });
  }

  function drawBasins() {
    for (const b of basins) {
      const p = Math.max(0, Math.min(100, b.pressure));
      const color = pressureColor(p);
      const isWarning = p >= 75;
      const isBlowout = blowOutBasin && blowOutBasin.id === b.id;

      // Rain indicator arrows for inflow basins
      if (b.inflow > 0) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.85)";
        ctx.font = "700 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("▼ MONSOON INFLOW", b.x + b.w / 2, b.y - 14);
      }

      // Terrace basin outer frame
      ctx.fillStyle = "#0c1c28";
      ctx.strokeStyle = isBlowout ? "#ef4444" : isWarning ? "#f59e0b" : "#3a5c78";
      ctx.lineWidth = isBlowout ? 4 : isWarning ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 10);
      ctx.fill();
      ctx.stroke();

      // Water fill inside terrace
      const fillH = Math.max(0, (b.h - 6) * (p / 100));
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(b.x + 3, b.y + 3, b.w - 6, b.h - 6, 8);
      ctx.clip();

      const waterGrad = ctx.createLinearGradient(0, b.y + b.h - fillH, 0, b.y + b.h);
      waterGrad.addColorStop(0, color);
      waterGrad.addColorStop(1, "rgba(14, 116, 144, 0.92)");
      ctx.fillStyle = waterGrad;
      ctx.fillRect(b.x + 3, b.y + b.h - 3 - fillH, b.w - 6, fillH);
      ctx.restore();

      // Basin label & percentage
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 13px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`${b.label} Terrace`, b.x + 12, b.y + 22);

      ctx.fillStyle = "#e0f2fe";
      ctx.font = "800 16px system-ui, sans-serif";
      ctx.fillText(`${Math.round(p)}%`, b.x + 12, b.y + 48);

      // Vertical Manometer Gauge Tube on the right side of each terrace
      const gx = b.x + b.w - 22;
      const gy = b.y + 10;
      const gw = 12;
      const gh = b.h - 20;

      ctx.fillStyle = "#061019";
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(gx, gy, gw, gh, 6);
      ctx.fill();
      ctx.stroke();

      const mFill = (gh - 2) * (p / 100);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(gx + 2, gy + gh - 1 - mFill, gw - 4, mFill, 4);
      ctx.fill();

      // Critical red line tick at 85%
      const tickY = gy + gh * 0.15;
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(gx - 3, tickY);
      ctx.lineTo(gx + gw + 3, tickY);
      ctx.stroke();
    }
  }

  function render() {
    drawBackground();
    drawDrain();
    drawPipesAndGates();
    drawBasins();

    if (state === "paused") {
      ctx.fillStyle = "rgba(6, 14, 22, 0.55)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#f0f9ff";
      ctx.font = "800 28px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("PAUSED", canvas.width / 2, canvas.height / 2);
    }
  }

  function loop(ts) {
    if (!lastTime) lastTime = ts;
    const dt = Math.min(0.05, (ts - lastTime) / 1000);
    lastTime = ts;

    stepSimulation(dt);
    render();
    requestAnimationFrame(loop);
  }

  function getCanvasCoords(evt) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (evt.clientX - rect.left) * (canvas.width / rect.width),
      y: (evt.clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  function findGateAt(x, y) {
    for (let i = 0; i < gates.length; i++) {
      const { mx, my } = getGateEndpoints(gates[i]);
      if (Math.abs(x - mx) <= 36 && Math.abs(y - my) <= 20) {
        return i;
      }
    }
    return -1;
  }

  canvas.addEventListener("mousemove", (evt) => {
    const pos = getCanvasCoords(evt);
    hoveredGateIdx = findGateAt(pos.x, pos.y);
    canvas.style.cursor = hoveredGateIdx >= 0 && state === "playing" ? "pointer" : "default";
  });

  canvas.addEventListener("click", (evt) => {
    if (state !== "playing") return;
    const pos = getCanvasCoords(evt);
    const idx = findGateAt(pos.x, pos.y);
    if (idx >= 0) {
      gates[idx].state = (gates[idx].state + 1) % GATE_STATES.length;
    }
  });

  btnStart.addEventListener("click", () => {
    startOverlay.classList.add("hidden");
    loadLevel(0);
    state = "playing";
  });

  btnReset.addEventListener("click", () => {
    if (state === "start") return;
    endOverlay.classList.add("hidden");
    loadLevel(currentLevelIdx);
    state = "playing";
    btnPause.textContent = "Pause";
  });

  btnPause.addEventListener("click", () => {
    if (state === "playing") {
      state = "paused";
      btnPause.textContent = "Resume";
    } else if (state === "paused") {
      state = "playing";
      btnPause.textContent = "Pause";
    }
  });

  btnRetry.addEventListener("click", () => {
    endOverlay.classList.add("hidden");
    loadLevel(currentLevelIdx);
    state = "playing";
    btnPause.textContent = "Pause";
  });

  btnNext.addEventListener("click", () => {
    endOverlay.classList.add("hidden");
    loadLevel((currentLevelIdx + 1) % LEVELS.length);
    state = "playing";
    btnPause.textContent = "Pause";
  });

  window.addEventListener("keydown", (evt) => {
    if (evt.code === "Space" && (state === "playing" || state === "paused")) {
      evt.preventDefault();
      btnPause.click();
    } else if (evt.key.toLowerCase() === "r" && state !== "start") {
      btnReset.click();
    }
  });

  // Boot
  loadLevel(0);
  requestAnimationFrame(loop);
})();
