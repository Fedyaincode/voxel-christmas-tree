/**
 * voxelBuilder.js
 * Процедурный генератор воксельной 3D-сцены новогодней ёлки для всех этапов (1–7).
 * Формирует единый оптимизированный массив вокселей с координатами сборки, цветами и метаданными.
 */
window.VoxelBuilder = (() => {
  const GROUPS = {
    TRUNK: 1,
    BASE_RING: 2,
    CROWN_SPIRAL: 3,
    CROWN_LUSH: 4,
    TOP_STAR: 5,
    ACCENT_LIGHT: 6,
    GARLAND: 7,
    GIFT: 8,
    REINDEER: 9,
    HEART: 10
  };

  // Детерминированный генератор псевдослучайных чисел для стабильной формы кроны
  function createRNG(seed = 20261225) {
    let s = seed >>> 0;
    return function rand() {
      s += 0x6d2b79f5;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    return [
      ((num >> 16) & 255) / 255,
      ((num >> 8) & 255) / 255,
      (num & 255) / 255
    ];
  }

  // Базовый радиус конуса кроны на высоте y
  function getTreeConeRadius(y) {
    const yMin = 0.72;
    const yMax = 8.55;
    const t = Math.max(0, Math.min(1, (y - yMin) / (yMax - yMin)));
    return 3.65 * Math.pow(1 - t, 0.94) + 0.16;
  }

  function buildAllVoxels() {
    const { PALETTES, REINDEER_BITMAP, HEART_BITMAP } = window.VoxelTreeConfig;
    const rand = createRNG(20260101);
    const voxels = [];

    function pushVoxel({
      tx, ty, tz,
      sx, sy, sz,
      colorHex,
      group,
      order = 0,
      scale = 1.0,
      emissive = 0.0,
      colorIndex = 0,
      phase = 0
    }) {
      const [r, g, b] = hexToRgb(colorHex);
      voxels.push({
        tx, ty, tz,
        sx, sy, sz,
        r, g, b,
        group,
        order: Math.max(0, Math.min(1, order)),
        scale,
        emissive,
        colorIndex,
        phase
      });
    }

    const VOXEL_STEP = 0.16;

    // =========================================================================
    // ЭТАП 1А: ЦЕНТРАЛЬНАЯ ВЕРТИКАЛЬНАЯ ОСЬ / СТВОЛ ЁЛКИ
    // =========================================================================
    for (let y = 0.08; y <= 8.35; y += VOXEL_STEP) {
      const hNorm = y / 8.35;
      const trunkRadius = 0.44 * (1 - hNorm * 0.72);
      const gridR = Math.ceil(trunkRadius / VOXEL_STEP);

      for (let gx = -gridR; gx <= gridR; gx++) {
        for (let gz = -gridR; gz <= gridR; gz++) {
          const x = gx * VOXEL_STEP;
          const z = gz * VOXEL_STEP;
          const dist = Math.hypot(x, z);
          if (dist <= trunkRadius + 0.02) {
            const colorHex = PALETTES.trunk[Math.floor(rand() * PALETTES.trunk.length)];
            const angle = rand() * Math.PI * 2;
            const startR = 1.4 + rand() * 2.2;
            pushVoxel({
              tx: x,
              ty: y,
              tz: z,
              sx: Math.cos(angle) * startR,
              sy: y + 1.5 + rand() * 2.5,
              sz: Math.sin(angle) * startR,
              colorHex,
              group: GROUPS.TRUNK,
              order: hNorm * 0.85 + rand() * 0.12,
              scale: 0.98,
              emissive: hNorm < 0.15 ? 0.06 : 0.02,
              phase: rand() * Math.PI * 2
            });
          }
        }
      }
    }

    // =========================================================================
    // ЭТАП 1Б: КОНЦЕНТРИЧЕСКИЕ КОЛЬЦА-СЛОИ ИЗ МЕЛКИХ БЛОКОВ НА ЗЕМЛЕ
    // =========================================================================
    const ringRadii = [1.05, 1.78, 2.52, 3.28, 4.05];
    ringRadii.forEach((radius, rIdx) => {
      const circumference = 2 * Math.PI * radius;
      const count = Math.floor(circumference / 0.155);
      const ringHeightLayers = rIdx === 0 || rIdx === 2 ? 2 : 1;

      for (let i = 0; i < count; i++) {
        const theta = (i / count) * Math.PI * 2;
        for (let ly = 0; ly < ringHeightLayers; ly++) {
          const tx = Math.cos(theta) * radius;
          const tz = Math.sin(theta) * radius;
          const ty = 0.07 + ly * 0.13;

          const isAccent = (i % 6 === 0) && ly === ringHeightLayers - 1;
          const colorHex = isAccent
            ? (rIdx % 2 === 0 ? '#6ee7b7' : '#fde047')
            : PALETTES.baseRings[(rIdx + (i % 3)) % (PALETTES.baseRings.length - 1)];

          pushVoxel({
            tx,
            ty,
            tz,
            sx: tx * 1.65,
            sy: -1.2 - rand() * 1.4,
            sz: tz * 1.65,
            colorHex,
            group: GROUPS.BASE_RING,
            order: (rIdx / ringRadii.length) * 0.72 + ((i / count) * 0.25),
            scale: isAccent ? 0.96 : 0.86,
            emissive: isAccent ? 0.55 : 0.16,
            phase: theta * 2 + rIdx
          });
        }
      }
    });

    // =========================================================================
    // ЭТАП 2 И ЭТАП 3А: ЯРУСНАЯ ВОКСЕЛЬНАЯ КРОНА (СПИРАЛЬ + ПЛОТНАЯ ХВОЯ)
    // =========================================================================
    const numTiers = 34;
    const yStart = 0.78;
    const yEnd = 8.52;
    const spiralTurns = 6.5;

    for (let tier = 0; tier < numTiers; tier++) {
      const tNorm = tier / (numTiers - 1);
      const tierY = yStart + tNorm * (yEnd - yStart);
      const baseConeR = getTreeConeRadius(tierY);

      // Ярусное расширение ветвей книзу каждого слоя
      const boughSaw = 1.0 + 0.14 * Math.sin(tier * 1.85);
      const maxTierR = baseConeR * boughSaw;

      // Несколько концентрических колец внутри каждого яруса для объёмности
      const radialSteps = Math.max(2, Math.round(maxTierR / 0.23));
      for (let rs = 1; rs <= radialSteps; rs++) {
        const rFrac = rs / radialSteps;
        // Внутренняя полость не заполняется целиком — экономим инстансы без потери плотности
        if (rFrac < 0.46 && tier < numTiers - 4) continue;

        const ringR = maxTierR * rFrac;
        const angularSamples = Math.max(10, Math.floor((2 * Math.PI * ringR) / 0.175));

        for (let a = 0; a < angularSamples; a++) {
          const theta = (a / angularSamples) * Math.PI * 2 + tier * 0.23;

          // 7-лучевая рельефность пушистых еловых лап
          const lobeWave = 0.86 + 0.18 * Math.cos(theta * 7 + tier * 0.55);
          const actualR = ringR * lobeWave;

          // Лёгкий прогиб еловой лапы вниз на кончиках
          const droopY = -0.14 * Math.pow(rFrac, 1.8);
          const tx = Math.cos(theta) * actualR;
          const tz = Math.sin(theta) * actualR;
          const ty = tierY + droopY + (rand() - 0.5) * 0.05;

          // Вычисляем спиральный порядок снизу вверх вдоль восходящей геликоиды
          const wrappedWave = ((theta / (Math.PI * 2)) + tNorm * spiralTurns) % 1;
          const spiralOrder = Math.min(1, Math.max(0, tNorm * 0.9 + wrappedWave * 0.1));

          // Часть вокселей формирует основной спиральный каркас (Этап 2),
          // а часть — густую пушистую хвою и иней (Этап 3)
          const isOuterTip = rs === radialSteps && lobeWave > 0.96;
          const isLushFill = (a + tier) % 4 === 0 && !isOuterTip;

          let colorHex;
          if (isOuterTip && rand() < 0.24) {
            colorHex = PALETTES.frostTips[Math.floor(rand() * PALETTES.frostTips.length)];
          } else if (rFrac > 0.85) {
            colorHex = PALETTES.foliageBright[Math.floor(rand() * PALETTES.foliageBright.length)];
          } else if (rFrac > 0.65) {
            colorHex = PALETTES.foliageMid[Math.floor(rand() * PALETTES.foliageMid.length)];
          } else {
            colorHex = PALETTES.foliageDeep[Math.floor(rand() * PALETTES.foliageDeep.length)];
          }

          // Начальная точка взлёта по широкой восходящей спирали от колец базы
          const spawnAngle = theta - 3.6;
          const spawnRadius = actualR * 1.55 + 0.9;

          pushVoxel({
            tx,
            ty,
            tz,
            sx: Math.cos(spawnAngle) * spawnRadius,
            sy: Math.max(0.05, ty - 2.4 - rand() * 1.2),
            sz: Math.sin(spawnAngle) * spawnRadius,
            colorHex,
            group: isLushFill ? GROUPS.CROWN_LUSH : GROUPS.CROWN_SPIRAL,
            order: isLushFill ? tNorm * 0.75 + rand() * 0.25 : spiralOrder,
            scale: isOuterTip ? 0.94 : 1.04,
            emissive: isOuterTip && rand() < 0.2 ? 0.12 : 0.02,
            phase: rand() * Math.PI * 2
          });
        }
      }
    }

    // =========================================================================
    // ЭТАП 3Б: СИЯЮЩАЯ ОБЪЁМНАЯ ЗВЕЗДА НА МАКУШКЕ
    // =========================================================================
    const starCenterY = 9.08;
    const starGrid = 6;
    const starStep = 0.125;
    for (let gx = -starGrid; gx <= starGrid; gx++) {
      for (let gy = -starGrid; gy <= starGrid; gy++) {
        for (let gz = -2; gz <= 2; gz++) {
          const ax = Math.abs(gx);
          const ay = Math.abs(gy);
          const az = Math.abs(gz);

          // Форма классической объёмной рождественской 8-лучевой звезды / кристалла
          const isVerticalHorizontalRay =
            (ax <= 1 && ay <= 6 && az <= 1 - Math.floor(ay / 4)) ||
            (ay <= 1 && ax <= 6 && az <= 1 - Math.floor(ax / 4));
          const isDiagonalRay =
            Math.abs(ax - ay) <= 1 && ax <= 4 && ay <= 4 && az === 0;
          const isCore = ax + ay + az <= 3;

          if (isCore || isVerticalHorizontalRay || isDiagonalRay) {
            const distNorm = Math.hypot(gx, gy, gz) / 6.5;
            const colorHex = distNorm < 0.38 ? '#ffffff' : distNorm < 0.72 ? '#fef08a' : '#fbbf24';
            pushVoxel({
              tx: gx * starStep,
              ty: starCenterY + gy * starStep,
              tz: gz * starStep,
              sx: gx * 0.45,
              sy: starCenterY + 2.6 + rand() * 1.2,
              sz: gz * 0.45,
              colorHex,
              group: GROUPS.TOP_STAR,
              order: distNorm * 0.7 + rand() * 0.2,
              scale: isCore ? 0.92 : 0.82,
              emissive: isCore ? 1.35 : 1.05,
              phase: distNorm * 3.0
            });
          }
        }
      }
    }

    // =========================================================================
    // ЭТАП 3В: ТЁПЛЫЕ АКЦЕНТНЫЕ ОГОНЬКИ НА ХВОЕ
    // =========================================================================
    const accentCount = 210;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < accentCount; i++) {
      const frac = i / accentCount;
      const y = 0.95 + frac * 7.35;
      const theta = i * goldenAngle * 5.0;
      const coneR = getTreeConeRadius(y) * (0.95 + 0.08 * Math.cos(theta * 7));
      const tx = Math.cos(theta) * coneR;
      const tz = Math.sin(theta) * coneR;
      const colorHex = PALETTES.warmAccentLights[i % PALETTES.warmAccentLights.length];

      pushVoxel({
        tx,
        ty: y,
        tz,
        sx: tx * 1.3,
        sy: y + 0.6,
        sz: tz * 1.3,
        colorHex,
        group: GROUPS.ACCENT_LIGHT,
        order: frac * 0.85 + rand() * 0.15,
        scale: 0.76,
        emissive: 0.95,
        phase: i * 0.47
      });
    }

    // =========================================================================
    // ЭТАП 4: РАЗНОЦВЕТНАЯ СПИРАЛЬНАЯ ГИРЛЯНДА И ПРАЗДНИЧНЫЕ ШАРЫ
    // =========================================================================
    const garlandStrands = 2;
    const bulbsPerStrand = 185;
    for (let s = 0; s < garlandStrands; s++) {
      const strandOffset = s * Math.PI;
      for (let i = 0; i < bulbsPerStrand; i++) {
        const frac = i / (bulbsPerStrand - 1);
        const y = 0.88 + frac * 7.45;
        const turns = 5.4;
        const theta = frac * Math.PI * 2 * turns + strandOffset;
        // Лёгкий провис нити гирлянды (фестонами)
        const swag = -0.11 * Math.abs(Math.sin(theta * 3.5));
        const r = getTreeConeRadius(y + swag) * 1.04 + 0.06;
        const tx = Math.cos(theta) * r;
        const tz = Math.sin(theta) * r;

        const cIdx = (i + s * 2) % PALETTES.garlandColors.length;
        const colorHex = PALETTES.garlandColors[cIdx];
        const isBigBauble = i % 7 === 0;

        pushVoxel({
          tx,
          ty: y + swag,
          tz,
          sx: tx * 1.45,
          sy: y + swag + 0.5,
          sz: tz * 1.45,
          colorHex,
          group: GROUPS.GARLAND,
          order: frac,
          scale: isBigBauble ? 1.18 : 0.88,
          emissive: isBigBauble ? 1.3 : 1.05,
          colorIndex: cIdx + 1,
          phase: frac * 18.0 + s * Math.PI
        });
      }
    }

    // =========================================================================
    // ЭТАП 5: ПОДАРОЧНЫЕ КОРОБКИ С ЛЕНТАМИ И БАНТАМИ У ОСНОВАНИЯ
    // =========================================================================
    const giftConfigs = [
      { angle: -0.45, dist: 3.15, w: 6, h: 5, d: 6, rot: 0.25, style: 0 },
      { angle: 0.42,  dist: 3.05, w: 7, h: 6, d: 6, rot: -0.3, style: 1 },
      { angle: 1.15,  dist: 3.35, w: 6, h: 5, d: 6, rot: 0.5,  style: 2 },
      { angle: -1.18, dist: 3.30, w: 7, h: 5, d: 7, rot: -0.4, style: 3 },
      { angle: 2.05,  dist: 3.15, w: 6, h: 6, d: 6, rot: 0.15, style: 4 },
      { angle: -2.10, dist: 3.20, w: 6, h: 5, d: 5, rot: -0.2, style: 5 },
      { angle: 3.08,  dist: 3.25, w: 7, h: 6, d: 6, rot: 0.35, style: 6 },
      { angle: 0.02,  dist: 3.72, w: 5, h: 4, d: 5, rot: 0.12, style: 7 }
    ];

    const gStep = 0.135;
    giftConfigs.forEach((gift, gIdx) => {
      const palette = PALETTES.gifts[gift.style % PALETTES.gifts.length];
      // Привязка angle = 0 к передней оси +Z (чтобы первые подарки красиво стояли спереди)
      const cx = Math.sin(gift.angle) * gift.dist;
      const cz = Math.cos(gift.angle) * gift.dist;
      const cosR = Math.cos(gift.rot);
      const sinR = Math.sin(gift.rot);

      const halfW = (gift.w - 1) / 2;
      const halfD = (gift.d - 1) / 2;
      const midW = Math.round(halfW);
      const midD = Math.round(halfD);

      for (let ix = 0; ix < gift.w; ix++) {
        for (let iy = 0; iy < gift.h; iy++) {
          for (let iz = 0; iz < gift.d; iz++) {
            // Строим только оболочку коробки (полая внутри — быстрее рендер!)
            const onSurface =
              ix === 0 || ix === gift.w - 1 ||
              iy === 0 || iy === gift.h - 1 ||
              iz === 0 || iz === gift.d - 1;
            if (!onSurface) continue;

            const isRibbon = (ix === midW) || (iz === midD);
            const lx = (ix - halfW) * gStep;
            const lz = (iz - halfD) * gStep;
            const tx = cx + lx * cosR - lz * sinR;
            const tz = cz + lx * sinR + lz * cosR;
            const ty = 0.14 + iy * gStep;

            pushVoxel({
              tx,
              ty,
              tz,
              sx: tx,
              sy: ty + 2.8 + rand() * 0.8,
              sz: tz,
              colorHex: isRibbon ? palette.ribbon : palette.box,
              group: GROUPS.GIFT,
              order: (gIdx / giftConfigs.length) * 0.78 + (iy / gift.h) * 0.2,
              scale: 0.86,
              emissive: isRibbon ? 0.38 : 0.12,
              phase: gIdx * 0.9
            });
          }
        }
      }

      // 3D-бантик на крышке подарка
      const bowOffsets = [
        [0, 0, 0],
        [-1, 0, 0], [1, 0, 0],
        [0, 0, -1], [0, 0, 1],
        [-1, 1, -0.5], [1, 1, 0.5],
        [-1, 1, 0.5], [1, 1, -0.5]
      ];
      bowOffsets.forEach(([bx, by, bz]) => {
        const lx = bx * gStep * 0.9;
        const lz = bz * gStep * 0.9;
        const tx = cx + lx * cosR - lz * sinR;
        const tz = cz + lx * sinR + lz * cosR;
        const ty = 0.14 + gift.h * gStep + by * gStep * 0.8;

        pushVoxel({
          tx,
          ty,
          tz,
          sx: tx,
          sy: ty + 3.1,
          sz: tz,
          colorHex: palette.ribbon,
          group: GROUPS.GIFT,
          order: (gIdx / giftConfigs.length) * 0.78 + 0.21,
          scale: 0.78,
          emissive: 0.55,
          phase: gIdx
        });
      });
    });

    // =========================================================================
    // ЭТАП 6А: СВЕТЯЩИЙСЯ ОЛЕНЬ НА ПЕРЕДНЕЙ ЧАСТИ КРОНЫ
    // =========================================================================
    const deerRows = REINDEER_BITMAP.length;
    const deerCols = REINDEER_BITMAP[0].length;
    const deerPixelStep = 0.115;
    const deerCenterY = 3.65;

    for (let row = 0; row < deerRows; row++) {
      const line = REINDEER_BITMAP[row];
      for (let col = 0; col < deerCols; col++) {
        const ch = line[col];
        if (!ch || ch === '.') continue;

        const x = (col - (deerCols - 1) / 2) * deerPixelStep;
        const y = deerCenterY + ((deerRows - 1) / 2 - row) * deerPixelStep;
        const coneR = getTreeConeRadius(y);
        // Проецируем силуэт на переднюю коническую поверхность ёлки (+Z)
        const zSurface = Math.sqrt(Math.max(0.08, coneR * coneR - x * x)) + 0.23;

        let colorHex = '#fffbeb';
        let emissive = 1.25;
        let scale = 0.84;

        if (ch === 'A') {
          colorHex = '#fcd34d'; // Золотистые рога
          emissive = 1.15;
        } else if (ch === 'B') {
          colorHex = '#fef9c3'; // Светящееся тёпло-белое тело оленя
          emissive = 1.32;
        } else if (ch === 'N') {
          colorHex = '#ff1744'; // Яркий рубиновый нос Рудольфа
          emissive = 1.5;
          scale = 0.96;
        } else if (ch === 'E') {
          colorHex = '#f59e0b'; // Контрастный янтарный глаз
          emissive = 0.45;
        }

        // Двухслойный микро-объём, чтобы олень читался чётко и рельефно под углом
        for (let depthLayer = 0; depthLayer < 2; depthLayer++) {
          if (depthLayer === 1 && ch === 'E') continue;
          const tz = zSurface + depthLayer * 0.085;
          const sweepOrder = ((col / deerCols) * 0.65 + (1 - row / deerRows) * 0.35);

          pushVoxel({
            tx: x,
            ty: y,
            tz,
            sx: x * 1.4,
            sy: y + (rand() - 0.5) * 1.2,
            sz: tz + 1.8 + rand() * 0.9,
            colorHex: depthLayer === 0 ? '#f59e0b' : colorHex,
            group: GROUPS.REINDEER,
            order: sweepOrder,
            scale: depthLayer === 0 ? scale * 0.88 : scale,
            emissive: depthLayer === 0 ? emissive * 0.65 : emissive,
            phase: col * 0.25 + row * 0.15
          });
        }
      }
    }

    // =========================================================================
    // ЭТАП 6Б: СИЯЮЩЕЕ СЕРДЦЕ НА ПЕРЕДНЕЙ ЧАСТИ КРОНЫ (ЖЕСТ ДВУМЯ РУКАМИ 🫶)
    // =========================================================================
    const heartRows = HEART_BITMAP.length;
    const heartCols = HEART_BITMAP[0].length;
    const heartStep = 0.112;
    const heartCenterY = 3.62;

    for (let row = 0; row < heartRows; row++) {
      const line = HEART_BITMAP[row];
      for (let col = 0; col < heartCols; col++) {
        const ch = line[col];
        if (!ch || ch === '.') continue;

        const x = (col - (heartCols - 1) / 2) * heartStep;
        const y = heartCenterY + ((heartRows - 1) / 2 - row) * heartStep;
        const coneR = getTreeConeRadius(y);
        const zSurface = Math.sqrt(Math.max(0.08, coneR * coneR - x * x)) + 0.24;

        let colorHex = '#fb7185';
        let emissive = 1.3;
        if (ch === 'H') {
          colorHex = '#fff1f2'; // Яркий блик сердца
          emissive = 1.45;
        } else if (ch === 'R') {
          colorHex = '#ff2a6d'; // Сочный неоново-алый
          emissive = 1.35;
        } else if (ch === 'D') {
          colorHex = '#e11d48'; // Рубиновый контур
          emissive = 1.1;
        }

        const distFromCenter = Math.hypot(
          (col - (heartCols - 1) / 2) / (heartCols / 2),
          (row - (heartRows - 1) / 2) / (heartRows / 2)
        );

        for (let depthLayer = 0; depthLayer < 2; depthLayer++) {
          const tz = zSurface + depthLayer * 0.085;
          pushVoxel({
            tx: x,
            ty: y,
            tz,
            sx: x * 1.5,
            sy: y + (rand() - 0.5) * 1.0,
            sz: tz + 1.9,
            colorHex: depthLayer === 0 ? '#be123c' : colorHex,
            group: GROUPS.HEART,
            order: Math.min(1, distFromCenter * 0.75),
            scale: depthLayer === 0 ? 0.78 : 0.86,
            emissive: depthLayer === 0 ? 0.75 : emissive,
            phase: distFromCenter * 4.0
          });
        }
      }
    }

    return {
      voxels,
      GROUPS
    };
  }

  return {
    GROUPS,
    buildAllVoxels,
    getTreeConeRadius
  };
})();
