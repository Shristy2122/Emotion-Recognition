import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, RefreshCw, Sparkles } from 'lucide-react';
import { PageContainer } from '../components/PageContainer';
import { GlassCard } from '../components/GlassCard';
import { Button } from '../components/Button';
import {
  analyzeTextInRealTime,
  getDistributionFromScores,
} from '../services/realtimeAnalysis';
import { analysisService } from '../services/analysisService';
import { EMOTION_CONFIG } from '../utils/emotionColors';
import { DetailedAnalysisResult, ModalitySignal } from '../types/emotion';

export const TextAnalysisPage: React.FC = () => {
  const [text, setText] = useState('');
  const [result, setResult] = useState<ModalitySignal | null>(null);

  const handleAnalyze = () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const signal = analyzeTextInRealTime(trimmed);
    setResult(signal);

    const distribution = getDistributionFromScores(signal.scores);
    const record: DetailedAnalysisResult = {
      id: `rec_text_${Date.now()}`,
      timestamp: 'Just now',
      createdAt: new Date().toISOString(),
      modality: 'text',
      primaryEmotion: signal.primaryEmotion,
      isCompound: false,
      confidence: signal.confidence,
      transcript: trimmed,
      distribution,
      signals: { text: signal },
    };
    analysisService.setCurrentResult(record);
    analysisService.saveResult(record);
  };

  const handleReset = () => {
    setResult(null);
    setText('');
  };

  const primaryConfig = result ? EMOTION_CONFIG[result.primaryEmotion] : null;
  const distribution = result ? getDistributionFromScores(result.scores) : [];

  return (
    <PageContainer
      tagline="Single Modality"
      title="Text Analysis"
      subtitle="Tell us what was said — supports English & Hinglish with negation awareness."
      maxWidth="max-w-4xl"
    >
      <div className="space-y-6">
        {!result || !primaryConfig ? (
          <GlassCard className="space-y-4">
            <textarea
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder='Try: "I am so excited about today!" or "I am not happy anymore" or "I feel happy but a little sad"'
              className="w-full bg-[#060B18]/70 border border-white/10 rounded-2xl p-5 text-sm text-[#F4F7FF] placeholder-[#8C9AB5]/40 focus:outline-none focus:border-[#4F8CFF] transition resize-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <span className="text-xs font-mono text-[#8C9AB5]">
                {text.length} characters
              </span>

              <Button
                size="md"
                onClick={handleAnalyze}
                disabled={!text.trim()}
                className="shadow-glow-sm"
              >
                <Sparkles size={16} /> Analyze Emotion ✦
              </Button>
            </div>
          </GlassCard>
        ) : (
          /* Real Text Results State */
          <div className="space-y-6">
            {/* Current Emotion Card */}
            <GlassCard className="text-center py-10 space-y-4">
              <span className="text-xs font-mono uppercase tracking-widest text-[#8C9AB5]">
                Detected Text Emotion
              </span>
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
                {Math.round(result.confidence * 100)}% Confidence
              </div>
              {result.explanationCue && (
                <p className="text-xs text-[#8C9AB5] max-w-lg mx-auto pt-1">
                  {result.explanationCue}
                </p>
              )}
            </GlassCard>

            {/* Real Distribution */}
            <GlassCard className="space-y-4">
              <h4 className="text-xs font-mono uppercase tracking-wider text-[#8C9AB5]">
                Emotional Meaning Breakdown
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
                <RefreshCw size={16} /> Analyze Another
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
