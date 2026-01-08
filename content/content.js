// Content script for crop selection overlay

(() => {
  // Prevent multiple injections
  if (window.screenshotCropInitialized) return;
  window.screenshotCropInitialized = true;

  let overlay = null;
  let selectionBox = null;
  let cropMode = null; // 'screenshot' or 'video'
  let isSelecting = false;
  let startX = 0;
  let startY = 0;
  let currentX = 0;
  let currentY = 0;

  // Listen for messages from popup/background
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'START_CROP_SELECT') {
      cropMode = message.mode;
      showCropOverlay();
      sendResponse({ success: true });
    } else if (message.type === 'CANCEL_CROP') {
      hideCropOverlay();
      sendResponse({ success: true });
    }
    return true;
  });

  function showCropOverlay() {
    // Create overlay
    overlay = document.createElement('div');
    overlay.id = 'screenshot-crop-overlay';
    overlay.innerHTML = `
      <div class="crop-instructions">
        <div class="crop-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M6 2v6h6M18 22v-6h-6"/>
            <path d="M22 12H2M12 2v20"/>
          </svg>
        </div>
        <h3>Select Area to ${cropMode === 'screenshot' ? 'Capture' : 'Record'}</h3>
        <p>Click and drag to select the area</p>
        <p class="crop-hint">Press <kbd>ESC</kbd> to cancel</p>
      </div>
      <div class="crop-selection" id="cropSelection"></div>
      <div class="crop-dimensions" id="cropDimensions"></div>
    `;

    // Add styles
    const style = document.createElement('style');
    style.id = 'screenshot-crop-styles';
    style.textContent = getCropStyles();
    document.head.appendChild(style);

    document.body.appendChild(overlay);
    selectionBox = document.getElementById('cropSelection');

    // Attach events
    overlay.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('keydown', handleKeyDown);
  }

  function hideCropOverlay() {
    if (overlay) {
      overlay.remove();
      overlay = null;
    }

    const style = document.getElementById('screenshot-crop-styles');
    if (style) style.remove();

    document.removeEventListener('mousemove', handleMouseMove);
    document.removeEventListener('mouseup', handleMouseUp);
    document.removeEventListener('keydown', handleKeyDown);

    isSelecting = false;
  }

  function handleMouseDown(e) {
    // Don't start new selection if clicking on instructions or confirm buttons
    if (e.target.closest('.crop-instructions') || e.target.closest('.crop-confirm-buttons')) {
      return;
    }

    // Remove existing confirm buttons if starting a new selection
    const buttons = document.getElementById('cropConfirmButtons');
    if (buttons) buttons.remove();

    isSelecting = true;
    startX = e.clientX;
    startY = e.clientY;
    currentX = startX;
    currentY = startY;

    selectionBox.style.display = 'block';
    updateSelectionBox();

    // Hide instructions
    const instructions = overlay.querySelector('.crop-instructions');
    if (instructions) instructions.style.opacity = '0';
  }

  function handleMouseMove(e) {
    if (!isSelecting) return;

    currentX = e.clientX;
    currentY = e.clientY;
    updateSelectionBox();
  }

  function handleMouseUp(e) {
    if (!isSelecting) return;
    isSelecting = false;

    const width = Math.abs(currentX - startX);
    const height = Math.abs(currentY - startY);

    // Minimum size check
    if (width < 10 || height < 10) {
      selectionBox.style.display = 'none';
      const instructions = overlay.querySelector('.crop-instructions');
      if (instructions) instructions.style.opacity = '1';
      return;
    }

    // Show confirmation buttons
    showConfirmButtons();
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') {
      hideCropOverlay();
    } else if (e.key === 'Enter' && !isSelecting) {
      confirmSelection();
    }
  }

  function updateSelectionBox() {
    const left = Math.min(startX, currentX);
    const top = Math.min(startY, currentY);
    const width = Math.abs(currentX - startX);
    const height = Math.abs(currentY - startY);

    selectionBox.style.left = left + 'px';
    selectionBox.style.top = top + 'px';
    selectionBox.style.width = width + 'px';
    selectionBox.style.height = height + 'px';

    // Update dimensions display
    const dimensions = document.getElementById('cropDimensions');
    if (dimensions) {
      dimensions.style.display = 'block';
      dimensions.style.left = (left + width / 2) + 'px';
      dimensions.style.top = (top + height + 10) + 'px';
      dimensions.textContent = `${Math.round(width)} × ${Math.round(height)} px`;
    }
  }

  function showConfirmButtons() {
    const existing = document.getElementById('cropConfirmButtons');
    if (existing) existing.remove();

    const left = Math.min(startX, currentX);
    const top = Math.min(startY, currentY);
    const width = Math.abs(currentX - startX);
    const height = Math.abs(currentY - startY);

    const buttons = document.createElement('div');
    buttons.id = 'cropConfirmButtons';
    buttons.className = 'crop-confirm-buttons';
    buttons.style.left = (left + width / 2) + 'px';
    buttons.style.top = (top + height + 40) + 'px';
    buttons.innerHTML = `
      <button class="crop-btn crop-btn-confirm" id="confirmCrop">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
        ${cropMode === 'screenshot' ? 'Capture' : 'Start Recording'}
      </button>
      <button class="crop-btn crop-btn-cancel" id="cancelCrop">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
          <line x1="18" y1="6" x2="6" y2="18"/>
          <line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
        Cancel
      </button>
    `;

    overlay.appendChild(buttons);

    document.getElementById('confirmCrop').addEventListener('click', confirmSelection);
    document.getElementById('cancelCrop').addEventListener('click', cancelSelection);
  }

  function confirmSelection() {
    const left = Math.min(startX, currentX);
    const top = Math.min(startY, currentY);
    const width = Math.abs(currentX - startX);
    const height = Math.abs(currentY - startY);

    // Account for device pixel ratio for accurate capture
    const dpr = window.devicePixelRatio || 1;

    const cropArea = {
      x: Math.round(left * dpr),
      y: Math.round(top * dpr),
      width: Math.round(width * dpr),
      height: Math.round(height * dpr),
      // Also send viewport coordinates for display purposes
      viewportX: left,
      viewportY: top,
      viewportWidth: width,
      viewportHeight: height
    };

    console.log('Sending CROP_SELECTED message:', { cropArea, mode: cropMode });

    // Send to background with callback
    chrome.runtime.sendMessage({
      type: 'CROP_SELECTED',
      cropArea,
      mode: cropMode
    }, (response) => {
      if (chrome.runtime.lastError) {
        console.error('Error sending message:', chrome.runtime.lastError);
      } else {
        console.log('Message sent successfully, response:', response);
      }
    });

    hideCropOverlay();
  }

  function cancelSelection() {
    selectionBox.style.display = 'none';
    const buttons = document.getElementById('cropConfirmButtons');
    if (buttons) buttons.remove();

    const instructions = overlay.querySelector('.crop-instructions');
    if (instructions) instructions.style.opacity = '1';

    const dimensions = document.getElementById('cropDimensions');
    if (dimensions) dimensions.style.display = 'none';
  }

  function getCropStyles() {
    return `
      #screenshot-crop-overlay {
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        background: rgba(0, 0, 0, 0.5);
        z-index: 2147483647;
        cursor: crosshair;
      }

      .crop-instructions {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        text-align: center;
        color: white;
        transition: opacity 0.3s ease;
        pointer-events: none;
      }

      .crop-icon {
        width: 60px;
        height: 60px;
        margin: 0 auto 16px;
        color: #667eea;
      }

      .crop-instructions h3 {
        font-size: 24px;
        font-weight: 600;
        margin-bottom: 8px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      }

      .crop-instructions p {
        font-size: 14px;
        opacity: 0.8;
        margin-bottom: 4px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      }

      .crop-hint {
        margin-top: 16px !important;
      }

      .crop-instructions kbd {
        background: rgba(255, 255, 255, 0.2);
        padding: 4px 10px;
        border-radius: 4px;
        font-family: monospace;
        border: 1px solid rgba(255, 255, 255, 0.3);
      }

      .crop-selection {
        position: absolute;
        display: none;
        border: 2px dashed #667eea;
        background: rgba(102, 126, 234, 0.1);
        box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.5);
      }

      .crop-selection::before,
      .crop-selection::after {
        content: '';
        position: absolute;
        background: #667eea;
      }

      /* Corner handles */
      .crop-selection::before {
        width: 12px;
        height: 12px;
        top: -6px;
        left: -6px;
        border-radius: 50%;
        box-shadow:
          calc(100% + 6px) 0 0 #667eea,
          0 calc(100% + 6px) 0 #667eea,
          calc(100% + 6px) calc(100% + 6px) 0 #667eea;
      }

      .crop-dimensions {
        position: absolute;
        display: none;
        background: #667eea;
        color: white;
        padding: 6px 12px;
        border-radius: 4px;
        font-size: 13px;
        font-family: 'SF Mono', Monaco, monospace;
        font-weight: 500;
        transform: translateX(-50%);
        white-space: nowrap;
        pointer-events: none;
      }

      .crop-confirm-buttons {
        position: absolute;
        display: flex;
        gap: 8px;
        transform: translateX(-50%);
        z-index: 10;
      }

      .crop-btn {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 10px 16px;
        border: none;
        border-radius: 8px;
        font-size: 14px;
        font-weight: 600;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        cursor: pointer;
        transition: all 0.2s ease;
      }

      .crop-btn svg {
        width: 16px;
        height: 16px;
      }

      .crop-btn-confirm {
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        color: white;
      }

      .crop-btn-confirm:hover {
        transform: scale(1.05);
        box-shadow: 0 4px 12px rgba(102, 126, 234, 0.4);
      }

      .crop-btn-cancel {
        background: rgba(255, 255, 255, 0.9);
        color: #666;
      }

      .crop-btn-cancel:hover {
        background: white;
        transform: scale(1.05);
      }
    `;
  }
})();
