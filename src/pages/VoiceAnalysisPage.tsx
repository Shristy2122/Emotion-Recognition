import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Mic, ArrowLeft, RefreshCw, Upload, Square, AlertCircle } from 'lucide-react';
import { PageContainer } from '../components/PageContainer';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import { Waveform } from '../components/Waveform';
import {
  analyzeAudioFile,
  computeRmsVolume,
  estimatePitchHz,
  getDistributionFromScores,
  summarizeVoiceSamples,
  VoiceFrameSample,
  VoiceSummaryResult,
} from '../services/realtimeAnalysis';
import { analysisService } from '../services/analysisService';
import { EMOTION_CONFIG } from '../utils/emotionColors';
import { DetailedAnalysisResult } from '../types/emotion';

function getMicErrorMessage(err: unknown): string {
  if (!window.isSecureContext) {
    return 'Microphone access requires HTTPS or localhost. Please open this app via https:// or http://localhost.';
  }
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? (err as { name: string }).name
      : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Microphone permission denied. Click the lock/mic icon in your browser address bar, allow microphone access, and try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No microphone device was found. Please connect a microphone or use Upload Audio.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your microphone is already in use by another app or tab. Close it and try again.';
    case 'SecurityError':
      return 'Microphone access is blocked by browser security settings.';
    default:
      return name
        ? `Could not access microphone (${name}). Please check permissions or use Upload Audio.`
        : 'Could not access your microphone. Please allow microphone permission and try again.';
  }
}

async function requestMicStream(): Promise<MediaStream> {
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
}

