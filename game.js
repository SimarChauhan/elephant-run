(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const progressFill = document.getElementById("progressFill");
  const progressLabel = document.getElementById("progressLabel");
  const scoreVal = document.getElementById("scoreVal");
  const muteBtn = document.getElementById("muteBtn");
  const bottomHint = document.getElementById("bottomHint");

  const startOverlay = document.getElementById("startOverlay");
  const crashOverlay = document.getElementById("crashOverlay");
  const crashSub = document.getElementById("crashSub");
  const askOverlay = document.getElementById("askOverlay");
  const yesOverlay = document.getElementById("yesOverlay");
  const finalStats = document.getElementById("finalStats");

  const startBtn = document.getElementById("startBtn");
  const retryBtn = document.getElementById("retryBtn");
  const yesBtn = document.getElementById("yesBtn");
  const noBtn = document.getElementById("noBtn");
  const endlessBtn = document.getElementById("endlessBtn");
  const replayBtn = document.getElementById("replayBtn");

  // ==================== AUDIO ====================
  let audioCtx = null;
  let muted = false;

  function getAudio() {
    if (muted) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function beep(freqStart, freqEnd, dur = 0.11, type = "triangle", vol = 0.08) {
    const ac = getAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + dur);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function playJump(isDouble) {
    beep(isDouble ? 360 : 250, isDouble ? 620 : 460, 0.12, "triangle", 0.08);
  }
  function playCoin() {
    beep(660, 990, 0.11, "sine", 0.07);
  }
  function playCrash() {
    beep(190, 75, 0.22, "sawtooth", 0.07);
  }
  function playWin() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      setTimeout(() => beep(f, f * 1.01, 0.22, "triangle", 0.08), i * 80);
    });
  }

  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteBtn.textContent = muted ? "SFX OFF" : "SFX ON";
  });

  // ==================== CANVAS SIZING ====================
  let W = 800;
  let H = 420;
  let dpr = 1;

  function groundY() {
    return Math.floor(H * 0.78);
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    W = Math.max(300, Math.floor(rect.width));
    H = Math.max(260, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ==================== GAME CONSTANTS & STATE ====================
  const FINISH_DISTANCE = 5600; // ~16-18 seconds of fun running
  const GRAVITY = 1950;
  const JUMP_VEL = -690;
  const DOUBLE_JUMP_VEL = -590;

  // "ready" | "running" | "crashed" | "finishing" | "ask" | "celebrate"
  let state = "ready";
  let endless = false;
  let distance = 0;
  let speed = 330;
  let score = 0;
  let bestScore = 0;
  let peanuts = 0;
  let time = 0;
  let finishTimer = 0;
  let noDodges = 0;

  const NO_LABELS = ["No", "Sure?", "Nice try", "Too slow", "Nope", "Okay yes"];

  // Player elephant
  const player = {
    x: 110,
    y: 0, // offset above ground (<= 0)
    vy: 0,
    jumpsLeft: 2,
    runPhase: 0,
    squash: 1,
    blinkTimer: 2.5,
    blinking: false,
  };

  // Partner elephant at finish line (and running together in endless mode)
  const partner = {
    x: 0,
    y: 0,
    vy: 0,
    facing: -1,
    runPhase: 0,
    squash: 1,
    visible: false,
  };
  let partnerJumpQueue = [];

  let obstacles = [];
  let coins = [];
  let particles = [];
  let clouds = Array.from({ length: 5 }, (_, i) => ({
    x: i * 220 + 60,
    y: 45 + (i % 3) * 36,
    w: 54 + (i % 3) * 20,
    speed: 14 + (i % 3) * 5,
  }));
  let hillOffset = 0;
  let nextObstacleDist = 520;
  let nextCoinDist = 360;

  // ==================== SPAWNING ====================
  function spawnParticles(x, y, count, color = "#1c1b18", confetti = false) {
    const palette = ["#d95d39", "#e9b44c", "#1c1b18", "#5f8d6b", "#7a8da8"];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = confetti ? 90 + Math.random() * 240 : 30 + Math.random() * 95;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - (confetti ? 150 : 35),
        size: confetti ? 4 + Math.random() * 5 : 2.5 + Math.random() * 3,
        color: confetti ? palette[Math.floor(Math.random() * palette.length)] : color,
        life: 0,
        maxLife: confetti ? 1.2 + Math.random() * 0.9 : 0.35 + Math.random() * 0.25,
        rot: Math.random() * Math.PI * 2,
        rotSpd: (Math.random() - 0.5) * 9,
        confetti,
      });
    }
  }

  function spawnObstacle() {
    const kind = Math.random();
    if (kind < 0.45) {
      // Tall slim cactus
      obstacles.push({ x: W + 40, w: 22, h: 46, type: "cactus" });
    } else if (kind < 0.78) {
      // Double small cacti
      obstacles.push({ x: W + 40, w: 42, h: 34, type: "double" });
    } else {
      // Low rock mound
      obstacles.push({ x: W + 40, w: 36, h: 28, type: "rock" });
    }
  }

  function spawnCoinArc() {
    const count = 3;
    const baseY = groundY() - (Math.random() < 0.5 ? 85 : 120);
    for (let i = 0; i < count; i++) {
      coins.push({
        x: W + 40 + i * 36,
        y: baseY - (i === 1 ? 18 : 0),
        r: 9,
        collected: false,
      });
    }
  }

  // ==================== CONTROLS ====================
  function doJump() {
    if (state === "ready") {
      startRun(false);
      return;
    }
    if (state === "crashed") {
      startRun(endless);
      return;
    }
    if (state !== "running") return;

    if (player.jumpsLeft > 0) {
      const isDouble = player.jumpsLeft === 1 && player.y < -4;
      const vel = isDouble ? DOUBLE_JUMP_VEL : JUMP_VEL;
      player.vy = vel;
      player.jumpsLeft--;
      player.squash = 1.18;
      playJump(isDouble);
      spawnParticles(player.x - 10, groundY() + player.y - 4, 6, "#b8b2a6", false);

      if (endless && partner.visible) {
        partnerJumpQueue.push({ triggerAt: time + 0.11, vel });
      }
    }
  }

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    doJump();
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      if (state === "ask" || state === "celebrate") return;
      e.preventDefault();
      doJump();
    }
  });

  // ==================== STATE TRANSITIONS ====================
  function hideOverlays() {
    startOverlay.classList.add("hidden");
    crashOverlay.classList.add("hidden");
    askOverlay.classList.add("hidden");
    yesOverlay.classList.add("hidden");
  }

  function resetNoButton() {
    noDodges = 0;
    noBtn.classList.remove("dodging", "btn-accent");
    noBtn.classList.add("btn-outline");
    noBtn.style.left = "";
    noBtn.style.top = "";
    noBtn.style.transform = "";
    noBtn.textContent = NO_LABELS[0];
    noBtn.onclick = handleNoDodge;
    noBtn.onmouseenter = handleNoDodge;
  }

  function startRun(isEndless = false) {
    getAudio();
    endless = isEndless;
    state = "running";
    distance = 0;
    speed = 340;
    score = 0;
    peanuts = 0;
    obstacles = [];
    coins = [];
    particles = [];
    nextObstacleDist = 420;
    nextCoinDist = 280;
    finishTimer = 0;

    player.x = Math.min(130, W * 0.22);
    player.y = 0;
    player.vy = 0;
    player.jumpsLeft = 2;
    player.squash = 1;

    partnerJumpQueue = [];
    if (endless) {
      partner.visible = true;
      partner.x = Math.max(46, player.x - 52);
      partner.y = 0;
      partner.vy = 0;
      partner.facing = 1;
      partner.runPhase = 0.8;
      partner.squash = 1;
    } else {
      partner.visible = false;
      partner.facing = -1;
    }

    hideOverlays();
    resetNoButton();
    bottomHint.textContent = endless
      ? "RUNNING TOGETHER · TAP OR SPACE TO JUMP"
      : "TAP ANYWHERE OR PRESS SPACE TO JUMP";
  }

  function triggerCrash() {
    state = "crashed";
    playCrash();
    spawnParticles(player.x + 12, groundY() + player.y - 22, 12, "#d95d39", false);
    bestScore = Math.max(bestScore, Math.floor(score));

    if (endless) {
      crashSub.textContent = `Score: ${Math.floor(score)} · Best: ${bestScore}`;
    } else {
      const pct = Math.min(99, Math.floor((distance / FINISH_DISTANCE) * 100));
      crashSub.textContent = `You got ${pct}% of the way there.`;
    }
    crashOverlay.classList.remove("hidden");
  }

  function triggerFinish() {
    state = "finishing";
    obstacles = [];
    coins = [];
    partner.visible = true;
    partner.x = W + 70;
    partner.y = 0;
    partner.vy = 0;
    partner.facing = -1;
    partner.squash = 1;
    finishTimer = 0;
    playWin();
  }

  function triggerYes() {
    state = "celebrate";
    playWin();
    askOverlay.classList.add("hidden");
    noBtn.classList.remove("dodging");
    finalStats.textContent = `Score: ${Math.floor(score)} · ${peanuts} pickups collected`;
    yesOverlay.classList.remove("hidden");

    player.vy = -420;
    partner.vy = -420;
    spawnParticles(W * 0.5, groundY() - 90, 48, "#d95d39", true);
  }

  function handleNoDodge(e) {
    if (e) e.preventDefault();
    noDodges++;
    if (noDodges >= NO_LABELS.length - 1) {
      noBtn.textContent = NO_LABELS[NO_LABELS.length - 1];
      noBtn.classList.remove("btn-outline");
      noBtn.classList.add("btn-accent");
      noBtn.onclick = triggerYes;
      noBtn.onmouseenter = null;
      return;
    }

    beep(300 + noDodges * 35, 220, 0.08, "sine", 0.05);
    noBtn.textContent = NO_LABELS[noDodges];
    noBtn.classList.add("dodging");

    const pad = 24;
    const rect = noBtn.getBoundingClientRect();
    const maxX = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxY = Math.max(pad, window.innerHeight - rect.height - pad);
    noBtn.style.left = `${pad + Math.random() * (maxX - pad)}px`;
    noBtn.style.top = `${pad + Math.random() * (maxY - pad)}px`;
  }

  startBtn.addEventListener("click", () => startRun(false));
  retryBtn.addEventListener("click", () => startRun(endless));
  yesBtn.addEventListener("click", triggerYes);
  endlessBtn.addEventListener("click", () => startRun(true));
  replayBtn.addEventListener("click", () => startRun(false));
  resetNoButton();

  // ==================== DRAWING ====================
  function drawElephant(x, y, facing = 1, runPhase = 0, squash = 1, accent = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing * (2 - squash), squash);

    const body = accent ? "#d95d39" : "#252420";
    const ear = accent ? "#c24c2a" : "#3a3832";
    const legSwing = Math.sin(runPhase) * 6;

    // Shadow on ground when close
    ctx.fillStyle = "rgba(28, 27, 24, 0.1)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tail
    ctx.strokeStyle = body;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-24, -22);
    ctx.quadraticCurveTo(-32, -20, -30, -13);
    ctx.stroke();

    // Back legs
    ctx.fillStyle = ear;
    ctx.beginPath();
    ctx.roundRect(-18 - legSwing * 0.5, -14, 9, 14, 3);
    ctx.roundRect(6 + legSwing * 0.5, -14, 9, 14, 3);
    ctx.fill();

    // Body
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(-2, -24, 24, 17, 0, 0, Math.PI * 2);
    ctx.fill();

    // Front legs
    ctx.beginPath();
    ctx.roundRect(-14 + legSwing * 0.6, -13, 9, 13, 3);
    ctx.roundRect(10 - legSwing * 0.6, -13, 9, 13, 3);
    ctx.fill();

    // Head
    ctx.beginPath();
    ctx.arc(17, -34, 15, 0, Math.PI * 2);
    ctx.fill();

    // Floppy ear
    ctx.fillStyle = ear;
    ctx.beginPath();
    ctx.ellipse(5, -33, 10, 13, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // Trunk
    ctx.strokeStyle = body;
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(28, -31);
    ctx.quadraticCurveTo(39, -29, 36, -39);
    ctx.stroke();

    // Eye
    ctx.fillStyle = "#fbf9f4";
    if (player.blinking && !accent) {
      ctx.fillRect(19, -37, 5, 1.5);
    } else {
      ctx.beginPath();
      ctx.arc(22, -36, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawObstacle(ob) {
    const gy = groundY();
    ctx.fillStyle = "#4b4840";
    if (ob.type === "cactus") {
      ctx.beginPath();
      ctx.roundRect(ob.x + 6, gy - ob.h, 10, ob.h, 5);
      ctx.roundRect(ob.x, gy - ob.h + 12, 8, 6, 3);
      ctx.roundRect(ob.x, gy - ob.h + 4, 5, 14, 2.5);
      ctx.roundRect(ob.x + 14, gy - ob.h + 18, 8, 6, 3);
      ctx.roundRect(ob.x + 17, gy - ob.h + 10, 5, 14, 2.5);
      ctx.fill();
    } else if (ob.type === "double") {
      ctx.beginPath();
      ctx.roundRect(ob.x + 4, gy - ob.h, 10, ob.h, 5);
      ctx.roundRect(ob.x + 24, gy - ob.h + 6, 10, ob.h - 6, 5);
      ctx.roundRect(ob.x, gy - ob.h + 10, 7, 5, 2);
      ctx.roundRect(ob.x + 31, gy - ob.h + 14, 8, 5, 2);
      ctx.fill();
    } else {
      // Geometric rock
      ctx.beginPath();
      ctx.moveTo(ob.x, gy);
      ctx.lineTo(ob.x + 9, gy - ob.h);
      ctx.lineTo(ob.x + 26, gy - ob.h + 4);
      ctx.lineTo(ob.x + ob.w, gy);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawScene() {
    const gy = groundY();

    // Clean warm paper background
    ctx.fillStyle = "#fbf9f4";
    ctx.fillRect(0, 0, W, H);

    // Subtle drifting clouds
    ctx.fillStyle = "#ede9df";
    for (const c of clouds) {
      ctx.beginPath();
      ctx.roundRect(c.x, c.y, c.w, 12, 6);
      ctx.roundRect(c.x + 10, c.y - 8, c.w * 0.55, 10, 5);
      ctx.fill();
    }

    // Minimalist parallax distant hills
    ctx.fillStyle = "#f0ece2";
    ctx.beginPath();
    ctx.moveTo(0, gy);
    for (let x = 0; x <= W + 80; x += 80) {
      const h = 22 + Math.sin((x + hillOffset) * 0.008) * 16 + Math.cos((x + hillOffset) * 0.017) * 8;
      ctx.lineTo(x, gy - h);
    }
    ctx.lineTo(W, gy);
    ctx.closePath();
    ctx.fill();

    // Horizon line
    ctx.strokeStyle = "#d4cec2";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();

    // Little moving ground pebbles
    ctx.fillStyle = "#d4cec2";
    for (let i = 0; i < 14; i++) {
      const px = ((i * 97 - distance * 0.9) % (W + 40) + (W + 40)) % (W + 40) - 20;
      const py = gy + 8 + (i % 3) * 7;
      ctx.fillRect(px, py, 6 + (i % 3) * 3, 2);
    }

    // Finish flag approaching in final stretch
    if (!endless && state === "running" && FINISH_DISTANCE - distance < W) {
      const flagX = player.x + (FINISH_DISTANCE - distance);
      ctx.strokeStyle = "#1c1b18";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(flagX, gy);
      ctx.lineTo(flagX, gy - 66);
      ctx.stroke();

      ctx.fillStyle = "#d95d39";
      ctx.beginPath();
      ctx.moveTo(flagX, gy - 66);
      ctx.lineTo(flagX + 26, gy - 56);
      ctx.lineTo(flagX, gy - 46);
      ctx.closePath();
      ctx.fill();
    }

    // Collectibles (warm golden rings/dots)
    for (const c of coins) {
      if (c.collected) continue;
      const bob = Math.sin(time * 5 + c.x * 0.05) * 3;
      ctx.fillStyle = "#e9b44c";
      ctx.beginPath();
      ctx.arc(c.x, c.y + bob, c.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fbf9f4";
      ctx.beginPath();
      ctx.arc(c.x - 2, c.y + bob - 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Obstacles
    for (const ob of obstacles) {
      drawObstacle(ob);
    }

    // Partner elephant (at finish or running alongside in endless mode)
    if (partner.visible) {
      drawElephant(
        partner.x,
        gy + partner.y,
        partner.facing,
        partner.runPhase,
        partner.squash,
        true
      );
    }

    // Player elephant
    drawElephant(player.x, gy + player.y, 1, player.runPhase, player.squash, false);

    // Particles
    for (const p of particles) {
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.confetti) {
        ctx.fillRect(-p.size * 0.6, -p.size * 0.35, p.size * 1.2, p.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // ==================== UPDATE LOOP ====================
  function update(dt) {
    time += dt;

    // Blink timer
    player.blinkTimer -= dt;
    if (player.blinkTimer <= 0) {
      player.blinking = !player.blinking;
      player.blinkTimer = player.blinking ? 0.11 : 2.4 + Math.random() * 2.2;
    }

    // Clouds drift
    for (const c of clouds) {
      c.x -= c.speed * dt;
      if (c.x + c.w < -10) c.x = W + 20;
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.confetti ? 320 : 120) * dt;
      p.rot += p.rotSpd * dt;
      if (p.life >= p.maxLife) particles.splice(i, 1);
    }

    // Squash recovery
    player.squash += (1 - player.squash) * Math.min(1, dt * 14);

    if (state === "ready") {
      player.x = Math.min(130, W * 0.22);
      player.runPhase += dt * 4;
      return;
    }

    if (state === "running") {
      // Smoothly ramp speed for fun pacing
      speed = Math.min(540, 340 + distance * 0.022);
      const dx = speed * dt;
      distance += dx;
      hillOffset += dx * 0.25;
      score += dx * 0.05;

      // Player physics
      player.y += player.vy * dt;
      player.vy += GRAVITY * dt;
      if (player.y >= 0) {
        if (player.jumpsLeft < 2) {
          player.squash = 0.86;
        }
        player.y = 0;
        player.vy = 0;
        player.jumpsLeft = 2;
        player.runPhase += dt * (speed * 0.042);
      }

      // Partner runs & jumps alongside in endless mode
      if (endless && partner.visible) {
        partner.x = Math.max(44, player.x - 52);
        partner.squash += (1 - partner.squash) * Math.min(1, dt * 14);
        while (partnerJumpQueue.length && time >= partnerJumpQueue[0].triggerAt) {
          const j = partnerJumpQueue.shift();
          partner.vy = j.vel;
          partner.squash = 1.16;
          spawnParticles(partner.x - 10, groundY() + partner.y - 4, 4, "#e6b8a8", false);
        }
        const wasInAir = partner.y < 0;
        partner.y += partner.vy * dt;
        partner.vy += GRAVITY * dt;
        if (partner.y >= 0) {
          if (wasInAir) partner.squash = 0.88;
          partner.y = 0;
          partner.vy = 0;
          partner.runPhase += dt * (speed * 0.042);
        }
      }

      // Spawn obstacles (stop spawning right before finish line)
      const allowSpawns = endless || FINISH_DISTANCE - distance > 560;
      if (allowSpawns && distance >= nextObstacleDist) {
        spawnObstacle();
        const gap = Math.max(250, 440 - distance * 0.018) + Math.random() * 190;
        nextObstacleDist = distance + gap;
      }

      if (allowSpawns && distance >= nextCoinDist) {
        spawnCoinArc();
        nextCoinDist = distance + 460 + Math.random() * 280;
      }

      // Move & collide obstacles (generous fair hitbox!)
      const gy = groundY();
      const px1 = player.x - 16;
      const px2 = player.x + 20;
      const py1 = gy + player.y - 36;
      const py2 = gy + player.y - 4;

      for (let i = obstacles.length - 1; i >= 0; i--) {
        const ob = obstacles[i];
        ob.x -= dx;
        if (ob.x + ob.w < -30) {
          obstacles.splice(i, 1);
          continue;
        }

        const ox1 = ob.x + 4;
        const ox2 = ob.x + ob.w - 4;
        const oy1 = gy - ob.h + 6;
        const oy2 = gy;

        if (px2 > ox1 && px1 < ox2 && py2 > oy1 && py1 < oy2) {
          triggerCrash();
          return;
        }
      }

      // Move & collect coins
      for (let i = coins.length - 1; i >= 0; i--) {
        const c = coins[i];
        c.x -= dx;
        if (c.x < -30) {
          coins.splice(i, 1);
          continue;
        }
        if (!c.collected) {
          const d = Math.hypot(c.x - (player.x + 6), c.y - (gy + player.y - 24));
          if (d < 34) {
            c.collected = true;
            peanuts++;
            score += 25;
            playCoin();
            spawnParticles(c.x, c.y, 7, "#e9b44c", false);
          }
        }
      }

      // HUD updates
      scoreVal.textContent = String(Math.floor(score)).padStart(3, "0");
      if (endless) {
        progressFill.style.width = "100%";
        progressLabel.textContent = "∞";
      } else {
        const pct = Math.min(100, Math.floor((distance / FINISH_DISTANCE) * 100));
        progressFill.style.width = `${pct}%`;
        progressLabel.textContent = `${pct}%`;
        if (distance >= FINISH_DISTANCE) {
          triggerFinish();
        }
      }
      return;
    }

    if (state === "finishing") {
      // Land player cleanly and glide both elephants toward center
      if (player.y < 0) {
        player.y = Math.min(0, player.y + 500 * dt);
      }
      const target1 = W * 0.5 - 42;
      const target2 = W * 0.5 + 42;
      player.x += (target1 - player.x) * Math.min(1, dt * 4);
      partner.x += (target2 - partner.x) * Math.min(1, dt * 4);
      player.runPhase += dt * 8;

      finishTimer += dt;
      if (finishTimer > 1.05) {
        state = "ask";
        spawnParticles(W * 0.5, groundY() - 55, 24, "#d95d39", true);
        askOverlay.classList.remove("hidden");
      }
      return;
    }

    if (state === "celebrate") {
      [player, partner].forEach((e) => {
        e.y += e.vy * dt;
        e.vy += GRAVITY * dt;
        if (e.y >= 0) {
          e.y = 0;
          e.vy = -340;
        }
      });
    }
  }

  let lastTs = performance.now();
  function loop(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    update(dt);
    drawScene();
    requestAnimationFrame(loop);
  }

  resize();
  window.addEventListener("resize", resize);
  requestAnimationFrame(loop);
})();
