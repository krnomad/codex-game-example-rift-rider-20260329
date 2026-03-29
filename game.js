const TAU = Math.PI * 2;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (start, end, amount) => start + (end - start) * amount;
const formatScore = (value) => Math.round(value).toString();

class RNG {
  constructor(seed = 1) {
    this.seed = seed >>> 0 || 1;
  }

  next() {
    let t = (this.seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min, max) {
    return min + (max - min) * this.next();
  }

  pick(values) {
    return values[Math.floor(this.next() * values.length)];
  }
}

class RiftRider {
  constructor(canvas, ui, { testMode = false } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.ui = ui;
    this.body = document.body;
    this.width = canvas.width;
    this.height = canvas.height;
    this.testMode = testMode;
    this.sampleSpacing = 34;
    this.winDistance = 18500;
    this.seedCounter = 1;
    this.feedbackVersion = 0;

    this.actions = {
      up: false,
      down: false,
      boost: false,
    };

    this.loop = this.loop.bind(this);

    this.bindInputs();
    this.prepareRun(this.seedCounter++);
    this.setPhase("start");
    this.render();
    this.syncUi();

    if (!this.testMode) {
      requestAnimationFrame(this.loop);
    }
  }

  bindInputs() {
    const actionKeys = new Map([
      ["ArrowUp", "up"],
      ["KeyW", "up"],
      ["ArrowDown", "down"],
      ["KeyS", "down"],
      ["ShiftLeft", "boost"],
      ["ShiftRight", "boost"],
      ["Space", "boost"],
      ["KeyX", "boost"],
    ]);

    document.addEventListener("keydown", (event) => {
      if (event.code === "Enter" && this.phase !== "playing") {
        event.preventDefault();
        this.phase === "ended" ? this.restart() : this.startGame();
        return;
      }

      if (event.code === "KeyR") {
        event.preventDefault();
        this.restart();
        return;
      }

      if (this.phase !== "playing" && event.code === "Space") {
        event.preventDefault();
        this.phase === "ended" ? this.restart() : this.startGame();
        return;
      }

      const action = actionKeys.get(event.code);
      if (!action || this.phase !== "playing") {
        return;
      }

      event.preventDefault();
      this.setAction(action, true);
    });

    document.addEventListener("keyup", (event) => {
      const action = actionKeys.get(event.code);
      if (!action) {
        return;
      }
      this.setAction(action, false);
    });

    window.addEventListener("blur", () => this.clearActions());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.clearActions();
      }
    });

    this.ui.startButton.addEventListener("click", () => this.startGame());
    this.ui.restartButton.addEventListener("click", () => this.restart());

    for (const button of this.ui.touchControls.querySelectorAll("[data-action]")) {
      const action = button.dataset.action;
      const activate = (event) => {
        event.preventDefault();
        if (this.phase !== "playing") {
          this.startGame();
        }
        button.classList.add("is-active");
        this.setAction(action, true);
      };
      const deactivate = (event) => {
        event.preventDefault();
        button.classList.remove("is-active");
        this.setAction(action, false);
      };

      button.addEventListener("pointerdown", activate);
      button.addEventListener("pointerup", deactivate);
      button.addEventListener("pointercancel", deactivate);
      button.addEventListener("pointerleave", deactivate);
    }
  }

  clearActions() {
    this.setAction("up", false);
    this.setAction("down", false);
    this.setAction("boost", false);
    for (const button of this.ui.touchControls.querySelectorAll(".touch-button")) {
      button.classList.remove("is-active");
    }
  }

  setAction(action, active) {
    if (!(action in this.actions)) {
      return;
    }
    this.actions[action] = active;
  }

  prepareRun(seed) {
    this.seed = seed >>> 0 || 1;
    this.rng = new RNG(this.seed);
    this.sceneTime = 0;
    this.lastTimestamp = 0;
    this.result = null;
    this.runTime = 0;
    this.scrollSpeed = 0;
    this.score = 0;
    this.hull = 100;
    this.boost = 50;
    this.streak = 1;
    this.bestStreak = 1;
    this.streakTimer = 0;
    this.gatesCleared = 0;
    this.distance = 0;
    this.challenge = 0;
    this.feedbackItems = [];
    this.flash = { color: "#7ef2ff", alpha: 0 };
    this.shake = 0;
    this.lastBurnFeedback = -1;
    this.lastDamageFeedback = -1;
    this.entityId = 0;

    this.player = {
      x: this.width * 0.22,
      y: this.height * 0.5,
      vy: 0,
      radius: 22,
      invuln: 0,
    };

    this.waveA = this.rng.range(0, TAU);
    this.waveB = this.rng.range(0, TAU);
    this.waveC = this.rng.range(0, TAU);

    this.buildBackdrop();
    this.buildCorridor();
    this.entities = [];
    this.particles = [];
    this.spawnTimers = {
      gate: 1.8,
      shard: 0.8,
      mine: 1.9,
      collapse: 3.2,
    };

    this.renderFeedback();
    this.syncUi();
  }

  startGame(seed = this.seedCounter++) {
    this.prepareRun(seed);
    this.setPhase("playing");
    this.pushFeedback("Skiff locked", "accent");
    this.render();
  }

  restart() {
    this.startGame(this.seedCounter++);
  }

  setPhase(phase) {
    this.phase = phase;
    this.body.dataset.phase = phase;
    this.ui.startScreen.classList.toggle("hidden", phase !== "start");
    this.ui.endScreen.classList.toggle("hidden", phase !== "ended");
  }

  buildBackdrop() {
    this.stars = Array.from({ length: 84 }, () => ({
      x: this.rng.range(0, this.width),
      y: this.rng.range(0, this.height),
      depth: this.rng.range(0.25, 1),
      size: this.rng.range(1, 3.5),
      twinkle: this.rng.range(0, TAU),
    }));
  }

  buildCorridor() {
    const seedPoint = {
      x: -this.sampleSpacing,
      center: this.height * 0.5,
      halfGap: 194,
    };

    this.corridor = [seedPoint];

    let previous = seedPoint;
    for (let x = 0; x <= this.width + this.sampleSpacing * 6; x += this.sampleSpacing) {
      previous = this.makeCorridorSample(x, previous);
      this.corridor.push(previous);
    }
  }

  makeCorridorSample(x, previous) {
    const wave =
      Math.sin((this.distance + x) * 0.00155 + this.waveA) * 72 +
      Math.sin((this.distance + x) * 0.0037 + this.waveB) * 30;
    const targetCenter = clamp(this.height * 0.5 + wave + this.rng.range(-34, 34), 150, this.height - 150);
    const targetGap = clamp(
      194 - this.challenge * 76 + Math.sin((this.distance + x) * 0.0021 + this.waveC) * 12 + this.rng.range(-10, 10),
      96,
      204,
    );

    return {
      x,
      center: lerp(previous.center, targetCenter, 0.34),
      halfGap: lerp(previous.halfGap, targetGap, 0.28),
    };
  }

  sampleCorridor(x) {
    for (let index = 0; index < this.corridor.length - 1; index += 1) {
      const current = this.corridor[index];
      const next = this.corridor[index + 1];
      if (x <= next.x) {
        const amount = (x - current.x) / Math.max(1, next.x - current.x);
        const center = lerp(current.center, next.center, amount);
        const halfGap = lerp(current.halfGap, next.halfGap, amount);
        return {
          center,
          halfGap,
          top: center - halfGap,
          bottom: center + halfGap,
        };
      }
    }

    const last = this.corridor[this.corridor.length - 1];
    return {
      center: last.center,
      halfGap: last.halfGap,
      top: last.center - last.halfGap,
      bottom: last.center + last.halfGap,
    };
  }

  loop(timestamp) {
    if (!this.lastTimestamp) {
      this.lastTimestamp = timestamp;
    }

    const dt = Math.min(0.033, (timestamp - this.lastTimestamp) / 1000 || 0.016);
    this.lastTimestamp = timestamp;
    this.tick(dt);
    this.render();
    requestAnimationFrame(this.loop);
  }

  tick(dt) {
    this.sceneTime += dt;

    if (this.phase === "playing") {
      this.updateRun(dt);
    } else {
      this.scrollSpeed = 80 + Math.sin(this.sceneTime * 1.4) * 18;
      this.fadeEffects(dt);
    }

    this.updateBackdrop(dt);
    this.updateParticles(dt);
    this.updateFeedback(dt);
    this.syncUi();
  }

  updateRun(dt) {
    this.runTime += dt;
    if (this.player.invuln > 0) {
      this.player.invuln = Math.max(0, this.player.invuln - dt);
    }

    this.challenge = clamp(this.distance / this.winDistance + this.runTime / 95, 0, 1.15);

    const boostActive = this.actions.boost && this.boost > 0;
    this.scrollSpeed = 276 + this.challenge * 162 + (boostActive ? 164 : 0);
    this.distance = Math.min(this.winDistance, this.distance + this.scrollSpeed * dt);

    if (boostActive) {
      this.boost = Math.max(0, this.boost - 34 * dt);
      this.emitEngineTrail(2, "#7ef2ff", 1.25);
    } else {
      this.boost = Math.min(100, this.boost + 4.5 * dt);
    }

    this.advanceCorridor(this.scrollSpeed * dt);
    this.updatePlayer(dt, boostActive);
    this.updateSpawns(dt);
    this.updateEntities(dt);
    this.updateWallPressure(dt);

    if (this.streakTimer > 0) {
      this.streakTimer = Math.max(0, this.streakTimer - dt);
      if (this.streakTimer === 0) {
        this.streak = 1;
      }
    }

    this.fadeEffects(dt);

    if (this.hull <= 0) {
      this.hull = 0;
      this.endRun("lose");
      return;
    }

    if (this.distance >= this.winDistance) {
      this.endRun("win");
    }
  }

  fadeEffects(dt) {
    this.shake = Math.max(0, this.shake - dt * 12);
    this.flash.alpha = Math.max(0, this.flash.alpha - dt * 1.7);
  }

  updateBackdrop(dt) {
    for (const star of this.stars) {
      star.x -= (42 + this.scrollSpeed * 0.12) * star.depth * dt;
      if (star.x < -40) {
        star.x = this.width + this.rng.range(20, 240);
        star.y = this.rng.range(0, this.height);
        star.depth = this.rng.range(0.25, 1);
        star.size = this.rng.range(1, 3.5);
      }
    }
  }

  updatePlayer(dt, boostActive) {
    const lift = this.actions.up ? -1 : 0;
    const dive = this.actions.down ? 1 : 0;
    const input = lift + dive;

    this.player.vy += input * 1380 * dt;
    this.player.vy *= input === 0 ? 0.92 : 0.985;
    this.player.y += this.player.vy * dt;
    this.player.y = clamp(this.player.y, 34, this.height - 34);

    if (input !== 0) {
      this.emitEngineTrail(1, input < 0 ? "#7ef2ff" : "#ff9650", 0.8);
    }

    if (boostActive) {
      this.emitEngineTrail(1, "#ffefba", 1.6);
    }
  }

  advanceCorridor(distance) {
    for (const point of this.corridor) {
      point.x -= distance;
    }

    while (this.corridor[1] && this.corridor[1].x <= -this.sampleSpacing) {
      this.corridor.shift();
      const previous = this.corridor[this.corridor.length - 1];
      this.corridor.push(this.makeCorridorSample(previous.x + this.sampleSpacing, previous));
    }
  }

  updateSpawns(dt) {
    this.spawnTimers.gate -= dt;
    this.spawnTimers.shard -= dt;
    this.spawnTimers.mine -= dt;
    this.spawnTimers.collapse -= dt;

    while (this.spawnTimers.gate <= 0) {
      this.spawnGate();
      this.spawnTimers.gate += lerp(2.9, 1.65, this.challenge) + this.rng.range(-0.18, 0.24);
    }

    while (this.spawnTimers.shard <= 0) {
      this.spawnShard({ cluster: this.rng.next() < 0.34 ? 2 : 1 });
      this.spawnTimers.shard += lerp(1.2, 0.56, this.challenge) + this.rng.range(-0.08, 0.12);
    }

    while (this.spawnTimers.mine <= 0) {
      this.spawnMine();
      if (this.challenge > 0.72 && this.rng.next() < 0.4) {
        this.spawnMine({ x: this.width + 170 });
      }
      this.spawnTimers.mine += lerp(2.05, 0.82, this.challenge) + this.rng.range(-0.12, 0.14);
    }

    while (this.spawnTimers.collapse <= 0) {
      this.spawnCollapse();
      this.spawnTimers.collapse += lerp(4.3, 1.95, this.challenge) + this.rng.range(-0.22, 0.26);
    }
  }

  spawnGate(options = {}) {
    const x = options.x ?? this.width + 140;
    const corridor = this.sampleCorridor(x);
    const openingHalf = clamp(
      options.openingHalf ?? corridor.halfGap - this.rng.range(28, 50) - this.challenge * 18,
      86,
      148,
    );
    const y = clamp(
      options.y ?? corridor.center + this.rng.range(-corridor.halfGap * 0.2, corridor.halfGap * 0.2),
      corridor.top + 84,
      corridor.bottom - 84,
    );

    this.entities.push({
      id: ++this.entityId,
      type: "gate",
      x,
      y,
      openingHalf,
      width: 56,
      pulse: this.rng.range(0, TAU),
      speedBias: this.rng.range(-18, 22),
      hit: false,
      passed: false,
    });

    if (!options.skipBonusShard && this.rng.next() < 0.55) {
      this.spawnShard({
        x: x + this.rng.range(24, 72),
        y: clamp(y + this.rng.range(-openingHalf * 0.45, openingHalf * 0.45), corridor.top + 36, corridor.bottom - 36),
        cluster: this.rng.next() < 0.4 ? 2 : 1,
      });
    }
  }

  spawnShard(options = {}) {
    const cluster = options.cluster ?? 1;
    const baseX = options.x ?? this.width + 100;
    const corridor = this.sampleCorridor(baseX);
    const baseY = options.y ?? clamp(
      corridor.center + this.rng.range(-corridor.halfGap * 0.6, corridor.halfGap * 0.6),
      corridor.top + 28,
      corridor.bottom - 28,
    );

    for (let index = 0; index < cluster; index += 1) {
      const centeredOffset = index - (cluster - 1) / 2;
      this.entities.push({
        id: ++this.entityId,
        type: "shard",
        x: baseX + index * 26,
        y: baseY + centeredOffset * 24,
        size: 15,
        spin: this.rng.range(0, TAU),
        speedBias: this.rng.range(-12, 12),
      });
    }
  }

  spawnMine(options = {}) {
    const x = options.x ?? this.width + 120;
    const corridor = this.sampleCorridor(x);
    const y = options.y ?? clamp(
      corridor.center + this.rng.range(-corridor.halfGap * 0.68, corridor.halfGap * 0.68),
      corridor.top + 36,
      corridor.bottom - 36,
    );

    this.entities.push({
      id: ++this.entityId,
      type: "mine",
      x,
      y,
      baseY: y,
      radius: 19,
      driftAmp: this.rng.range(8, 18 + this.challenge * 10),
      driftSpeed: this.rng.range(1.8, 3.6),
      phase: this.rng.range(0, TAU),
      speedBias: this.rng.range(-20, 26),
      nearMissed: false,
    });
  }

  spawnCollapse(options = {}) {
    const x = options.x ?? this.width + 110;
    const corridor = this.sampleCorridor(x);
    const side = options.side ?? (this.rng.next() > 0.5 ? "top" : "bottom");
    const width = options.width ?? this.rng.range(78, 132 + this.challenge * 30);
    const leaveGap = options.leaveGap ?? this.rng.range(96, 138);
    const depthCap = Math.max(58, corridor.halfGap * 2 - leaveGap);
    const depth = clamp(options.depth ?? this.rng.range(56, depthCap), 54, depthCap);

    this.entities.push({
      id: ++this.entityId,
      type: "collapse",
      x,
      side,
      width,
      depth,
      edge: side === "top" ? corridor.top : corridor.bottom,
      pulse: this.rng.range(0, TAU),
      speedBias: this.rng.range(-20, 18),
      cooldown: 0,
      nearMissed: false,
    });
  }

  updateEntities(dt) {
    for (let index = this.entities.length - 1; index >= 0; index -= 1) {
      const entity = this.entities[index];
      entity.x -= (this.scrollSpeed + (entity.speedBias ?? 0)) * dt;

      if (entity.type === "shard") {
        entity.spin += dt * 4.8;
      }

      if (entity.type === "mine") {
        entity.y = entity.baseY + Math.sin(this.sceneTime * entity.driftSpeed + entity.phase) * entity.driftAmp;
      }

      if (entity.type === "collapse" && entity.cooldown > 0) {
        entity.cooldown = Math.max(0, entity.cooldown - dt);
      }

      if (entity.type === "shard" && this.checkShardPickup(entity)) {
        this.entities.splice(index, 1);
        continue;
      }

      if (entity.type === "mine") {
        this.checkMine(entity);
      }

      if (entity.type === "gate") {
        this.checkGate(entity);
      }

      if (entity.type === "collapse") {
        this.checkCollapse(entity);
      }

      if (entity.x < -160 || entity.dead) {
        this.entities.splice(index, 1);
      }
    }
  }

  checkShardPickup(entity) {
    const distance = Math.hypot(this.player.x - entity.x, this.player.y - entity.y);
    if (distance > this.player.radius + entity.size + 3) {
      return false;
    }

    const reward = 100 * this.streak;
    this.score += reward;
    this.boost = Math.min(100, this.boost + 18);
    this.bumpStreak();
    this.pushFeedback(`Boost shard +${reward}`, "accent");
    this.triggerFlash("#7ef2ff", 0.22);
    this.shake = Math.min(12, this.shake + 3.5);
    this.emitBurst(entity.x, entity.y, 12, "#7ef2ff");
    return true;
  }

  checkMine(entity) {
    const distance = Math.hypot(this.player.x - entity.x, this.player.y - entity.y);
    if (distance < this.player.radius + entity.radius && this.player.invuln <= 0) {
      entity.dead = true;
      this.damage(28, "Mine impact");
      this.emitBurst(entity.x, entity.y, 18, "#ff9650");
      return;
    }

    if (!entity.nearMissed && entity.x < this.player.x && entity.x > this.player.x - 84) {
      const safeDistance = this.player.radius + entity.radius + 26;
      if (distance < safeDistance) {
        entity.nearMissed = true;
        this.awardNearMiss("Mine skim");
      }
    }
  }

  checkGate(entity) {
    if (Math.abs(entity.x - this.player.x) < entity.width * 0.5 + this.player.radius) {
      const offset = Math.abs(this.player.y - entity.y);
      if (offset > entity.openingHalf - this.player.radius * 0.75 && !entity.hit && this.player.invuln <= 0) {
        entity.hit = true;
        this.damage(22, "Gate frame");
      }
    }

    if (!entity.passed && entity.x + entity.width * 0.5 < this.player.x) {
      entity.passed = true;
      const centered = Math.abs(this.player.y - entity.y) < entity.openingHalf * 0.22;
      const reward = centered ? 260 * this.streak : 150 * this.streak;
      this.gatesCleared += 1;
      this.score += reward;
      this.boost = Math.min(100, this.boost + (centered ? 10 : 5));
      if (centered) {
        this.bumpStreak();
      } else {
        this.streakTimer = Math.max(this.streakTimer, 2.8);
      }
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      this.pushFeedback(centered ? `Perfect thread +${reward}` : `Gate threaded +${reward}`, centered ? "accent" : "hot");
      this.triggerFlash(centered ? "#f7fff2" : "#ff9650", centered ? 0.18 : 0.12);
      this.emitBurst(entity.x, entity.y, centered ? 14 : 10, centered ? "#dfffd0" : "#ffb57f");
    }
  }

  checkCollapse(entity) {
    if (Math.abs(entity.x - this.player.x) < entity.width * 0.5 + this.player.radius) {
      const blocked =
        entity.side === "top"
          ? this.player.y - this.player.radius < entity.edge + entity.depth
          : this.player.y + this.player.radius > entity.edge - entity.depth;

      if (blocked && entity.cooldown <= 0 && this.player.invuln <= 0) {
        entity.cooldown = 0.42;
        this.damage(18, "Wall crush");
      }
    }

    if (!entity.nearMissed && entity.x < this.player.x && entity.x > this.player.x - 72) {
      const clearance =
        entity.side === "top"
          ? Math.abs((entity.edge + entity.depth) - (this.player.y - this.player.radius))
          : Math.abs((entity.edge - entity.depth) - (this.player.y + this.player.radius));

      if (clearance > 0 && clearance < 18) {
        entity.nearMissed = true;
        this.awardNearMiss("Wall skim");
      }
    }
  }

  updateWallPressure(dt) {
    const corridor = this.sampleCorridor(this.player.x);
    let scrapeDamage = 0;

    if (this.player.y - this.player.radius < corridor.top) {
      const overlap = corridor.top - (this.player.y - this.player.radius);
      scrapeDamage += 18 * dt + overlap * 0.16 * dt;
      this.player.y = corridor.top + this.player.radius;
      this.player.vy = Math.max(48, this.player.vy * -0.12 + 40);
      this.emitEngineTrail(1, "#ff9650", 0.9);
    }

    if (this.player.y + this.player.radius > corridor.bottom) {
      const overlap = this.player.y + this.player.radius - corridor.bottom;
      scrapeDamage += 18 * dt + overlap * 0.16 * dt;
      this.player.y = corridor.bottom - this.player.radius;
      this.player.vy = Math.min(-48, this.player.vy * -0.12 - 40);
      this.emitEngineTrail(1, "#ff9650", 0.9);
    }

    if (scrapeDamage <= 0) {
      return;
    }

    this.hull = Math.max(0, this.hull - scrapeDamage);
    this.streak = 1;
    this.streakTimer = 0;
    this.triggerFlash("#ff5f67", 0.12);
    this.shake = Math.min(12, this.shake + scrapeDamage * 2.4);

    if (this.sceneTime - this.lastBurnFeedback > 0.4) {
      this.pushFeedback("Rift burn", "danger");
      this.lastBurnFeedback = this.sceneTime;
    }
  }

  damage(amount, label) {
    if (this.player.invuln > 0 || this.phase !== "playing") {
      return;
    }

    this.hull = Math.max(0, this.hull - amount);
    this.player.invuln = 0.55;
    this.streak = 1;
    this.streakTimer = 0;
    this.triggerFlash("#ff5f67", 0.32);
    this.shake = Math.min(18, this.shake + amount * 0.22);

    if (this.sceneTime - this.lastDamageFeedback > 0.16) {
      this.pushFeedback(label, "danger");
      this.lastDamageFeedback = this.sceneTime;
    }
  }

  bumpStreak() {
    this.streak = clamp(this.streak + 1, 1, 6);
    this.streakTimer = 4.2;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
  }

  awardNearMiss(label) {
    const reward = 60 * this.streak;
    this.score += reward;
    this.boost = Math.min(100, this.boost + 6);
    this.bumpStreak();
    this.pushFeedback(`${label} +${reward}`, "hot");
    this.triggerFlash("#ff9650", 0.14);
    this.shake = Math.min(10, this.shake + 2.4);
  }

  pushFeedback(text, tone) {
    this.feedbackVersion += 1;
    this.feedbackItems.unshift({
      id: this.feedbackVersion,
      text,
      tone,
      life: 1.2,
    });
    this.feedbackItems = this.feedbackItems.slice(0, 4);
    this.renderFeedback();
  }

  updateFeedback(dt) {
    const next = this.feedbackItems.filter((item) => (item.life -= dt) > 0);
    if (next.length !== this.feedbackItems.length) {
      this.feedbackItems = next;
      this.renderFeedback();
    }
  }

  renderFeedback() {
    this.ui.feedback.replaceChildren(
      ...this.feedbackItems.map((item) => {
        const chip = document.createElement("div");
        chip.className = `feedback__chip feedback__chip--${item.tone}`;
        chip.textContent = item.text;
        chip.style.opacity = String(clamp(item.life / 1.2, 0, 1));
        chip.style.transform = `translateY(${(1 - clamp(item.life / 1.2, 0, 1)) * 6}px)`;
        return chip;
      }),
    );
  }

  emitBurst(x, y, count, color) {
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * TAU + this.rng.range(-0.22, 0.22);
      const speed = this.rng.range(70, 240);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: this.rng.range(0.28, 0.65),
        size: this.rng.range(2, 5),
        color,
      });
    }
  }

  emitEngineTrail(count, color, sizeBoost) {
    for (let index = 0; index < count; index += 1) {
      this.particles.push({
        x: this.player.x - 22,
        y: this.player.y + this.rng.range(-8, 8),
        vx: -this.rng.range(130, 280),
        vy: this.rng.range(-30, 30),
        life: this.rng.range(0.16, 0.34),
        size: this.rng.range(2.5, 5.5) * sizeBoost,
        color,
      });
    }
  }

  updateParticles(dt) {
    for (let index = this.particles.length - 1; index >= 0; index -= 1) {
      const particle = this.particles[index];
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= 0.98;
      particle.vy *= 0.98;
      particle.life -= dt;
      if (particle.life <= 0) {
        this.particles.splice(index, 1);
      }
    }
  }

  triggerFlash(color, alpha) {
    if (alpha < this.flash.alpha) {
      return;
    }
    this.flash.color = color;
    this.flash.alpha = alpha;
  }

  endRun(result) {
    if (this.phase !== "playing") {
      return;
    }

    this.result = result;
    this.clearActions();
    this.setPhase("ended");

    const won = result === "win";
    this.ui.endEyebrow.textContent = won ? "Rift Broken" : "Run Lost";
    this.ui.endTitle.textContent = won ? "You outran the collapse." : "The corridor took the skiff.";
    this.ui.endSummary.textContent = won
      ? "The skiff punched through the final seam with the corridor collapsing behind you."
      : "Hull integrity failed before the exit. Take another line, build a hotter streak, and push again.";
    this.ui.finalScore.textContent = formatScore(this.score);
    this.ui.finalGates.textContent = String(this.gatesCleared);
    this.ui.finalStreak.textContent = `x${this.bestStreak}`;
    this.render();
  }

  syncUi() {
    this.ui.scoreValue.textContent = formatScore(this.score);
    this.ui.gateValue.textContent = String(this.gatesCleared);
    this.ui.streakValue.textContent = `x${this.streak}`;
    this.ui.hullValue.textContent = String(Math.round(this.hull));
    this.ui.boostValue.textContent = String(Math.round(this.boost));
    this.ui.progressValue.textContent = `${Math.round((this.distance / this.winDistance) * 100)}%`;
    this.ui.hullFill.style.width = `${clamp(this.hull, 0, 100)}%`;
    this.ui.boostFill.style.width = `${clamp(this.boost, 0, 100)}%`;
    this.ui.progressFill.style.width = `${clamp((this.distance / this.winDistance) * 100, 0, 100)}%`;
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.save();
    if (this.shake > 0) {
      ctx.translate(Math.sin(this.sceneTime * 73) * this.shake, Math.cos(this.sceneTime * 67) * this.shake * 0.7);
    }

    this.drawBackground(ctx);
    this.drawCorridor(ctx);
    this.drawEntities(ctx);
    this.drawParticles(ctx);
    this.drawPlayer(ctx);
    this.drawVignette(ctx);

    if (this.flash.alpha > 0) {
      ctx.save();
      ctx.globalAlpha = this.flash.alpha;
      ctx.fillStyle = this.flash.color;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }

    ctx.restore();
  }

  drawBackground(ctx) {
    const gradient = ctx.createLinearGradient(0, 0, 0, this.height);
    gradient.addColorStop(0, "#08111a");
    gradient.addColorStop(0.55, "#0a1620");
    gradient.addColorStop(1, "#122232");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, this.width, this.height);

    const haze = ctx.createRadialGradient(this.width * 0.18, this.height * 0.4, 10, this.width * 0.18, this.height * 0.4, this.width);
    haze.addColorStop(0, "rgba(126, 242, 255, 0.10)");
    haze.addColorStop(0.35, "rgba(255, 150, 80, 0.06)");
    haze.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.save();
    for (const star of this.stars) {
      const length = 6 + star.depth * (this.actions.boost ? 26 : 14);
      const alpha = 0.14 + star.depth * 0.26;
      ctx.strokeStyle = `rgba(190, 238, 255, ${alpha})`;
      ctx.lineWidth = star.size;
      ctx.beginPath();
      ctx.moveTo(star.x, star.y);
      ctx.lineTo(star.x - length, star.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawCorridor(ctx) {
    const topEdge = this.corridor.map((point) => [point.x, point.center - point.halfGap]);
    const bottomEdge = this.corridor.map((point) => [point.x, point.center + point.halfGap]);

    const topFill = ctx.createLinearGradient(0, 0, 0, this.height * 0.5);
    topFill.addColorStop(0, "rgba(255, 150, 80, 0.18)");
    topFill.addColorStop(1, "rgba(9, 17, 26, 0.98)");

    ctx.fillStyle = topFill;
    ctx.beginPath();
    ctx.moveTo(topEdge[0][0], 0);
    for (const [x, y] of topEdge) {
      ctx.lineTo(x, y);
    }
    ctx.lineTo(topEdge[topEdge.length - 1][0], 0);
    ctx.closePath();
    ctx.fill();

    const bottomFill = ctx.createLinearGradient(0, this.height * 0.5, 0, this.height);
    bottomFill.addColorStop(0, "rgba(9, 17, 26, 0.98)");
    bottomFill.addColorStop(1, "rgba(126, 242, 255, 0.16)");

    ctx.fillStyle = bottomFill;
    ctx.beginPath();
    ctx.moveTo(bottomEdge[0][0], this.height);
    for (const [x, y] of bottomEdge) {
      ctx.lineTo(x, y);
    }
    ctx.lineTo(bottomEdge[bottomEdge.length - 1][0], this.height);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(126, 242, 255, 0.42)";
    ctx.shadowBlur = 18;
    ctx.shadowColor = "rgba(126, 242, 255, 0.4)";
    ctx.beginPath();
    for (let index = 0; index < topEdge.length; index += 1) {
      const [x, y] = topEdge[index];
      index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 150, 80, 0.42)";
    ctx.shadowColor = "rgba(255, 150, 80, 0.38)";
    ctx.beginPath();
    for (let index = 0; index < bottomEdge.length; index += 1) {
      const [x, y] = bottomEdge[index];
      index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawEntities(ctx) {
    for (const entity of this.entities) {
      if (entity.type === "gate") {
        this.drawGate(ctx, entity);
      }
      if (entity.type === "collapse") {
        this.drawCollapse(ctx, entity);
      }
    }

    for (const entity of this.entities) {
      if (entity.type === "shard") {
        this.drawShard(ctx, entity);
      }
      if (entity.type === "mine") {
        this.drawMine(ctx, entity);
      }
    }
  }

  drawGate(ctx, gate) {
    const braceTop = gate.y - gate.openingHalf;
    const braceBottom = gate.y + gate.openingHalf;

    ctx.save();
    ctx.translate(gate.x, 0);
    ctx.shadowBlur = 18;
    ctx.shadowColor = "rgba(126, 242, 255, 0.36)";
    ctx.strokeStyle = "rgba(126, 242, 255, 0.72)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, braceTop - 56);
    ctx.lineTo(0, braceTop);
    ctx.moveTo(0, braceBottom);
    ctx.lineTo(0, braceBottom + 56);
    ctx.stroke();

    ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
    ctx.beginPath();
    ctx.moveTo(-10, braceTop);
    ctx.lineTo(10, braceTop);
    ctx.lineTo(0, braceTop + 18);
    ctx.closePath();
    ctx.moveTo(-10, braceBottom);
    ctx.lineTo(10, braceBottom);
    ctx.lineTo(0, braceBottom - 18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawCollapse(ctx, wall) {
    const left = wall.x - wall.width * 0.5;
    const right = wall.x + wall.width * 0.5;
    const pulse = (Math.sin(this.sceneTime * 7 + wall.pulse) + 1) * 0.5;

    ctx.save();
    ctx.fillStyle = `rgba(255, 150, 80, ${0.2 + pulse * 0.16})`;
    ctx.strokeStyle = "rgba(255, 150, 80, 0.52)";
    ctx.lineWidth = 2;
    ctx.shadowBlur = 18;
    ctx.shadowColor = "rgba(255, 150, 80, 0.32)";
    ctx.beginPath();

    if (wall.side === "top") {
      ctx.moveTo(left, wall.edge);
      ctx.lineTo(right, wall.edge + wall.depth * 0.14);
      ctx.lineTo(right, wall.edge + wall.depth);
      ctx.lineTo(left, wall.edge + wall.depth * 0.82);
    } else {
      ctx.moveTo(left, wall.edge);
      ctx.lineTo(right, wall.edge - wall.depth * 0.14);
      ctx.lineTo(right, wall.edge - wall.depth);
      ctx.lineTo(left, wall.edge - wall.depth * 0.82);
    }

    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawShard(ctx, shard) {
    ctx.save();
    ctx.translate(shard.x, shard.y);
    ctx.rotate(shard.spin);
    ctx.shadowBlur = 18;
    ctx.shadowColor = "rgba(126, 242, 255, 0.45)";
    ctx.fillStyle = "#7ef2ff";
    ctx.beginPath();
    ctx.moveTo(0, -shard.size);
    ctx.lineTo(shard.size * 0.8, 0);
    ctx.lineTo(0, shard.size);
    ctx.lineTo(-shard.size * 0.8, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawMine(ctx, mine) {
    ctx.save();
    ctx.translate(mine.x, mine.y);
    ctx.rotate(this.sceneTime * 1.8 + mine.phase);
    ctx.shadowBlur = 18;
    ctx.shadowColor = "rgba(255, 150, 80, 0.35)";
    ctx.fillStyle = "#ff9650";
    ctx.beginPath();
    for (let index = 0; index < 8; index += 1) {
      const angle = (index / 8) * TAU;
      const outer = mine.radius + 9;
      const inner = mine.radius * 0.7;
      ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      ctx.lineTo(Math.cos(angle + TAU / 16) * inner, Math.sin(angle + TAU / 16) * inner);
    }
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#210d05";
    ctx.beginPath();
    ctx.arc(0, 0, mine.radius * 0.62, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  drawParticles(ctx) {
    ctx.save();
    for (const particle of this.particles) {
      ctx.globalAlpha = clamp(particle.life / 0.65, 0, 1);
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  drawPlayer(ctx) {
    const pitch = clamp(this.player.vy * 0.0015, -0.32, 0.32);
    const boostGlow = this.actions.boost && this.boost > 0 ? 1 : 0;

    ctx.save();
    ctx.translate(this.player.x, this.player.y);
    ctx.rotate(pitch);

    ctx.shadowBlur = 26;
    ctx.shadowColor = this.player.invuln > 0 ? "rgba(255, 95, 103, 0.65)" : "rgba(126, 242, 255, 0.38)";

    if (boostGlow) {
      ctx.fillStyle = "rgba(126, 242, 255, 0.18)";
      ctx.beginPath();
      ctx.ellipse(-16, 0, 52, 18, 0, 0, TAU);
      ctx.fill();
    }

    ctx.fillStyle = "#d7f7ff";
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(-8, -14);
    ctx.lineTo(-20, -6);
    ctx.lineTo(-12, 0);
    ctx.lineTo(-20, 6);
    ctx.lineTo(-8, 14);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#08131a";
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-8, -6);
    ctx.lineTo(-14, 0);
    ctx.lineTo(-8, 6);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = boostGlow ? "#ffefba" : "#ff9650";
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.lineTo(-30 - boostGlow * 14, -7 - boostGlow * 4);
    ctx.lineTo(-26, 0);
    ctx.lineTo(-30 - boostGlow * 14, 7 + boostGlow * 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawVignette(ctx) {
    const vignette = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.5,
      this.height * 0.1,
      this.width * 0.5,
      this.height * 0.5,
      this.width * 0.65,
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, "rgba(0, 0, 0, 0.5)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  debugStep(totalMs = 16) {
    const steps = Math.max(1, Math.ceil(totalMs / 16));
    const dt = totalMs / steps / 1000;
    for (let index = 0; index < steps; index += 1) {
      this.tick(dt);
    }
    this.render();
    return this.snapshot();
  }

  debugSpawn(type, options = {}) {
    if (type === "shard") {
      this.spawnShard(options);
    }
    if (type === "gate") {
      this.spawnGate({ ...options, skipBonusShard: true });
    }
    if (type === "mine") {
      this.spawnMine(options);
    }
    if (type === "collapse") {
      this.spawnCollapse(options);
    }
    this.render();
    return this.snapshot();
  }

  snapshot() {
    return {
      phase: this.phase,
      result: this.result,
      score: Math.round(this.score),
      hull: Math.round(this.hull),
      boost: Math.round(this.boost),
      streak: this.streak,
      bestStreak: this.bestStreak,
      gatesCleared: this.gatesCleared,
      distance: Math.round(this.distance),
      progress: Math.round((this.distance / this.winDistance) * 100),
      player: {
        x: Math.round(this.player.x),
        y: Math.round(this.player.y),
      },
    };
  }
}

const game = new RiftRider(
  document.getElementById("game"),
  {
    startScreen: document.getElementById("start-screen"),
    endScreen: document.getElementById("end-screen"),
    startButton: document.getElementById("start-button"),
    restartButton: document.getElementById("restart-button"),
    touchControls: document.getElementById("touch-controls"),
    feedback: document.getElementById("feedback"),
    scoreValue: document.getElementById("score-value"),
    gateValue: document.getElementById("gate-value"),
    streakValue: document.getElementById("streak-value"),
    hullValue: document.getElementById("hull-value"),
    boostValue: document.getElementById("boost-value"),
    progressValue: document.getElementById("progress-value"),
    hullFill: document.getElementById("hull-fill"),
    boostFill: document.getElementById("boost-fill"),
    progressFill: document.getElementById("progress-fill"),
    endEyebrow: document.getElementById("end-eyebrow"),
    endTitle: document.getElementById("end-title"),
    endSummary: document.getElementById("end-summary"),
    finalScore: document.getElementById("final-score"),
    finalGates: document.getElementById("final-gates"),
    finalStreak: document.getElementById("final-streak"),
  },
  {
    testMode: new URLSearchParams(window.location.search).has("test"),
  },
);

window.__RIFT_RIDER__ = {
  clearEntities() {
    game.entities = [];
    game.render();
    return game.snapshot();
  },
  restart() {
    game.restart();
    return game.snapshot();
  },
  setControl(action, active) {
    game.setAction(action, active);
    return game.snapshot();
  },
  snapshot() {
    return game.snapshot();
  },
  spawn(type, options) {
    return game.debugSpawn(type, options);
  },
  start(seed) {
    game.startGame(seed);
    return game.snapshot();
  },
  step(totalMs) {
    return game.debugStep(totalMs);
  },
};
