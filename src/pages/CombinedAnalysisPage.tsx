import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Sparkles, Smile, Mic, FileText, ArrowLeft, Square, Volume2 } from 'lucide-react';
import { PageContainer } from '../components/PageContainer';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { CameraPreview, CameraStatus } from '../components/CameraPreview';
import { EmotionType, ModalitySignal, TimelineMilestone } from '../types/emotion';
import { EMOTION_CONFIG } from '../utils/emotionColors';
import {
  analyzeTextInRealTime,
  analyzeAcousticsInRealTime,
  computeRmsVolume,
  estimatePitchHz,
  synthesizeLiveMultimodalSession,
} from '../services/realtimeAnalysis';
import {
  detectFaceEmotion,
  ExpressionSmoother,
  loadFaceEmotionModels,
} from '../services/faceEmotionService';
import { analysisService } from '../services/analysisService';

const NEUTRAL_FACE_SIGNAL: ModalitySignal = {
  modality: 'face',
  primaryEmotion: 'neutral',
  confidence: 0.5,
  scores: { happy: 0.05, sad: 0.05, angry: 0.03, fear: 0.02, surprise: 0.03, disgust: 0.02, neutral: 0.8 },
  explanationCue: 'Waiting for facial expression detection.',
};

const NEUTRAL_VOICE_SIGNAL: ModalitySignal = {
  modality: 'voice',
  primaryEmotion: 'neutral',
  confidence: 0.5,
  scores: { happy: 0.05, sad: 0.05, angry: 0.03, fear: 0.02, surprise: 0.03, disgust: 0.02, neutral: 0.8 },
  explanationCue: 'Speak into your microphone to capture vocal tone.',
};

const NEUTRAL_TEXT_SIGNAL: ModalitySignal = analyzeTextInRealTime('');

