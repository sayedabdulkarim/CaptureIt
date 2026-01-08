// Screenshot Editor Script

document.addEventListener('DOMContentLoaded', async () => {
  const canvas = document.getElementById('imageCanvas');
  const ctx = canvas.getContext('2d');
  const cropOverlay = document.getElementById('cropOverlay');
  const canvasWrapper = document.getElementById('canvasWrapper');

  // Elements
  const cropTool = document.getElementById('cropTool');
  const rotateTool = document.getElementById('rotateTool');
  const flipHTool = document.getElementById('flipHTool');
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  const resetBtn = document.getElementById('resetBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const saveBtn = document.getElementById('saveBtn');
  const applyCrop = document.getElementById('applyCrop');
  const cropWidth = document.getElementById('cropWidth');
  const cropHeight = document.getElementById('cropHeight');
  const aspectRatio = document.getElementById('aspectRatio');
  const saveFormat = document.getElementById('saveFormat');
  const qualitySlider = document.getElementById('qualitySlider');
  const quality = document.getElementById('quality');
  const qualityValue = document.getElementById('qualityValue');

  // State
  let originalImage = null;
  let currentImage = null;
  let history = [];
  let historyIndex = -1;
  let isCropping = false;
  let cropArea = { x: 0, y: 0, width: 0, height: 0 };
  let selectedAspectRatio = null;

  // Load image from URL params or storage
  const urlParams = new URLSearchParams(window.location.search);
  const imageUrl = urlParams.get('image');

  if (imageUrl) {
    loadImage(imageUrl);
  } else {
    // Try to get from storage
    const { pendingEdit } = await chrome.storage.local.get(['pendingEdit']);
    if (pendingEdit) {
      loadImage(pendingEdit);
      chrome.storage.local.remove(['pendingEdit']);
    }
  }

  function loadImage(src) {
    const img = new Image();
    img.onload = () => {
      originalImage = img;
      currentImage = img;
      drawImage();
      saveToHistory();
      initCropArea();
    };
    img.src = src;
  }

  function drawImage() {
    if (!currentImage) return;

    canvas.width = currentImage.width;
    canvas.height = currentImage.height;
    ctx.drawImage(currentImage, 0, 0);

    // Update wrapper size
    const maxWidth = window.innerWidth - 100;
    const maxHeight = window.innerHeight - 250;
    const scale = Math.min(maxWidth / canvas.width, maxHeight / canvas.height, 1);

    canvas.style.width = (canvas.width * scale) + 'px';
    canvas.style.height = (canvas.height * scale) + 'px';
  }

  function initCropArea() {
    cropArea = {
      x: 0,
      y: 0,
      width: canvas.width,
      height: canvas.height
    };
    updateCropOverlay();
    cropWidth.value = cropArea.width;
    cropHeight.value = cropArea.height;
  }

  function updateCropOverlay() {
    const scale = canvas.clientWidth / canvas.width;

    cropOverlay.style.left = (cropArea.x * scale) + 'px';
    cropOverlay.style.top = (cropArea.y * scale) + 'px';
    cropOverlay.style.width = (cropArea.width * scale) + 'px';
    cropOverlay.style.height = (cropArea.height * scale) + 'px';
  }

  // Tool handlers
  cropTool.addEventListener('click', () => {
    document.querySelectorAll('.tool-btn').forEach(btn => btn.classList.remove('active'));
    cropTool.classList.add('active');
    cropOverlay.classList.add('active');
    isCropping = true;
  });

  rotateTool.addEventListener('click', () => {
    if (!currentImage) return;

    const tempCanvas = document.createElement('canvas');
    const tempCtx = tempCanvas.getContext('2d');

    tempCanvas.width = canvas.height;
    tempCanvas.height = canvas.width;

    tempCtx.translate(tempCanvas.width / 2, tempCanvas.height / 2);
    tempCtx.rotate(Math.PI / 2);
    tempCtx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);

    const img = new Image();
    img.onload = () => {
      currentImage = img;
      drawImage();
      saveToHistory();
      initCropArea();
    };
    img.src = tempCanvas.toDataURL();
  });

  flipHTool.addEventListener('click', () => {
    if (!currentImage) return;

    const tempCanvas = document.createElement('canvas');
    const tempCtx = tempCanvas.getContext('2d');

    tempCanvas.width = canvas.width;
    tempCanvas.height = canvas.height;

    tempCtx.translate(tempCanvas.width, 0);
    tempCtx.scale(-1, 1);
    tempCtx.drawImage(canvas, 0, 0);

    const img = new Image();
    img.onload = () => {
      currentImage = img;
      drawImage();
      saveToHistory();
    };
    img.src = tempCanvas.toDataURL();
  });

  // Crop area interaction
  let isDragging = false;
  let dragHandle = null;
  let dragStart = { x: 0, y: 0 };
  let cropStart = { x: 0, y: 0, width: 0, height: 0 };

  cropOverlay.addEventListener('mousedown', (e) => {
    if (!isCropping) return;

    const handle = e.target.dataset?.handle;
    const scale = canvas.clientWidth / canvas.width;

    isDragging = true;
    dragHandle = handle || 'move';
    dragStart = { x: e.clientX, y: e.clientY };
    cropStart = { ...cropArea };

    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isDragging || !isCropping) return;

    const scale = canvas.clientWidth / canvas.width;
    const dx = (e.clientX - dragStart.x) / scale;
    const dy = (e.clientY - dragStart.y) / scale;

    if (dragHandle === 'move') {
      cropArea.x = Math.max(0, Math.min(canvas.width - cropArea.width, cropStart.x + dx));
      cropArea.y = Math.max(0, Math.min(canvas.height - cropArea.height, cropStart.y + dy));
    } else {
      // Handle resize
      const minSize = 20;

      if (dragHandle.includes('w')) {
        const newX = Math.max(0, cropStart.x + dx);
        const newWidth = cropStart.width - (newX - cropStart.x);
        if (newWidth >= minSize) {
          cropArea.x = newX;
          cropArea.width = newWidth;
        }
      }

      if (dragHandle.includes('e')) {
        const newWidth = Math.min(canvas.width - cropArea.x, cropStart.width + dx);
        if (newWidth >= minSize) {
          cropArea.width = newWidth;
        }
      }

      if (dragHandle.includes('n')) {
        const newY = Math.max(0, cropStart.y + dy);
        const newHeight = cropStart.height - (newY - cropStart.y);
        if (newHeight >= minSize) {
          cropArea.y = newY;
          cropArea.height = newHeight;
        }
      }

      if (dragHandle.includes('s')) {
        const newHeight = Math.min(canvas.height - cropArea.y, cropStart.height + dy);
        if (newHeight >= minSize) {
          cropArea.height = newHeight;
        }
      }

      // Apply aspect ratio constraint
      if (selectedAspectRatio) {
        cropArea.height = cropArea.width / selectedAspectRatio;
      }
    }

    updateCropOverlay();
    cropWidth.value = Math.round(cropArea.width);
    cropHeight.value = Math.round(cropArea.height);
  });

  document.addEventListener('mouseup', () => {
    isDragging = false;
    dragHandle = null;
  });

  // Crop input handlers
  cropWidth.addEventListener('change', () => {
    cropArea.width = Math.min(canvas.width - cropArea.x, parseInt(cropWidth.value) || cropArea.width);
    if (selectedAspectRatio) {
      cropArea.height = cropArea.width / selectedAspectRatio;
      cropHeight.value = Math.round(cropArea.height);
    }
    updateCropOverlay();
  });

  cropHeight.addEventListener('change', () => {
    cropArea.height = Math.min(canvas.height - cropArea.y, parseInt(cropHeight.value) || cropArea.height);
    if (selectedAspectRatio) {
      cropArea.width = cropArea.height * selectedAspectRatio;
      cropWidth.value = Math.round(cropArea.width);
    }
    updateCropOverlay();
  });

  aspectRatio.addEventListener('change', () => {
    const value = aspectRatio.value;

    if (value === 'free') {
      selectedAspectRatio = null;
    } else {
      const [w, h] = value.split(':').map(Number);
      selectedAspectRatio = w / h;

      // Adjust current crop to match ratio
      cropArea.height = cropArea.width / selectedAspectRatio;
      if (cropArea.y + cropArea.height > canvas.height) {
        cropArea.height = canvas.height - cropArea.y;
        cropArea.width = cropArea.height * selectedAspectRatio;
      }

      cropWidth.value = Math.round(cropArea.width);
      cropHeight.value = Math.round(cropArea.height);
      updateCropOverlay();
    }
  });

  // Apply crop
  applyCrop.addEventListener('click', () => {
    if (!isCropping) return;

    const tempCanvas = document.createElement('canvas');
    const tempCtx = tempCanvas.getContext('2d');

    tempCanvas.width = cropArea.width;
    tempCanvas.height = cropArea.height;

    tempCtx.drawImage(
      canvas,
      cropArea.x, cropArea.y, cropArea.width, cropArea.height,
      0, 0, cropArea.width, cropArea.height
    );

    const img = new Image();
    img.onload = () => {
      currentImage = img;
      drawImage();
      saveToHistory();
      initCropArea();
    };
    img.src = tempCanvas.toDataURL();
  });

  // History management
  function saveToHistory() {
    // Remove any redo history
    history = history.slice(0, historyIndex + 1);

    // Save current state
    history.push(canvas.toDataURL());
    historyIndex = history.length - 1;

    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    undoBtn.disabled = historyIndex <= 0;
    redoBtn.disabled = historyIndex >= history.length - 1;
  }

  undoBtn.addEventListener('click', () => {
    if (historyIndex > 0) {
      historyIndex--;
      loadFromHistory();
    }
  });

  redoBtn.addEventListener('click', () => {
    if (historyIndex < history.length - 1) {
      historyIndex++;
      loadFromHistory();
    }
  });

  function loadFromHistory() {
    const img = new Image();
    img.onload = () => {
      currentImage = img;
      drawImage();
      initCropArea();
      updateHistoryButtons();
    };
    img.src = history[historyIndex];
  }

  resetBtn.addEventListener('click', () => {
    if (originalImage) {
      currentImage = originalImage;
      drawImage();
      saveToHistory();
      initCropArea();
    }
  });

  // Format handlers
  saveFormat.addEventListener('change', () => {
    qualitySlider.style.display = saveFormat.value !== 'png' ? 'flex' : 'none';
  });

  quality.addEventListener('input', () => {
    qualityValue.textContent = quality.value + '%';
  });

  // Save and Cancel
  cancelBtn.addEventListener('click', () => {
    window.close();
  });

  saveBtn.addEventListener('click', () => {
    const format = saveFormat.value;
    const mimeType = format === 'jpeg' ? 'image/jpeg' :
                     format === 'webp' ? 'image/webp' : 'image/png';
    const qualityVal = format !== 'png' ? parseInt(quality.value) / 100 : undefined;

    const dataUrl = canvas.toDataURL(mimeType, qualityVal);

    // Trigger download
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `edited_${timestamp}.${format}`;

    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    a.click();

    // Close editor after short delay
    setTimeout(() => window.close(), 500);
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey) {
      if (e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redoBtn.click();
        } else {
          undoBtn.click();
        }
      } else if (e.key === 's') {
        e.preventDefault();
        saveBtn.click();
      }
    } else if (e.key === 'Escape') {
      if (isCropping) {
        cropOverlay.classList.remove('active');
        isCropping = false;
        cropTool.classList.remove('active');
      }
    } else if (e.key === 'Enter') {
      if (isCropping) {
        applyCrop.click();
      }
    }
  });

  // Handle window resize
  window.addEventListener('resize', () => {
    if (currentImage) {
      drawImage();
      updateCropOverlay();
    }
  });
});
