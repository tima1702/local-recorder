import styles from './ImportButton.module.css';

interface ImportButtonProps {
  onClick: () => void;
  disabled?: boolean;
  isImporting?: boolean;
}

export function ImportButton({ onClick, disabled, isImporting }: ImportButtonProps) {
  return (
    <button
      className={styles.button}
      onClick={onClick}
      disabled={disabled || isImporting}
      aria-label="Импортировать аудио"
      title="Импортировать аудиофайл"
    >
      {isImporting ? (
        <svg className={styles.iconSpinner} viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <circle cx="12" cy="12" r="10" strokeWidth="2" strokeDasharray="31.4 31.4" />
        </svg>
      ) : (
        <svg className={styles.icon} viewBox="0 0 24 24" fill="currentColor">
          <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
        </svg>
      )}
    </button>
  );
}
