// Offscreen document for image stitching and video recording

let mediaRecorder = null;
let recordedChunks = [];
let mediaStream = null;
let recordingStartedAt = null;
let monitorAudioEl = null;

// Listen for messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target !== 'offscreen') return false;

  console.log('Offscreen received:', message.type);

  switch (message.type) {
    case 'STITCH_IMAGES':
      stitchImages(message)
        .then(result => sendResponse(result))
        .catch(err => sendResponse({ error: err.message }));
      return true;

    case 'CROP_IMAGE':
      cropImage(message)
        .then(result => sendResponse(result))
        .catch(err => sendResponse({ error: err.message }));
      return true;

    case 'START_RECORDING_OFFSCREEN':
      startRecording(message)
        .then(result => sendResponse(result))
        .catch(err => sendResponse({ error: err.message }));
      return true;

    case 'STOP_RECORDING_OFFSCREEN':
      stopRecording()
        .then(result => sendResponse(result))
        .catch(err => sendResponse({ error: err.message }));
      return true;
  }

  return false;
});

// Stitch multiple screenshots into one image
async function stitchImages(message) {
  const { screenshots, dimensions, format } = message;
  const { totalWidth, totalHeight, viewportWidth, viewportHeight } = dimensions;

  console.log('Stitching:', screenshots.length, 'images');
  console.log('Canvas size:', totalWidth, 'x', totalHeight);
  console.log('Viewport size:', viewportWidth, 'x', viewportHeight);

  // Sort screenshots by row to ensure correct order
  const sortedScreenshots = [...screenshots].sort((a, b) => a.row - b.row);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  canvas.width = totalWidth;
  canvas.height = totalHeight;

  // Fill with background color (match page background)
  ctx.fillStyle = '#0d0d1a'; // Dark background to match your portfolio
  ctx.fillRect(0, 0, totalWidth, totalHeight);

  // Load all images first
  const loadedImages = await Promise.all(
    sortedScreenshots.map(async (screenshot, index) => {
      try {
        const img = await loadImage(screenshot.dataUrl);
        console.log(`Image ${index} loaded: ${img.width}x${img.height}, placing at y=${screenshot.y}`);
        return { img, screenshot };
      } catch (err) {
        console.error(`Error loading image ${index}:`, err);
        return null;
      }
    })
  );

  // Draw each screenshot in order
  for (const item of loadedImages) {
    if (!item) continue;

    const { img, screenshot } = item;

    // For all rows after the first, we need to handle the fixed header area
    // The fixed header takes up space at the top of each capture after row 0
    // But since we're hiding it, we should draw the full image

    const destX = screenshot.x || 0;
    const destY = screenshot.y;

    // Calculate how much of this image to draw
    const drawWidth = Math.min(img.width, totalWidth - destX);
    const drawHeight = Math.min(img.height, totalHeight - destY);

    console.log(`Drawing row ${screenshot.row} at (${destX}, ${destY}), size: ${drawWidth}x${drawHeight}`);

    ctx.drawImage(
      img,
      0, 0, drawWidth, drawHeight,  // Source: full image (or clipped to fit)
      destX, destY, drawWidth, drawHeight  // Destination
    );
  }

  // Convert to desired format
  const mimeType = format === 'jpeg' ? 'image/jpeg' :
                   format === 'webp' ? 'image/webp' : 'image/png';
  const quality = format === 'jpeg' ? 0.92 : undefined;

  // Use toDataURL directly - simpler and more reliable
  const dataUrl = canvas.toDataURL(mimeType, quality);
  console.log('Stitch complete, output size:', dataUrl.length, 'bytes');

  return { dataUrl };
}

