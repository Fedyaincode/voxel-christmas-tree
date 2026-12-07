/**
 * main.js
 * Главный контроллер приложения: связывает 3D-сцену воксельной ёлки,
 * трекинг рук MediaPipe, Split-Screen ресайзер, ручной пульт и режим «Авто-шоу».
 */
document.addEventListener('DOMContentLoaded', () => {
  const { STAGES } = window.VoxelTreeConfig;

  // DOM-элементы
  const appContainer = document.getElementById('app-container');
  const videoEl = document.getElementById('webcam-video');
  const handCanvas = document.getElementById('hand-canvas');
  const sceneCanvas = document.getElementById('scene-canvas');
  const splitResizer = document.getElementById('split-resizer');

  // Верхний HUD
  const cameraStatusBadge = document.getElementById('camera-status-badge');
  const cameraStatusText = document.getElementById('camera-status-text');
  const handsCountText = document.getElementById('hands-count-text');
  const fpsText = document.getElementById('fps-text');
  const btnToggleCamera = document.getElementById('btn-toggle-camera');
  const cameraBtnIcon = document.getElementById('camera-btn-icon');
  const cameraBtnLabel = document.getElementById('camera-btn-label');
  const btnGestureMode = document.getElementById('btn-gesture-mode');
  const gestureModeLabel = document.getElementById('gesture-mode-label');
  const btnHelp = document.getElementById('btn-help');

  // Карточка индикатора жеста
  const gestureCard = document.getElementById('gesture-card');
  const gestureHoldCircle = document.getElementById('gesture-hold-circle');
  const currentGestureIcon = document.getElementById('current-gesture-icon');
  const gestureSourceTag = document.getElementById('gesture-source-tag');
  const currentGestureName = document.getElementById('current-gesture-name');
  const topStageIndicator = document.getElementById('top-stage-indicator');

  // Уведомление камеры
  const cameraNotice = document.getElementById('camera-notice');
  const cameraNoticeText = document.getElementById('camera-notice-text');
  const btnDismissNotice = document.getElementById('btn-dismiss-notice');

  // Нижний HUD и пульт управления
  const bannerStepNum = document.getElementById('banner-step-num');
  const bannerStageTitle = document.getElementById('banner-stage-title');
  const bannerStageDesc = document.getElementById('banner-stage-desc');
  const btnToggleDock = document.getElementById('btn-toggle-dock');
  const dockToggleIcon = document.getElementById('dock-toggle-icon');
  const controlDock = document.getElementById('control-dock');
  const stageButtonsContainer = document.getElementById('stage-buttons-container');
  const stageSlider = document.getElementById('stage-slider');
  const stageSliderVal = document.getElementById('stage-slider-val');
  const btnAutoPlay = document.getElementById('btn-auto-play');
  const btnEmblemDeer = document.getElementById('btn-emblem-deer');
  const btnEmblemHeart = document.getElementById('btn-emblem-heart');
  const btnSpinToggle = document.getElementById('btn-spin-toggle');
  const btnResetView = document.getElementById('btn-reset-view');

  // Модальное окно справки
  const helpModal = document.getElementById('help-modal');
  const btnCloseHelp = document.getElementById('btn-close-help');

  // Состояние приложения
  let activeStageInt = 1;
  let activeEmblem = 'deer';
  let isSliderDragging = false;
  let autoShowTimer = null;
  let autoShowStepIdx = 0;
  let dockCollapsed = false;

  const CIRCUMFERENCE = 2 * Math.PI * 20; // r = 20 в SVG прогресс-кольце

  // =========================================================================
  // 1. ИНИЦИАЛИЗАЦИЯ КНОПОК ЭТАПОВ
  // =========================================================================
  const stageBtnEls = [];
  STAGES.forEach((st) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `stage-btn${st.id === 1 ? ' active' : ''}`;
    btn.dataset.stage = String(st.id);
    btn.title = `Этап ${st.id}: ${st.title}`;
    btn.innerHTML = `
      <span class="sb-top"><span>${st.icon}</span><span>${st.id}</span></span>
      <span class="sb-label">${st.shortLabel}</span>
    `;
    btn.addEventListener('click', () => {
      stopAutoShow();
      if (st.id === 1 && Math.abs(scene3d.targetProgress - 1.0) < 0.08) {
        scene3d.replayBaseAssembly();
      }
      selectStage(st.id, null, 'manual');
    });
    stageButtonsContainer.appendChild(btn);
    stageBtnEls.push(btn);
  });

  // =========================================================================
  // 2. ИНИЦИАЛИЗАЦИЯ 3D-СЦЕНЫ И ТРЕКЕРА РУК
  // =========================================================================
  const scene3d = new window.VoxelScene3D(sceneCanvas, {
    onFpsUpdate: (fps) => {
      fpsText.textContent = `${fps} FPS`;
    },
    onProgressFrame: (currProgress) => {
      if (!isSliderDragging) {
        const displayVal = Math.max(1, Math.min(7, currProgress));
        stageSlider.value = displayVal.toFixed(2);
        stageSliderVal.textContent = displayVal.toFixed(1);
      }
    }
  });

  const handTracker = new window.HandTrackerController({
    videoEl,
    canvasEl: handCanvas,
    onStatusChange: (status, label, noticeMsg) => {
      cameraStatusBadge.className = `status-badge status-${status}`;
      cameraStatusText.textContent = label;

      if (status === 'live') {
        btnToggleCamera.classList.add('camera-active');
        cameraBtnIcon.textContent = '⏹';
        cameraBtnLabel.textContent = 'Выключить камеру';
        cameraNotice.classList.add('hidden');
      } else {
        btnToggleCamera.classList.remove('camera-active');
        cameraBtnIcon.textContent = '📷';
        cameraBtnLabel.textContent = status === 'loading' ? 'Подключение…' : 'Включить камеру';
      }

      if (noticeMsg) {
        cameraNoticeText.textContent = noticeMsg;
        cameraNotice.classList.remove('hidden');
      }
    },
    onHandsCount: (count) => {
      handsCountText.textContent = `Руки: ${count}`;
    },
    onGestureProgress: (ratio, candidate) => {
      const offset = CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, ratio)));
      gestureHoldCircle.style.strokeDashoffset = offset.toFixed(2);

      if (candidate && handTracker.isCameraRunning) {
        currentGestureIcon.textContent = candidate.icon;
        currentGestureName.textContent = candidate.label;
        gestureSourceTag.textContent = 'Камера Live';
        gestureSourceTag.classList.add('live-hand');
      }
    },
    onStageTriggered: (stageId, emblem, gestureMeta) => {
      stopAutoShow();
      selectStage(stageId, emblem, 'live', gestureMeta);
      gestureCard.classList.add('gesture-triggered');
      setTimeout(() => gestureCard.classList.remove('gesture-triggered'), 320);
    },
    onHandDynamics: (spinImpulse, tiltNorm, zoomNorm) => {
      scene3d.applyHandDynamics(spinImpulse, tiltNorm, zoomNorm);
    }
  });

  // =========================================================================
  // 3. ФУНКЦИЯ СИНХРОНИЗАЦИИ АКТИВНОГО ЭТАПА И UI
  // =========================================================================
  function selectStage(stageNum, emblemOverride = null, source = 'manual', gestureMeta = null) {
    const clampedNum = Math.max(1, Math.min(7, stageNum));
    const stageInt = Math.round(clampedNum);
    activeStageInt = stageInt;

    if (emblemOverride === 'deer' || emblemOverride === 'heart') {
      activeEmblem = emblemOverride;
      scene3d.setEmblemMode(activeEmblem);
      btnEmblemDeer.classList.toggle('active', activeEmblem === 'deer');
      btnEmblemHeart.classList.toggle('active', activeEmblem === 'heart');
    }

    scene3d.setTargetProgress(clampedNum, false);
    handTracker.setSimulatedPose(stageInt, activeEmblem);

    // Подсветка активной кнопки этапа
    stageBtnEls.forEach((btn, idx) => {
      btn.classList.toggle('active', idx + 1 === stageInt);
    });

    stageSlider.value = clampedNum.toFixed(2);
    stageSliderVal.textContent = clampedNum.toFixed(1);

    // Обновляем описание в верхней и нижней панелях
    const meta = STAGES[stageInt - 1];
    let title = meta.title;
    let desc = meta.description;
    let icon = meta.icon;
    let gName = meta.gestureName;

    if (stageInt === 6 && activeEmblem === 'heart') {
      title = 'Сияющее сердце на кроне (2 руки)';
      desc = 'При жесте двумя руками на передней части ёлки проявляется объёмное светящееся сердце';
      icon = '🫶';
      gName = 'Сердце двумя руками';
    }

    bannerStepNum.textContent = `ЭТАП ${stageInt}`;
    bannerStageTitle.textContent = title;
    bannerStageDesc.textContent = desc;
    topStageIndicator.textContent = `Этап ${stageInt} из 7 • ${title}`;

    if (source === 'live' && gestureMeta) {
      currentGestureIcon.textContent = gestureMeta.icon;
      currentGestureName.textContent = gestureMeta.label;
      gestureSourceTag.textContent = 'Камера Live';
      gestureSourceTag.classList.add('live-hand');
    } else {
      currentGestureIcon.textContent = icon;
      currentGestureName.textContent = gName;
      gestureSourceTag.textContent = source === 'autoshow' ? 'Авто-шоу' : 'Ручной / Демо';
      gestureSourceTag.classList.remove('live-hand');
      gestureHoldCircle.style.strokeDashoffset = String(CIRCUMFERENCE);
    }
  }

  // =========================================================================
  // 4. РЕЖИМ «АВТО-ШОУ» (КИНЕМАТОГРАФИЧНЫЙ ПРОХОД ЭТАПОВ 1 -> 7)
  // =========================================================================
  const autoShowSequence = [
    { stage: 1, emblem: 'deer', delay: 2900 },
    { stage: 2, emblem: 'deer', delay: 3200 },
    { stage: 3, emblem: 'deer', delay: 3000 },
    { stage: 4, emblem: 'deer', delay: 3000 },
    { stage: 5, emblem: 'deer', delay: 3000 },
    { stage: 6, emblem: 'deer', delay: 3200 },
    { stage: 6, emblem: 'heart', delay: 3000 },
    { stage: 7, emblem: 'deer', delay: 4500 }
  ];

  function startAutoShow() {
    stopAutoShow();
    btnAutoPlay.classList.add('active');
    btnAutoPlay.textContent = '⏸ Стоп шоу';
    autoShowStepIdx = 0;

    scene3d.replayBaseAssembly();
    const runNext = () => {
      const step = autoShowSequence[autoShowStepIdx];
      selectStage(step.stage, step.emblem, 'autoshow');
      autoShowStepIdx = (autoShowStepIdx + 1) % autoShowSequence.length;
      autoShowTimer = setTimeout(() => {
        if (autoShowStepIdx === 0) {
          scene3d.replayBaseAssembly();
        }
        runNext();
      }, step.delay);
    };
    runNext();
  }

  function stopAutoShow() {
    if (autoShowTimer) {
      clearTimeout(autoShowTimer);
      autoShowTimer = null;
    }
    btnAutoPlay.classList.remove('active');
    btnAutoPlay.textContent = '▶ Авто-шоу';
  }

  // =========================================================================
  // 5. ОБРАБОТЧИКИ СОБЫТИЙ ИНТЕРФЕЙСА
  // =========================================================================

  // Плавный ползунок прогресса сборки (1.0 .. 7.0)
  stageSlider.addEventListener('pointerdown', () => {
    isSliderDragging = true;
    stopAutoShow();
  });
  window.addEventListener('pointerup', () => {
    isSliderDragging = false;
  });
  stageSlider.addEventListener('input', () => {
    stopAutoShow();
    const val = parseFloat(stageSlider.value);
    stageSliderVal.textContent = val.toFixed(1);
    selectStage(val, null, 'manual');
  });

  // Переключатель силуэта Этапа 6: Олень / Сердце
  btnEmblemDeer.addEventListener('click', () => {
    stopAutoShow();
    const targetSt = activeStageInt < 6 ? 6 : activeStageInt;
    selectStage(targetSt, 'deer', 'manual');
  });

  btnEmblemHeart.addEventListener('click', () => {
    stopAutoShow();
    const targetSt = activeStageInt < 6 ? 6 : activeStageInt;
    selectStage(targetSt, 'heart', 'manual');
  });

  // Авто-шоу
  btnAutoPlay.addEventListener('click', () => {
    if (autoShowTimer) {
      stopAutoShow();
    } else {
      startAutoShow();
    }
  });

  // Авто-вращение сцены
  let spinActive = false;
  btnSpinToggle.addEventListener('click', () => {
    spinActive = !spinActive;
    scene3d.setAutoSpin(spinActive);
    btnSpinToggle.classList.toggle('active', spinActive);
  });

  // Сброс ракурса камеры
  btnResetView.addEventListener('click', () => {
    scene3d.resetCameraView();
  });

  // Сворачивание нижнего пульта
  btnToggleDock.addEventListener('click', () => {
    dockCollapsed = !dockCollapsed;
    controlDock.classList.toggle('collapsed', dockCollapsed);
    dockToggleIcon.textContent = dockCollapsed ? '▴' : '▾';
    scene3d.setDockCollapsed(dockCollapsed);
  });

  // Камера Вкл / Выкл
  btnToggleCamera.addEventListener('click', async () => {
    if (handTracker.isCameraRunning) {
      handTracker.stopCamera(false);
    } else {
      await handTracker.startCamera();
    }
  });

  // Переключение режима жестов (Прямой 1–7 / Последовательный)
  btnGestureMode.addEventListener('click', () => {
    const nextMode = handTracker.controlMode === 'direct' ? 'sequential' : 'direct';
    handTracker.setControlMode(nextMode);
    gestureModeLabel.textContent =
      nextMode === 'direct' ? 'Режим: Жесты 1–7' : 'Режим: Шаг за шагом';
  });

  // Скрыть уведомление камеры
  btnDismissNotice.addEventListener('click', () => {
    cameraNotice.classList.add('hidden');
  });

  // Модальное окно справки
  btnHelp.addEventListener('click', () => {
    helpModal.classList.remove('hidden');
  });
  btnCloseHelp.addEventListener('click', () => {
    helpModal.classList.add('hidden');
  });
  helpModal.addEventListener('click', (e) => {
    if (e.target === helpModal) helpModal.classList.add('hidden');
  });

  // Перетаскиваемый разделитель Split-Screen
  let isResizingSplit = false;
  splitResizer.addEventListener('pointerdown', (e) => {
    isResizingSplit = true;
    splitResizer.classList.add('dragging');
    try {
      splitResizer.setPointerCapture(e.pointerId);
    } catch (_) {}
  });

  window.addEventListener('pointermove', (e) => {
    if (!isResizingSplit) return;
    const totalH = Math.max(300, appContainer.clientHeight);
    const pct = Math.max(22, Math.min(65, (e.clientY / totalH) * 100));
    document.documentElement.style.setProperty('--top-pane-height', `${pct.toFixed(1)}%`);
    handTracker.handleResize();
    scene3d.handleResize();
  });

  const stopSplitResize = () => {
    if (!isResizingSplit) return;
    isResizingSplit = false;
    splitResizer.classList.remove('dragging');
  };
  window.addEventListener('pointerup', stopSplitResize);
  window.addEventListener('pointercancel', stopSplitResize);

  // Горячие клавиши клавиатуры
  window.addEventListener('keydown', (e) => {
    if (e.key >= '1' && e.key <= '7') {
      stopAutoShow();
      selectStage(parseInt(e.key, 10), null, 'manual');
    } else if (e.code === 'Space') {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
      e.preventDefault();
      if (autoShowTimer) stopAutoShow();
      else startAutoShow();
    } else if (e.key === 'h' || e.key === 'H' || e.key === 'р' || e.key === 'Р') {
      stopAutoShow();
      const nextEmb = activeEmblem === 'deer' ? 'heart' : 'deer';
      selectStage(Math.max(6, activeStageInt), nextEmb, 'manual');
    } else if (e.key === 'Escape') {
      helpModal.classList.add('hidden');
    }
  });

  window.addEventListener('resize', () => {
    handTracker.handleResize();
    scene3d.handleResize();
  });

  // =========================================================================
  // 6. ЗАПУСК ГЛАВНОГО ЦИКЛА АНИМАЦИИ 60 FPS И АВТОПОДКЛЮЧЕНИЕ КАМЕРЫ
  // =========================================================================
  selectStage(1, 'deer', 'manual');

  function animate(now) {
    requestAnimationFrame(animate);
    scene3d.update(now);
    handTracker.update(now, scene3d.currentProgress, scene3d.treeRotationY);
  }
  requestAnimationFrame(animate);

  // Пробуем автоматически подключить веб-камеру при старте (с мягким переходом в Fallback при отказе/отсутствии)
  handTracker.startCamera();
});
