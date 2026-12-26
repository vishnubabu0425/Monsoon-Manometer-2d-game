(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const hudLevel = document.getElementById("hudLevel");
  const hudTimer = document.getElementById("hudTimer");
  const hudAvg = document.getElementById("hudAvg");
  const hudPeak = document.getElementById("hudPeak");
  const levelNameEl = document.getElementById("levelName");
  const levelHintEl = document.getElementById("levelHint");
  const gateControlsEl = document.getElementById("gateControls");

  const startOverlay = document.getElementById("startOverlay");
  const endOverlay = document.getElementById("endOverlay");
  const endTitle = document.getElementById("endTitle");
  const endMessage = document.getElementById("endMessage");
  const btnStart = document.getElementById("btnStart");
  const btnSound = document.getElementById("btnSound");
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
      name: "Level 1: First Sluice (Guided)",
      hint: "Untimed starter puzzle: open gate [1] to balance both U-tube manometers in the green zone (35%–65%) for 3s.",
      duration: 0,
      untimed: true,
      basins: [
        { id: "A", label: "Upper", x: 390, y: 120, w: 190, h: 76, pressure: 68, inflow: 5.5, cap: 100 },
        { id: "B", label: "Lower", x: 390, y: 310, w: 190, h: 76, pressure: 22, inflow: 0,   cap: 100 }
      ],
      gates: [
        { from: "A", to: "B", state: 0, maxFlow: 12 },
        { from: "B", to: "DRAIN", state: 0, maxFlow: 10 }
      ]
    },
    {
      name: "Level 2: Twin Spillways",
      hint: "Balance both split lanes (West & East) with the cross-link gate before draining through the Valley.",
      duration: 45,
      basins: [
        { id: "A", label: "Ridge",  x: 390, y: 74,  w: 180, h: 66, pressure: 50, inflow: 20, cap: 100 },
        { id: "B", label: "West",   x: 130, y: 225, w: 170, h: 66, pressure: 36, inflow: 0,  cap: 100 },
        { id: "C", label: "East",   x: 660, y: 225, w: 170, h: 66, pressure: 22, inflow: 0,  cap: 100 },
        { id: "D", label: "Valley", x: 390, y: 380, w: 180, h: 66, pressure: 18, inflow: 0,  cap: 100 }
      ],
      gates: [
        { from: "A", to: "B", state: 1, maxFlow: 15 },
        { from: "A", to: "C", state: 0, maxFlow: 15 },
        { from: "B", to: "C", state: 0, maxFlow: 10 },
        { from: "B", to: "D", state: 0, maxFlow: 14 },
        { from: "C", to: "D", state: 1, maxFlow: 14 },
        { from: "D", to: "DRAIN", state: 0, maxFlow: 25 }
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
  let elapsedTime = 0;
  let balancedHold = 0;
  let submergedGateIdx = -1;
  let state = "start"; // start | playing | paused | win | lose
  let blowOutBasin = null;
  let lastTime = 0;
  let rainDrops = [];
  let flowPhase = 0;
  let hoveredGateIdx = -1;
  let selectedGateIdx = 0;
  let lightningAlpha = 0;
  let nextLightning = 6 + Math.random() * 8;
  let mistOffset = 0;
  let shakeTime = 0;
  let blowoutParticles = [];

  // Lightweight procedural Web Audio engine (works offline, no external files)
  let audioCtx = null;
  let rainGain = null;
  let soundEnabled = true;

  function initAudio() {
    if (audioCtx) {
      if (audioCtx.state === "suspended") audioCtx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();

    // Soft filtered pink-ish noise loop for continuous monsoon rainfall
    const bufSize = audioCtx.sampleRate * 2;
    const buf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.28;
    }
    const noise = audioCtx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;

    const filter = audioCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 950;

    rainGain = audioCtx.createGain();
    rainGain.gain.value = soundEnabled ? 0.08 : 0;

    noise.connect(filter);
    filter.connect(rainGain);
    rainGain.connect(audioCtx.destination);
    noise.start();
  }

  function playGateClick(stateIdx) {
    if (!soundEnabled || !audioCtx) return;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(190 + stateIdx * 95, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(110, audioCtx.currentTime + 0.08);
    g.gain.setValueAtTime(0.14, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.09);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.09);
  }

  function playSuccessChime() {
    if (!soundEnabled || !audioCtx) return;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = "sine";
      const t0 = audioCtx.currentTime + i * 0.09;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.09, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
      osc.connect(g);
      g.connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.36);
    });
  }

  // Two-layer monsoon rain streaks (background fine + foreground heavier)
  for (let i = 0; i < 120; i++) {
    const far = i < 65;
    rainDrops.push({
      x: Math.random() * (canvas.width + 160),
      y: Math.random() * canvas.height,
      len: far ? 8 + Math.random() * 8 : 14 + Math.random() * 16,
      speed: far ? 180 + Math.random() * 110 : 320 + Math.random() * 190,
      alpha: far ? 0.12 : 0.28,
      width: far ? 1.0 : 1.6
    });
  }

  // Soft splash rings on flooded paddy surfaces
  const splashes = [];
  for (let i = 0; i < 18; i++) {
    splashes.push({
      t: Math.random(),
      basinIdx: i % 5,
      rx: 0.1 + Math.random() * 0.68,
      ry: 0.25 + Math.random() * 0.55
    });
  }

  function renderGateControls() {
    if (!gateControlsEl) return;
    gateControlsEl.innerHTML = "";
    gates.forEach((g, idx) => {
      const st = GATE_STATES[g.state];
      const isSub = idx === submergedGateIdx && state === "playing";
      const chip = document.createElement("button");
      chip.className = "gate-chip";
      if (isSub) {
        chip.disabled = true;
        chip.style.opacity = "0.55";
        chip.style.borderColor = "#0284c7";
      } else if (idx === selectedGateIdx && state === "playing") {
        chip.style.borderColor = "#38bdf8";
        chip.style.boxShadow = "0 0 0 1px rgba(56, 189, 248, 0.5)";
      }
      chip.title = isSub ? "Submerged by rising floodwater!" : `Key [${idx + 1}] — Click to cycle, Right-click to reverse`;
      chip.innerHTML = `<span class="state-dot" style="background:${isSub ? "#38bdf8" : st.color}"></span><code>${idx + 1}</code> ${g.from}→${g.to === "DRAIN" ? "DRAIN" : g.to}: <span style="color:${isSub ? "#7dd3fc" : st.color}">${isSub ? "SUBMERGED" : st.label}</span>`;
      chip.addEventListener("click", () => {
        if (state !== "playing" || idx === submergedGateIdx) return;
        selectedGateIdx = idx;
        gates[idx].state = (gates[idx].state + 1) % GATE_STATES.length;
        renderGateControls();
      });
      chip.addEventListener("contextmenu", (evt) => {
        evt.preventDefault();
        if (state !== "playing") return;
        selectedGateIdx = idx;
        gates[idx].state = (gates[idx].state + GATE_STATES.length - 1) % GATE_STATES.length;
        renderGateControls();
      });
      gateControlsEl.appendChild(chip);
    });
  }

  function loadLevel(idx) {
    currentLevelIdx = idx;
    const def = LEVELS[idx];
    basins = def.basins.map((b) => ({ ...b }));
    gates = def.gates.map((g) => ({ ...g }));
    timeLeft = def.duration;
    elapsedTime = 0;
    balancedHold = 0;
    submergedGateIdx = -1;
    blowOutBasin = null;
    shakeTime = 0;
    blowoutParticles = [];

    hudLevel.textContent = `${idx + 1} / ${LEVELS.length}`;
    levelNameEl.textContent = def.name;
    levelHintEl.textContent = def.hint;
    renderGateControls();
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
    const def = LEVELS[currentLevelIdx];
    hudTimer.textContent = def && def.untimed
      ? `Hold ${balancedHold.toFixed(1)}/3s`
      : formatTime(timeLeft);
    if (def && !def.untimed) {
      hudTimer.style.color = timeLeft <= 5 ? "#ef4444" : timeLeft <= 10 ? "#f59e0b" : "#eaf3f9";
    } else {
      hudTimer.style.color = "#34d399";
    }
    const avg = basins.length
      ? basins.reduce((sum, b) => sum + b.pressure, 0) / basins.length
      : 0;
    const peak = basins.reduce((max, b) => Math.max(max, b.pressure), 0);
    if (hudAvg) {
      hudAvg.textContent = `${Math.round(avg)}%`;
      hudAvg.style.color = pressureColor(avg);
    }
    hudPeak.textContent = `${Math.round(peak)}%`;
    hudPeak.style.color = pressureColor(peak);
  }

  function stepSimulation(dt) {
    flowPhase += dt * 45;
    mistOffset = (mistOffset + dt * 16) % canvas.width;

    // Occasional distant monsoon sheet lightning
    nextLightning -= dt;
    if (nextLightning <= 0) {
      lightningAlpha = 0.22;
      nextLightning = 7 + Math.random() * 10;
    }
    if (lightningAlpha > 0) {
      lightningAlpha = Math.max(0, lightningAlpha - dt * 0.9);
    }
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
    }
    if (blowoutParticles.length > 0) {
      for (const pt of blowoutParticles) {
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 260 * dt;
        pt.life = Math.max(0, pt.life - dt * 1.1);
      }
      blowoutParticles = blowoutParticles.filter((pt) => pt.life > 0);
    }

    // Animate rain
    for (const d of rainDrops) {
      d.x -= dt * 52;
      d.y += dt * d.speed;
      if (d.y > canvas.height + 20) {
        d.y = -25;
        d.x = Math.random() * (canvas.width + 180);
      }
    }

    // Animate rain splashes on terrace water
    for (const sp of splashes) {
      sp.t += dt * 1.4;
      if (sp.t >= 1) {
        sp.t = 0;
        sp.rx = 0.08 + Math.random() * 0.7;
        sp.ry = 0.25 + Math.random() * 0.55;
      }
    }

    if (state !== "playing") return;

    const levelDef = LEVELS[currentLevelIdx];
    if (!levelDef.untimed) {
      timeLeft -= dt;
      elapsedTime += dt;
      // Submerge the lower drain control lever for 3.2s every 10 seconds
      const cycle = elapsedTime % 10;
      const prevSub = submergedGateIdx;
      submergedGateIdx = cycle >= 6.8 ? gates.length - 1 : -1;
      if (submergedGateIdx !== prevSub) {
        renderGateControls();
      }
    }

    // 1. Add monsoon inflow (primary surge + gentle drizzle on lower terraces)
    const wave = 0.88 + 0.24 * Math.sin(flowPhase * 0.04);
    const delta = Object.fromEntries(basins.map((b) => [b.id, 0]));
    for (const b of basins) {
      const rain = b.inflow > 0 ? b.inflow * wave : 1.2;
      delta[b.id] += rain * dt;
    }

    // 2. Calculate sluice transfers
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

    // 3. Apply pressure changes, record live net rate, & check for blowouts
    for (const b of basins) {
      b.rate = dt > 0 ? delta[b.id] / dt : 0;
      b.pressure = Math.max(0, b.pressure + delta[b.id]);
      if (b.pressure >= b.cap) {
        b.pressure = b.cap;
        blowOutBasin = b;
        shakeTime = 0.45;
        blowoutParticles = [];
        for (let i = 0; i < 36; i++) {
          const ang = -Math.PI + Math.random() * Math.PI * 2;
          const spd = 90 + Math.random() * 210;
          blowoutParticles.push({
            x: b.x + b.w / 2,
            y: b.y + b.h / 2,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 60,
            r: 2.5 + Math.random() * 4,
            life: 1
          });
        }
        state = "lose";
        showEndScreen(
          false,
          `Pressure Blowout in "${b.label}" Terrace!`,
          "The manometer hit 100% critical pressure. Open sluice gates sooner to redistribute the monsoon surge."
        );
        return;
      }
    }

    // 4. Win check (untimed guided balance hold vs timed storm survival)
    if (levelDef.untimed) {
      const allBalanced = basins.every((b) => b.pressure >= 35 && b.pressure <= 65);
      balancedHold = allBalanced ? Math.min(3, balancedHold + dt) : Math.max(0, balancedHold - dt * 0.5);
      if (balancedHold >= 3) {
        state = "win";
        showEndScreen(
          true,
          "Guided Balance Complete!",
          "Both U-tube manometers stayed equalized in the green zone. Ready for the timed Twin Spillways?"
        );
      }
    } else if (timeLeft <= 0) {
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
    if (won) playSuccessChime();
    endTitle.textContent = title;
    endTitle.style.color = won ? "#34d399" : "#ef4444";
    endMessage.textContent = message;
    const hasNext = won && currentLevelIdx < LEVELS.length - 1;
    btnNext.style.display = hasNext ? "inline-block" : "none";
    endOverlay.classList.remove("hidden");
  }

  function drawBackground() {
    // 1. Moody monsoon sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, 210);
    sky.addColorStop(0, "#102130");
    sky.addColorStop(0.55, "#1b3648");
    sky.addColorStop(1, "#294857");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Occasional distant sheet lightning glow
    if (lightningAlpha > 0) {
      ctx.fillStyle = `rgba(210, 238, 255, ${lightningAlpha})`;
      ctx.fillRect(0, 0, canvas.width, 210);
    }

    // 2. Rolling monsoon cloudbank
    ctx.fillStyle = "rgba(18, 34, 48, 0.55)";
    const cloudY = 26;
    for (let i = -1; i < 6; i++) {
      const cx = ((i * 220 + mistOffset * 0.45) % (canvas.width + 260)) - 130;
      ctx.beginPath();
      ctx.ellipse(cx, cloudY, 130, 34, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Distant misty mountain ridges
    ctx.fillStyle = "#18333a";
    ctx.beginPath();
    ctx.moveTo(0, 175);
    ctx.quadraticCurveTo(160, 72, 340, 145);
    ctx.quadraticCurveTo(540, 58, 740, 130);
    ctx.quadraticCurveTo(860, 88, canvas.width, 140);
    ctx.lineTo(canvas.width, canvas.height);
    ctx.lineTo(0, canvas.height);
    ctx.closePath();
    ctx.fill();

    // 4. Stepped lush 2D hillside paddy terraces (background contours)
    const tiers = [
      { y: 150, color: "#21443a", rim: "#366b52", curve: 18 },
      { y: 270, color: "#1c3b32", rim: "#2f6148", curve: -16 },
      { y: 390, color: "#163029", rim: "#27533d", curve: 14 },
      { y: 495, color: "#102320", rim: "#1f4132", curve: -10 }
    ];
    for (const t of tiers) {
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.moveTo(0, t.y);
      ctx.quadraticCurveTo(canvas.width * 0.3, t.y + t.curve, canvas.width * 0.65, t.y - t.curve * 0.7);
      ctx.quadraticCurveTo(canvas.width * 0.85, t.y - t.curve * 0.4, canvas.width, t.y + 6);
      ctx.lineTo(canvas.width, canvas.height);
      ctx.lineTo(0, canvas.height);
      ctx.closePath();
      ctx.fill();

      // Mossy terrace bund highlight ridge
      ctx.strokeStyle = t.rim;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, t.y);
      ctx.quadraticCurveTo(canvas.width * 0.3, t.y + t.curve, canvas.width * 0.65, t.y - t.curve * 0.7);
      ctx.quadraticCurveTo(canvas.width * 0.85, t.y - t.curve * 0.4, canvas.width, t.y + 6);
      ctx.stroke();

      // Subtle background rice-stalk silhouettes along each terrace contour
      ctx.strokeStyle = "rgba(110, 185, 118, 0.25)";
      ctx.lineWidth = 1.4;
      const sway = Math.sin(flowPhase * 0.06 + t.y) * 2.5;
      for (let rx = 18; rx < canvas.width; rx += 22) {
        const ry = t.y - 1;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + sway, ry - 9);
        ctx.stroke();
      }
    }

    // 5. Drifting valley mist band
    const mistGrad = ctx.createLinearGradient(0, 145, 0, 225);
    mistGrad.addColorStop(0, "rgba(195, 225, 235, 0)");
    mistGrad.addColorStop(0.5, "rgba(195, 225, 235, 0.08)");
    mistGrad.addColorStop(1, "rgba(195, 225, 235, 0)");
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, 145, canvas.width, 80);

    // 6. Layered falling monsoon rain
    for (const d of rainDrops) {
      ctx.strokeStyle = `rgba(175, 220, 255, ${d.alpha})`;
      ctx.lineWidth = d.width;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - 5, d.y + d.len);
      ctx.stroke();
    }
  }

  function drawDrain() {
    const d = getBasin("DRAIN");
    // Stone culvert base
    ctx.fillStyle = "#16262f";
    ctx.strokeStyle = "#5c7685";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(d.x - 6, d.y - 3, d.w + 12, d.h + 6, 8);
    ctx.fill();
    ctx.stroke();

    // Animated rushing drainage water
    const drainGrad = ctx.createLinearGradient(d.x, d.y, d.x, d.y + d.h);
    drainGrad.addColorStop(0, "#0284c7");
    drainGrad.addColorStop(1, "#0c4a6e");
    ctx.fillStyle = drainGrad;
    ctx.beginPath();
    ctx.roundRect(d.x, d.y + 2, d.w, d.h - 4, 6);
    ctx.fill();

    ctx.fillStyle = "#e0f2fe";
    ctx.font = "800 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("VALLEY OUTFLOW DRAIN", d.x + d.w / 2, d.y + d.h / 2);
  }

  function drawPipesAndGates() {
    gates.forEach((g, idx) => {
      const { x1, y1, x2, y2, mx, my } = getGateEndpoints(g);
      const st = GATE_STATES[g.state];

      // Outer carved stone channel wall
      ctx.strokeStyle = "#3f535b";
      ctx.lineWidth = 18;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Inner dark recessed stone trough
      ctx.strokeStyle = "#132631";
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Animated water stream if gate is open or half
      if (st.factor > 0) {
        ctx.strokeStyle = st.factor === 1 ? "#38bdf8" : "#7dd3fc";
        ctx.lineWidth = st.factor === 1 ? 7 : 4;
        ctx.setLineDash([12, 10]);
        ctx.lineDashOffset = -flowPhase * (st.factor === 1 ? 1.35 : 0.8);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Mechanical timber/brass sluice gate housing
      const isHover = idx === hoveredGateIdx && state === "playing";
      const isSelected = idx === selectedGateIdx && state === "playing";
      const halfW = isHover || isSelected ? 36 : 33;
      const halfH = isHover || isSelected ? 17 : 15;

      // Keyboard selection halo
      if (isSelected) {
        ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(mx - halfW - 6, my - halfH - 5, (halfW + 6) * 2, (halfH + 5) * 2, 10);
        ctx.stroke();
      }

      // Iron frame ears
      ctx.fillStyle = "#2c3e47";
      ctx.fillRect(mx - halfW - 4, my - halfH + 3, halfW * 2 + 8, halfH * 2 - 6);

      // Gate body
      ctx.fillStyle = "#10202a";
      ctx.strokeStyle = isHover || isSelected ? "#e0f2fe" : st.color;
      ctx.lineWidth = isHover || isSelected ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.roundRect(mx - halfW, my - halfH, halfW * 2, halfH * 2, 7);
      ctx.fill();
      ctx.stroke();

      // Physical sliding shutter bar inside the gate (full = CLOSED, half = HALF, retracted = OPEN)
      const shutterFrac = 1 - st.factor;
      if (shutterFrac > 0) {
        const shH = Math.max(4, (halfH * 2 - 6) * shutterFrac);
        ctx.fillStyle = st.factor === 0 ? "rgba(100, 116, 139, 0.35)" : "rgba(245, 158, 11, 0.25)";
        ctx.beginPath();
        ctx.roundRect(mx - halfW + 3, my - halfH + 3, halfW * 2 - 6, shH, 4);
        ctx.fill();
      }

      // Brass valve handle tick on top
      ctx.strokeStyle = "#d4a359";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(mx, my - halfH);
      ctx.lineTo(mx, my - halfH - 5);
      ctx.moveTo(mx - 8, my - halfH - 5);
      ctx.lineTo(mx + 8, my - halfH - 5);
      ctx.stroke();

      ctx.fillStyle = st.color;
      ctx.font = "800 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(st.label, mx, my + 0.5);

      // Live pressure differential (ΔP) indicator between linked tanks
      const src = getBasin(g.from);
      const dst = getBasin(g.to);
      if (!dst.isDrain) {
        const dp = Math.round(Math.abs(src.pressure - dst.pressure));
        const dpColor = dp >= 35 ? "#f59e0b" : dp >= 20 ? "#7dd3fc" : "#94a3b8";
        ctx.fillStyle = "rgba(8, 18, 28, 0.85)";
        ctx.beginPath();
        ctx.roundRect(mx - 24, my + halfH + 4, 48, 15, 5);
        ctx.fill();
        ctx.fillStyle = dpColor;
        ctx.font = "700 9.5px system-ui, sans-serif";
        ctx.fillText(`ΔP ${dp}%`, mx, my + halfH + 11.5);
      }
    });
  }

  function drawBasins() {
    const sway = Math.sin(flowPhase * 0.08) * 2.5;

    basins.forEach((b, bIdx) => {
      const p = Math.max(0, Math.min(100, b.pressure));
      const color = pressureColor(p);
      const isWarning = p >= 75;
      const isBlowout = blowOutBasin && blowOutBasin.id === b.id;

      // Monsoon rain inflow indicator
      if (b.inflow > 0) {
        ctx.fillStyle = "rgba(125, 211, 252, 0.92)";
        ctx.font = "700 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("▼ MONSOON INFLOW", b.x + b.w / 2, b.y - 16);
      }

      // Mossy soil embankment shadow behind each terraced paddy
      ctx.fillStyle = "rgba(8, 22, 18, 0.65)";
      ctx.beginPath();
      ctx.roundRect(b.x - 5, b.y + 4, b.w + 10, b.h + 6, 12);
      ctx.fill();

      // Lush grassy rim & tiny rice stalks sprouting along the top bund
      ctx.strokeStyle = "#4d8b55";
      ctx.lineWidth = 2;
      for (let rx = b.x + 14; rx < b.x + b.w - 30; rx += 16) {
        ctx.beginPath();
        ctx.moveTo(rx, b.y + 1);
        ctx.lineTo(rx + sway, b.y - 7);
        ctx.stroke();
      }

      // Stacked stone retaining wall / tank frame
      ctx.fillStyle = "#12232c";
      ctx.strokeStyle = isBlowout ? "#ef4444" : isWarning ? "#f59e0b" : "#6b7f7e";
      ctx.lineWidth = isBlowout ? 4 : isWarning ? 3 : 2.5;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 10);
      ctx.fill();
      ctx.stroke();

      // Water fill inside terrace paddy / tank
      const fillH = Math.max(0, (b.h - 6) * (p / 100));
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(b.x + 3, b.y + 3, b.w - 6, b.h - 6, 8);
      ctx.clip();

      const waterGrad = ctx.createLinearGradient(0, b.y + b.h - fillH, 0, b.y + b.h);
      waterGrad.addColorStop(0, color);
      waterGrad.addColorStop(1, "rgba(12, 92, 118, 0.94)");
      ctx.fillStyle = waterGrad;
      ctx.fillRect(b.x + 3, b.y + b.h - 3 - fillH, b.w - 6, fillH);

      // Animated wavy water surface ripple
      if (fillH > 4) {
        const surfY = b.y + b.h - 3 - fillH;
        ctx.strokeStyle = "rgba(224, 242, 254, 0.55)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let wx = b.x + 4; wx <= b.x + b.w - 42; wx += 8) {
          const wy = surfY + Math.sin(flowPhase * 0.12 + wx * 0.09) * 1.5;
          if (wx === b.x + 4) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.stroke();
      }

      // Rain splash rings inside the flooded paddy
      for (const sp of splashes) {
        if (sp.basinIdx % basins.length !== bIdx) continue;
        const sx = b.x + sp.rx * (b.w - 28);
        const sy = b.y + sp.ry * b.h;
        if (sy < b.y + b.h - 3 - fillH) continue;
        ctx.strokeStyle = `rgba(224, 242, 254, ${(1 - sp.t) * 0.45})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 3 + sp.t * 10, 1.5 + sp.t * 4, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // Basin label, pressure percentage, & live balance status badge
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 13px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`${b.label} Terrace`, b.x + 12, b.y + 20);

      ctx.fillStyle = "#e0f2fe";
      ctx.font = "800 16px system-ui, sans-serif";
      ctx.fillText(`${Math.round(p)}%`, b.x + 12, b.y + 46);

      const statusText = p < 35 ? "LOW" : p <= 65 ? "BALANCED" : p < 85 ? "HIGH" : "CRITICAL";
      ctx.fillStyle = color;
      ctx.font = "800 10px system-ui, sans-serif";
      ctx.fillText(statusText, b.x + 58, b.y + 44);

      // Live water level rise / fall rate indicator
      const rate = b.rate || 0;
      const rateArrow = rate > 0.2 ? "▲" : rate < -0.2 ? "▼" : "•";
      ctx.fillStyle = rate > 0.2 ? "#fbbf24" : rate < -0.2 ? "#7dd3fc" : "#94a3b8";
      ctx.font = "700 9.5px system-ui, sans-serif";
      ctx.fillText(`${rateArrow} ${rate >= 0 ? "+" : ""}${rate.toFixed(1)}%/s`, b.x + 58, b.y + 56);

      // Classic brass & glass U-tube Manometer mounted on each linked tank
      const ux = b.x + b.w - 38;
      const uy = b.y + 8;
      const uw = 28;
      const uh = b.h - 18;
      const armW = 7;
      const rArmX = ux + uw - armW;
      const botY = uy + uh;
      const isBalanced = p >= 35 && p <= 65;

      // Soft emerald glow when water columns are equalized in balance
      if (isBalanced) {
        ctx.save();
        ctx.strokeStyle = "rgba(52, 211, 153, 0.35)";
        ctx.lineWidth = 14;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(ux + armW / 2, uy + 2);
        ctx.lineTo(ux + armW / 2, botY - 4);
        ctx.quadraticCurveTo(ux + uw / 2, botY + 5, rArmX + armW / 2, botY - 4);
        ctx.lineTo(rArmX + armW / 2, uy + 2);
        ctx.stroke();
        ctx.restore();
      }

      // U-tube brass frame backing (left arm, right arm, bottom bend)
      ctx.strokeStyle = isBalanced ? "#34d399" : "#b79b6a";
      ctx.lineWidth = 9.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(ux + armW / 2, uy + 2);
      ctx.lineTo(ux + armW / 2, botY - 4);
      ctx.quadraticCurveTo(ux + uw / 2, botY + 5, rArmX + armW / 2, botY - 4);
      ctx.lineTo(rArmX + armW / 2, uy + 2);
      ctx.stroke();

      // Inner dark glass channel
      ctx.strokeStyle = "#061019";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(ux + armW / 2, uy + 2);
      ctx.lineTo(ux + armW / 2, botY - 4);
      ctx.quadraticCurveTo(ux + uw / 2, botY + 5, rArmX + armW / 2, botY - 4);
      ctx.lineTo(rArmX + armW / 2, uy + 2);
      ctx.stroke();

      // Differential two-column fluid (equalizes at 50% equilibrium)
      const diff = (p - 50) / 50; // -1 (low) to +1 (full)
      const eqRatio = 0.52;
      const leftRatio = Math.max(0.14, Math.min(0.92, eqRatio - diff * 0.34));
      const rightRatio = Math.max(0.14, Math.min(0.92, eqRatio + diff * 0.38));
      const lTop = botY - 4 - (uh - 8) * leftRatio;
      const rTop = botY - 4 - (uh - 8) * rightRatio;

      ctx.strokeStyle = color;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(ux + armW / 2, lTop);
      ctx.lineTo(ux + armW / 2, botY - 4);
      ctx.quadraticCurveTo(ux + uw / 2, botY + 5, rArmX + armW / 2, botY - 4);
      ctx.lineTo(rArmX + armW / 2, rTop);
      ctx.stroke();

      // Equilibrium (EQ) reference datum line across both columns
      const eqY = botY - 4 - (uh - 8) * eqRatio;
      ctx.strokeStyle = isBalanced ? "rgba(52, 211, 153, 0.9)" : "rgba(226, 232, 240, 0.45)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(ux - 2, eqY);
      ctx.lineTo(ux + uw + 2, eqY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Critical blowout threshold tick on right arm at 85%
      const tickY = botY - 4 - (uh - 8) * 0.85;
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(rArmX - 2, tickY);
      ctx.lineTo(rArmX + armW + 2, tickY);
      ctx.stroke();

      // Overflowing water spill droplets when pressure is critically high (>= 85%)
      if (p >= 85 && state === "playing") {
        ctx.fillStyle = "rgba(125, 211, 252, 0.85)";
        for (let i = 0; i < 4; i++) {
          const dropY = ((flowPhase * 1.4 + i * 18) % 28);
          ctx.beginPath();
          ctx.arc(b.x - 4, b.y + 8 + dropY, 2.2, 0, Math.PI * 2);
          ctx.arc(b.x + b.w + 4, b.y + 12 + dropY, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  }

  function drawPressureAlert() {
    if (state !== "playing") return;
    const hottest = basins.reduce((a, b) => (b.pressure > a.pressure ? b : a), basins[0]);
    if (!hottest || hottest.pressure < 75) return;

    const critical = hottest.pressure >= 85;
    const pulse = 0.65 + 0.35 * Math.sin(flowPhase * 0.25);
    const label = critical
      ? `⚠ CRITICAL PRESSURE: ${hottest.label} Terrace (${Math.round(hottest.pressure)}%)`
      : `⚠ HIGH PRESSURE WARNING: ${hottest.label} Terrace (${Math.round(hottest.pressure)}%)`;

    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.fillStyle = critical ? "rgba(185, 28, 28, 0.92)" : "rgba(180, 83, 9, 0.9)";
    ctx.strokeStyle = critical ? "#fca5a5" : "#fde68a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(canvas.width / 2 - 210, 14, 420, 30, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fff";
    ctx.font = "800 12.5px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, canvas.width / 2, 29);
    ctx.restore();
  }

  function drawRunoffBadge() {
    if (state !== "playing") return;
    const wave = 0.88 + 0.24 * Math.sin(flowPhase * 0.04);
    const label = wave > 1.04 ? "HEAVY RUNOFF" : wave > 0.94 ? "STEADY RAIN" : "LIGHT MONSOON";
    const color = wave > 1.04 ? "#38bdf8" : wave > 0.94 ? "#7dd3fc" : "#94a3b8";

    ctx.fillStyle = "rgba(10, 22, 34, 0.72)";
    ctx.strokeStyle = "rgba(125, 211, 252, 0.3)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(14, 14, 134, 24, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = "800 10.5px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`🌧 ${label}`, 81, 26);
  }

  function drawTutorialBanner() {
    if (state !== "playing" || !LEVELS[currentLevelIdx].untimed) return;
    const allBalanced = basins.every((b) => b.pressure >= 35 && b.pressure <= 65);
    let msg = "";
    if (allBalanced) {
      msg = "Step 3/3: Great! Keep both U-tubes BALANCED in the green zone for 3s.";
    } else if (gates[0] && gates[0].state === 0) {
      msg = "Step 1/3: Click Gate [1] (or press 1) to open flow from Upper to Lower.";
    } else {
      msg = "Step 2/3: Watch both U-tube columns equalize near the dashed EQ line (35%–65%).";
    }

    ctx.fillStyle = "rgba(10, 26, 38, 0.86)";
    ctx.strokeStyle = allBalanced ? "#34d399" : "#38bdf8";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(canvas.width / 2 - 265, 50, 530, 28, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = allBalanced ? "#a7f3d0" : "#e0f2fe";
    ctx.font = "700 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(msg, canvas.width / 2, 64);
  }

  function drawFloodwater() {
    if (state !== "playing" || LEVELS[currentLevelIdx].untimed) return;
    const cycle = elapsedTime % 10;
    const surgeH = cycle >= 6.8 ? 92 : 24 + (cycle / 6.8) * 32;
    const topY = canvas.height - surgeH;

    const grad = ctx.createLinearGradient(0, topY, 0, canvas.height);
    grad.addColorStop(0, "rgba(14, 116, 144, 0.42)");
    grad.addColorStop(1, "rgba(7, 45, 68, 0.65)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, topY, canvas.width, surgeH);

    // Wavy rising flood crest
    ctx.strokeStyle = "rgba(125, 211, 252, 0.6)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= canvas.width; x += 20) {
      const y = topY + Math.sin(flowPhase * 0.1 + x * 0.03) * 2.5;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    if (submergedGateIdx >= 0) {
      ctx.fillStyle = "rgba(12, 74, 110, 0.9)";
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(canvas.width - 210, 14, 196, 24, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#e0f2fe";
      ctx.font = "800 10.5px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`🌊 GATE [${submergedGateIdx + 1}] SUBMERGED`, canvas.width - 112, 26);
    }
  }

  function render() {
    ctx.save();
    if (shakeTime > 0) {
      const mag = shakeTime * 16;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    drawBackground();
    drawDrain();
    drawPipesAndGates();
    drawBasins();
    drawFloodwater();
    drawRunoffBadge();
    drawTutorialBanner();
    drawPressureAlert();

    // Water spray burst particles on blowout
    for (const pt of blowoutParticles) {
      ctx.fillStyle = `rgba(125, 211, 252, ${pt.life})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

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
      if (i === submergedGateIdx) continue;
      const { mx, my } = getGateEndpoints(gates[i]);
      if (Math.abs(x - mx) <= 38 && Math.abs(y - my) <= 20) {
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
      selectedGateIdx = idx;
      gates[idx].state = (gates[idx].state + 1) % GATE_STATES.length;
      playGateClick(gates[idx].state);
      renderGateControls();
    }
  });

  canvas.addEventListener("contextmenu", (evt) => {
    evt.preventDefault();
    if (state !== "playing") return;
    const pos = getCanvasCoords(evt);
    const idx = findGateAt(pos.x, pos.y);
    if (idx >= 0) {
      selectedGateIdx = idx;
      gates[idx].state = (gates[idx].state + GATE_STATES.length - 1) % GATE_STATES.length;
      renderGateControls();
    }
  });

  btnStart.addEventListener("click", () => {
    initAudio();
    startOverlay.classList.add("hidden");
    loadLevel(0);
    state = "playing";
  });

  if (btnSound) {
    btnSound.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      btnSound.textContent = soundEnabled ? "Sound: On" : "Sound: Off";
      if (rainGain && audioCtx) {
        rainGain.gain.setTargetAtTime(soundEnabled ? 0.08 : 0, audioCtx.currentTime, 0.08);
      }
    });
  }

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
      return;
    }
    if (evt.key.toLowerCase() === "r" && state !== "start") {
      btnReset.click();
      return;
    }
    if (state !== "playing") return;

    // Direct number keys 1-9 to cycle gates
    const num = parseInt(evt.key, 10);
    if (num >= 1 && num <= gates.length) {
      const targetIdx = num - 1;
      if (targetIdx === submergedGateIdx) return;
      selectedGateIdx = targetIdx;
      gates[selectedGateIdx].state = (gates[selectedGateIdx].state + 1) % GATE_STATES.length;
      playGateClick(gates[selectedGateIdx].state);
      renderGateControls();
      return;
    }

    // Arrow / WASD selection and operation
    if (evt.key === "ArrowRight" || evt.key.toLowerCase() === "d") {
      selectedGateIdx = (selectedGateIdx + 1) % gates.length;
      renderGateControls();
    } else if (evt.key === "ArrowLeft" || evt.key.toLowerCase() === "a") {
      selectedGateIdx = (selectedGateIdx + gates.length - 1) % gates.length;
      renderGateControls();
    } else if (evt.key === "ArrowUp" || evt.key.toLowerCase() === "w" || evt.key === "Enter") {
      evt.preventDefault();
      if (selectedGateIdx === submergedGateIdx) return;
      gates[selectedGateIdx].state = evt.key === "Enter"
        ? (gates[selectedGateIdx].state + 1) % GATE_STATES.length
        : Math.min(GATE_STATES.length - 1, gates[selectedGateIdx].state + 1);
      playGateClick(gates[selectedGateIdx].state);
      renderGateControls();
    } else if (evt.key === "ArrowDown" || evt.key.toLowerCase() === "s") {
      evt.preventDefault();
      if (selectedGateIdx === submergedGateIdx) return;
      gates[selectedGateIdx].state = Math.max(0, gates[selectedGateIdx].state - 1);
      playGateClick(gates[selectedGateIdx].state);
      renderGateControls();
    }
  });

  // Boot
  loadLevel(0);
  requestAnimationFrame(loop);
})();
