import React from 'react';

interface WaveformProps {
  isRecording?: boolean;
  barCount?: number;
  level?: number; // optional normalized live audio level (0..1)
  className?: string;
}

export const Waveform: React.FC<WaveformProps> = ({
  isRecording = false,
  barCount = 28,
  level,
  className = '',
}) => {
  const bars = Array.from({ length: barCount }, (_, i) => i);
  const center = (barCount - 1) / 2;

  return (
    <div
      className={`flex items-center justify-center gap-1.5 h-16 w-full max-w-md mx-auto py-2 ${className}`}
      aria-label="Audio Waveform"
    >
      {bars.map((bar) => {
        const baseHeight = ((bar * 17) % 24) + 12; // 12px to 36px
        const activeHeight = ((bar * 31) % 48) + 16; // 16px to 64px

        let barHeight = baseHeight * 0.4;
        if (isRecording) {
          if (typeof level === 'number') {
            const distFromCenter = Math.abs(bar - center) / (center || 1);
            const shape = Math.max(0.25, 1 - distFromCenter * 0.75);
            const ripple = 0.7 + ((bar * 13) % 6) * 0.08;
            barHeight = Math.max(8, Math.min(60, 8 + level * 58 * shape * ripple));
          } else {
            barHeight = activeHeight;
          }
        }

        return (
          <div
            key={bar}
            className={`w-1 rounded-full ${
              typeof level === 'number' ? 'transition-all duration-75' : 'transition-all duration-300'
            } ${
              isRecording
                ? `bg-gradient-to-t from-[#4F8CFF] to-[#49D6FF] ${typeof level === 'number' ? '' : 'animate-pulse'}`
                : 'bg-white/15'
            }`}
            style={{
              height: `${Math.round(barHeight)}px`,
              animationDelay: typeof level === 'number' ? undefined : `${(bar * 45) % 800}ms`,
              animationDuration: isRecording && typeof level !== 'number' ? '650ms' : undefined,
            }}
          />
        );
      })}
    </div>
  );
};
