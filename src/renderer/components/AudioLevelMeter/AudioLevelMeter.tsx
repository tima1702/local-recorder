import styles from './AudioLevelMeter.module.css';

interface AudioLevelMeterProps {
  level: number; // 0-100
  visible: boolean;
}

export function AudioLevelMeter({ level, visible }: AudioLevelMeterProps) {
  if (!visible) return null;

  return (
    <div className={styles.container}>
      <div className={styles.track}>
        <div
          className={styles.bar}
          style={{ width: `${Math.min(100, Math.max(0, level))}%` }}
        />
      </div>
    </div>
  );
}
