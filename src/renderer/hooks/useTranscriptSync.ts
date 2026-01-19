import { useState, useEffect, useCallback, useRef } from 'react';
import type { TranscriptSegment } from '../../shared/types';
import type { AudioPlayerHandle } from '../components';

interface UseTranscriptSyncOptions {
  /** Scroll behavior: 'smooth' or 'auto' */
  scrollBehavior?: ScrollBehavior;
  /** Offset from top when scrolling (px) */
  scrollOffset?: number;
}

interface UseTranscriptSyncReturn {
  activeSegmentIndex: number;
  currentTime: number;
  seekToSegment: (segment: TranscriptSegment) => void;
  segmentRefs: React.MutableRefObject<Map<number, HTMLElement>>;
}

export function useTranscriptSync(
  playerRef: React.RefObject<AudioPlayerHandle | null>,
  segments: TranscriptSegment[],
  options: UseTranscriptSyncOptions = {}
): UseTranscriptSyncReturn {
  const { scrollBehavior = 'smooth', scrollOffset = 100 } = options;

  const [currentTime, setCurrentTime] = useState(0);
  const [activeSegmentIndex, setActiveSegmentIndex] = useState(-1);
  const segmentRefs = useRef<Map<number, HTMLElement>>(new Map());
  const lastScrolledIndex = useRef(-1);

  // Find active segment based on current time
  const findActiveSegment = useCallback((time: number): number => {
    if (!segments || segments.length === 0) return -1;

    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      if (time >= segment.start && time < segment.end) {
        return i;
      }
    }

    // If past all segments, return last one
    if (segments.length > 0 && time >= segments[segments.length - 1].start) {
      return segments.length - 1;
    }

    return -1;
  }, [segments]);

  // Update active segment when time changes
  useEffect(() => {
    const newIndex = findActiveSegment(currentTime);
    if (newIndex !== activeSegmentIndex) {
      setActiveSegmentIndex(newIndex);
    }
  }, [currentTime, findActiveSegment, activeSegmentIndex]);

  // Auto-scroll to active segment
  useEffect(() => {
    if (activeSegmentIndex === -1) return;
    if (activeSegmentIndex === lastScrolledIndex.current) return;

    const element = segmentRefs.current.get(activeSegmentIndex);
    if (element) {
      const container = element.closest('[data-transcript-container]');
      if (container) {
        const containerRect = container.getBoundingClientRect();
        const elementRect = element.getBoundingClientRect();

        // Only scroll if element is outside visible area
        const isAbove = elementRect.top < containerRect.top + scrollOffset;
        const isBelow = elementRect.bottom > containerRect.bottom - scrollOffset;

        if (isAbove || isBelow) {
          element.scrollIntoView({
            behavior: scrollBehavior,
            block: 'center',
          });
        }
      } else {
        // Fallback: scroll into view without container check
        element.scrollIntoView({
          behavior: scrollBehavior,
          block: 'center',
        });
      }

      lastScrolledIndex.current = activeSegmentIndex;
    }
  }, [activeSegmentIndex, scrollBehavior, scrollOffset]);

  // Seek to segment and start playback
  const seekToSegment = useCallback((segment: TranscriptSegment) => {
    if (playerRef.current) {
      playerRef.current.seekTo(segment.start);
      playerRef.current.play();
      setCurrentTime(segment.start);
    }
  }, [playerRef]);

  // Method to update current time (called from onTimeUpdate)
  // This is exposed through the return, component should call setCurrentTime
  // Actually, let's make this simpler - the component passes currentTime

  return {
    activeSegmentIndex,
    currentTime,
    seekToSegment,
    segmentRefs,
  };
}

// Simpler version that just takes currentTime as input
export function useTranscriptSyncSimple(
  currentTime: number,
  segments: TranscriptSegment[],
  containerRef: React.RefObject<HTMLElement | null>,
  options: UseTranscriptSyncOptions = {}
): { activeSegmentIndex: number; segmentRefs: React.MutableRefObject<Map<number, HTMLElement>> } {
  const { scrollBehavior = 'smooth' } = options;

  const [activeSegmentIndex, setActiveSegmentIndex] = useState(-1);
  const segmentRefs = useRef<Map<number, HTMLElement>>(new Map());
  const lastScrolledIndex = useRef(-1);

  // Find active segment based on current time
  useEffect(() => {
    if (!segments || segments.length === 0) {
      setActiveSegmentIndex(-1);
      return;
    }

    let newIndex = -1;
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      if (currentTime >= segment.start && currentTime < segment.end) {
        newIndex = i;
        break;
      }
    }

    // If past all segments, highlight last one
    if (newIndex === -1 && segments.length > 0 && currentTime >= segments[segments.length - 1].start) {
      newIndex = segments.length - 1;
    }

    if (newIndex !== activeSegmentIndex) {
      setActiveSegmentIndex(newIndex);
    }
  }, [currentTime, segments, activeSegmentIndex]);

  // Auto-scroll to active segment
  useEffect(() => {
    if (activeSegmentIndex === -1) return;
    if (activeSegmentIndex === lastScrolledIndex.current) return;

    const element = segmentRefs.current.get(activeSegmentIndex);
    if (!element) return;

    const container = containerRef.current;
    if (container) {
      const containerRect = container.getBoundingClientRect();
      const elementRect = element.getBoundingClientRect();

      // Only scroll if element is outside visible area
      const isAbove = elementRect.top < containerRect.top;
      const isBelow = elementRect.bottom > containerRect.bottom;

      if (isAbove || isBelow) {
        element.scrollIntoView({
          behavior: scrollBehavior,
          block: 'center',
        });
      }
    }

    lastScrolledIndex.current = activeSegmentIndex;
  }, [activeSegmentIndex, scrollBehavior, containerRef]);

  return {
    activeSegmentIndex,
    segmentRefs,
  };
}
