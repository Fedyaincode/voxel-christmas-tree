/**
 * handTracking.js
 * Модуль реального трекинга рук (MediaPipe Hands — 21 ключевая точка для 1–2 ладоней),
 * распознавания жестов со сглаживанием и отрисовки скелета поверх зеркального видео.
 * Включает полноценный Fallback-симулятор 21-точечного скелета ладоней при отсутствии камеры.
 */
window.HandTrackerController = class HandTrackerController {
  constructor(options = {}) {
    this.videoEl = options.videoEl;
    this.canvasEl = options.canvasEl;
    this.ctx = this.canvasEl.getContext('2d');

    this.onStatusChange = options.onStatusChange || (() => {});
    this.onHandsCount = options.onHandsCount || (() => {});
    this.onGestureProgress = options.onGestureProgress || (() => {});
    this.onStageTriggered = options.onStageTriggered || (() => {});
    this.onHandDynamics = options.onHandDynamics || (() => {});

    this.isCameraRunning = false;
    this.isModelReady = false;
    this.isStarting = false;
    this.mediaStream = null;
    this.handsInstance = null;
    this.sendBusy = false;

    // Режим жестов: 'direct' (жесты 1–7 напрямую) или 'sequential' (шаг за шагом)
    this.controlMode = 'direct';

    // Текущие распознанные ладони от MediaPipe
    this.latestHands = [];
    this.latestHandedness = [];

    // Стабилизация жестов (анти-дребезг с кольцом удержания)
    this.candidateKey = null;
    this.candidateHoldSec = 0;
    this.requiredHoldSec = 0.40;
    this.lastTriggeredKey = null;
    this.sequentialCooldown = 0;

    // Для плавного вращения сцены рукой (Этап 7)
    this.prevPalmX = null;
    this.prevPalmY = null;

    // Состояние виртуального скелета рук (для Fallback-режима без камеры)
    this.simStage = 1;
    this.simEmblem = 'deer';
    this.simCurrLandmarks = [this._buildVirtualHandPose(1, 'right')];
    this.simTime = 0;
    this.lastRenderTime = performance.now();

    this.handleResize();
  }

  handleResize() {
    const parent = this.canvasEl.parentElement;
    if (!parent) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.cssWidth = w;
    this.cssHeight = h;
    this.canvasEl.width = Math.round(w * dpr);
    this.canvasEl.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setControlMode(mode) {
    this.controlMode = mode === 'sequential' ? 'sequential' : 'direct';
    this.candidateKey = null;
    this.candidateHoldSec = 0;
  }

  setSimulatedPose(stageId, emblemMode = 'deer') {
    this.simStage = stageId;
    this.simEmblem = emblemMode;
  }

  async _ensureMediaPipeModel() {
    if (this.handsInstance && this.isModelReady) return;

    if (typeof window.Hands !== 'function') {
      throw new Error('Библиотека MediaPipe Hands не загрузилась с CDN. Проверьте подключение к сети.');
    }

    this.onStatusChange('loading', 'Загрузка модели MediaPipe Hands…');

    const hands = new window.Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`
    });

    hands.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.65,
      minTrackingConfidence: 0.58
    });

    hands.onResults((results) => {
      this.latestHands = results.multiHandLandmarks || [];
      this.latestHandedness = results.multiHandedness || [];
      this.onHandsCount(this.latestHands.length);
    });

    await hands.initialize();
    this.handsInstance = hands;
    this.isModelReady = true;
  }

  async startCamera() {
    if (this.isCameraRunning || this.isStarting) return false;
    this.isStarting = true;

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Браузер не поддерживает доступ к веб-камере (getUserMedia). Используйте localhost или HTTPS.');
      }

      this.onStatusChange('loading', 'Запрос доступа к веб-камере…');

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });

      this.mediaStream = stream;
      this.videoEl.srcObject = stream;
      await this.videoEl.play();
      this.videoEl.classList.add('active');

      await this._ensureMediaPipeModel();

      this.isCameraRunning = true;
      this.isStarting = false;
      this.onStatusChange('live', 'Камера Live (21 т.)');
      return true;
    } catch (err) {
      this.stopCamera(true);
      this.isStarting = false;

      let readableMsg = 'Не удалось подключить камеру. Включён интерактивный ручной режим.';
      if (err && err.name === 'NotAllowedError') {
        readableMsg = 'Доступ к веб-камере отклонён. Разрешите камеру в браузере или управляйте ёлкой вручную.';
      } else if (err && err.name === 'NotFoundError' || err && err.name === 'DevicesNotFoundError') {
        readableMsg = 'Веб-камера не обнаружена. Включён симулятор скелета рук и ручной пульт управления.';
      } else if (err && err.name === 'NotReadableError') {
        readableMsg = 'Камера занята другим приложением. Доступно полное ручное управление.';
      } else if (err && err.message) {
        readableMsg = err.message;
      }

      this.onStatusChange('fallback', 'Симулятор скелета', readableMsg);
      return false;
    }
  }

  stopCamera(silent = false) {
    this.isCameraRunning = false;
    this.latestHands = [];
    this.latestHandedness = [];
    this.prevPalmX = null;
    this.prevPalmY = null;
    this.onHandsCount(0);

    if (this.videoEl) {
      this.videoEl.classList.remove('active');
      this.videoEl.pause();
      this.videoEl.srcObject = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }

    if (!silent) {
      this.onStatusChange('fallback', 'Симулятор скелета');
    }
  }

  // Главный цикл отправки кадров и отрисовки скелета (вызывается из общего rAF 60 FPS)
  update(now = performance.now(), currentStage = 1, treeRotY = 0) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastRenderTime) / 1000));
    this.lastRenderTime = now;
    this.simTime += dt;
    if (this.sequentialCooldown > 0) {
      this.sequentialCooldown = Math.max(0, this.sequentialCooldown - dt);
    }

    // Отправка видеокадра в MediaPipe без блокировки рендера 60 FPS
    if (
      this.isCameraRunning &&
      this.isModelReady &&
      this.videoEl &&
      this.videoEl.readyState >= 2 &&
      !this.sendBusy
    ) {
      this.sendBusy = true;
      this.handsInstance
        .send({ image: this.videoEl })
        .catch(() => {})
        .finally(() => {
          this.sendBusy = false;
        });
    }

    // Обработка распознанных рук или отрисовка Fallback-симулятора
    if (this.isCameraRunning) {
      this._processLiveHands(dt, currentStage);
      this._renderLiveOverlay();
    } else {
      this._renderFallbackSimulator(dt, treeRotY);
    }
  }

  // =========================================================================
  // РАСПОЗНАВАНИЕ ЖЕСТОВ ОДНОЙ И ДВУХ РУК
  // =========================================================================

  _dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  _analyzeSingleHand(lm) {
    const wrist = lm[0];
    const palmScale = Math.max(0.04, this._dist(wrist, lm[9]));

    // Проверка раскрытия пальцев через радиальное расстояние от запястья (устойчиво к наклону кисти)
    const indexOpen = this._dist(wrist, lm[8]) > this._dist(wrist, lm[6]) * 1.13;
    const middleOpen = this._dist(wrist, lm[12]) > this._dist(wrist, lm[10]) * 1.13;
    const ringOpen = this._dist(wrist, lm[16]) > this._dist(wrist, lm[14]) * 1.12;
    const pinkyOpen = this._dist(wrist, lm[20]) > this._dist(wrist, lm[18]) * 1.12;

    // Большой палец: удалённость кончика (4) от основания мизинца (17) и указательного (5)
    const thumbOpen =
      this._dist(lm[17], lm[4]) > this._dist(lm[17], lm[3]) * 1.11 &&
      this._dist(lm[5], lm[4]) > palmScale * 0.52;

    // Жест «ОК / Щипок» (большой + указательный сомкнуты, остальные раскрыты)
    const pinchDist = this._dist(lm[4], lm[8]);
    const isOkPinch = pinchDist < palmScale * 0.38 && middleOpen && ringOpen;

    const extendedCount =
      (thumbOpen ? 1 : 0) +
      (indexOpen ? 1 : 0) +
      (middleOpen ? 1 : 0) +
      (ringOpen ? 1 : 0) +
      (pinkyOpen ? 1 : 0);

    // Центр ладони в зеркальных координатах экрана [0..1]
    const mirroredX = 1.0 - (lm[0].x + lm[5].x + lm[9].x + lm[17].x) / 4;
    const palmY = (lm[0].y + lm[5].y + lm[9].y + lm[17].y) / 4;

    return {
      thumbOpen,
      indexOpen,
      middleOpen,
      ringOpen,
      pinkyOpen,
      isOkPinch,
      extendedCount,
      mirroredX,
      palmY,
      palmScale
    };
  }

  _detectTwoHandHeart(lm1, lm2) {
    const indexGap = this._dist(lm1[8], lm2[8]);
    const thumbGap = this._dist(lm1[4], lm2[4]);
    const wristsGap = this._dist(lm1[0], lm2[0]);
    const avgIndexY = (lm1[8].y + lm2[8].y) * 0.5;
    const avgThumbY = (lm1[4].y + lm2[4].y) * 0.5;

    // Кончики указательных и больших пальцев сближены, а указательные находятся выше больших
    return (
      indexGap < 0.17 &&
      thumbGap < 0.18 &&
      wristsGap > 0.08 &&
      avgIndexY < avgThumbY + 0.03
    );
  }

  _processLiveHands(dt, currentStage) {
    if (!this.latestHands || this.latestHands.length === 0) {
      this.candidateKey = null;
      this.candidateHoldSec = 0;
      this.prevPalmX = null;
      this.prevPalmY = null;
      this.onGestureProgress(0, null);
      return;
    }

    const handAnalyses = this.latestHands.map((lm) => this._analyzeSingleHand(lm));
    const primary = handAnalyses[0];

    let detected = null;

    // 1. Приоритетная проверка жеста двумя руками «Сердце» (🫶)
    if (this.latestHands.length >= 2 && this._detectTwoHandHeart(this.latestHands[0], this.latestHands[1])) {
      detected = {
        key: 'STAGE_6_HEART',
        stage: 6,
        emblem: 'heart',
        icon: '🫶',
        label: 'Сердце двумя руками!'
      };
    } else if (primary.isOkPinch) {
      // 2. Жест «ОК / Щипок» -> Этап 7 (Вращение и динамика сцены)
      detected = {
        key: 'STAGE_7_ROTATE',
        stage: 7,
        emblem: null,
        icon: '👌',
        label: 'Жест ОК • Вращение 3D-сцены'
      };
    } else if (this.controlMode === 'sequential') {
      // Последовательный режим: Кулак -> Сброс к Этапу 1; Открытая ладонь -> Следующий этап
      if (primary.extendedCount === 0) {
        detected = { key: 'SEQ_RESET', stage: 1, emblem: null, icon: '✊', label: 'Кулак • Возврат к Этапу 1' };
      } else if (primary.extendedCount >= 4 && this.sequentialCooldown <= 0) {
        const nextStage = Math.min(7, Math.floor(currentStage) + 1);
        detected = {
          key: `SEQ_NEXT_${nextStage}`,
          stage: nextStage,
          emblem: nextStage === 6 ? 'deer' : null,
          icon: '🖐️',
          label: `Шаг вперёд → Этап ${nextStage}`
        };
      }
    } else {
      // Прямой режим по числу раскрытых пальцев (0..5)
      switch (primary.extendedCount) {
        case 0:
          detected = { key: 'S1', stage: 1, emblem: null, icon: '✊', label: 'Кулак • База и ствол' };
          break;
        case 1:
          detected = { key: 'S2', stage: 2, emblem: null, icon: '☝️', label: '1 палец • Восходящая спираль' };
          break;
        case 2:
          detected = { key: 'S3', stage: 3, emblem: null, icon: '✌️', label: '2 пальца • Звезда и декор' };
          break;
        case 3:
          detected = { key: 'S4', stage: 4, emblem: null, icon: '🤟', label: '3 пальца • Яркая гирлянда' };
          break;
        case 4:
          detected = { key: 'S5', stage: 5, emblem: null, icon: '🖖', label: '4 пальца • Подарки у ёлки' };
          break;
        default:
          detected = { key: 'S6_DEER', stage: 6, emblem: 'deer', icon: '🖐️', label: 'Ладонь • Светящийся олень' };
          break;
      }
    }

    // Непрерывная динамика вращения/наклона рукой (активна на Этапе 7 или при жесте ОК)
    if (this.prevPalmX !== null) {
      const dx = primary.mirroredX - this.prevPalmX;
      const centerOffset = primary.mirroredX - 0.5;
      const tiltNorm = (primary.palmY - 0.5) * 1.6;

      let zoomNorm = null;
      if (handAnalyses.length >= 2 && (currentStage >= 6.5 || primary.isOkPinch)) {
        const handSpan = Math.abs(handAnalyses[0].mirroredX - handAnalyses[1].mirroredX);
        zoomNorm = 1.45 - Math.min(0.75, Math.max(0.1, handSpan)) * 1.15;
      }

      if (currentStage >= 6.4 || primary.isOkPinch) {
        const spinImpulse = dx * 24.0 + (Math.abs(centerOffset) > 0.14 ? centerOffset * 2.4 : 0);
        this.onHandDynamics(spinImpulse, tiltNorm, zoomNorm);
      }
    }
    this.prevPalmX = primary.mirroredX;
    this.prevPalmY = primary.palmY;

    // Стабилизация жеста перед переключением этапа
    if (detected) {
      if (this.candidateKey !== detected.key) {
        this.candidateKey = detected.key;
        this.candidateHoldSec = 0;
      } else {
        this.candidateHoldSec += dt;
      }

      const holdRatio = Math.min(1, this.candidateHoldSec / this.requiredHoldSec);
      this.onGestureProgress(holdRatio, detected);

      if (holdRatio >= 1 && this.lastTriggeredKey !== detected.key) {
        this.lastTriggeredKey = detected.key;
        if (this.controlMode === 'sequential' && detected.key.startsWith('SEQ_NEXT_')) {
          this.sequentialCooldown = 1.25;
        }
        this.onStageTriggered(detected.stage, detected.emblem, detected);
      }
    } else {
      this.onGestureProgress(0, null);
    }
  }

  // =========================================================================
  // ОТРИСОВКА СКЕЛЕТА 21 ТОЧКИ НА ВЕРХНЕМ ХОЛСТЕ (LIVE & FALLBACK)
  // =========================================================================

  _projectVideoPoint(normX, normY) {
    const w = this.cssWidth || 640;
    const h = this.cssHeight || 300;
    const vw = (this.videoEl && this.videoEl.videoWidth) || 1280;
    const vh = (this.videoEl && this.videoEl.videoHeight) || 720;

    // Точное совпадение с CSS object-fit: cover + transform: scaleX(-1)
    const scale = Math.max(w / vw, h / vh);
    const drawW = vw * scale;
    const drawH = vh * scale;
    const offsetX = (w - drawW) * 0.5;
    const offsetY = (h - drawH) * 0.5;

    return {
      x: offsetX + (1.0 - normX) * drawW,
      y: offsetY + normY * drawH
    };
  }

  _renderLiveOverlay() {
    const ctx = this.ctx;
    const w = this.cssWidth;
    const h = this.cssHeight;
    ctx.clearRect(0, 0, w, h);

    if (!this.latestHands || this.latestHands.length === 0) {
      // Ненавязчивая рамка-ориентир в центре кадра, когда рук нет в поле зрения
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 197, 255, 0.22)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      const boxW = Math.min(250, w * 0.44);
      const boxH = Math.min(115, h * 0.42);
      const boxY = Math.max(46, (h - boxH) * 0.38);
      ctx.strokeRect((w - boxW) / 2, boxY, boxW, boxH);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.68)';
      ctx.font = '500 11.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Покажите одну или две ладони перед камерой', w / 2, boxY + boxH + 16);
      ctx.restore();
      return;
    }

    const projectedHands = this.latestHands.map((lm) =>
      lm.map((pt) => this._projectVideoPoint(pt.x, pt.y))
    );

    // Если две руки формируют сердце — рисуем праздничное свечение между ними
    if (
      this.latestHands.length >= 2 &&
      this._detectTwoHandHeart(this.latestHands[0], this.latestHands[1])
    ) {
      const p1 = projectedHands[0][8];
      const p2 = projectedHands[1][8];
      const t1 = projectedHands[0][4];
      const t2 = projectedHands[1][4];
      const cx = (p1.x + p2.x + t1.x + t2.x) * 0.25;
      const cy = (p1.y + p2.y + t1.y + t2.y) * 0.25;

      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 56);
      grad.addColorStop(0, 'rgba(255, 42, 109, 0.65)');
      grad.addColorStop(1, 'rgba(255, 42, 109, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 56, 0, Math.PI * 2);
      ctx.fill();
    }

    projectedHands.forEach((pts, idx) => {
      const palette =
        idx === 0
          ? { bone: '#34d399', joint: '#ecfdf5', tip: '#fbbf24', glow: 'rgba(52, 211, 153, 0.55)' }
          : { bone: '#38bdf8', joint: '#f0f9ff', tip: '#fb7185', glow: 'rgba(56, 189, 248, 0.55)' };
      this._drawHandSkeleton21(pts, palette);
    });
  }

  // Отрисовка 21 точки и всех межсуставных соединений одной ладони
  _drawHandSkeleton21(pts, palette) {
    const ctx = this.ctx;
    const connections = window.VoxelTreeConfig.HAND_CONNECTIONS;
    const fingertips = new Set([4, 8, 12, 16, 20]);

    ctx.save();
    // Свечение рёбер скелета
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = 10;
    ctx.strokeStyle = palette.bone;
    ctx.lineWidth = 2.8;

    ctx.beginPath();
    for (let i = 0; i < connections.length; i++) {
      const [a, b] = connections[i];
      const pa = pts[a];
      const pb = pts[b];
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();

    // Отрисовка всех 21 ключевых суставов
    ctx.shadowBlur = 6;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const isTip = fingertips.has(i);
      const isWrist = i === 0;
      const radius = isTip ? 5.2 : isWrist ? 5.5 : 3.6;

      ctx.beginPath();
      ctx.fillStyle = isTip ? palette.tip : palette.joint;
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = 1.4;
      ctx.strokeStyle = palette.bone;
      ctx.stroke();
    }
    ctx.restore();
  }

  // =========================================================================
  // ВИРТУАЛЬНЫЙ 21-ТОЧЕЧНЫЙ СКЕЛЕТ РУК ДЛЯ FALLBACK-РЕЖИМА (БЕЗ ВЕБ-КАМЕРЫ)
  // =========================================================================

  _buildVirtualHandPose(stageId, side = 'right', isHeartMode = false) {
    // Генерируем анатомически аккуратные 21 локальную координату ладони в диапазоне [-1..1]
    if (isHeartMode) {
      const dir = side === 'left' ? 1 : -1;
      return [
        { x: -0.45 * dir, y: 0.45 },  // 0: запястье
        { x: -0.30 * dir, y: 0.36 },  // 1
        { x: -0.16 * dir, y: 0.30 },  // 2
        { x: -0.06 * dir, y: 0.28 },  // 3
        { x: -0.01 * dir, y: 0.30 },  // 4: кончик большого пальца (низ сердца)
        { x: -0.34 * dir, y: 0.08 },  // 5
        { x: -0.24 * dir, y: -0.18 }, // 6
        { x: -0.11 * dir, y: -0.22 }, // 7
        { x: -0.01 * dir, y: -0.08 }, // 8: кончик указательного (верхняя дуга сердца)
        { x: -0.38 * dir, y: 0.10 },  // 9
        { x: -0.26 * dir, y: -0.14 }, // 10
        { x: -0.14 * dir, y: -0.12 }, // 11
        { x: -0.06 * dir, y: -0.02 }, // 12
        { x: -0.42 * dir, y: 0.16 },  // 13
        { x: -0.30 * dir, y: 0.02 },  // 14
        { x: -0.20 * dir, y: 0.06 },  // 15
        { x: -0.14 * dir, y: 0.14 },  // 16
        { x: -0.46 * dir, y: 0.24 },  // 17
        { x: -0.35 * dir, y: 0.15 },  // 18
        { x: -0.26 * dir, y: 0.18 },  // 19
        { x: -0.20 * dir, y: 0.24 }   // 20
      ];
    }

    // Определяем, какие пальцы раскрыты для этапов 1..7
    const st = Math.round(stageId);
    const openFlags = {
      1: [false, false, false, false, false], // ✊ Кулак
      2: [false, true, false, false, false],  // ☝️ 1 палец
      3: [false, true, true, false, false],   // ✌️ 2 пальца
      4: [false, true, true, true, false],    // 🤟 3 пальца
      5: [false, true, true, true, true],     // 🖖 4 пальца
      6: [true, true, true, true, true],      // 🖐️ 5 пальцев
      7: ['pinch', 'pinch', true, true, true] // 👌 Жест ОК
    }[st] || [true, true, true, true, true];

    const pts = [];
    // 0: Запястье
    pts.push({ x: 0.0, y: 0.58 });

    // 1..4: Большой палец
    if (openFlags[0] === 'pinch') {
      pts.push({ x: -0.16, y: 0.44 }, { x: -0.24, y: 0.26 }, { x: -0.20, y: 0.10 }, { x: -0.10, y: -0.02 });
    } else if (openFlags[0]) {
      pts.push({ x: -0.18, y: 0.44 }, { x: -0.32, y: 0.28 }, { x: -0.44, y: 0.14 }, { x: -0.54, y: 0.02 });
    } else {
      pts.push({ x: -0.16, y: 0.44 }, { x: -0.22, y: 0.30 }, { x: -0.12, y: 0.24 }, { x: -0.02, y: 0.26 });
    }

    // Четыре основных пальца (указательный, средний, безымянный, мизинец)
    const fingerBases = [
      { bx: -0.17, by: 0.12, spread: -0.09, len: 0.56 },
      { bx: -0.05, by: 0.08, spread: -0.02, len: 0.62 },
      { bx: 0.08,  by: 0.11, spread: 0.05,  len: 0.57 },
      { bx: 0.20,  by: 0.17, spread: 0.12,  len: 0.46 }
    ];

    fingerBases.forEach((fb, fIdx) => {
      const state = openFlags[fIdx + 1];
      pts.push({ x: fb.bx, y: fb.by }); // MCP
      if (state === 'pinch') {
        pts.push(
          { x: fb.bx - 0.05, y: fb.by - 0.16 },
          { x: fb.bx - 0.01, y: fb.by - 0.22 },
          { x: -0.09, y: -0.03 }
        );
      } else if (state) {
        pts.push(
          { x: fb.bx + fb.spread * 0.4, y: fb.by - fb.len * 0.38 },
          { x: fb.bx + fb.spread * 0.75, y: fb.by - fb.len * 0.72 },
          { x: fb.bx + fb.spread * 1.05, y: fb.by - fb.len }
        );
      } else {
        // Согнутый в кулак палец
        pts.push(
          { x: fb.bx, y: fb.by - 0.09 },
          { x: fb.bx * 0.85, y: fb.by + 0.08 },
          { x: fb.bx * 0.75, y: fb.by + 0.19 }
        );
      }
    });

    return pts;
  }

  _renderFallbackSimulator(dt, treeRotY) {
    const ctx = this.ctx;
    const w = this.cssWidth || 640;
    const h = this.cssHeight || 260;
    ctx.clearRect(0, 0, w, h);

    // Тонкая кибер-сетка в верхней панели для визуального стиля трекинга
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
    ctx.lineWidth = 1;
    const step = 36;
    for (let x = (w % step) / 2; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = (h % step) / 2; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();

    const isTwoHandHeart = Math.round(this.simStage) === 6 && this.simEmblem === 'heart';
    const targetPoses = isTwoHandHeart
      ? [
          this._buildVirtualHandPose(6, 'left', true),
          this._buildVirtualHandPose(6, 'right', true)
        ]
      : [this._buildVirtualHandPose(this.simStage, 'right', false)];

    // Синхронизируем число виртуальных рук и плавно интерполируем все 21 сустав
    while (this.simCurrLandmarks.length < targetPoses.length) {
      this.simCurrLandmarks.push(targetPoses[this.simCurrLandmarks.length].map((p) => ({ ...p })));
    }
    if (this.simCurrLandmarks.length > targetPoses.length) {
      this.simCurrLandmarks.length = targetPoses.length;
    }

    const lerpRate = Math.min(1, dt * 8.5);
    const scale = Math.min(w * 0.20, h * 0.31);
    const swayX =
      Math.round(this.simStage) === 7
        ? Math.sin(this.simTime * 2.1 + treeRotY * 0.6) * Math.min(75, w * 0.14)
        : Math.sin(this.simTime * 1.4) * 6;
    const swayY = Math.cos(this.simTime * 1.8) * 3;
    const handCenterY = h * 0.43;

    if (isTwoHandHeart) {
      // Сияющий ореол сердца между двумя виртуальными руками
      const grad = ctx.createRadialGradient(w / 2, handCenterY, 4, w / 2, handCenterY, scale * 0.85);
      grad.addColorStop(0, 'rgba(255, 42, 109, 0.48)');
      grad.addColorStop(1, 'rgba(255, 42, 109, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(w / 2, handCenterY, scale * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let hIdx = 0; hIdx < targetPoses.length; hIdx++) {
      const target = targetPoses[hIdx];
      const curr = this.simCurrLandmarks[hIdx];
      const screenPts = [];

      const centerOffsetX = isTwoHandHeart ? (hIdx === 0 ? -scale * 0.05 : scale * 0.05) : swayX;
      const cx = w * 0.5 + centerOffsetX;
      const cy = handCenterY + swayY;

      for (let i = 0; i < 21; i++) {
        curr[i].x += (target[i].x - curr[i].x) * lerpRate;
        curr[i].y += (target[i].y - curr[i].y) * lerpRate;
        screenPts.push({
          x: cx + curr[i].x * scale,
          y: cy + curr[i].y * scale
        });
      }

      const palette =
        hIdx === 0
          ? { bone: '#34d399', joint: '#ecfdf5', tip: '#fbbf24', glow: 'rgba(52, 211, 153, 0.5)' }
          : { bone: '#38bdf8', joint: '#f0f9ff', tip: '#fb7185', glow: 'rgba(56, 189, 248, 0.5)' };

      this._drawHandSkeleton21(screenPts, palette);
    }
  }
};
