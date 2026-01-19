import type { Recording } from '../../../shared/types';
import { RecordingCard } from '../RecordingCard';
import styles from './RecordingsList.module.css';

interface RecordingsListProps {
  recordings: Recording[];
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}

export function RecordingsList({ recordings, onOpen, onDelete }: RecordingsListProps) {
  return (
    <div className={styles.container}>
      <h2 className={styles.title}>Записи</h2>
      {recordings.length === 0 ? (
        <div className={styles.empty}>Нет записей</div>
      ) : (
        <div className={styles.list}>
          {recordings.map((recording) => (
            <RecordingCard
              key={recording.id}
              recording={recording}
              onOpen={onOpen}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}
