import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, RefreshCw, Upload, Sparkles, Camera, AlertCircle } from 'lucide-react';
import { PageContainer } from '../components/PageContainer';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { CameraPreview } from '../components/CameraPreview';
import {
  loadFaceEmotionModels,
  detectFaceEmotion,
  ExpressionSmoother,
  FaceEmotionResult,
} from '../services/faceEmotionService';
import { analysisService } from '../services/analysisService';
import { EMOTION_CONFIG } from '../utils/emotionColors';
import { DetailedAnalysisResult } from '../types/emotion';

export const FaceAnalysisPage: React.FC = () => {
  const [isCameraActive, setIsCameraActive] = useState(true);
  const [uploadedImageSrc, setUploadedImageSrc] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [modelStatus, setModelStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [liveResult, setLiveResult] = useState<FaceEmotionResult | null>(null);
  const [finalResult, setFinalResult] = useState<FaceEmotionResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const smootherRef = useRef(new ExpressionSmoother(0.38));
  const detectingRef = useRef(false);

  // Load face-api models on mount
  useEffect(() => {
    let cancelled = false;
    setModelStatus('loading');
    loadFaceEmotionModels()
      .then(() => {
        if (!cancelled) setModelStatus('ready');
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn('Face model load failed:', err);
          setModelStatus('error');
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Could not load facial emotion AI models. Check your internet connection.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleVideoReady = useCallback((videoEl: HTMLVideoElement | null) => {
    videoElRef.current = videoEl;
    if (!videoEl) {
      smootherRef.current.reset();
    }
  }, []);

  // Live continuous webcam expression detection
  useEffect(() => {
    if (finalResult || uploadedImageSrc || !isCameraActive || modelStatus !== 'ready') {
      return;
    }

    let cancelled = false;
    const interval = setInterval(async () => {
      const videoEl = videoElRef.current;
      if (!videoEl || detectingRef.current) return;

      detectingRef.current = true;
      try {
        const result = await detectFaceEmotion(videoEl, {
          inputSize: 320,
          scoreThreshold: 0.4,
          smoother: smootherRef.current,
        });
        if (!cancelled) {
          setLiveResult(result);
        }
      } catch (err) {
        console.warn('Live face detection frame error:', err);
      } finally {
        detectingRef.current = false;
      }
    }, 350);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [finalResult, uploadedImageSrc, isCameraActive, modelStatus]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setUploadedImageSrc(event.target?.result as string);
        setIsCameraActive(false);
        setLiveResult(null);
        setErrorMessage(null);
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const handleTriggerUpload = () => {
    fileInputRef.current?.click();
  };

  const handleClearImage = () => {
    setUploadedImageSrc(null);
    setIsCameraActive(true);
    setErrorMessage(null);
    smootherRef.current.reset();
  };

  const persistFaceResult = (res: FaceEmotionResult) => {
    const record: DetailedAnalysisResult = {
      id: `rec_face_${Date.now()}`,
      timestamp: 'Just now',
      createdAt: new Date().toISOString(),
      modality: 'face',
      primaryEmotion: res.signal.primaryEmotion,
      isCompound: false,
      confidence: res.signal.confidence,
      distribution: res.topScores,
      signals: { face: res.signal },
    };
    analysisService.setCurrentResult(record);
    analysisService.saveResult(record);
  };

  const handleAnalyze = async () => {
    setErrorMessage(null);
    setIsAnalyzing(true);

    try {
      await loadFaceEmotionModels();
      setModelStatus('ready');

      let detected: FaceEmotionResult | null = null;

      if (uploadedImageSrc) {
        // Load uploaded data URL into an HTMLImageElement for real inference
        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Could not read the uploaded image.'));
          img.src = uploadedImageSrc;
        });
        detected = await detectFaceEmotion(img, {
          inputSize: 416,
          scoreThreshold: 0.3,
        });
      } else if (videoElRef.current) {
        detected =
          (await detectFaceEmotion(videoElRef.current, {
            inputSize: 320,
            scoreThreshold: 0.35,
            smoother: smootherRef.current,
          })) || liveResult;
      } else {
        setErrorMessage('Camera is not active. Start the camera or upload a photo first.');
        return;
      }

      if (!detected) {
        setErrorMessage(
          'No face detected. Make sure your face is clearly visible, well-lit, and facing the camera, then try again.'
        );
        return;
      }

      setFinalResult(detected);
      persistFaceResult(detected);
    } catch (err) {
      console.warn('Face analysis failed:', err);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Facial analysis failed. Please try again.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleReset = () => {
    setFinalResult(null);
    setErrorMessage(null);
    smootherRef.current.reset();
  };

  const liveOverlay = liveResult
    ? {
        label: EMOTION_CONFIG[liveResult.signal.primaryEmotion].label,
        emoji: EMOTION_CONFIG[liveResult.signal.primaryEmotion].emoji,
        confidence: liveResult.signal.confidence,
        color: EMOTION_CONFIG[liveResult.signal.primaryEmotion].color,
      }
    : null;

  const finalConfig = finalResult ? EMOTION_CONFIG[finalResult.signal.primaryEmotion] : null;
  const finalPct = finalResult ? Math.round(finalResult.signal.confidence * 100) : 0;

  return (
    <PageContainer
      tagline="Single Modality"
      title="Face Analysis"
      subtitle="Real-time on-device facial expression recognition."
      maxWidth="max-w-4xl"
    >
      <div className="space-y-6">
        {/* Hidden File Input for Real Image Upload */}
        <input
          type="file"
          ref={fileInputRef}
          accept="image/*"
          onChange={handleFileUpload}
          className="hidden"
        />

        {!finalResult || !finalConfig ? (
          <div className="space-y-6">
            {/* Real Webcam or Uploaded Image Viewfinder */}
            <CameraPreview
              isActive={isCameraActive}
              isFaceDetected={Boolean(liveResult)}
              uploadedImageSrc={uploadedImageSrc}
              onClearImage={handleClearImage}
              onVideoReady={handleVideoReady}
              detectedEmotion={liveOverlay}
              isModelLoading={modelStatus === 'loading' && isCameraActive && !uploadedImageSrc}
              className="shadow-2xl"
            />

            {/* Status / Error Banner */}
            {errorMessage && (
              <div className="p-3.5 rounded-2xl bg-[#F87171]/10 border border-[#F87171]/30 text-xs text-[#F87171] flex items-center gap-2.5">
                <AlertCircle size={16} className="shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Live AI Reading Strip */}
            {!uploadedImageSrc && isCameraActive && modelStatus === 'ready' && (
              <div className="px-4 py-3 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center justify-between text-xs font-mono">
                <span className="text-[#8C9AB5]">Live AI Detection</span>
                {liveResult ? (
                  <span
                    className="font-semibold"
                    style={{ color: EMOTION_CONFIG[liveResult.signal.primaryEmotion].color }}
                  >
                    {EMOTION_CONFIG[liveResult.signal.primaryEmotion].emoji}{' '}
                    {EMOTION_CONFIG[liveResult.signal.primaryEmotion].label} ·{' '}
                    {Math.round(liveResult.signal.confidence * 100)}%
                  </span>
                ) : (
                  <span className="text-[#FCD34D]">Looking for a face...</span>
                )}
              </div>
            )}

            {/* Controls */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08]">
              <div className="flex items-center gap-3">
                {uploadedImageSrc ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleClearImage}
                    className="gap-1.5"
                  >
                    <Camera size={14} /> Back to Live Camera
                  </Button>
                ) : (
                  <Button
                    variant={isCameraActive ? 'secondary' : 'outline'}
                    size="sm"
                    onClick={() => setIsCameraActive(!isCameraActive)}
                  >
                    {isCameraActive ? 'Pause Camera' : 'Start Camera'}
                  </Button>
                )}

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleTriggerUpload}
                  className="gap-1.5"
                >
                  <Upload size={14} /> {uploadedImageSrc ? 'Change Image' : 'Upload Image'}
                </Button>
              </div>

              <Button
                size="md"
                onClick={handleAnalyze}
                disabled={isAnalyzing || modelStatus === 'loading'}
                className="shadow-glow-sm"
              >
                {isAnalyzing ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" /> Analyzing Face...
                  </>
                ) : modelStatus === 'loading' ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" /> Loading AI Model...
                  </>
                ) : (
                  <>
                    <Sparkles size={16} /> Analyze
                  </>
                )}
              </Button>
            </div>
          </div>
        ) : (
          /* Real Face Results State */
          <div className="space-y-6">
            {/* Current Emotion Card */}
            <GlassCard
              className="text-center py-10 space-y-4"
            >
              <span className="text-xs font-mono uppercase tracking-widest text-[#8C9AB5]">
                Detected Facial Emotion
              </span>
              <div className="text-6xl">{finalConfig.emoji}</div>
              <h2 className="text-3xl font-extrabold" style={{ color: finalConfig.color }}>
                {finalConfig.label}
              </h2>
              <div
                className="inline-block px-4 py-1.5 rounded-full font-mono text-sm font-semibold border"
                style={{
                  backgroundColor: `${finalConfig.color}20`,
                  borderColor: `${finalConfig.color}50`,
                  color: finalConfig.color,
                }}
              >
                {finalPct}% Confidence
              </div>
              {finalResult.signal.explanationCue && (
                <p className="text-xs text-[#8C9AB5] max-w-md mx-auto pt-1">
                  {finalResult.signal.explanationCue}
                </p>
              )}
            </GlassCard>

            {/* Real Emotion Distribution */}
            <GlassCard className="space-y-4">
              <h4 className="text-xs font-mono uppercase tracking-wider text-[#8C9AB5]">
                Emotion Distribution
              </h4>
              <div className="space-y-3">
                {finalResult.topScores.map((item) => {
                  const cfg = EMOTION_CONFIG[item.emotion];
                  return (
                    <div key={item.emotion} className="space-y-1.5">
                      <div className="flex justify-between text-xs font-medium">
                        <span className="text-[#F4F7FF]">
                          {cfg.emoji} {cfg.label}
                        </span>
                        <span className="font-mono" style={{ color: cfg.color }}>
                          {item.percentage}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${item.percentage}%`,
                            backgroundColor: cfg.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </GlassCard>

            {/* Action */}
            <div className="flex justify-between items-center pt-2">
              <Button variant="secondary" onClick={handleReset} className="gap-2">
                <RefreshCw size={16} /> Analyze Again
              </Button>
              <Link to="/analyze">
                <Button variant="ghost">Other Modes</Button>
              </Link>
            </div>
          </div>
        )}

        <div className="flex justify-between items-center text-sm pt-4">
          <Link
            to="/analyze"
            className="inline-flex items-center gap-1.5 text-[#8C9AB5] hover:text-[#F4F7FF] transition"
          >
            <ArrowLeft size={16} /> Back to Selection
          </Link>
        </div>
      </div>
    </PageContainer>
  );
};