// Crop an image
async function cropImage(message) {
  const { dataUrl, cropArea, format } = message;

  console.log('Cropping image, area:', cropArea);

  if (!dataUrl || !dataUrl.startsWith('data:')) {
    throw new Error('Invalid dataUrl provided');
  }

  if (!cropArea || cropArea.width <= 0 || cropArea.height <= 0) {
    throw new Error('Invalid crop area');
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  const img = await loadImage(dataUrl);
  console.log('Source image size:', img.width, 'x', img.height);

  // Ensure crop area is within bounds
  const x = Math.max(0, Math.min(cropArea.x, img.width));
  const y = Math.max(0, Math.min(cropArea.y, img.height));
  const width = Math.min(cropArea.width, img.width - x);
  const height = Math.min(cropArea.height, img.height - y);

  console.log('Adjusted crop area:', { x, y, width, height });

  canvas.width = width;
  canvas.height = height;

  ctx.drawImage(
    img,
    x, y, width, height,
    0, 0, width, height
  );

  const mimeType = format === 'jpeg' ? 'image/jpeg' :
                   format === 'webp' ? 'image/webp' : 'image/png';

  const croppedDataUrl = canvas.toDataURL(mimeType);
  console.log('Cropped image dataUrl length:', croppedDataUrl.length);

  return { dataUrl: croppedDataUrl };
}

// Load image helper
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

// Video recording
async function startRecording(message) {
  const { streamId, quality, withAudio, monitorAudio, cropArea } = message;

  console.log('Starting recording with streamId:', streamId);

  try {
    const qualitySettings = getQualitySettings(quality);

    // Get the media stream
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: withAudio ? {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId
        }
      } : false,
      video: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
          maxWidth: qualitySettings.width,
          maxHeight: qualitySettings.height
        }
      }
    });

    console.log('Got media stream:', mediaStream.getTracks().map(t => t.kind));

    // Chrome mutes a tab's live output once its audio is captured via
    // getUserMedia — the track is still fully usable in JS, so route it back
    // to speakers ourselves when the user wants to hear it while recording.
    if (withAudio && monitorAudio && mediaStream.getAudioTracks().length > 0) {
      monitorAudioEl = new Audio();
      monitorAudioEl.srcObject = mediaStream;
      monitorAudioEl.play().catch((e) => console.warn('Audio monitor playback failed:', e));
    }

    recordedChunks = [];

    // Determine supported mimeType
    let mimeType = 'video/webm;codecs=vp9,opus';
    if (!MediaRecorder.isTypeSupported(mimeType)) {
      mimeType = 'video/webm;codecs=vp8,opus';
    }
    if (!MediaRecorder.isTypeSupported(mimeType)) {
      mimeType = 'video/webm';
    }

    console.log('Using mimeType:', mimeType);

    mediaRecorder = new MediaRecorder(mediaStream, {
      mimeType,
      videoBitsPerSecond: qualitySettings.bitrate
    });

    mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        recordedChunks.push(event.data);
        console.log('Chunk received:', event.data.size);
      }
    };

    mediaRecorder.onstop = () => {
      console.log('MediaRecorder stopped, chunks:', recordedChunks.length);

      const blob = new Blob(recordedChunks, { type: 'video/webm' });
      const durationMs = recordingStartedAt ? Date.now() - recordingStartedAt : 0;
      recordingStartedAt = null;

      // MediaRecorder writes WebM without a duration/seek index (it doesn't
      // know the final length while streaming), which is why players like
      // VLC show a skewed/broken timeline. Patch it in before saving.
      ysFixWebmDuration(blob, durationMs).then((fixedBlob) => {
        downloadVideoBlob(fixedBlob);
      });

      // Cleanup
      if (monitorAudioEl) {
        monitorAudioEl.pause();
        monitorAudioEl.srcObject = null;
        monitorAudioEl = null;
      }
      if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
      }

      // Notify background
      chrome.runtime.sendMessage({ type: 'RECORDING_COMPLETE' });
    };

    mediaRecorder.onerror = (event) => {
      console.error('MediaRecorder error:', event.error);
    };

    // Start with 1 second timeslice
    recordingStartedAt = Date.now();
    mediaRecorder.start(1000);
    console.log('MediaRecorder started');

    return { success: true };

  } catch (error) {
    console.error('Recording error:', error);
    return { success: false, error: error.message };
  }
}

async function stopRecording() {
  console.log('Stopping recording...');

  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
    return { success: true };
  }

  return { success: false, error: 'No active recording' };
}

function getQualitySettings(quality) {
  switch (quality) {
    case 'high':
      return { width: 1920, height: 1080, bitrate: 5000000 };
    case 'low':
      return { width: 854, height: 480, bitrate: 1000000 };
    case 'medium':
    default:
      return { width: 1280, height: 720, bitrate: 2500000 };
  }
}

function downloadVideoBlob(blob) {
  const url = URL.createObjectURL(blob);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `recording_${timestamp}.webm`;

  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

console.log('Offscreen document loaded');
