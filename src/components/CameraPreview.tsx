import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Camera, CameraOff, CheckCircle2, AlertCircle, Image as ImageIcon, RefreshCw } from 'lucide-react';

export type CameraStatus = 'idle' | 'loading' | 'active' | 'error';

export interface DetectedEmotionOverlay {
  label: string;
  emoji: string;
  confidence: number;
  color: string;
}

interface CameraPreviewProps {
  isActive?: boolean;
  isFaceDetected?: boolean;
  uploadedImageSrc?: string | null;
  className?: string;
  onClearImage?: () => void;
  onStatusChange?: (status: CameraStatus, errorMessage?: string | null) => void;
  onVideoReady?: (videoEl: HTMLVideoElement | null) => void;
  detectedEmotion?: DetectedEmotionOverlay | null;
  isModelLoading?: boolean;
}

function getCameraErrorMessage(err: unknown): { title: string; detail: string } {
  if (!window.isSecureContext) {
    return {
      title: 'Secure Context Required (HTTPS)',
      detail: 'Browsers only allow camera access on HTTPS or localhost. Open this app via http://localhost or https://.',
    };
  }

  if (err instanceof DOMException || (typeof err === 'object' && err !== null && 'name' in err)) {
    const name = (err as { name: string }).name;
    switch (name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return {
          title: 'Camera Permission Denied',
          detail: 'Click the camera/lock icon in your browser address bar, allow camera access, and click Retry.',
        };
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return {
          title: 'No Camera Found',
          detail: 'No webcam device was detected. Connect a camera or use the Upload Image option below.',
        };
      case 'NotReadableError':
      case 'TrackStartError':
        return {
          title: 'Camera Is Already In Use',
          detail: 'Close other apps or browser tabs using your webcam (e.g., Zoom, Teams, Meet) and click Retry.',
        };
      case 'OverconstrainedError':
      case 'ConstraintNotSatisfiedError':
        return {
          title: 'Camera Settings Unsupported',
          detail: 'Your camera does not support the requested resolution. Click Retry to try default settings.',
        };
      case 'SecurityError':
        return {
          title: 'Camera Blocked by Security Policy',
          detail: 'Camera access is blocked by your browser or site security settings.',
        };
      default:
        return {
          title: 'Unable to Access Camera',
          detail: `Camera error (${name}). Please check your permissions and try again.`,
        };
    }
  }

  return {
    title: 'Unable to Access Camera',
    detail: 'Allow browser camera permission or use the "Upload Image" option below.',
  };
}

function stopMediaStream(mediaStream: MediaStream | null): void {
  if (!mediaStream) return;
  mediaStream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // ignore
    }
  });
}

