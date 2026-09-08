// Background Service Worker for Full Page Screenshot & Video Recorder

let recordingTabId = null;

// Listen for messages from popup and content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Skip messages from offscreen
  if (sender.url?.includes('offscreen')) {
    if (message.type === 'RECORDING_COMPLETE') {
      chrome.storage.local.set({ isRecording: false });
      chrome.runtime.sendMessage({ type: 'RECORDING_STOPPED' }).catch(() => {});
    }
    return false;
  }

  switch (message.type) {
    case 'CAPTURE_SCREENSHOT':
      handleScreenshot(message).then(() => sendResponse({ success: true })).catch(e => sendResponse({ error: e.message }));
      return true;
    case 'START_RECORDING':
      handleStartRecording(message).then(() => sendResponse({ success: true })).catch(e => sendResponse({ error: e.message }));
      return true;
    case 'STOP_RECORDING':
      handleStopRecording().then(() => sendResponse({ success: true })).catch(e => sendResponse({ error: e.message }));
      return true;
    case 'CROP_SELECTED':
      handleCropSelected(message, sender).then(() => sendResponse({ success: true })).catch(e => sendResponse({ error: e.message }));
      return true;
    default:
      return false;
  }
});

// Handle keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  if (command === 'take-screenshot') {
    handleScreenshot({
      screenshotType: 'fullpage',
      format: 'png',
      tabId: tab.id
    });
  } else if (command === 'start-recording') {
    const state = await chrome.storage.local.get([
      'isRecording', 'videoQuality', 'recordAudio', 'monitorAudio'
    ]);
    if (state.isRecording) {
      handleStopRecording();
    } else {
      handleStartRecording({
        quality: state.videoQuality || 'medium',
        withAudio: state.recordAudio !== false,
        monitorAudio: state.monitorAudio === true,
        tabId: tab.id
      });
    }
  }
});

// Screenshot handling
async function handleScreenshot(message) {
  const { screenshotType, format, tabId } = message;

  try {
    // Check if tab is accessible
    const tab = await chrome.tabs.get(tabId);
    if (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url.startsWith('edge://')) {
      throw new Error('Cannot capture browser pages (chrome://). Please go to a website.');
    }

    notifyProgress(5, 'Starting capture...');

    if (screenshotType === 'visible') {
      const dataUrl = await captureVisibleTab(tabId, format);
      await downloadImage(dataUrl, format);
      notifyComplete();
    } else if (screenshotType === 'fullpage') {
      await captureFullPage(tabId, format);
    }
  } catch (error) {
    console.error('Screenshot error:', error);
    notifyError(error.message);
    throw error;
  }
}

// Capture visible tab
async function captureVisibleTab(tabId, format) {
  const tab = await chrome.tabs.get(tabId);
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
    format: format === 'jpeg' ? 'jpeg' : 'png',
    quality: format === 'jpeg' ? 90 : undefined
  });
  return dataUrl;
}

