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

export const VoiceAnalysisPage: React.FC = () => {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [duration, setDuration] = useState(0);
  const [liveLevel, setLiveLevel] = useState(0);
  const [result, setResult] = useState<VoiceSummaryResult | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const samplesRef = useRef<VoiceFrameSample[]>([]);

  const stopMicCapture = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setLiveLevel(0);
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
      distribution: getDistributionFromScores(summary.signal.scores),
      signals: { voice: summary.signal },
    };
    analysisService.setCurrentResult(record);
    analysisService.saveResult(record);
  };

  const handleStartRecording = async () => {
    setErrorMessage(null);
    setUploadedFileName(null);
    samplesRef.current = [];

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage(
        'Microphone access requires HTTPS or localhost in a supported browser.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if (!AudioContextClass) {
        stream.getTracks().forEach((t) => t.stop());
        setErrorMessage('Web Audio API is not supported in this browser.');
        return;
      }

      const audioCtx = new AudioContextClass();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      const source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);

      const timeData = new Float32Array(analyser.fftSize);
      streamRef.current = stream;
      audioCtxRef.current = audioCtx;
      setDuration(0);
      setIsRecording(true);

      let lastSampleTime = 0;
      const captureLoop = (ts: number) => {
        analyser.getFloatTimeDomainData(timeData);
        const volume = computeRmsVolume(timeData);
        setLiveLevel(Math.min(1, volume * 4));

        // Sample acoustics ~10 times per second
        if (ts - lastSampleTime >= 100) {
          lastSampleTime = ts;
          const pitchHz = volume >= 0.02 ? estimatePitchHz(timeData, audioCtx.sampleRate) : 0;
          samplesRef.current.push({ volume, pitchHz });
        }

        rafRef.current = requestAnimationFrame(captureLoop);
      };

      rafRef.current = requestAnimationFrame(captureLoop);
    } catch (err) {
      console.warn('Microphone access error:', err);
      setErrorMessage(
        'Could not access your microphone. Please allow microphone permission and try again.'
      );
    }
  };

  const handleStopAndAnalyze = () => {
    setIsRecording(false);
    stopMicCapture();

    const summary = summarizeVoiceSamples(samplesRef.current);
    if (!summary) {
      setErrorMessage(
        'No clear speech was detected. Please speak into your microphone for a few seconds and try again.'
      );
      return;
    }

    setResult(summary);
    persistVoiceResult(summary);
  };

  const handleToggleRecord = () => {
    if (!isRecording) {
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
    setIsRecording(false);
    setDuration(0);
    setUploadedFileName(null);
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
      subtitle="Real-time microphone pitch & energy analysis (works on uploaded audio too)."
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

            {/* Waveform Visualization */}
            <Waveform isRecording={isRecording} />

            {/* Live Input Level Bar */}
            {isRecording && (
              <div className="max-w-xs mx-auto space-y-1">
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#4F8CFF] to-[#49D6FF] transition-all duration-75"
                    style={{ width: `${Math.round(liveLevel * 100)}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono text-[#8C9AB5]">
                  Live mic energy: {Math.round(liveLevel * 100)}%
                </span>
              </div>
            )}

            {/* Duration and Status */}
            <div className="space-y-1">
              <span className="text-2xl font-mono font-semibold text-[#F4F7FF]">
                {formatDuration(duration)}
              </span>
              <p className="text-xs font-mono text-[#8C9AB5]">
                {isProcessingFile
                  ? 'Decoding & analyzing audio file...'
                  : isRecording
                  ? 'Listening... speak naturally, then stop to analyze'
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
                {isRecording ? (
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
                disabled={isRecording || isProcessingFile}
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
                    {Math.round(Math.min(100, result.avgVolume * 300))}%
                  </strong>
                </span>
              </div>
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
