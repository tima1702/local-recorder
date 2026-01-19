import styles from './RecordingTimer.module.css';

interface RecordingTimerProps {
  duration: number; // в секундах
  visible: boolean;
}

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function RecordingTimer({ duration, visible }: RecordingTimerProps) {
  if (!visible) return null;

  return (
    <div className={styles.timer}>
      <span className={styles.dot} />
      <span className={styles.time}>{formatTime(duration)}</span>
    </div>
  );
}
