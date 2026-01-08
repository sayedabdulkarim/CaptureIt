# CaptureIt

Full page screenshots, video recording, and cropping - all in one Chrome extension.

## Features

### Screenshot Capture
- **Full Page Screenshot** - Captures entire scrollable pages by automatically scrolling and stitching images
- **Visible Area** - Captures only the currently visible viewport
- **Select & Crop** - Draw a selection box to capture a specific area
- Multiple format support: PNG, JPEG, WebP

### Video Recording
- **Full Tab Recording** - Record everything happening in the tab
- **Crop Area Recording** - Record a specific region of the page
- Audio recording support (tab audio)
- Multiple quality options: 1080p, 720p, 480p
- Output format: WebM

### Additional Features
- Keyboard shortcuts for quick access
- Recent captures history
- Progress indicator during capture
- Works on most websites (except browser internal pages)

## Installation

1. Download or clone this repository
2. Open Chrome and go to `chrome://extensions`
3. Enable "Developer mode" (top right toggle)
4. Click "Load unpacked" and select the extension folder
5. The extension icon will appear in your toolbar

## Usage

### Taking Screenshots
1. Click the extension icon
2. Select "Screenshot" card
3. Choose capture type:
   - **Full Page** - Captures entire page
   - **Visible Area** - Captures current view
   - **Select & Crop** - Click and drag to select area
4. Select format (PNG/JPEG/WebP)
5. Click "Capture"

### Recording Videos
1. Click the extension icon
2. Select "Video" card
3. Choose recording type:
   - **Full Tab** - Records entire tab
   - **Crop Area** - Select area to record
4. Choose quality and audio options
5. Click "Record" to start
6. Click "Stop" to end recording

## Keyboard Shortcuts

| Action | Windows/Linux | Mac |
|--------|--------------|-----|
| Take Screenshot | `Alt + Shift + S` | `Cmd + Shift + S` |
| Start/Stop Recording | `Alt + Shift + R` | `Cmd + Shift + R` |

## Permissions

This extension requires the following permissions:
- `activeTab` - Access to current tab for capture
- `tabs` - Tab information and management
- `scripting` - Inject scripts for full page capture
- `storage` - Save settings and recent captures
- `downloads` - Save captured files
- `tabCapture` - Record tab video/audio
- `offscreen` - Process images and video in background

## Technical Details

- Built with Chrome Extension Manifest V3
- Uses Canvas API for image stitching
- MediaRecorder API for video recording
- Offscreen document for heavy processing

## Limitations

- Cannot capture browser internal pages (chrome://, edge://)
- Full page capture may not work perfectly on all websites with complex layouts
- Video recording requires tab to remain active

## Author

Made with ❤️ by **Sayed Abdul Karim**

## License

MIT License - Feel free to use and modify as needed.