// Full page capture - scroll and stitch
async function captureFullPage(tabId, format) {
  notifyProgress(10, 'Preparing page...');

  // First, scroll to top and prepare page
  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      // Force instant scroll behavior
      document.documentElement.style.scrollBehavior = 'auto';
      document.body.style.scrollBehavior = 'auto';
      // Scroll to top first
      window.scrollTo(0, 0);
    }
  });

  await sleep(300);

  // Get page dimensions
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      // Find fixed/sticky elements and their heights
      const fixedElements = [];
      let fixedHeaderHeight = 0;

      document.querySelectorAll('*').forEach(el => {
        const style = window.getComputedStyle(el);
        if (style.position === 'fixed' || style.position === 'sticky') {
          const rect = el.getBoundingClientRect();
          // Only track elements at top (headers)
          if (rect.top < 100) {
            fixedHeaderHeight = Math.max(fixedHeaderHeight, rect.bottom);
          }
          fixedElements.push(el);
        }
      });

      // Store elements for later
      window.__fixedEls = fixedElements;
      window.__originalScrollBehavior = document.documentElement.style.scrollBehavior;

      return {
        scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth || 0),
        scrollHeight: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight || 0),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        originalScrollX: window.scrollX,
        originalScrollY: window.scrollY,
        devicePixelRatio: window.devicePixelRatio || 1,
        fixedHeaderHeight: fixedHeaderHeight
      };
    }
  });

  const dimensions = result.result;
  const { scrollWidth, scrollHeight, viewportWidth, viewportHeight, devicePixelRatio, fixedHeaderHeight } = dimensions;

  // If page fits in viewport, just capture visible
  if (scrollHeight <= viewportHeight && scrollWidth <= viewportWidth) {
    notifyProgress(50, 'Capturing...');
    const dataUrl = await captureVisibleTab(tabId, format);
    await restorePage(tabId);
    await downloadImage(dataUrl, format);
    notifyComplete();
    return;
  }

  notifyProgress(20, 'Starting capture...');

  // Calculate overlap to avoid cutting content at boundaries
  const overlap = 0; // No overlap, clean capture
  const effectiveHeight = viewportHeight;

  const screenshots = [];
  const rows = Math.ceil(scrollHeight / effectiveHeight);
  const totalCaptures = rows;
  let captureCount = 0;

  // Capture each section from top to bottom
  for (let row = 0; row < rows; row++) {
    const scrollY = row * effectiveHeight;
    const isFirstRow = (row === 0);

    // Hide fixed elements after first capture (only for rows > 0)
    if (!isFirstRow) {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          if (window.__fixedEls) {
            window.__fixedEls.forEach(el => {
              el.style.setProperty('visibility', 'hidden', 'important');
            });
          }
        }
      });
    }

    // Scroll to position with instant behavior
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (y) => {
        window.scrollTo({ top: y, left: 0, behavior: 'instant' });
      },
      args: [scrollY]
    });

    // Wait for render - longer delay to avoid rate limiting
    await sleep(150);

    // Verify scroll position
    const [scrollCheck] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => window.scrollY
    });

    // Add delay before capture to respect Chrome's rate limit
    // MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND is ~2 calls/sec
    await sleep(400);

    // Capture
    const dataUrl = await captureVisibleTab(tabId, 'png');

    screenshots.push({
      dataUrl,
      x: 0,
      y: row * viewportHeight * devicePixelRatio,
      scrollY: scrollCheck.result,
      row
    });

    captureCount++;
    const progress = 20 + (captureCount / totalCaptures) * 55;
    notifyProgress(progress, `Capturing ${captureCount}/${totalCaptures}...`);

    // Small delay after capture to prevent rate limiting
    await sleep(100);

    // Show fixed elements again before next scroll (for proper page behavior)
    if (!isFirstRow) {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          if (window.__fixedEls) {
            window.__fixedEls.forEach(el => {
              el.style.removeProperty('visibility');
            });
          }
        }
      });
    }
  }

  // Restore page state
  await restorePage(tabId);

  notifyProgress(75, 'Stitching images...');

  // Stitch images using offscreen document
  await ensureOffscreenDocument();
  await sleep(100);

  // Send stitch request
  const stitchResult = await sendToOffscreen({
    type: 'STITCH_IMAGES',
    screenshots,
    dimensions: {
      totalWidth: scrollWidth * devicePixelRatio,
      totalHeight: scrollHeight * devicePixelRatio,
      viewportWidth: viewportWidth * devicePixelRatio,
      viewportHeight: viewportHeight * devicePixelRatio
    },
    format
  });

  if (stitchResult?.dataUrl) {
    notifyProgress(95, 'Downloading...');
    await downloadImage(stitchResult.dataUrl, format);
    notifyComplete();
  } else {
    throw new Error('Failed to stitch images');
  }
}

// Restore page after capture
async function restorePage(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      // Restore fixed elements visibility
      if (window.__fixedEls) {
        window.__fixedEls.forEach(el => {
          el.style.removeProperty('visibility');
        });
        delete window.__fixedEls;
      }
      // Restore scroll behavior
      if (window.__originalScrollBehavior !== undefined) {
        document.documentElement.style.scrollBehavior = window.__originalScrollBehavior;
        delete window.__originalScrollBehavior;
      }
      // Scroll back to top
      window.scrollTo(0, 0);
    }
  });
}

// Offscreen document management
async function ensureOffscreenDocument() {
  try {
    const existingContexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT']
    });

    if (existingContexts.length === 0) {
      await chrome.offscreen.createDocument({
        url: 'offscreen/offscreen.html',
        reasons: ['BLOBS', 'DOM_SCRAPING', 'AUDIO_PLAYBACK'],
        justification: 'Process screenshots, record video, and optionally monitor tab audio while recording'
      });
    }
  } catch (error) {
    console.error('Offscreen error:', error);
  }
}

// Send message to offscreen and wait for response
function sendToOffscreen(message) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => {
      resolve(event.data);
    };

    // Use chrome.runtime.sendMessage with callback
    chrome.runtime.sendMessage({ ...message, target: 'offscreen' }, (response) => {
      resolve(response);
    });
  });
}

// Video recording
async function handleStartRecording(message) {
  const { quality, withAudio, monitorAudio, tabId } = message;

  try {
    // Check if tab is accessible
    const tab = await chrome.tabs.get(tabId);
    if (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url.startsWith('edge://')) {
      throw new Error('Cannot record browser pages (chrome://). Please go to a website.');
    }

    recordingTabId = tabId;

    // Get stream ID for tab capture
    const streamId = await chrome.tabCapture.getMediaStreamId({
      targetTabId: tabId
    });

    // Create offscreen document for recording
    await ensureOffscreenDocument();
    await sleep(100);

    // Send recording request to offscreen
    const result = await sendToOffscreen({
      type: 'START_RECORDING_OFFSCREEN',
      streamId,
      tabId,
      quality,
      withAudio,
      monitorAudio
    });

    if (result?.success) {
      await chrome.storage.local.set({
        isRecording: true,
        recordingStartTime: Date.now()
      });
    } else {
      throw new Error(result?.error || 'Failed to start recording');
    }

  } catch (error) {
    console.error('Recording start error:', error);
    notifyError(error.message);
    throw error;
  }
}

