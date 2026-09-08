document.addEventListener('DOMContentLoaded', async () => {
  // Elements
  const screenshotCard = document.getElementById('screenshotCard');
  const videoCard = document.getElementById('videoCard');
  const screenshotBtn = document.getElementById('screenshotBtn');
  const videoBtn = document.getElementById('videoBtn');
  const videoBtnText = document.getElementById('videoBtnText');
  const screenshotOptions = document.getElementById('screenshotOptions');
  const videoOptions = document.getElementById('videoOptions');
  const recordingStatus = document.getElementById('recordingStatus');
  const recordingTime = document.getElementById('recordingTime');
  const progressSection = document.getElementById('progressSection');
  const progressFill = document.getElementById('progressFill');
  const progressText = document.getElementById('progressText');
  const recentList = document.getElementById('recentList');
  const imageFormat = document.getElementById('imageFormat');
  const videoQuality = document.getElementById('videoQuality');
  const recordAudio = document.getElementById('recordAudio');
  const monitorAudio = document.getElementById('monitorAudio');

  let isRecording = false;
  let recordingStartTime = null;
  let recordingTimer = null;
  let activeMode = 'screenshot'; // screenshot or video

  // Load saved settings
  const settings = await chrome.storage.local.get([
    'imageFormat', 'videoQuality', 'recordAudio', 'monitorAudio', 'recentCaptures'
  ]);

  if (settings.imageFormat) imageFormat.value = settings.imageFormat;
  if (settings.videoQuality) videoQuality.value = settings.videoQuality;
  if (settings.recordAudio !== undefined) recordAudio.checked = settings.recordAudio;
  if (settings.monitorAudio !== undefined) monitorAudio.checked = settings.monitorAudio;

  // Load recent captures
  loadRecentCaptures(settings.recentCaptures || []);

  // Check if currently recording
  const state = await chrome.storage.local.get(['isRecording', 'recordingStartTime']);
  if (state.isRecording) {
    isRecording = true;
    recordingStartTime = state.recordingStartTime;
    updateRecordingUI(true);
    startRecordingTimer();
  }

  // Card selection
  screenshotCard.addEventListener('click', () => {
    activeMode = 'screenshot';
    screenshotCard.classList.add('active');
    videoCard.classList.remove('active');
    screenshotOptions.style.display = 'block';
    videoOptions.style.display = 'none';
  });

  videoCard.addEventListener('click', () => {
    activeMode = 'video';
    videoCard.classList.add('active');
    screenshotCard.classList.remove('active');
    videoOptions.style.display = 'block';
    screenshotOptions.style.display = 'none';
  });

  // Screenshot button
  screenshotBtn.addEventListener('click', async () => {
    const screenshotType = document.querySelector('input[name="screenshotType"]:checked').value;
    const format = imageFormat.value;

    await chrome.storage.local.set({ imageFormat: format });

    // Show progress
    progressSection.style.display = 'block';
    progressFill.style.width = '0%';
    progressText.textContent = 'Preparing capture...';

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (screenshotType === 'crop') {
        // Open crop selector
        progressText.textContent = 'Opening crop selector...';
        await chrome.tabs.sendMessage(tab.id, {
          type: 'START_CROP_SELECT',
          mode: 'screenshot'
        }).catch(async () => {
          // Inject content script first
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['content/content.js']
          });
          await chrome.scripting.insertCSS({
            target: { tabId: tab.id },
            files: ['content/content.css']
          });
          setTimeout(async () => {
            await chrome.tabs.sendMessage(tab.id, {
              type: 'START_CROP_SELECT',
              mode: 'screenshot'
            });
          }, 100);
        });
        progressSection.style.display = 'none';
        window.close();
      } else {
        // Send message to background
        chrome.runtime.sendMessage({
          type: 'CAPTURE_SCREENSHOT',
          screenshotType,
          format,
          tabId: tab.id
        });

        progressFill.style.width = '50%';
        progressText.textContent = 'Capturing...';
      }
    } catch (error) {
      console.error('Screenshot error:', error);
      progressText.textContent = 'Error: ' + error.message;
      setTimeout(() => {
        progressSection.style.display = 'none';
      }, 2000);
    }
  });

  // Video button
  videoBtn.addEventListener('click', async () => {
    const videoType = document.querySelector('input[name="videoType"]:checked').value;
    const quality = videoQuality.value;
    const withAudio = recordAudio.checked;
    const monitorAudioEnabled = monitorAudio.checked;

    await chrome.storage.local.set({
      videoQuality: quality,
      recordAudio: withAudio,
      monitorAudio: monitorAudioEnabled
    });

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (!isRecording) {
        // Start recording
        if (videoType === 'crop') {
          // Open crop selector first
          await chrome.tabs.sendMessage(tab.id, {
            type: 'START_CROP_SELECT',
            mode: 'video'
          }).catch(async () => {
            await chrome.scripting.executeScript({
              target: { tabId: tab.id },
              files: ['content/content.js']
            });
            await chrome.scripting.insertCSS({
              target: { tabId: tab.id },
              files: ['content/content.css']
            });
            setTimeout(async () => {
              await chrome.tabs.sendMessage(tab.id, {
                type: 'START_CROP_SELECT',
                mode: 'video'
              });
            }, 100);
          });
          window.close();
        } else {
          chrome.runtime.sendMessage({
            type: 'START_RECORDING',
            quality,
            withAudio,
            monitorAudio: monitorAudioEnabled,
            tabId: tab.id
          });

          isRecording = true;
          recordingStartTime = Date.now();
          await chrome.storage.local.set({
            isRecording: true,
            recordingStartTime
          });

          updateRecordingUI(true);
          startRecordingTimer();
        }
      } else {
        // Stop recording
        progressSection.style.display = 'block';
        progressFill.style.width = '50%';
        progressText.textContent = 'Stopping recording...';

        chrome.runtime.sendMessage({
          type: 'STOP_RECORDING'
        }, (response) => {
          progressFill.style.width = '100%';
          progressText.textContent = 'Video saved!';

          setTimeout(() => {
            progressSection.style.display = 'none';
          }, 2000);
        });

        isRecording = false;
        await chrome.storage.local.set({ isRecording: false });

        updateRecordingUI(false);
        stopRecordingTimer();
      }
    } catch (error) {
      console.error('Video error:', error);
    }
  });

  // Save settings on change
  imageFormat.addEventListener('change', () => {
    chrome.storage.local.set({ imageFormat: imageFormat.value });
  });

  videoQuality.addEventListener('change', () => {
    chrome.storage.local.set({ videoQuality: videoQuality.value });
  });

  recordAudio.addEventListener('change', () => {
    chrome.storage.local.set({ recordAudio: recordAudio.checked });
  });

  // Listen for messages from background
  chrome.runtime.onMessage.addListener((message) => {
    switch (message.type) {
      case 'CAPTURE_PROGRESS':
        progressFill.style.width = message.progress + '%';
        progressText.textContent = message.text || 'Capturing...';
        break;

      case 'CAPTURE_COMPLETE':
        progressFill.style.width = '100%';
        progressText.textContent = 'Complete!';
        setTimeout(() => {
          progressSection.style.display = 'none';
        }, 1000);
        // Reload recent captures
        chrome.storage.local.get(['recentCaptures'], (result) => {
          loadRecentCaptures(result.recentCaptures || []);
        });
        break;

      case 'CAPTURE_ERROR':
        progressFill.style.width = '100%';
        progressFill.style.background = '#e74c3c';
        progressText.textContent = message.error || 'An error occurred';
        setTimeout(() => {
          progressSection.style.display = 'none';
          progressFill.style.background = '';
        }, 3000);
        break;

      case 'RECORDING_STOPPED':
        isRecording = false;
        updateRecordingUI(false);
        stopRecordingTimer();
        progressSection.style.display = 'none';
        chrome.storage.local.get(['recentCaptures'], (result) => {
          loadRecentCaptures(result.recentCaptures || []);
        });
        break;
    }
  });

  // Helper functions
  function updateRecordingUI(recording) {
    if (recording) {
      videoBtn.classList.add('recording');
      videoBtnText.textContent = 'Stop';
      recordingStatus.style.display = 'flex';
    } else {
      videoBtn.classList.remove('recording');
      videoBtnText.textContent = 'Record';
      recordingStatus.style.display = 'none';
    }
  }

  function startRecordingTimer() {
    updateRecordingTime();
    recordingTimer = setInterval(updateRecordingTime, 1000);
  }

  function stopRecordingTimer() {
    if (recordingTimer) {
      clearInterval(recordingTimer);
      recordingTimer = null;
    }
  }

  function updateRecordingTime() {
    if (!recordingStartTime) return;
    const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
    const minutes = Math.floor(elapsed / 60).toString().padStart(2, '0');
    const seconds = (elapsed % 60).toString().padStart(2, '0');
    recordingTime.textContent = `${minutes}:${seconds}`;
  }

  function loadRecentCaptures(captures) {
    if (!captures || captures.length === 0) {
      recentList.innerHTML = '<p class="empty-state">No recent captures</p>';
      return;
    }

    recentList.innerHTML = captures.slice(0, 5).map(capture => `
      <div class="recent-item">
        <div class="recent-icon ${capture.type === 'video' ? 'video' : 'image'}">
          ${capture.type === 'video' ? `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="23 7 16 12 23 17 23 7"/>
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
            </svg>
          ` : `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
              <circle cx="8.5" cy="8.5" r="1.5"/>
              <polyline points="21 15 16 10 5 21"/>
            </svg>
          `}
        </div>
        <div class="recent-info">
          <div class="recent-name">${capture.name}</div>
          <div class="recent-date">${formatDate(capture.date)}</div>
        </div>
      </div>
    `).join('');
  }

  function formatDate(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    });
  }
});
