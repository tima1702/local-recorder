#!/usr/bin/env python3
"""
Pyannote Speaker Diarization Worker

Persistent Python process for speaker diarization using pyannote.audio 3.x.
Communicates via stdin/stdout using newline-delimited JSON.

Message Types:
- init: Initialize the pipeline with HuggingFace token
- process: Run diarization on an audio file
- shutdown: Gracefully shutdown the worker

Requirements:
- pyannote.audio >= 3.1
- torch
- torchaudio
"""

import sys
import json
import time
import os
from typing import Optional, Dict, Any

# Force CPU to avoid MPS issues (MPS has known timestamp bugs in pyannote)
# See: https://github.com/pyannote/pyannote-audio/discussions/1155
os.environ['PYTORCH_ENABLE_MPS_FALLBACK'] = '1'


def send_message(msg: Dict[str, Any]) -> None:
    """Send JSON message to stdout"""
    print(json.dumps(msg), flush=True)


def send_progress(percent: int, stage: str) -> None:
    """Send progress update"""
    send_message({"type": "progress", "percent": percent, "stage": stage})


def send_error(error: str) -> None:
    """Send error message"""
    send_message({"type": "error", "error": error})


class DiarizationWorker:
    def __init__(self):
        self.pipeline = None
        self.model_load_time = 0
        self.device = "cpu"

    def init_pipeline(
        self,
        hf_token: Optional[str] = None,
        device: str = "cpu",
        num_threads: Optional[int] = None
    ) -> Dict[str, Any]:
        """Initialize pyannote pipeline"""
        import torch

        start_time = time.time()

        try:
            send_progress(5, "checking_dependencies")

            # Set thread count for CPU optimization
            if num_threads:
                torch.set_num_threads(num_threads)

            send_progress(10, "loading_pipeline")

            from pyannote.audio import Pipeline

            # Determine device
            # MPS is disabled due to known bugs with timestamps
            if device == "mps" or device == "auto":
                # Check if MPS is available but use CPU anyway due to bugs
                if torch.backends.mps.is_available():
                    print("[pyannote-worker] MPS available but disabled due to known bugs, using CPU",
                          file=sys.stderr)
                self.device = "cpu"
            elif device == "cuda" and torch.cuda.is_available():
                self.device = "cuda"
            else:
                self.device = "cpu"

            print(f"[pyannote-worker] Using device: {self.device}", file=sys.stderr)

            send_progress(30, "downloading_models")

            # Load pipeline from HuggingFace
            # Requires accepting terms at https://hf.co/pyannote/speaker-diarization-3.1
            if hf_token:
                self.pipeline = Pipeline.from_pretrained(
                    "pyannote/speaker-diarization-3.1",
                    use_auth_token=hf_token
                )
            else:
                # Try without token (will fail if model requires auth)
                self.pipeline = Pipeline.from_pretrained(
                    "pyannote/speaker-diarization-3.1"
                )

            send_progress(70, "moving_to_device")

            # Move to device
            self.pipeline.to(torch.device(self.device))

            self.model_load_time = (time.time() - start_time) * 1000  # Convert to ms

            send_progress(100, "ready")

            return {
                "type": "init_complete",
                "modelLoadTime": self.model_load_time,
                "device": self.device
            }

        except Exception as e:
            error_msg = str(e)
            if "401" in error_msg or "authentication" in error_msg.lower():
                error_msg = "HuggingFace authentication failed. Please check your token and ensure you have accepted the model terms at https://hf.co/pyannote/speaker-diarization-3.1"
            elif "403" in error_msg:
                error_msg = "Access denied. Please accept the model terms at https://hf.co/pyannote/speaker-diarization-3.1"
            return {"type": "error", "error": error_msg}

    def process(
        self,
        audio_path: str,
        num_speakers: Optional[int] = None,
        min_speakers: Optional[int] = None,
        max_speakers: Optional[int] = None
    ) -> Dict[str, Any]:
        """Run diarization on audio file"""
        import torch
        import torchaudio

        if not self.pipeline:
            return {"type": "error", "error": "Pipeline not initialized. Call init first."}

        metrics = {
            "modelLoadTime": self.model_load_time,
            "vadTime": 0,
            "embeddingTime": 0,
            "clusteringTime": 0,
            "totalTime": 0,
            "audioDuration": 0,
            "realtimeFactor": 0,
        }

        try:
            start_time = time.time()
            send_progress(5, "loading_audio")

            # Check file exists
            if not os.path.exists(audio_path):
                return {"type": "error", "error": f"Audio file not found: {audio_path}"}

            # Get audio duration
            waveform, sample_rate = torchaudio.load(audio_path)
            metrics["audioDuration"] = waveform.shape[1] / sample_rate

            send_progress(10, "preparing")

            # Prepare diarization parameters
            params = {}
            if num_speakers and num_speakers > 0:
                params["num_speakers"] = num_speakers
            else:
                if min_speakers and min_speakers > 0:
                    params["min_speakers"] = min_speakers
                if max_speakers and max_speakers > 0:
                    params["max_speakers"] = max_speakers

            send_progress(20, "diarizing")

            # Run diarization
            # pyannote doesn't expose individual stage timings, so we time the whole process
            diarization_start = time.time()
            diarization = self.pipeline(audio_path, **params)
            diarization_time = time.time() - diarization_start

            # Estimate breakdown (typical ratios for pyannote)
            # VAD: ~15%, Embedding: ~50%, Clustering: ~35%
            metrics["vadTime"] = int(diarization_time * 0.15 * 1000)
            metrics["embeddingTime"] = int(diarization_time * 0.50 * 1000)
            metrics["clusteringTime"] = int(diarization_time * 0.35 * 1000)

            send_progress(85, "formatting")

            # Convert to segments
            segments = []
            speakers = set()
            speaker_map = {}  # Map pyannote speaker IDs to "Speaker N" format
            speaker_counter = 0

            for turn, _, speaker in diarization.itertracks(yield_label=True):
                # Map speaker ID to consistent format
                if speaker not in speaker_map:
                    speaker_counter += 1
                    speaker_map[speaker] = f"Speaker {speaker_counter}"

                segments.append({
                    "start": turn.start,
                    "end": turn.end,
                    "speaker": speaker_map[speaker]
                })
                speakers.add(speaker)

            # Sort segments by start time
            segments.sort(key=lambda x: x["start"])

            metrics["totalTime"] = int((time.time() - start_time) * 1000)
            metrics["realtimeFactor"] = metrics["totalTime"] / 1000 / metrics["audioDuration"]

            send_progress(100, "done")

            # Log metrics to stderr
            print(f"[pyannote-worker] Completed: {len(segments)} segments, "
                  f"{len(speakers)} speakers, "
                  f"RTF={metrics['realtimeFactor']:.3f} "
                  f"({1/metrics['realtimeFactor']:.1f}x faster than realtime)",
                  file=sys.stderr)

            return {
                "type": "result",
                "success": True,
                "result": {
                    "segments": segments,
                    "numSpeakers": len(speakers)
                },
                "metrics": metrics
            }

        except Exception as e:
            return {"type": "error", "error": str(e)}


def main():
    worker = DiarizationWorker()

    # Signal that worker is ready
    send_message({"type": "worker_ready"})

    # Process messages from stdin
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        try:
            msg = json.loads(line)
            msg_type = msg.get("type")

            if msg_type == "init":
                result = worker.init_pipeline(
                    hf_token=msg.get("hfToken"),
                    device=msg.get("device", "cpu"),
                    num_threads=msg.get("numThreads")
                )
                send_message(result)

            elif msg_type == "process":
                result = worker.process(
                    audio_path=msg.get("audioPath"),
                    num_speakers=msg.get("numSpeakers"),
                    min_speakers=msg.get("minSpeakers"),
                    max_speakers=msg.get("maxSpeakers")
                )
                send_message(result)

            elif msg_type == "shutdown":
                send_message({"type": "shutdown_complete"})
                break

            else:
                send_error(f"Unknown message type: {msg_type}")

        except json.JSONDecodeError as e:
            send_error(f"Failed to parse message: {e}")
        except Exception as e:
            send_error(f"Unexpected error: {e}")


if __name__ == "__main__":
    main()
