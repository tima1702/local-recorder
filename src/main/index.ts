import { app, BrowserWindow, desktopCapturer, session } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { registerIpcHandlers } from './ipc/handlers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isDev = !app.isPackaged;

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Enable system audio capture via getDisplayMedia
  // On macOS 13+, 'loopback' enables system audio capture
  session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
      console.log('[Main] Display media requested:', {
        videoRequested: request.videoRequested,
        audioRequested: request.audioRequested,
        frame: request.frame?.url,
      });

      desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
        console.log('[Main] Available sources:', sources.map(s => ({ id: s.id, name: s.name })));

        if (sources.length > 0) {
          const selectedSource = sources[0];
          console.log('[Main] Selecting source:', selectedSource.name, 'with loopback audio');

          // Provide video source and request system audio loopback
          callback({
            video: selectedSource,
            audio: 'loopback'
          });
        } else {
          console.log('[Main] No sources available');
          callback({});
        }
      }).catch((error) => {
        console.error('[Main] Error getting sources:', error);
        callback({});
      });
    }
  );

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
