#!/usr/bin/env python3
"""
WhisperX Worker Script
Runs transcription with optional diarization using WhisperX.
Communicates with the Electron app via stdin/stdout JSON.
"""

import sys
import os
import json

# Debug: confirm this script version is being run
print(json.dumps({"type": "debug", "message": "Worker started, applying torch.load patch..."}), flush=True)

# Fix for PyTorch 2.6+ weights_only issue
# This must happen BEFORE any library imports torch
import torch
import torch.serialization
import functools

# Store original torch.load
_torch_load_original = torch.load

@functools.wraps(_torch_load_original)
def _torch_load_patched(f, *args, **kwargs):
    # Force weights_only=False to avoid omegaconf/pyannote issues
    kwargs['weights_only'] = False
    return _torch_load_original(f, *args, **kwargs)

# Replace torch.load in ALL possible locations
torch.load = _torch_load_patched
torch.serialization.load = _torch_load_patched

print(json.dumps({"type": "debug", "message": f"Patch applied. torch.load is now: {torch.load.__name__}"}), flush=True)

# Also try to add safe globals as backup
try:
    from omegaconf import DictConfig, ListConfig
    torch.serialization.add_safe_globals([DictConfig, ListConfig])
except (ImportError, AttributeError):
    pass


def send_progress(percent: int, stage: str):
    """Send progress update to stdout"""
    print(json.dumps({"type": "progress", "percent": percent, "stage": stage}), flush=True)


def main():
    try:
        # Read arguments from stdin
        input_data = sys.stdin.read()
        args = json.loads(input_data)

        audio_path = args["audioPath"]
        model_id = args.get("modelId", "base")
        hf_token = args.get("hfToken")
        device = args.get("device", "cpu")
        compute_type = args.get("computeType", "int8")
        batch_size = args.get("batchSize", 16)

        # Import whisperx (torch.load is already patched at module level)
        send_progress(5, "loading_model")
        import whisperx

        # Check device availability and fallback if needed
        if device == "cuda" and not torch.cuda.is_available():
            print(json.dumps({"type": "warning", "message": "CUDA not available, falling back to CPU"}), flush=True)
            device = "cpu"
            compute_type = "int8"
        elif device == "mps" and not torch.backends.mps.is_available():
            print(json.dumps({"type": "warning", "message": "MPS not available, falling back to CPU"}), flush=True)
            device = "cpu"
            compute_type = "int8"

        print(json.dumps({"type": "debug", "message": f"Using device: {device}, compute_type: {compute_type}"}), flush=True)

        # Load model
        send_progress(10, "loading_model")
        model = whisperx.load_model(model_id, device, compute_type=compute_type)

        # Load audio
        send_progress(20, "transcribing")
        audio = whisperx.load_audio(audio_path)

        # Transcribe
        send_progress(30, "transcribing")
        result = model.transcribe(audio, batch_size=batch_size)

        detected_language = result.get("language", "en")

        # Alignment (word-level timestamps)
        send_progress(50, "aligning")
        try:
            model_a, metadata = whisperx.load_align_model(
                language_code=detected_language, device=device
            )
            result = whisperx.align(
                result["segments"], model_a, metadata, audio, device, return_char_alignments=False
            )
            # Free alignment model memory
            del model_a
            if device == "cuda":
                torch.cuda.empty_cache()
        except Exception as align_error:
            # Alignment might fail for some languages, continue without it
            print(
                json.dumps({"type": "warning", "message": f"Alignment failed: {align_error}"}),
                flush=True,
            )

        # Diarization (if HF token provided)
        if hf_token:
            send_progress(70, "diarizing")
            try:
                diarize_model = whisperx.DiarizationPipeline(use_auth_token=hf_token, device=device)
                diarize_segments = diarize_model(audio)
                result = whisperx.assign_word_speakers(diarize_segments, result)
                # Free diarization model memory
                del diarize_model
                if device == "cuda":
                    torch.cuda.empty_cache()
            except Exception as diarize_error:
                print(
                    json.dumps({"type": "warning", "message": f"Diarization failed: {diarize_error}"}),
                    flush=True,
                )

        # Free main model memory
        del model
        if device == "cuda":
            torch.cuda.empty_cache()

        # Format output
        send_progress(90, "done")

        segments = []
        full_text_parts = []

        for seg in result.get("segments", []):
            segment_data = {
                "start": float(seg.get("start", 0)),
                "end": float(seg.get("end", 0)),
                "text": seg.get("text", "").strip(),
            }

            # Add speaker if available
            speaker = seg.get("speaker")
            if speaker:
                segment_data["speaker"] = speaker
            else:
                segment_data["speaker"] = "Unknown"

            segments.append(segment_data)
            full_text_parts.append(segment_data["text"])

        # Calculate duration from audio
        duration = len(audio) / 16000  # whisperx loads at 16kHz

        output = {
            "success": True,
            "result": {
                "segments": segments,
                "text": " ".join(full_text_parts),
                "language": detected_language,
                "duration": duration,
            },
        }

        send_progress(100, "done")
        print(json.dumps(output), flush=True)

    except ImportError as e:
        print(
            json.dumps(
                {
                    "success": False,
                    "error": f"WhisperX not installed. Run: pip install whisperx. Details: {e}",
                }
            )
        )
        sys.exit(1)
    except Exception as e:
        print(json.dumps({"success": False, "error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
