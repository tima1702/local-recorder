import { useState, useEffect, useCallback, type ReactNode } from 'react';
import styles from './DropZone.module.css';

interface DropZoneProps {
  children: ReactNode;
  onFileDrop: (filePath: string) => void;
  disabled?: boolean;
}

export function DropZone({ children, onFileDrop, disabled }: DropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [dragCounter, setDragCounter] = useState(0);

  const handleDragEnter = useCallback((e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;

    setDragCounter((prev) => {
      if (prev === 0) {
        setIsDragging(true);
      }
      return prev + 1;
    });
  }, [disabled]);

  const handleDragLeave = useCallback((e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;

    setDragCounter((prev) => {
      const newCount = prev - 1;
      if (newCount === 0) {
        setIsDragging(false);
      }
      return newCount;
    });
  }, [disabled]);

  const handleDragOver = useCallback((e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback((e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    setDragCounter(0);

    if (disabled) return;

    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      // In Electron, we can get the file path from the file object
      const file = files[0];
      const filePath = (file as File & { path: string }).path;
      if (filePath) {
        onFileDrop(filePath);
      }
    }
  }, [disabled, onFileDrop]);

  useEffect(() => {
    const container = document.body;

    container.addEventListener('dragenter', handleDragEnter);
    container.addEventListener('dragleave', handleDragLeave);
    container.addEventListener('dragover', handleDragOver);
    container.addEventListener('drop', handleDrop);

    return () => {
      container.removeEventListener('dragenter', handleDragEnter);
      container.removeEventListener('dragleave', handleDragLeave);
      container.removeEventListener('dragover', handleDragOver);
      container.removeEventListener('drop', handleDrop);
    };
  }, [handleDragEnter, handleDragLeave, handleDragOver, handleDrop]);

  return (
    <div className={styles.container}>
      {children}
      {isDragging && (
        <div className={styles.overlay}>
          <div className={styles.dropArea}>
            <svg className={styles.icon} viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
            </svg>
            <span className={styles.text}>Отпустите файл для импорта</span>
            <span className={styles.hint}>MP3, WAV, M4A, OGG, FLAC, MP4, MKV, AVI</span>
          </div>
        </div>
      )}
    </div>
  );
}