export const CombinedAnalysisPage: React.FC = () => {
  const navigate = useNavigate();
  const [sessionPhase, setSessionPhase] = useState<'recording' | 'processing'>('recording');
  const [seconds, setSeconds] = useState(0);

  // Real-time AI face detection state
  const [autoFaceEnabled, setAutoFaceEnabled] = useState(true);
  const [faceModelStatus, setFaceModelStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isFaceDetected, setIsFaceDetected] = useState(false);

  const [faceSignal, setFaceSignal] = useState<ModalitySignal>(NEUTRAL_FACE_SIGNAL);
  const [voiceSignal, setVoiceSignal] = useState<ModalitySignal>(NEUTRAL_VOICE_SIGNAL);
  const [textSignal, setTextSignal] = useState<ModalitySignal>(NEUTRAL_TEXT_SIGNAL);

  const [transcript, setTranscript] = useState<string>('');
  const [liveVolume, setLiveVolume] = useState<number>(0);
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [micStatus, setMicStatus] = useState<'connecting' | 'live' | 'unavailable'>('connecting');
  const [speechStatus, setSpeechStatus] = useState<'listening' | 'unsupported' | 'error'>('listening');
  const [micRetryCount, setMicRetryCount] = useState(0);

  const audioContextRef = useRef<AudioContext | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<any>(null);
  const navigateTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const smootherRef = useRef(new ExpressionSmoother(0.38));
  const detectingRef = useRef(false);
  const pitchHistoryRef = useRef<number[]>([]);
  const timelineRef = useRef<TimelineMilestone[]>([]);
  const latestSignalsRef = useRef({
    face: NEUTRAL_FACE_SIGNAL,
    voice: NEUTRAL_VOICE_SIGNAL,
    text: NEUTRAL_TEXT_SIGNAL,
  });

  useEffect(() => {
    latestSignalsRef.current = {
      face: faceSignal,
      voice: voiceSignal,
      text: textSignal,
    };
  }, [faceSignal, voiceSignal, textSignal]);

  const handleCameraStatusChange = useCallback((status: CameraStatus) => {
    setCameraStatus(status);
  }, []);

  const handleVideoReady = useCallback((videoEl: HTMLVideoElement | null) => {
    videoElRef.current = videoEl;
    if (!videoEl) {
      smootherRef.current.reset();
      setIsFaceDetected(false);
    }
  }, []);

  // Load face-api models on mount
  useEffect(() => {
    let cancelled = false;
    setFaceModelStatus('loading');
    loadFaceEmotionModels()
      .then(() => {
        if (!cancelled) setFaceModelStatus('ready');
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn('Face emotion model failed to load:', err);
          setFaceModelStatus('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Live facial expression inference loop
  useEffect(() => {
    if (
      !autoFaceEnabled ||
      faceModelStatus !== 'ready' ||
      cameraStatus !== 'active' ||
      sessionPhase !== 'recording'
    ) {
      return;
    }

    let cancelled = false;
    const interval = setInterval(async () => {
      const videoEl = videoElRef.current;
      if (!videoEl || detectingRef.current) return;

      detectingRef.current = true;
      try {
        const detected = await detectFaceEmotion(videoEl, {
          inputSize: 320,
          scoreThreshold: 0.4,
          smoother: smootherRef.current,
        });
        if (cancelled) return;
        if (detected) {
          setIsFaceDetected(true);
          setFaceSignal(detected.signal);
        } else {
          setIsFaceDetected(false);
        }
      } catch (err) {
        console.warn('Live combined face detection error:', err);
      } finally {
        detectingRef.current = false;
      }
    }, 400);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [autoFaceEnabled, faceModelStatus, cameraStatus, sessionPhase]);

  // Cleanup pending navigation timer on unmount
  useEffect(() => {
    return () => {
      if (navigateTimeoutRef.current) {
        clearTimeout(navigateTimeoutRef.current);
      }
    };
  }, []);

  // Timer + real timeline snapshots every 5 seconds
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    if (sessionPhase === 'recording') {
      interval = setInterval(() => {
        setSeconds((s) => {
          const next = s + 1;
          if (next === 1 || next % 5 === 0) {
            const { face, voice, text } = latestSignalsRef.current;
            const isComp = face.primaryEmotion !== voice.primaryEmotion || voice.primaryEmotion !== text.primaryEmotion;
            timelineRef.current = [
              ...timelineRef.current.slice(-5),
              {
                timestamp: `${next.toString().padStart(2, '0')}s`,
                seconds: next,
                overallEmotionLabel: isComp
                  ? `${EMOTION_CONFIG[face.primaryEmotion].label} · ${EMOTION_CONFIG[voice.primaryEmotion].label}`
                  : EMOTION_CONFIG[face.primaryEmotion].label,
                primaryEmotion: face.primaryEmotion,
                secondaryEmotion: isComp ? voice.primaryEmotion : undefined,
                isCompound: isComp,
                signals: {
                  face: { emotion: face.primaryEmotion, confidence: face.confidence },
                  voice: { emotion: voice.primaryEmotion, confidence: voice.confidence },
                  text: { emotion: text.primaryEmotion, confidence: text.confidence },
                },
              },
            ];
          }
          return next;
        });
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [sessionPhase]);

  // Real-time microphone audio RMS & autocorrelation pitch analyzer
  useEffect(() => {
    let sampleIntervalId: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    setMicStatus('connecting');

    const resumeAudioOnGesture = () => {
      if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
        audioContextRef.current.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', resumeAudioOnGesture);
    window.addEventListener('keydown', resumeAudioOnGesture);

    const requestAudio = async (): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch (err) {
        const name =
          typeof err === 'object' && err !== null && 'name' in err
            ? (err as { name: string }).name
            : '';
        if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError' || name === 'TypeError') {
          return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        }
        throw err;
      }
    };

    if (window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      requestAudio()
        .then((stream) => {
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          audioStreamRef.current = stream;
          setMicStatus('live');
          const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioContextClass) {
            const audioCtx = new AudioContextClass();
            audioContextRef.current = audioCtx;
            if (audioCtx.state === 'suspended') {
              audioCtx.resume().catch(() => {});
            }
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 2048;
            const source = audioCtx.createMediaStreamSource(stream);
            source.connect(analyser);

            const timeData = new Float32Array(analyser.fftSize);

            sampleIntervalId = setInterval(() => {
              const ctxState: AudioContextState = audioCtx.state;
              if (cancelled || ctxState === 'closed') return;
              if (ctxState === 'suspended') {
                audioCtx.resume().catch(() => {});
              }
              analyser.getFloatTimeDomainData(timeData);
              const rms = computeRmsVolume(timeData);
              setLiveVolume(parseFloat(rms.toFixed(3)));

              if (rms >= 0.006) {
                const pitch = estimatePitchHz(timeData, audioCtx.sampleRate);
                if (pitch > 0) {
                  pitchHistoryRef.current = [...pitchHistoryRef.current.slice(-14), pitch];
                }
                const hist = pitchHistoryRef.current;
                let pitchStd = 0;
                if (hist.length > 1) {
                  const mean = hist.reduce((a, b) => a + b, 0) / hist.length;
                  pitchStd = Math.sqrt(
                    hist.reduce((a, b) => a + (b - mean) ** 2, 0) / hist.length
                  );
                }
                if (latestSignalsRef.current.text.primaryEmotion === 'neutral') {
                  setVoiceSignal(analyzeAcousticsInRealTime(rms, pitch, pitchStd));
                }
              }
            }, 140);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          console.warn('Microphone access denied or unavailable:', err);
          setMicStatus('unavailable');
        });
    } else {
      setMicStatus('unavailable');
    }

    // Real-time Speech-to-Text via Web Speech API (with auto-restart on silence end)
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        setSpeechStatus('listening');

        recognition.onresult = (event: any) => {
          let finalText = '';
          let interimText = '';
          for (let i = 0; i < event.results.length; i++) {
            const phrase = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              finalText += phrase + ' ';
            } else {
              interimText += phrase;
            }
          }
          const combined = `${finalText}${interimText}`.trim();
          if (combined) {
            setTranscript(combined);
            const analyzedText = analyzeTextInRealTime(combined);
            setTextSignal(analyzedText);
            // If user clearly states an emotion aloud, reflect it in Voice immediately
            // so higher/lower baseline voice pitch does not contradict spoken meaning
            if (analyzedText.primaryEmotion !== 'neutral') {
              setVoiceSignal({
                ...analyzedText,
                modality: 'voice',
                explanationCue: `Spoken words ("${combined.slice(0, 60)}") strongly indicate ${EMOTION_CONFIG[
                  analyzedText.primaryEmotion
                ].label.toLowerCase()}.`,
              });
            }
          }
        };

        recognition.onerror = (e: any) => {
          console.warn('Speech recognition status:', e);
          if (
            !cancelled &&
            (e?.error === 'not-allowed' ||
              e?.error === 'service-not-allowed' ||
              e?.error === 'audio-capture')
          ) {
            setSpeechStatus('error');
          }
        };

        recognition.onend = () => {
          if (!cancelled && recognitionRef.current === recognition) {
            try {
              recognition.start();
            } catch {
              // ignore restart race
            }
          }
        };

        recognition.start();
        recognitionRef.current = recognition;
      } catch (err) {
        console.warn('Speech recognition not started:', err);
        setSpeechStatus('error');
      }
    } else {
      setSpeechStatus('unsupported');
    }

    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', resumeAudioOnGesture);
      window.removeEventListener('keydown', resumeAudioOnGesture);
      if (sampleIntervalId !== undefined) clearInterval(sampleIntervalId);
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach((t) => t.stop());
        audioStreamRef.current = null;
      }
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, [micRetryCount]);

  const handleManualFaceOverride = (emotion: EmotionType) => {
    setAutoFaceEnabled(false);
    setFaceSignal({
      modality: 'face',
      primaryEmotion: emotion,
      confidence: 0.9,
      scores: {
        happy: emotion === 'happy' ? 0.9 : 0.02,
        sad: emotion === 'sad' ? 0.9 : 0.02,
        angry: emotion === 'angry' ? 0.9 : 0.02,
        fear: emotion === 'fear' ? 0.9 : 0.01,
        surprise: emotion === 'surprise' ? 0.9 : 0.01,
        disgust: emotion === 'disgust' ? 0.9 : 0.01,
        neutral: emotion === 'neutral' ? 0.9 : 0.01,
      },
      explanationCue: `Manual facial expression selected: ${EMOTION_CONFIG[emotion].label.toLowerCase()}.`,
    });
  };

  const handleStopAndAnalyze = () => {
    setSessionPhase('processing');

    const synthesizedResult = synthesizeLiveMultimodalSession(
      faceSignal,
      voiceSignal,
      textSignal,
      transcript,
      timelineRef.current
    );

    analysisService.setCurrentResult(synthesizedResult);
    analysisService.saveResult(synthesizedResult);

    if (navigateTimeoutRef.current) {
      clearTimeout(navigateTimeoutRef.current);
    }
    navigateTimeoutRef.current = setTimeout(() => {
      navigate('/result');
    }, 900);
  };

  const formatTimer = (s: number) => {
    const mins = Math.floor(s / 60);
    const sec = s % 60;
    return `${mins.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  };

  const faceConfig = EMOTION_CONFIG[faceSignal.primaryEmotion];
  const voiceConfig = EMOTION_CONFIG[voiceSignal.primaryEmotion];
  const textConfig = EMOTION_CONFIG[textSignal.primaryEmotion];

  const liveOverlay =
    autoFaceEnabled && isFaceDetected
      ? {
          label: faceConfig.label,
          emoji: faceConfig.emoji,
          confidence: faceSignal.confidence,
          color: faceConfig.color,
        }
      : null;

  return (
    <PageContainer
      tagline="Flagship Multimodal Studio"
      title="Combined Real-Time Analysis"
      subtitle="Concurrently measuring facial expressions, live vocal acoustics, and spoken words."
      maxWidth="max-w-6xl"
    >
      <div className="space-y-6">
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] backdrop-blur-md">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-2 text-xs font-mono font-medium text-[#49D6FF]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#49D6FF] animate-ping" />
              Live Sensory Stream Active
            </span>
            <span className="text-xs font-mono text-[#8C9AB5]">
              Duration: <strong className="text-[#F4F7FF]">{formatTimer(seconds)}</strong>
            </span>
          </div>

          <Button
            size="md"
            onClick={handleStopAndAnalyze}
            disabled={sessionPhase === 'processing'}
            className="gap-2 shadow-glow-sm cursor-pointer"
          >
            {sessionPhase === 'processing' ? (
              <>
                <Sparkles size={16} className="animate-spin" /> Synthesizing Signals...
              </>
            ) : (
              <>
                <Square size={14} className="text-[#F87171]" /> Stop & View Result ✦
              </>
            )}
          </Button>
        </div>

        {/* Main Interactive Studio Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Live Camera + Live Transcript */}
          <div className="lg:col-span-7 space-y-4">
            <CameraPreview
              isActive={true}
              isFaceDetected={isFaceDetected}
              onStatusChange={handleCameraStatusChange}
              onVideoReady={handleVideoReady}
              detectedEmotion={liveOverlay}
              isModelLoading={autoFaceEnabled && faceModelStatus === 'loading' && cameraStatus === 'active'}
              className="shadow-2xl"
            />

            {/* Face Mode Toggle & Optional Manual Override */}
            <div className="p-3 rounded-2xl bg-white/[0.02] border border-white/5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAutoFaceEnabled(true);
                    smootherRef.current.reset();
                  }}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-mono transition cursor-pointer ${
                    autoFaceEnabled
                      ? 'bg-[#4ADE80]/20 text-[#4ADE80] border border-[#4ADE80]/40'
                      : 'text-[#8C9AB5] hover:text-[#F4F7FF] border border-white/10'
                  }`}
                >
                  {faceModelStatus === 'loading'
                    ? 'AI Loading...'
                    : faceModelStatus === 'error'
                    ? 'AI Unavailable'
                    : 'Auto AI'}
                </button>
                <span className="text-[11px] font-mono text-[#8C9AB5]">Override:</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['happy', 'sad', 'surprise', 'neutral', 'angry', 'fear', 'disgust'] as EmotionType[]).map(
                  (em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => handleManualFaceOverride(em)}
                      className={`px-2 py-1 rounded-xl text-[11px] font-medium transition cursor-pointer ${
                        !autoFaceEnabled && faceSignal.primaryEmotion === em
                          ? 'bg-[#4F8CFF]/20 text-[#F4F7FF] border border-[#49D6FF]/40 shadow-glow-sm'
                          : 'text-[#8C9AB5] hover:text-[#F4F7FF] hover:bg-white/5'
                      }`}
                    >
                      {EMOTION_CONFIG[em].emoji} {EMOTION_CONFIG[em].label}
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Live Modality Status Badges */}
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center justify-between text-xs">
                <span className="text-[#8C9AB5] flex items-center gap-1.5 font-mono">
                  <Smile size={14} className="text-[#FCD34D]" /> Face
                </span>
                {cameraStatus === 'active' ? (
                  <span className="text-[#4ADE80] font-mono text-[11px]">
                    {autoFaceEnabled
                      ? faceModelStatus === 'ready'
                        ? isFaceDetected
                          ? 'AI Live ✓'
                          : 'No Face'
                        : faceModelStatus === 'loading'
                        ? 'Loading...'
                        : 'Manual'
                      : 'Manual'}
                  </span>
                ) : cameraStatus === 'loading' ? (
                  <span className="text-[#FCD34D] font-mono text-[11px]">Connecting...</span>
                ) : (
                  <span className="text-[#F87171] font-mono text-[11px]">Unavailable</span>
                )}
              </div>

              <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center justify-between text-xs">
                <span className="text-[#8C9AB5] flex items-center gap-1.5 font-mono">
                  <Mic size={14} className="text-[#60A5FA]" /> Voice
                </span>
                {micStatus === 'live' ? (
                  <span className="text-[#4ADE80] font-mono text-[11px] flex items-center gap-1">
                    <Volume2
                      size={12}
                      className={liveVolume >= 0.006 ? 'animate-pulse text-[#49D6FF]' : ''}
                    />
                    {Math.round(Math.min(100, liveVolume * 600))}%
                  </span>
                ) : micStatus === 'connecting' ? (
                  <span className="text-[#FCD34D] font-mono text-[11px]">Connecting...</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMicRetryCount((c) => c + 1)}
                    className="text-[#F87171] hover:underline font-mono text-[11px] cursor-pointer"
                  >
                    Retry Mic
                  </button>
                )}
              </div>

              <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center justify-between text-xs">
                <span className="text-[#8C9AB5] flex items-center gap-1.5 font-mono">
                  <FileText size={14} className="text-[#4ADE80]" /> Text
                </span>
                {speechStatus === 'listening' ? (
                  <span className="text-[#49D6FF] font-mono text-[11px] animate-pulse">
                    Listening...
                  </span>
                ) : (
                  <span className="text-[#8C9AB5] font-mono text-[11px]">Type Mode</span>
                )}
              </div>
            </div>

            {/* Live Automatic Speech Transcript */}
            <div className="p-4 rounded-2xl bg-[#060B18]/70 border border-white/10 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-widest text-[#8C9AB5]">
                  Live Speech-to-Text
                </span>
                <span className="text-[10px] font-mono text-[#49D6FF]">
                  Speak into your mic or type
                </span>
              </div>
              <input
                type="text"
                value={transcript}
                onChange={(e) => {
                  setTranscript(e.target.value);
                  setTextSignal(analyzeTextInRealTime(e.target.value));
                }}
                placeholder="Say something into your microphone or type here..."
                className="w-full bg-transparent border-b border-white/10 pb-1 text-sm font-medium text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition"
              />
            </div>
          </div>

          {/* Right Column: Live Signals & AI Fusion Visual */}
          <div className="lg:col-span-5 space-y-4">
            <GlassCard className="p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-white/5 pb-3">
                <span className="text-xs font-mono uppercase tracking-widest text-[#49D6FF] font-semibold">
                  Live Sensory Signals
                </span>
                <span className="text-[11px] font-mono text-[#4ADE80] bg-[#4ADE80]/10 px-2 py-0.5 rounded-full">
                  Real-time
                </span>
              </div>

              {/* 3 Real-time Live Signal Readings */}
              <div className="space-y-3">
                {/* WHAT I SEE */}
                <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-[#FCD34D]/10 text-[#FCD34D]">
                      <Smile size={16} />
                    </div>
                    <div>
                      <span className="text-[10px] font-mono text-[#8C9AB5] uppercase block">
                        WHAT I SEE · Face {autoFaceEnabled ? '(AI)' : '(Manual)'}
                      </span>
                      <span className="text-sm font-semibold" style={{ color: faceConfig.color }}>
                        {faceConfig.emoji} {faceConfig.label}
                      </span>
                    </div>
                  </div>
                  <span className="text-sm font-mono text-[#F4F7FF] font-medium">
                    {Math.round(faceSignal.confidence * 100)}%
                  </span>
                </div>

                {/* WHAT I HEAR */}
                <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-[#60A5FA]/10 text-[#60A5FA]">
                      <Mic size={16} />
                    </div>
                    <div>
                      <span className="text-[10px] font-mono text-[#8C9AB5] uppercase block">
                        WHAT I HEAR · Voice
                      </span>
                      <span className="text-sm font-semibold" style={{ color: voiceConfig.color }}>
                        {voiceConfig.emoji} {voiceConfig.label}
                      </span>
                    </div>
                  </div>
                  <span className="text-sm font-mono text-[#F4F7FF] font-medium">
                    {Math.round(voiceSignal.confidence * 100)}%
                  </span>
                </div>

                {/* WHAT I READ */}
                <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-[#4ADE80]/10 text-[#4ADE80]">
                      <FileText size={16} />
                    </div>
                    <div>
                      <span className="text-[10px] font-mono text-[#8C9AB5] uppercase block">
                        WHAT I READ · Text
                      </span>
                      <span className="text-sm font-semibold" style={{ color: textConfig.color }}>
                        {textConfig.emoji} {textConfig.label}
                      </span>
                    </div>
                  </div>
                  <span className="text-sm font-mono text-[#F4F7FF] font-medium">
                    {Math.round(textSignal.confidence * 100)}%
                  </span>
                </div>
              </div>

              {/* Dynamic Animated AI Fusion Node */}
              <div className="pt-2">
                <div className="p-4 rounded-2xl bg-gradient-to-r from-[#4F8CFF]/15 via-[#0A1120] to-[#49D6FF]/15 border border-[#4F8CFF]/30 text-center space-y-2 shadow-glow-sm">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-mono text-[#49D6FF] font-semibold tracking-wider">
                    <Sparkles size={15} className="animate-spin text-[#49D6FF]" />
                    <span>✦ AI FUSION</span>
                  </div>
                  <p className="text-xs text-[#8C9AB5]">
                    {faceSignal.primaryEmotion === voiceSignal.primaryEmotion &&
                    voiceSignal.primaryEmotion === textSignal.primaryEmotion
                      ? `Signals agree: Harmonious expression of ${faceConfig.label.toLowerCase()}.`
                      : `Mixed signals detected: Comparing what I see (${faceConfig.label.toLowerCase()}), hear (${voiceConfig.label.toLowerCase()}), and read (${textConfig.label.toLowerCase()}).`}
                  </p>
                </div>
              </div>
            </GlassCard>
          </div>
        </div>

        {/* Back link */}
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