async function handleStopRecording() {
  try {
    await ensureOffscreenDocument();

    const result = await sendToOffscreen({
      type: 'STOP_RECORDING_OFFSCREEN'
    });

    await chrome.storage.local.set({ isRecording: false });

    // Notify popup
    chrome.runtime.sendMessage({ type: 'RECORDING_STOPPED' }).catch(() => {});

  } catch (error) {
    console.error('Recording stop error:', error);
    notifyError(error.message);
    throw error;
  }
}

// Crop selection handling
async function handleCropSelected(message, sender) {
  const { cropArea, mode } = message;
  const tabId = sender.tab.id;

  console.log('handleCropSelected called, mode:', mode, 'cropArea:', cropArea);

  if (mode === 'screenshot') {
    try {
      console.log('Capturing visible tab...');
      const dataUrl = await captureVisibleTab(tabId, 'png');
      console.log('Captured, dataUrl length:', dataUrl?.length);

      // cropArea is already scaled by devicePixelRatio in content script
      await ensureOffscreenDocument();
      await sleep(100);

      console.log('Sending to offscreen for cropping...');
      const croppedImage = await sendToOffscreen({
        type: 'CROP_IMAGE',
        dataUrl,
        cropArea,  // Already scaled in content script
        format: 'png'
      });

      console.log('Crop result:', croppedImage ? 'success' : 'failed');

      if (croppedImage?.dataUrl) {
        console.log('Downloading cropped image...');
        await downloadImage(croppedImage.dataUrl, 'png');
        notifyComplete();
      } else {
        throw new Error('Failed to crop image - no dataUrl returned');
      }
    } catch (error) {
      console.error('Crop screenshot error:', error);
      notifyError(error.message);
      throw error;
    }
  } else if (mode === 'video') {
    const settings = await chrome.storage.local.get(['videoQuality', 'recordAudio', 'monitorAudio']);

    const streamId = await chrome.tabCapture.getMediaStreamId({
      targetTabId: tabId
    });

    await ensureOffscreenDocument();

    await sendToOffscreen({
      type: 'START_RECORDING_OFFSCREEN',
      streamId,
      quality: settings.videoQuality || 'medium',
      withAudio: settings.recordAudio !== false,
      monitorAudio: settings.monitorAudio === true,
      cropArea
    });

    await chrome.storage.local.set({
      isRecording: true,
      recordingStartTime: Date.now()
    });
  }
}

// Download helpers
async function downloadImage(dataUrl, format) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `screenshot_${timestamp}.${format}`;

  console.log('downloadImage called, format:', format, 'filename:', filename);
  console.log('dataUrl starts with:', dataUrl?.substring(0, 50));

  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    console.error('Invalid dataUrl:', dataUrl?.substring(0, 100));
    throw new Error('Invalid image data');
  }

  try {
    // Use fetch to convert dataUrl to blob - most reliable method
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    console.log('Blob created, type:', blob.type, 'size:', blob.size);

    const blobUrl = URL.createObjectURL(blob);
    console.log('Blob URL:', blobUrl);

    const downloadId = await chrome.downloads.download({
      url: blobUrl,
      filename: filename,
      saveAs: false,
      conflictAction: 'uniquify'
    });
    console.log('Download started, id:', downloadId);

    // Clean up blob URL after a delay
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  } catch (error) {
    console.error('Download error:', error);
    // Fallback: download dataUrl directly
    await chrome.downloads.download({
      url: dataUrl,
      filename: filename,
      saveAs: false,
      conflictAction: 'uniquify'
    });
  }

  await saveToRecent({
    name: filename,
    type: 'screenshot',
    date: Date.now()
  });
}

async function saveToRecent(capture) {
  const { recentCaptures = [] } = await chrome.storage.local.get(['recentCaptures']);
  recentCaptures.unshift(capture);

  if (recentCaptures.length > 10) {
    recentCaptures.pop();
  }

  await chrome.storage.local.set({ recentCaptures });
}

// Notification helpers
function notifyProgress(progress, text) {
  chrome.runtime.sendMessage({
    type: 'CAPTURE_PROGRESS',
    progress,
    text
  }).catch(() => {});
}

function notifyComplete() {
  chrome.runtime.sendMessage({
    type: 'CAPTURE_COMPLETE'
  }).catch(() => {});
}

function notifyError(error) {
  chrome.runtime.sendMessage({
    type: 'CAPTURE_ERROR',
    error
  }).catch(() => {});
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