export const CameraPreview: React.FC<CameraPreviewProps> = ({
  isActive = true,
  isFaceDetected = true,
  uploadedImageSrc = null,
  className = '',
  onClearImage,
  onStatusChange,
  onVideoReady,
  detectedEmotion = null,
  isModelLoading = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [errorInfo, setErrorInfo] = useState<{ title: string; detail: string } | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  // Notify parent of camera status changes
  useEffect(() => {
    if (onStatusChange) {
      onStatusChange(status, errorInfo?.detail ?? null);
    }
  }, [status, errorInfo, onStatusChange]);

  // Acquire / release camera stream safely (handles StrictMode double-mount & unmounts)
  useEffect(() => {
    let cancelled = false;

    const cleanupCurrent = () => {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    if (uploadedImageSrc || !isActive) {
      cleanupCurrent();
      setStream(null);
      setErrorInfo(null);
      setStatus('idle');
      return;
    }

    if (!window.isSecureContext) {
      cleanupCurrent();
      setStream(null);
      setErrorInfo({
        title: 'Secure Context Required (HTTPS)',
        detail: 'Browsers only allow camera access on HTTPS or localhost. Open this app via http://localhost or https://.',
      });
      setStatus('error');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cleanupCurrent();
      setStream(null);
      setErrorInfo({
        title: 'Camera API Unavailable',
        detail: 'Your browser does not support webcam access here. Try Chrome, Edge, or Firefox, or upload an image.',
      });
      setStatus('error');
      return;
    }

    setStatus('loading');
    setErrorInfo(null);

    const requestStream = async (): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: 'user',
          },
          audio: false,
        });
      } catch (err) {
        const name =
          typeof err === 'object' && err !== null && 'name' in err
            ? (err as { name: string }).name
            : '';
        // Fall back to default video constraints if ideal resolution/facingMode is unsupported
        if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError' || name === 'NotFoundError' || name === 'TypeError') {
          return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        throw err;
      }
    };

    requestStream()
      .then((mediaStream) => {
        if (cancelled) {
          stopMediaStream(mediaStream);
          return;
        }
        cleanupCurrent();
        streamRef.current = mediaStream;
        setStream(mediaStream);
        setStatus('active');
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('Webcam access failed:', err);
        cleanupCurrent();
        setStream(null);
        setErrorInfo(getCameraErrorMessage(err));
        setStatus('error');
      });

    return () => {
      cancelled = true;
      cleanupCurrent();
    };
  }, [isActive, uploadedImageSrc, retryCount]);

  // Attach MediaStream to <video> AFTER the <video> element is mounted in the DOM
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !stream) return;

    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }

    const playVideo = () => {
      videoEl.play().catch((err) => {
        console.warn('Video playback could not start automatically:', err);
      });
    };

    // Attempt immediate play (for already-ready streams) and also listen for metadata
    playVideo();
    videoEl.addEventListener('loadedmetadata', playVideo);

    return () => {
      videoEl.removeEventListener('loadedmetadata', playVideo);
    };
  }, [stream, status]);

  // Expose live <video> element to parent for real-time ML inference
  useEffect(() => {
    if (!onVideoReady) return;
    if (isActive && status === 'active' && stream && !uploadedImageSrc) {
      onVideoReady(videoRef.current);
    } else {
      onVideoReady(null);
    }
    return () => {
      onVideoReady(null);
    };
  }, [isActive, status, stream, uploadedImageSrc, onVideoReady]);

  const handleRetry = useCallback(() => {
    setRetryCount((c) => c + 1);
  }, []);

  return (
    <div
      className={`relative w-full aspect-video rounded-3xl bg-gradient-to-b from-[#0A1120] to-[#060B18] border border-white/10 overflow-hidden flex flex-col items-center justify-center ${className}`}
    >
      {/* 1. Mode: Uploaded Image Preview */}
      {uploadedImageSrc ? (
        <div className="absolute inset-0 w-full h-full flex items-center justify-center bg-black/60">
          <img
            src={uploadedImageSrc}
            alt="Uploaded face sample"
            className="w-full h-full object-contain"
          />

          {/* Face landmark overlay on uploaded photo */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-40 h-52 sm:w-48 sm:h-64 rounded-[48px] border-2 border-dashed border-[#49D6FF]/80 shadow-glow-cyan">
              <div className="absolute top-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#060B18]/80 text-[10px] font-mono text-[#49D6FF]">
                Face Boundary Found
              </div>
            </div>
          </div>

          {/* Top Status */}
          <div className="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1 rounded-full bg-[#060B18]/80 border border-white/10 backdrop-blur-md text-[11px] font-mono">
            <ImageIcon size={13} className="text-[#49D6FF]" />
            <span className="text-[#F4F7FF]">Image Uploaded</span>
            <span className="flex items-center gap-1 text-[#4ADE80]">
              <CheckCircle2 size={12} /> Ready for Analysis ✓
            </span>
          </div>

          {onClearImage && (
            <button
              onClick={onClearImage}
              className="absolute bottom-4 right-4 px-3 py-1.5 rounded-xl bg-black/70 hover:bg-black/90 text-xs text-[#F4F7FF] border border-white/20 transition cursor-pointer"
            >
              Switch to Live Camera
            </button>
          )}
        </div>
      ) : isActive && status === 'active' && stream ? (
        /* 2. Mode: Live Real Webcam Stream */
        <div className="absolute inset-0 w-full h-full">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="block w-full h-full object-cover -scale-x-100 bg-black"
          />

          {/* Aesthetic Face Mesh Scanning Overlay */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div
              className="relative w-44 h-60 sm:w-52 sm:h-72 rounded-[52px] border-2 border-dashed flex flex-col items-center justify-center transition-colors duration-300"
              style={{
                borderColor: detectedEmotion ? `${detectedEmotion.color}B3` : 'rgba(73, 214, 255, 0.7)',
                boxShadow: detectedEmotion
                  ? `0 0 24px ${detectedEmotion.color}33`
                  : '0 0 25px rgba(73, 214, 255, 0.25)',
              }}
            >
              {/* Eye points */}
              <div className="flex gap-12 sm:gap-14 mb-8">
                <div className="w-2.5 h-2.5 rounded-full bg-[#49D6FF]/90 animate-pulse shadow-glow-cyan" />
                <div className="w-2.5 h-2.5 rounded-full bg-[#49D6FF]/90 animate-pulse shadow-glow-cyan" />
              </div>
              {/* Nose/mouth guidelines */}
              <div className="w-3.5 h-3.5 rounded-full border-t-2 border-[#49D6FF]/70 mb-8" />
              <div className="w-12 h-3.5 border-b-2 border-[#49D6FF]/80 rounded-full" />
            </div>

            {/* Scanning Laser Beam */}
            <div className="absolute inset-x-12 h-0.5 bg-gradient-to-r from-transparent via-[#49D6FF] to-transparent animate-pulse opacity-80" />
          </div>

          {/* Top Status */}
          <div className="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#060B18]/80 border border-white/10 backdrop-blur-md text-[11px] font-mono whitespace-nowrap">
            <Camera size={13} className="text-[#49D6FF]" />
            <span className="text-[#F4F7FF]">Live Camera</span>
            {isModelLoading ? (
              <span className="flex items-center gap-1 text-[#49D6FF]">
                <RefreshCw size={12} className="animate-spin" /> Loading AI...
              </span>
            ) : detectedEmotion ? (
              <span
                className="flex items-center gap-1 font-semibold"
                style={{ color: detectedEmotion.color }}
              >
                {detectedEmotion.emoji} {detectedEmotion.label}{' '}
                {Math.round(detectedEmotion.confidence * 100)}%
              </span>
            ) : isFaceDetected ? (
              <span className="flex items-center gap-1 text-[#4ADE80]">
                <CheckCircle2 size={12} /> Ready ✓
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[#FCD34D]">
                <AlertCircle size={12} /> Align face
              </span>
            )}
          </div>
        </div>
      ) : (
        /* 3. Mode: Camera Loading / Paused / Error Fallback */
        <div className="relative flex flex-col items-center justify-center p-8 space-y-4 text-center w-full h-full">
          <div className="w-16 h-16 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-[#8C9AB5]">
            {status === 'loading' ? (
              <RefreshCw size={26} className="animate-spin text-[#49D6FF]" />
            ) : (
              <CameraOff size={28} />
            )}
          </div>
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-[#F4F7FF]">
              {!isActive
                ? 'Camera is Paused'
                : status === 'loading'
                ? 'Requesting Camera Access...'
                : errorInfo?.title || 'Webcam Permission Standby'}
            </h4>
            <p className="text-xs text-[#8C9AB5] max-w-sm">
              {!isActive
                ? 'Click "Start Camera" to re-activate your live webcam feed.'
                : status === 'loading'
                ? 'Please click "Allow" when your browser asks for webcam permission.'
                : errorInfo?.detail || 'Allow browser camera permission or use the "Upload Image" option below.'}
            </p>
          </div>

          {isActive && status === 'error' && (
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4F8CFF]/20 hover:bg-[#4F8CFF]/30 border border-[#49D6FF]/40 text-xs font-medium text-[#F4F7FF] transition cursor-pointer"
            >
              <RefreshCw size={14} /> Retry Camera
            </button>
          )}

          {/* Top Status */}
          <div className="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1 rounded-full bg-[#060B18]/80 border border-white/10 backdrop-blur-md text-[11px] font-mono">
            <AlertCircle size={13} className="text-[#FCD34D]" />
            <span className="text-[#8C9AB5]">
              {!isActive
                ? 'Camera Paused'
                : status === 'loading'
                ? 'Connecting...'
                : 'Camera Inactive'}
            </span>
          </div>
        </div>
      )}

      {/* Viewfinder Corner Brackets */}
      <div className="pointer-events-none absolute top-4 left-4 w-6 h-6 border-t-2 border-l-2 border-[#49D6FF]/60 rounded-tl-lg" />
      <div className="pointer-events-none absolute top-4 right-4 w-6 h-6 border-t-2 border-r-2 border-[#49D6FF]/60 rounded-tr-lg" />
      <div className="pointer-events-none absolute bottom-4 left-4 w-6 h-6 border-b-2 border-l-2 border-[#49D6FF]/60 rounded-bl-lg" />
      <div className="pointer-events-none absolute bottom-4 right-4 w-6 h-6 border-b-2 border-r-2 border-[#49D6FF]/60 rounded-br-lg" />
    </div>
  );
};