export const VoiceAnalysisPage: React.FC = () => {
  const [isRecording, setIsRecording] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [duration, setDuration] = useState(0);
  const [liveLevel, setLiveLevel] = useState(0);
  const [livePitch, setLivePitch] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [result, setResult] = useState<VoiceSummaryResult | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sampleTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recognitionRef = useRef<any>(null);
  const sessionActiveRef = useRef(false);
  const samplesRef = useRef<VoiceFrameSample[]>([]);
  const transcriptRef = useRef('');

  const stopMicCapture = () => {
    sessionActiveRef.current = false;

    if (sampleTimerRef.current !== null) {
      clearInterval(sampleTimerRef.current);
      sampleTimerRef.current = null;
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
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setLiveLevel(0);
    setLivePitch(0);
  };

  useEffect(() => {
    return () => {
      stopMicCapture();
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    if (isRecording) {
      timer = setInterval(() => {
        setDuration((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isRecording]);

  const persistVoiceResult = (summary: VoiceSummaryResult) => {
    const record: DetailedAnalysisResult = {
      id: `rec_voice_${Date.now()}`,
      timestamp: 'Just now',
      createdAt: new Date().toISOString(),
      modality: 'voice',
      primaryEmotion: summary.signal.primaryEmotion,
      isCompound: false,
      confidence: summary.signal.confidence,
      transcript: summary.transcript,
      distribution: getDistributionFromScores(summary.signal.scores),
      signals: { voice: summary.signal },
    };
    analysisService.setCurrentResult(record);
    analysisService.saveResult(record);
  };

  const startSpeechRecognition = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;

    try {
      const recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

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
          transcriptRef.current = combined;
          setLiveTranscript(combined);
        }
      };

      recognition.onerror = (e: any) => {
        console.warn('Voice speech recognition status:', e);
      };

      recognition.onend = () => {
        if (sessionActiveRef.current && recognitionRef.current === recognition) {
          try {
            recognition.start();
          } catch {
            // ignore restart error
          }
        }
      };

      recognition.start();
      recognitionRef.current = recognition;
    } catch (err) {
      console.warn('Speech recognition could not start:', err);
    }
  };

  const handleStartRecording = async () => {
    setErrorMessage(null);
    setUploadedFileName(null);
    setLiveTranscript('');
    transcriptRef.current = '';
    samplesRef.current = [];

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage(getMicErrorMessage(null));
      return;
    }

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextClass) {
      setErrorMessage('Web Audio API is not supported in this browser. Try Chrome, Edge, or Firefox.');
      return;
    }

    sessionActiveRef.current = true;
    setIsConnecting(true);

    // Create & resume AudioContext synchronously inside user click gesture
    try {
      const created = new AudioContextClass();
      audioCtxRef.current = created;
      if (created.state === 'suspended') {
        created.resume().catch(() => {});
      }
    } catch {
      audioCtxRef.current = null;
    }

    try {
      const stream = await requestMicStream();

      if (!sessionActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
          audioCtxRef.current.close().catch(() => {});
          audioCtxRef.current = null;
        }
        return;
      }

      const existingCtx = audioCtxRef.current;
      const activeCtx =
        existingCtx && existingCtx.state !== 'closed'
          ? existingCtx
          : new AudioContextClass();
      audioCtxRef.current = activeCtx;
      if (activeCtx.state === 'suspended') {
        await activeCtx.resume().catch(() => {});
      }

      const analyser = activeCtx.createAnalyser();
      analyser.fftSize = 2048;
      const source = activeCtx.createMediaStreamSource(stream);
      source.connect(analyser);

      const timeData = new Float32Array(analyser.fftSize);
      streamRef.current = stream;
      setDuration(0);
      setIsConnecting(false);
      setIsRecording(true);

      // Start live Speech-to-Text alongside acoustic analysis
      startSpeechRecognition();

      // Reliable interval sampling (~12.5 Hz) even if animation frames throttle
      sampleTimerRef.current = setInterval(() => {
        if (!sessionActiveRef.current || activeCtx.state === 'closed') return;
        analyser.getFloatTimeDomainData(timeData);
        const volume = computeRmsVolume(timeData);
        const pitchHz = volume >= 0.005 ? estimatePitchHz(timeData, activeCtx.sampleRate) : 0;

        setLiveLevel(Math.min(1, volume * 8));
        if (pitchHz > 0) {
          setLivePitch(Math.round(pitchHz));
        }

        samplesRef.current.push({ volume, pitchHz });
      }, 80);
    } catch (err) {
      console.warn('Microphone access error:', err);
      stopMicCapture();
      setIsConnecting(false);
      setIsRecording(false);
      setErrorMessage(getMicErrorMessage(err));
    }
  };

  const handleStopAndAnalyze = () => {
    const capturedSamples = [...samplesRef.current];
    const capturedTranscript = transcriptRef.current;

    setIsConnecting(false);
    setIsRecording(false);
    stopMicCapture();

    const summary = summarizeVoiceSamples(capturedSamples, capturedTranscript);
    if (!summary) {
      setErrorMessage(
        'No microphone sound was detected. Check that your microphone is not muted, speak clearly for 2–3 seconds, and try again (or use Upload Audio).'
      );
      return;
    }

    setResult(summary);
    persistVoiceResult(summary);
  };

  const handleToggleRecord = () => {
    if (!isRecording && !isConnecting) {
      handleStartRecording();
    } else {
      handleStopAndAnalyze();
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    stopMicCapture();
    setIsConnecting(false);
    setIsRecording(false);
    setErrorMessage(null);
    setIsProcessingFile(true);
    setUploadedFileName(file.name);

    try {
      const summary = await analyzeAudioFile(file);
      if (!summary) {
        setErrorMessage(
          'No audible speech was detected in this audio file. Try another clip.'
        );
        return;
      }
      setResult(summary);
      persistVoiceResult(summary);
    } catch (err) {
      console.warn('Audio upload analysis error:', err);
      setErrorMessage(
        'Could not decode this audio file. Try a standard WAV, MP3, OGG, or M4A recording.'
      );
    } finally {
      setIsProcessingFile(false);
    }
  };

  const handleReset = () => {
    stopMicCapture();
    setResult(null);
    setIsConnecting(false);
    setIsRecording(false);
    setDuration(0);
    setUploadedFileName(null);
    setLiveTranscript('');
    transcriptRef.current = '';
    setErrorMessage(null);
    samplesRef.current = [];
  };

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const s = secs % 60;
    return `${mins.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const primaryConfig = result ? EMOTION_CONFIG[result.signal.primaryEmotion] : null;
  const distribution = result ? getDistributionFromScores(result.signal.scores) : [];

  return (
    <PageContainer
      tagline="Single Modality"
      title="Voice Analysis"
      subtitle="Real-time microphone pitch, energy, and spoken-word emotion analysis."
      maxWidth="max-w-4xl"
    >
      <div className="space-y-6">
        <input
          type="file"
          ref={audioInputRef}
          accept="audio/*"
          onChange={handleAudioUpload}
          className="hidden"
        />

        {!result || !primaryConfig ? (
          <GlassCard className="text-center py-14 space-y-6">
            <div className="relative mx-auto w-24 h-24 rounded-3xl bg-white/[0.04] border border-white/10 flex items-center justify-center">
              <Mic
                size={36}
                className={`transition-all ${
                  isRecording ? 'text-[#49D6FF] animate-pulse' : 'text-[#60A5FA]'
                }`}
              />
              {isRecording && (
                <div className="absolute inset-0 rounded-3xl border border-[#49D6FF] animate-ping opacity-25" />
              )}
            </div>

            {/* Live Reactive Waveform Visualization */}
            <Waveform isRecording={isRecording} level={isRecording ? liveLevel : undefined} />

            {/* Live Acoustic Telemetry */}
            {isRecording && (
              <div className="max-w-sm mx-auto space-y-2.5">
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#4F8CFF] to-[#49D6FF] transition-all duration-75"
                    style={{ width: `${Math.round(liveLevel * 100)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-[#8C9AB5]">
                  <span>
                    Mic level:{' '}
                    <strong className="text-[#49D6FF]">{Math.round(liveLevel * 100)}%</strong>
                  </span>
                  <span>
                    Pitch:{' '}
                    <strong className="text-[#F4F7FF]">
                      {livePitch > 0 ? `${livePitch} Hz` : '—'}
                    </strong>
                  </span>
                </div>
                {liveTranscript && (
                  <p className="text-xs text-[#F4F7FF] bg-white/[0.04] border border-white/10 rounded-xl px-3 py-2 text-left">
                    <span className="text-[10px] font-mono uppercase text-[#49D6FF] block mb-0.5">
                      Heard:
                    </span>
                    "{liveTranscript}"
                  </p>
                )}
              </div>
            )}

            {/* Duration and Status */}
            <div className="space-y-1">
              <span className="text-2xl font-mono font-semibold text-[#F4F7FF]">
                {formatDuration(duration)}
              </span>
              <p className="text-xs font-mono text-[#8C9AB5]">
                {isConnecting
                  ? 'Requesting microphone permission...'
                  : isProcessingFile
                  ? 'Decoding & analyzing audio file...'
                  : isRecording
                  ? 'Listening... speak naturally, then click Stop & Analyze'
                  : 'Ready to record'}
              </p>
            </div>

            {/* Error message */}
            {errorMessage && (
              <div className="max-w-md mx-auto p-3 rounded-2xl bg-[#F87171]/10 border border-[#F87171]/30 text-xs text-[#F87171] flex items-center justify-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
              <Button
                size="lg"
                onClick={handleToggleRecord}
                variant={isRecording ? 'secondary' : 'primary'}
                disabled={isProcessingFile}
                className="gap-2 shadow-glow-sm"
              >
                {isConnecting ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" /> Connecting Mic...
                  </>
                ) : isRecording ? (
                  <>
                    <Square size={16} className="text-[#F87171]" /> Stop & Analyze
                  </>
                ) : (
                  <>
                    <Mic size={16} /> Start Recording
                  </>
                )}
              </Button>
              <Button
                variant="ghost"
                size="lg"
                className="gap-2"
                disabled={isRecording || isConnecting || isProcessingFile}
                onClick={() => audioInputRef.current?.click()}
              >
                <Upload size={16} /> Upload Audio
              </Button>
            </div>
          </GlassCard>
        ) : (
          /* Real Voice Results State */
          <div className="space-y-6">
            {/* Current Emotion Card */}
            <GlassCard className="text-center py-10 space-y-4">
              <span className="text-xs font-mono uppercase tracking-widest text-[#8C9AB5]">
                Detected Vocal Emotion
              </span>
              {uploadedFileName && (
                <p className="text-xs font-mono text-[#49D6FF]">
                  Source: {uploadedFileName}
                </p>
              )}
              <div className="text-6xl">{primaryConfig.emoji}</div>
              <h2 className="text-3xl font-extrabold" style={{ color: primaryConfig.color }}>
                {primaryConfig.label}
              </h2>
              <div
                className="inline-block px-4 py-1.5 rounded-full font-mono text-sm font-semibold border"
                style={{
                  backgroundColor: `${primaryConfig.color}20`,
                  borderColor: `${primaryConfig.color}50`,
                  color: primaryConfig.color,
                }}
              >
                {Math.round(result.signal.confidence * 100)}% Confidence
              </div>
              {result.transcript && (
                <p className="text-xs text-[#F4F7FF] max-w-md mx-auto pt-1">
                  "{result.transcript}"
                </p>
              )}
              <div className="flex flex-wrap items-center justify-center gap-4 pt-2 text-[11px] font-mono text-[#8C9AB5]">
                <span>
                  Avg Pitch:{' '}
                  <strong className="text-[#F4F7FF]">
                    {result.avgPitchHz > 0 ? `${Math.round(result.avgPitchHz)} Hz` : 'N/A'}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Pitch Variation:{' '}
                  <strong className="text-[#F4F7FF]">
                    ±{Math.round(result.pitchStdHz)} Hz
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Energy:{' '}
                  <strong className="text-[#F4F7FF]">
                    {Math.round(Math.min(100, result.avgVolume * 600))}%
                  </strong>
                </span>
              </div>
              {result.signal.explanationCue && (
                <p className="text-xs text-[#8C9AB5] max-w-lg mx-auto">
                  {result.signal.explanationCue}
                </p>
              )}
            </GlassCard>

            {/* Real Distribution */}
            <GlassCard className="space-y-4">
              <h4 className="text-xs font-mono uppercase tracking-wider text-[#8C9AB5]">
                Acoustic Emotion Distribution
              </h4>
              <div className="space-y-3">
                {distribution.map((item) => {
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
