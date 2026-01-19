import styles from './StatusBar.module.css';

export type RecordingStatus = 'idle' | 'recording' | 'saving' | 'saved' | 'error';

interface StatusBarProps {
  status: RecordingStatus;
  error?: string | null;
}

const statusText: Record<RecordingStatus, string> = {
  idle: 'Готов к записи',
  recording: 'Запись...',
  saving: 'Сохранение...',
  saved: 'Сохранено',
  error: 'Ошибка',
};

export function StatusBar({ status, error }: StatusBarProps) {
  const displayText = status === 'error' && error ? error : statusText[status];

  return (
    <div className={`${styles.statusBar} ${styles[status]}`}>
      {displayText}
    </div>
  );
}
