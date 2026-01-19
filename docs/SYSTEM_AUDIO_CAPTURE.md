# Захват системного звука на macOS

## Цель

Добавить возможность записи системного звука (аудио из других приложений) вместе с микрофоном для записи созвонов из любых программ.

## Текущий статус

**В разработке** — базовая реализация готова, но есть проблема с получением аудиотрека на macOS.

## Техническое решение

### Подход 1: Electron `setDisplayMediaRequestHandler` (текущий)

Используем Electron API для захвата системного звука через `audio: 'loopback'`.

#### Изменённые файлы

**`src/main/index.ts`**
```typescript
import { desktopCapturer, session } from 'electron';

// В createWindow():
session.defaultSession.setDisplayMediaRequestHandler(
  (request, callback) => {
    desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
      if (sources.length > 0) {
        callback({
          video: sources[0],
          audio: 'loopback'  // Захват системного звука
        });
      } else {
        callback({});
      }
    });
  }
);
```

**`src/renderer/hooks/useAudioMixer.ts`** (новый файл)
- Микширование двух аудиопотоков через Web Audio API
- `AudioContext` + `createMediaStreamSource()` для каждого потока
- `createMediaStreamDestination()` для объединённого выхода

**`src/renderer/hooks/useAudioRecorder.ts`**
- Добавлено состояние `systemAudioEnabled` (из localStorage)
- При старте записи, если включено:
  1. Запросить system audio через `getDisplayMedia({ video: true, audio: true })`
  2. Запросить mic через `getUserMedia()`
  3. Смикшировать потоки через `useAudioMixer`
- Fallback на только микрофон при ошибке

**`src/renderer/pages/SettingsPage/SettingsPage.tsx`**
- Чекбокс "Записывать системный звук" в табе "Аудио"
- Сохранение в localStorage (`systemAudioEnabled`)

**`src/renderer/pages/HomePage/HomePage.tsx`**
- Индикатор "+ Системный звук" рядом с микрофоном

#### Требования

- macOS 13 (Ventura) или новее
- Разрешение "Запись экрана" (Screen Recording) в System Settings → Privacy & Security

#### Известные проблемы

1. **`audio: 'loopback'` возвращает 0 аудиотреков** — несмотря на корректную настройку, `getDisplayMedia` не возвращает аудиотрек на macOS. Возможные причины:
   - Electron/Chromium ограничения
   - Требуется дополнительная конфигурация
   - Баг в текущей версии Electron

### Подход 2: Виртуальное аудиоустройство (альтернатива)

Если Electron API не работает, можно использовать виртуальный аудиодрайвер.

#### Установка BlackHole

```bash
brew install blackhole-2ch
```

#### Настройка Multi-Output Device

1. Открыть **Audio MIDI Setup** (Настройка Audio MIDI)
2. Нажать **"+"** → **Create Multi-Output Device**
3. Отметить: динамики/наушники + **BlackHole 2ch**
4. Установить Multi-Output как системный выход в System Settings → Sound

#### Использование

В настройках приложения выбрать BlackHole как второй источник звука для записи.

Для этого подхода нужно изменить код:
- В Settings: вместо чекбокса — выпадающий список устройств
- В useAudioRecorder: использовать `getUserMedia` для обоих устройств

## Архитектура микширования

```
getUserMedia (mic) ─────┐
                        ├─→ AudioContext ─→ MediaStreamDestination ─→ MediaRecorder
getDisplayMedia (sys) ──┘
```

```typescript
// Псевдокод микширования
const audioContext = new AudioContext();
const destination = audioContext.createMediaStreamDestination();

const micSource = audioContext.createMediaStreamSource(micStream);
const sysSource = audioContext.createMediaStreamSource(systemStream);

micSource.connect(destination);
sysSource.connect(destination);

const mixedStream = destination.stream;
const mediaRecorder = new MediaRecorder(mixedStream, { mimeType });
```

## Отладка

### Логи в renderer (DevTools Console)

```
[SystemAudio] Display stream audio tracks: N
[SystemAudio] Track 0: { label, enabled, muted, readyState }
[SystemAudio] System audio capture enabled successfully
```

### Логи в main process (Terminal)

```
[Main] Display media requested: { videoRequested, audioRequested, frame }
[Main] Available sources: [{ id, name }]
[Main] Selecting source: <name> with loopback audio
```

## Тестирование

1. Включить system audio в настройках
2. Начать запись
3. Проверить логи в DevTools и терминале
4. Запустить видео/музыку в другом приложении
5. Остановить запись
6. Проверить, что в записи слышны микрофон и системный звук

## Ссылки

- [Electron desktopCapturer](https://www.electronjs.org/docs/latest/api/desktop-capturer)
- [Electron setDisplayMediaRequestHandler](https://www.electronjs.org/docs/latest/api/session#sessetdisplaymediarequesthandlerhandler-opts)
- [BlackHole Virtual Audio Driver](https://github.com/ExistentialAudio/BlackHole)
- [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)
