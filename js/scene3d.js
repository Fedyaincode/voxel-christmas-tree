/**
 * scene3d.js
 * Высокопроизводительный 3D-движок на базе Three.js (60 FPS):
 * - InstancedMesh для тысяч микро-блоков (вокселей) с прямой записью матриц и цветов
 * - Аддитивное объёмное свечение (bloom-ореолы) для огоньков, звезды, гирлянды, оленя и сердца
 * - Космический фон с мерцающими звёздами (шейдер), падающим снегом и искрящимся микро-шлейфом
 * - Поддержка управления ракурсом от жестов руки (Этап 7), мыши и мультитача
 */
window.VoxelScene3D = class VoxelScene3D {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.onFpsUpdate = options.onFpsUpdate || null;
    this.onProgressFrame = options.onProgressFrame || null;

    // Прогресс этапов: от 0.0 (влёт базы) до 7.0 (динамика и вращение)
    this.currentProgress = 0.05;
    this.targetProgress = 1.0;

    // Режим силуэта на Этапе 6: 'deer' (олень) или 'heart' (сердце двумя руками)
    this.emblemMode = 'deer';
    this.deerBlend = 1.0; // 1 = олень, 0 = сердце

    // Вращение и ракурс камеры
    this.treeRotationY = 0.0;
    this.rotationVelocityY = 0.0;
    this.autoSpinEnabled = false;
    this.handSpinVelocity = 0.0;
    this.handTiltTarget = 0.0;

    this.cameraAzimuth = 0.0;
    this.cameraPolar = 0.14; // лёгкий взгляд сверху
    this.cameraZoom = 1.0;
    this.targetZoom = 1.0;
    this.dockOffset = 1.0; // компенсация высоты нижнего пульта

    // Состояние указателя мыши / тача
    this.isDragging = false;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.pinchStartDist = 0;
    this.pinchStartZoom = 1.0;

    // Счётчик FPS
    this.frameCount = 0;
    this.fpsAccumTime = 0;
    this.clockTime = 0;
    this.lastFrameTime = performance.now();

    this._initThree();
    this._createGlowTexture();
    this._buildFloor();
    this._buildStarfield();
    this._buildSnowAndSparkles();
    this._buildVoxelInstancedMesh();
    this._buildSpiralWaveParticles();
    this._bindPointerControls();
    this.handleResize();
  }

  _initThree() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x050812, 0.018);

    this.camera = new THREE.PerspectiveCamera(40, 1.5, 0.1, 180);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    // Корневая группа ёлки (вращается вокруг вертикальной оси Y)
    this.treeGroup = new THREE.Group();
    this.scene.add(this.treeGroup);

    // Освещение сцены
    const ambientLight = new THREE.AmbientLight(0x8fa8d6, 0.72);
    this.scene.add(ambientLight);

    const mainDirLight = new THREE.DirectionalLight(0xeef6ff, 1.35);
    mainDirLight.position.set(6, 13, 9);
    this.scene.add(mainDirLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-8, 7, -7);
    this.scene.add(rimLight);

    // Тёплый свет от звезды на вершине (усиливается на Этапе 3+)
    this.starPointLight = new THREE.PointLight(0xffdf73, 0.0, 14, 1.6);
    this.starPointLight.position.set(0, 9.1, 0.4);
    this.treeGroup.add(this.starPointLight);

    // Праздничная подсветка кроны и подарков (усиливается на Этапе 4+)
    this.festiveLight = new THREE.PointLight(0xff6b9d, 0.0, 12, 1.5);
    this.festiveLight.position.set(0, 4.0, 3.8);
    this.treeGroup.add(this.festiveLight);
  }

  // Генерация мягкой радиальной текстуры свечения на скрытом canvas (без внешних картинок)
  _createGlowTexture() {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.78)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.22)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    this.glowTexture = new THREE.CanvasTexture(c);
  }

  // Тёмный космический ледяной подиум под ёлкой
  _buildFloor() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
    grad.addColorStop(0.0, 'rgba(20, 52, 68, 0.42)');
    grad.addColorStop(0.38, 'rgba(13, 28, 48, 0.28)');
    grad.addColorStop(0.72, 'rgba(8, 14, 28, 0.10)');
    grad.addColorStop(1.0, 'rgba(5, 8, 18, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const floorTex = new THREE.CanvasTexture(c);
    const floorGeo = new THREE.PlaneGeometry(16, 16);
    const floorMat = new THREE.MeshBasicMaterial({
      map: floorTex,
      transparent: true,
      depthWrite: false
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0.01;
    this.treeGroup.add(floorMesh);
  }

  // Мерцающее звёздное небо в глубоком космосе (кастомный GLSL-шейдер)
  _buildStarfield() {
    const starCount = 1700;
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const phases = new Float32Array(starCount);
    const sizes = new Float32Array(starCount);

    const starPalette = [
      [0.85, 0.92, 1.0],
      [1.0, 0.98, 0.92],
      [0.72, 0.86, 1.0],
      [1.0, 0.88, 0.68],
      [0.88, 0.80, 1.0]
    ];

    for (let i = 0; i < starCount; i++) {
      // Распределяем по сферическому куполу вокруг сцены
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const radius = 34 + Math.random() * 52;

      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = Math.abs(radius * Math.cos(phi)) * 0.75 - 8.0;
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

      const c = starPalette[i % starPalette.length];
      colors[i * 3] = c[0];
      colors[i * 3 + 1] = c[1];
      colors[i * 3 + 2] = c[2];

      phases[i] = Math.random() * Math.PI * 2;
      sizes[i] = 1.2 + Math.pow(Math.random(), 2.4) * 3.8;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.starMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
      },
      vertexShader: `
        attribute float aPhase;
        attribute float aSize;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uTime;
        uniform float uPixelRatio;
        void main() {
          vColor = color;
          float twinkle = 0.55 + 0.45 * sin(uTime * (1.4 + mod(aPhase, 2.3)) + aPhase * 3.0);
          vAlpha = twinkle;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (0.75 + 0.35 * twinkle);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          float core = smoothstep(0.5, 0.04, d);
          gl_FragColor = vec4(vColor, core * vAlpha);
        }
      `,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    this.starPoints = new THREE.Points(starGeo, this.starMaterial);
    this.scene.add(this.starPoints);
  }

  // Падающий снег и искрящийся микро-шлейф (переходит в вихрь на Этапе 7)
  _buildSnowAndSparkles() {
    this.snowCount = 920;
    this.snowPositions = new Float32Array(this.snowCount * 3);
    this.snowColors = new Float32Array(this.snowCount * 3);
    this.snowMeta = [];

    for (let i = 0; i < this.snowCount; i++) {
      const isGoldenSpark = i % 5 === 0;
      const x = (Math.random() - 0.5) * 22;
      const y = Math.random() * 15 - 1.0;
      const z = (Math.random() - 0.5) * 18;

      this.snowPositions[i * 3] = x;
      this.snowPositions[i * 3 + 1] = y;
      this.snowPositions[i * 3 + 2] = z;

      if (isGoldenSpark) {
        this.snowColors[i * 3] = 0.98;
        this.snowColors[i * 3 + 1] = 0.88;
        this.snowColors[i * 3 + 2] = 0.55;
      } else {
        this.snowColors[i * 3] = 0.82;
        this.snowColors[i * 3 + 1] = 0.93;
        this.snowColors[i * 3 + 2] = 1.0;
      }

      this.snowMeta.push({
        fallSpeed: 0.65 + Math.random() * 1.15,
        swayAmp: 0.3 + Math.random() * 0.6,
        swayFreq: 0.5 + Math.random() * 1.1,
        phase: Math.random() * Math.PI * 2,
        orbitRadius: 1.8 + Math.random() * 6.8,
        orbitAngle: Math.random() * Math.PI * 2
      });
    }

    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    snowGeo.setAttribute('color', new THREE.BufferAttribute(this.snowColors, 3));

    const snowMat = new THREE.PointsMaterial({
      size: 0.17,
      map: this.glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.scene.add(this.snowPoints);
  }

  // Искрящийся восходящий шлейф для формирования спиральной кроны (Этап 2)
  _buildSpiralWaveParticles() {
    this.waveCount = 160;
    this.wavePositions = new Float32Array(this.waveCount * 3);
    this.waveColors = new Float32Array(this.waveCount * 3);

    for (let i = 0; i < this.waveCount; i++) {
      const t = i / this.waveCount;
      this.waveColors[i * 3] = 0.3 + 0.7 * (1 - t);
      this.waveColors[i * 3 + 1] = 0.95;
      this.waveColors[i * 3 + 2] = 0.65 + 0.35 * t;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.wavePositions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.waveColors, 3));

    this.waveMat = new THREE.PointsMaterial({
      size: 0.28,
      map: this.glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    this.wavePoints = new THREE.Points(geo, this.waveMat);
    this.treeGroup.add(this.wavePoints);
  }

  // Создание InstancedMesh для всех вокселей + синхронизированных ореолов свечения
  _buildVoxelInstancedMesh() {
    const { voxels, GROUPS } = window.VoxelBuilder.buildAllVoxels();
    this.voxels = voxels;
    this.GROUPS = GROUPS;
    this.voxelCount = voxels.length;

    // Палитра гирлянды в RGB для живого перелива на Этапе 4+
    this.garlandRgb = window.VoxelTreeConfig.PALETTES.garlandColors.map((hex) => {
      const n = parseInt(hex.slice(1), 16);
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    });

    const boxGeo = new THREE.BoxGeometry(0.138, 0.138, 0.138);
    const boxMat = new THREE.MeshStandardMaterial({
      roughness: 0.38,
      metalness: 0.12
    });

    this.instancedMesh = new THREE.InstancedMesh(boxGeo, boxMat, this.voxelCount);
    this.instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // Инициализируем буфер цветов инстансов
    const initialColors = new Float32Array(this.voxelCount * 3);
    this.instancedMesh.instanceColor = new THREE.InstancedBufferAttribute(initialColors, 3);
    this.instancedMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.instancedMesh.frustumCulled = false;
    this.treeGroup.add(this.instancedMesh);

    // Выбираем индексы светящихся вокселей для мягкого аддитивного свечения (glow halos)
    this.glowIndices = [];
    for (let i = 0; i < this.voxelCount; i++) {
      if (voxels[i].emissive >= 0.35) {
        this.glowIndices.push(i);
      }
    }

    this.glowCount = this.glowIndices.length;
    this.glowPositions = new Float32Array(this.glowCount * 3);
    this.glowColors = new Float32Array(this.glowCount * 3);

    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.BufferAttribute(this.glowPositions, 3));
    glowGeo.setAttribute('color', new THREE.BufferAttribute(this.glowColors, 3));

    const glowMat = new THREE.PointsMaterial({
      size: 0.56,
      map: this.glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    this.glowPoints = new THREE.Points(glowGeo, glowMat);
    this.glowPoints.frustumCulled = false;
    this.treeGroup.add(this.glowPoints);

    // Центральный ореол сияния верхушечной звезды
    const starSpriteMat = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: 0xffe58f,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.starHaloSprite = new THREE.Sprite(starSpriteMat);
    this.starHaloSprite.position.set(0, 9.08, 0);
    this.starHaloSprite.scale.set(2.8, 2.8, 1);
    this.treeGroup.add(this.starHaloSprite);
  }

  // Управление мышью и тач-жестами (вращение 360° и зум)
  _bindPointerControls() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      this.isDragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch (_) {}
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      this.rotationVelocityY = dx * 0.0085;
      this.treeRotationY += this.rotationVelocityY;
      this.cameraPolar = Math.max(-0.12, Math.min(0.58, this.cameraPolar + dy * 0.004));
    });

    const endDrag = () => {
      this.isDragging = false;
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.07 : 0.93;
        this.targetZoom = Math.max(0.58, Math.min(1.65, this.targetZoom * factor));
      },
      { passive: false }
    );

    // Пинч-зум двумя пальцами на тачскрине
    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 2) {
          this.isDragging = false;
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          this.pinchStartDist = Math.hypot(dx, dy);
          this.pinchStartZoom = this.targetZoom;
        }
      },
      { passive: true }
    );

    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length === 2 && this.pinchStartDist > 10) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          const ratio = this.pinchStartDist / Math.max(20, dist);
          this.targetZoom = Math.max(0.58, Math.min(1.65, this.pinchStartZoom * ratio));
        }
      },
      { passive: true }
    );
  }

  // Публичные методы управления состоянием
  setTargetProgress(val, immediate = false) {
    this.targetProgress = Math.max(0.05, Math.min(7.0, val));
    if (immediate) {
      this.currentProgress = this.targetProgress;
    }
  }

  replayBaseAssembly() {
    this.currentProgress = 0.02;
    this.targetProgress = 1.0;
  }

  setEmblemMode(mode) {
    if (mode === 'deer' || mode === 'heart') {
      this.emblemMode = mode;
    }
  }

  setAutoSpin(enabled) {
    this.autoSpinEnabled = !!enabled;
  }

  setDockCollapsed(collapsed) {
    this.dockOffset = collapsed ? 0.25 : 1.0;
  }

  resetCameraView() {
    this.treeRotationY = 0;
    this.rotationVelocityY = 0;
    this.cameraPolar = 0.14;
    this.targetZoom = 1.0;
  }

  /**
   * Плавное управление сценой от движений руки (особенно в Этапе 7):
   * @param {number} spinDelta - горизонтальный импульс вращения
   * @param {number} tiltNorm - наклон камеры [-1..1]
   * @param {number|null} zoomNorm - масштаб двумя руками (опционально)
   */
  applyHandDynamics(spinDelta, tiltNorm, zoomNorm = null) {
    this.handSpinVelocity = spinDelta;
    this.handTiltTarget = Math.max(-0.1, Math.min(0.52, 0.16 + tiltNorm * 0.26));
    if (zoomNorm !== null) {
      this.targetZoom = Math.max(0.62, Math.min(1.55, zoomNorm));
    }
  }

  handleResize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.starMaterial) {
      this.starMaterial.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
    }
  }

  // Функция плавности (smoothstep + лёгкий пружинный овершут для подарков/звезды)
  _easeOutBack(x) {
    const c1 = 1.55;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }

  _smooth01(t) {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  }

  update(now = performance.now()) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.clockTime += dt;

    // Счётчик FPS
    this.frameCount++;
    this.fpsAccumTime += dt;
    if (this.fpsAccumTime >= 0.5) {
      const fps = Math.round(this.frameCount / this.fpsAccumTime);
      this.frameCount = 0;
      this.fpsAccumTime = 0;
      if (this.onFpsUpdate) this.onFpsUpdate(fps);
    }

    // Плавное стремление прогресса к целевому этапу
    const diff = this.targetProgress - this.currentProgress;
    if (Math.abs(diff) > 0.0005) {
      const speed = Math.abs(diff) > 1.2 ? 1.65 : 1.15;
      const maxStep = dt * speed * Math.max(0.55, Math.abs(diff) * 1.35);
      if (Math.abs(diff) <= maxStep) {
        this.currentProgress = this.targetProgress;
      } else {
        this.currentProgress += Math.sign(diff) * maxStep;
      }
      if (this.onProgressFrame) {
        this.onProgressFrame(this.currentProgress);
      }
    }

    // Плавное переключение силуэта Олень <-> Сердце
    const targetDeer = this.emblemMode === 'deer' ? 1.0 : 0.0;
    this.deerBlend += (targetDeer - this.deerBlend) * Math.min(1, dt * 6.5);

    // Вычисляем локальные прогрессы каждого из 7 этапов [0..1]
    const p = this.currentProgress;
    const wStage1 = this._smooth01(p / 1.0);          // 0 -> 1: База и ствол
    const wStage2 = Math.max(0, Math.min(1, p - 1.0));// 1 -> 2: Спираль кроны
    const wStage3 = Math.max(0, Math.min(1, p - 2.0));// 2 -> 3: Звезда и густая хвоя
    const wStage4 = Math.max(0, Math.min(1, p - 3.0));// 3 -> 4: Многоцветная гирлянда
    const wStage5 = Math.max(0, Math.min(1, p - 4.0));// 4 -> 5: Подарки у основания
    const wStage6 = Math.max(0, Math.min(1, p - 5.0));// 5 -> 6: Олень / Сердце
    const wStage7 = Math.max(0, Math.min(1, p - 6.0));// 6 -> 7: Динамика и вращение

    // Вращение ёлки (инерция мыши + жест руки + авто-вращение + режим Этапа 7)
    if (!this.isDragging) {
      this.rotationVelocityY *= Math.pow(0.06, dt); // затухание инерции
      let spinRate = 0;
      if (this.autoSpinEnabled) {
        spinRate += 0.52;
      } else if (wStage7 > 0.05 && Math.abs(this.handSpinVelocity) < 0.02) {
        // На Этапе 7 ёлка мягко оживает и вращается даже без мыши
        spinRate += 0.62 * wStage7;
      }
      this.treeRotationY += this.rotationVelocityY + (spinRate + this.handSpinVelocity) * dt;
      this.handSpinVelocity *= Math.pow(0.04, dt);

      if (wStage7 > 0.2 && Math.abs(this.handTiltTarget) > 0.001) {
        this.cameraPolar += (this.handTiltTarget - this.cameraPolar) * Math.min(1, dt * 3.5);
      }
    }

    // Если переходим на Этап 6 (Олень / Сердце) и не крутим сцену вручную — плавно доворачиваем передом к зрителю,
    // чтобы силуэт на передней части ёлки всегда представал во всей красе!
    if (wStage6 > 0.15 && wStage7 < 0.1 && !this.isDragging && !this.autoSpinEnabled && Math.abs(this.rotationVelocityY) < 0.002) {
      // Нормализуем угол к ближайшему кратному 2*PI
      const twoPi = Math.PI * 2;
      const wrapped = ((this.treeRotationY % twoPi) + twoPi) % twoPi;
      const shortest = wrapped > Math.PI ? wrapped - twoPi : wrapped;
      this.treeRotationY -= shortest * Math.min(1, dt * 2.4);
    }

    this.treeGroup.rotation.y = this.treeRotationY;

    // Обновление позиции камеры с учётом пропорций панели и высоты пульта управления,
    // чтобы и звезда на макушке, и подарки с кольцами у основания были полностью видны над пультом
    this.cameraZoom += (this.targetZoom - this.cameraZoom) * Math.min(1, dt * 7.0);
    const aspectBoost = this.camera.aspect < 0.95 ? (0.95 / Math.max(0.45, this.camera.aspect)) * 0.88 + 0.12 : 1.0;
    const dist = 23.2 * this.cameraZoom * aspectBoost;
    const lookY = 4.75 - this.dockOffset * 2.15;

    this.camera.position.set(
      Math.sin(this.cameraAzimuth) * Math.cos(this.cameraPolar) * dist,
      lookY + Math.sin(this.cameraPolar) * dist * 0.62 + 0.3,
      Math.cos(this.cameraAzimuth) * Math.cos(this.cameraPolar) * dist
    );
    this.camera.lookAt(0, lookY, 0);

    // Обновление света звезды и гирлянды
    this.starPointLight.intensity = wStage3 * (2.2 + 0.45 * Math.sin(this.clockTime * 4.0));
    this.festiveLight.intensity = (wStage4 * 1.4 + wStage6 * 1.1);

    // Ореол верхушечной звезды
    this.starHaloSprite.material.opacity = wStage3 * (0.72 + 0.18 * Math.sin(this.clockTime * 3.5));
    const haloScale = 2.5 + 0.45 * Math.sin(this.clockTime * 2.8) + wStage4 * 0.4;
    this.starHaloSprite.scale.set(haloScale, haloScale, 1);

    // Обновление шейдера звёздного неба
    this.starMaterial.uniforms.uTime.value = this.clockTime;

    // Обновление падающего снега и искрящегося вихря (Этап 7 усиливает закручивание)
    this._updateSnowParticles(dt, wStage7);

    // Обновление восходящего спирального шлейфа (Этап 2)
    this._updateSpiralWave(wStage2);

    // Прямое высокоскоростное обновление всех инстансов вокселей и их свечения
    this._updateVoxelsAndGlow(wStage1, wStage2, wStage3, wStage4, wStage5, wStage6, wStage7);

    this.renderer.render(this.scene, this.camera);
  }

  _updateSnowParticles(dt, vortexWeight) {
    const pos = this.snowPositions;
    const t = this.clockTime;
    const swirlBoost = vortexWeight * 2.1 + Math.min(1.5, Math.abs(this.handSpinVelocity) * 0.6);

    for (let i = 0; i < this.snowCount; i++) {
      const m = this.snowMeta[i];
      const idx = i * 3;
      let x = pos[idx];
      let y = pos[idx + 1];
      let z = pos[idx + 2];

      if (swirlBoost > 0.05) {
        // Плавная закрутка снежинок и искр вокруг вертикальной оси ёлки
        const angleStep = (0.55 + 1.8 / (1 + m.orbitRadius * 0.35)) * swirlBoost * dt;
        const cosA = Math.cos(angleStep);
        const sinA = Math.sin(angleStep);
        const nx = x * cosA - z * sinA;
        const nz = x * sinA + z * cosA;
        x = nx;
        z = nz;
      }

      x += Math.sin(t * m.swayFreq + m.phase) * m.swayAmp * dt;
      y -= m.fallSpeed * (1.0 - 0.35 * vortexWeight) * dt;

      if (y < -1.2) {
        y = 13.8;
        x = (Math.random() - 0.5) * 22;
        z = (Math.random() - 0.5) * 18;
      }

      pos[idx] = x;
      pos[idx + 1] = y;
      pos[idx + 2] = z;
    }

    this.snowPoints.geometry.attributes.position.needsUpdate = true;
  }

  _updateSpiralWave(wStage2) {
    // Яркий восходящий спиральный шлейф во время сборки кроны (Этап 2)
    const active = wStage2 > 0.01 && wStage2 < 0.995;
    const targetOpacity = active ? 0.92 : 0.0;
    this.waveMat.opacity += (targetOpacity - this.waveMat.opacity) * 0.18;

    if (this.waveMat.opacity < 0.01) return;

    const pos = this.wavePositions;
    const turns = 6.5;
    for (let i = 0; i < this.waveCount; i++) {
      const tailFrac = i / this.waveCount;
      const headH = Math.max(0, wStage2 - tailFrac * 0.18);
      const y = 0.78 + headH * (8.52 - 0.78);
      const r = window.VoxelBuilder.getTreeConeRadius(y) * 1.08 + 0.08;
      const theta = headH * Math.PI * 2 * turns + this.clockTime * 3.0 + (i % 3) * 0.12;

      pos[i * 3] = Math.cos(theta) * r;
      pos[i * 3 + 1] = y + Math.sin(this.clockTime * 8 + i) * 0.06;
      pos[i * 3 + 2] = Math.sin(theta) * r;
    }
    this.wavePoints.geometry.attributes.position.needsUpdate = true;
  }

  _updateVoxelsAndGlow(w1, w2, w3, w4, w5, w6, w7) {
    const matArray = this.instancedMesh.instanceMatrix.array;
    const colArray = this.instancedMesh.instanceColor.array;
    const voxels = this.voxels;
    const G = this.GROUPS;
    const t = this.clockTime;
    const deerBlend = this.deerBlend;
    const heartBlend = 1.0 - deerBlend;

    for (let i = 0; i < this.voxelCount; i++) {
      const v = voxels[i];
      let localT = 0;

      switch (v.group) {
        case G.TRUNK:
        case G.BASE_RING:
          localT = (w1 - v.order * 0.68) / 0.32;
          break;
        case G.CROWN_SPIRAL:
          localT = (w2 - v.order * 0.84) / 0.16;
          break;
        case G.CROWN_LUSH:
        case G.TOP_STAR:
        case G.ACCENT_LIGHT:
          localT = (w3 - v.order * 0.72) / 0.28;
          break;
        case G.GARLAND:
          localT = (w4 - v.order * 0.76) / 0.24;
          break;
        case G.GIFT:
          localT = (w5 - v.order * 0.72) / 0.28;
          break;
        case G.REINDEER:
          localT = ((w6 - v.order * 0.65) / 0.35) * deerBlend;
          break;
        case G.HEART:
          localT = ((w6 - v.order * 0.65) / 0.35) * heartBlend;
          break;
      }

      const mOffset = i * 16;
      const cOffset = i * 3;

      if (localT <= 0.001) {
        // Скрываем неактивный воксель нулевым масштабом (0 аллокаций объектов)
        matArray[mOffset] = 0;
        matArray[mOffset + 5] = 0;
        matArray[mOffset + 10] = 0;
        matArray[mOffset + 12] = 0;
        matArray[mOffset + 13] = -50;
        matArray[mOffset + 14] = 0;
        matArray[mOffset + 15] = 1;
        v._vis = 0;
        continue;
      }

      const clamped = localT >= 1 ? 1 : localT;
      const posEase = clamped === 1 ? 1 : this._smooth01(clamped);
      const scaleEase =
        clamped === 1
          ? 1
          : v.group === G.GIFT || v.group === G.TOP_STAR
          ? this._easeOutBack(clamped)
          : posEase;

      let px = v.sx + (v.tx - v.sx) * posEase;
      let py = v.sy + (v.ty - v.sy) * posEase;
      let pz = v.sz + (v.tz - v.sz) * posEase;

      // Лёгкое живое «дыхание» силуэта оленя/сердца и пульсация на Этапе 7
      let pulseScale = 1.0;
      if (v.group === G.REINDEER || v.group === G.HEART) {
        py += Math.sin(t * 2.6 + v.tx * 0.8) * 0.028 * clamped;
        pulseScale = 1.0 + 0.08 * Math.sin(t * 4.2 + v.phase);
      } else if (v.group === G.TOP_STAR) {
        pulseScale = 1.0 + 0.06 * Math.sin(t * 3.8 + v.phase);
      } else if (v.group === G.BASE_RING && w7 > 0.05) {
        py += Math.sin(t * 3.2 + v.phase) * 0.04 * w7;
      }

      const s = v.scale * scaleEase * pulseScale;

      // Прямая запись 4x4 матрицы масштаба и переноса
      matArray[mOffset] = s;
      matArray[mOffset + 1] = 0;
      matArray[mOffset + 2] = 0;
      matArray[mOffset + 3] = 0;

      matArray[mOffset + 4] = 0;
      matArray[mOffset + 5] = s;
      matArray[mOffset + 6] = 0;
      matArray[mOffset + 7] = 0;

      matArray[mOffset + 8] = 0;
      matArray[mOffset + 9] = 0;
      matArray[mOffset + 10] = s;
      matArray[mOffset + 11] = 0;

      matArray[mOffset + 12] = px;
      matArray[mOffset + 13] = py;
      matArray[mOffset + 14] = pz;
      matArray[mOffset + 15] = 1;

      // Цвет и праздничные переливы гирлянды (Этап 4+)
      let cr = v.r;
      let cg = v.g;
      let cb = v.b;

      if (v.group === G.GARLAND) {
        // Волновой перелив 5 насыщенных цветов гирлянды вдоль спирали
        const waveShift = Math.floor(t * 2.2 + v.order * 10.0) % this.garlandRgb.length;
        const idx = (v.colorIndex - 1 + waveShift) % this.garlandRgb.length;
        const gCol = this.garlandRgb[idx];
        const shimmer = 0.95 + 0.28 * Math.sin(t * 6.0 + v.phase);
        cr = gCol[0] * shimmer;
        cg = gCol[1] * shimmer;
        cb = gCol[2] * shimmer;
      } else if (v.emissive > 0.3) {
        const boost = 0.96 + v.emissive * (0.18 + 0.12 * Math.sin(t * 4.0 + v.phase));
        cr *= boost;
        cg *= boost;
        cb *= boost;
      } else if (w4 > 0.1 && (v.group === G.CROWN_SPIRAL || v.group === G.CROWN_LUSH)) {
        // Лёгкий тёплый отсвет гирлянды на соседней хвое на Этапе 4+
        const warmGlow = 1.0 + 0.14 * w4;
        cr *= warmGlow;
        cg *= warmGlow * 1.04;
        cb *= warmGlow;
      }

      colArray[cOffset] = cr;
      colArray[cOffset + 1] = cg;
      colArray[cOffset + 2] = cb;

      v._vis = clamped;
      v._px = px;
      v._py = py;
      v._pz = pz;
      v._cr = cr;
      v._cg = cg;
      v._cb = cb;
    }

    this.instancedMesh.instanceMatrix.needsUpdate = true;
    this.instancedMesh.instanceColor.needsUpdate = true;

    // Синхронизируем облако мягких аддитивных ореолов (glow points)
    const gPos = this.glowPositions;
    const gCol = this.glowColors;
    for (let g = 0; g < this.glowCount; g++) {
      const v = voxels[this.glowIndices[g]];
      const gi = g * 3;
      if (!v._vis || v._vis <= 0.02) {
        gPos[gi] = 0;
        gPos[gi + 1] = -60;
        gPos[gi + 2] = 0;
        gCol[gi] = 0;
        gCol[gi + 1] = 0;
        gCol[gi + 2] = 0;
      } else {
        gPos[gi] = v._px;
        gPos[gi + 1] = v._py;
        gPos[gi + 2] = v._pz;
        const glowStrength = v._vis * Math.min(1.0, v.emissive * 0.58);
        gCol[gi] = Math.min(1.0, v._cr * glowStrength);
        gCol[gi + 1] = Math.min(1.0, v._cg * glowStrength);
        gCol[gi + 2] = Math.min(1.0, v._cb * glowStrength);
      }
    }

    this.glowPoints.geometry.attributes.position.needsUpdate = true;
    this.glowPoints.geometry.attributes.color.needsUpdate = true;
  }
};
