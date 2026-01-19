import type { Recording } from '../../../shared/types';
import styles from './RecordingCard.module.css';

interface RecordingCardProps {
  recording: Recording;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function RecordingCard({ recording, onOpen, onDelete }: RecordingCardProps) {
  return (
    <div className={styles.card}>
      <div className={styles.info}>
        <div className={styles.name}>{formatDate(recording.createdAt)}</div>
        <div className={styles.meta}>
          <span className={styles.duration}>{formatDuration(recording.duration)}</span>
          {recording.imported && <span className={styles.badgeImported}>Импорт</span>}
          {recording.hasTranscript && <span className={styles.badge}>Транскрипт</span>}
        </div>
      </div>
      <div className={styles.actions}>
        <button
          className={styles.buttonOpen}
          onClick={() => onOpen(recording.id)}
          aria-label="Открыть запись"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
            <path d="M19 19H5V5h7V3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z" />
          </svg>
        </button>
        <button
          className={styles.buttonDelete}
          onClick={() => onDelete(recording.id)}
          aria-label="Удалить запись"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
            <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
