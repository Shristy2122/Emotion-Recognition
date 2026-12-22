import { EmotionType, ModalitySignal } from '../types/emotion';
import { EMOTION_CONFIG } from '../utils/emotionColors';

const FACE_API_SCRIPT_URL =
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.14/dist/face-api.js';
const FACE_API_MODEL_URLS = [
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.14/model/',
  'https://vladmandic.github.io/face-api/model/',
];

type FaceApiExpressions = Record<
  'neutral' | 'happy' | 'sad' | 'angry' | 'fearful' | 'disgusted' | 'surprised',
  number
>;

interface FaceApiDetection {
  detection: {
    score: number;
    box: { x: number; y: number; width: number; height: number };
  };
  expressions: FaceApiExpressions;
}

interface FaceApiGlobal {
  nets: {
    tinyFaceDetector: {
      isLoaded: boolean;
      loadFromUri: (uri: string) => Promise<void>;
    };
    faceExpressionNet: {
      isLoaded: boolean;
      loadFromUri: (uri: string) => Promise<void>;
    };
  };
  TinyFaceDetectorOptions: new (opts?: {
    inputSize?: number;
    scoreThreshold?: number;
  }) => unknown;
  detectSingleFace: (
    input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    options?: unknown
  ) => {
    withFaceExpressions: () => Promise<FaceApiDetection | undefined>;
  };
}

declare global {
  interface Window {
    faceapi?: FaceApiGlobal;
  }
}

export interface FaceEmotionResult {
  signal: ModalitySignal;
  detectionScore: number;
  topScores: Array<{ emotion: EmotionType; percentage: number }>;
}

const EXPRESSION_TO_EMOTION: Array<[keyof FaceApiExpressions, EmotionType]> = [
  ['happy', 'happy'],
  ['sad', 'sad'],
  ['angry', 'angry'],
  ['fearful', 'fear'],
  ['surprised', 'surprise'],
  ['disgusted', 'disgust'],
  ['neutral', 'neutral'],
];

let scriptLoadPromise: Promise<FaceApiGlobal> | null = null;
let modelLoadPromise: Promise<FaceApiGlobal> | null = null;

function loadFaceApiScript(): Promise<FaceApiGlobal> {
  if (window.faceapi) {
    return Promise.resolve(window.faceapi);
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<FaceApiGlobal>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-emotia-faceapi="true"]'
    );
    if (existing) {
      existing.addEventListener('load', () => {
        if (window.faceapi) resolve(window.faceapi);
        else reject(new Error('face-api loaded but global object was missing.'));
      });
      existing.addEventListener('error', () =>
        reject(new Error('Failed to load face-api script from CDN.'))
      );
      return;
    }

    const script = document.createElement('script');
    script.src = FACE_API_SCRIPT_URL;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.dataset.emotiaFaceapi = 'true';
    script.onload = () => {
      if (window.faceapi) {
        resolve(window.faceapi);
      } else {
        scriptLoadPromise = null;
        reject(new Error('face-api loaded but window.faceapi is undefined.'));
      }
    };
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error('Could not load facial emotion model script. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

export function loadFaceEmotionModels(): Promise<FaceApiGlobal> {
  if (
    window.faceapi &&
    window.faceapi.nets.tinyFaceDetector.isLoaded &&
    window.faceapi.nets.faceExpressionNet.isLoaded
  ) {
    return Promise.resolve(window.faceapi);
  }
  if (modelLoadPromise) {
    return modelLoadPromise;
  }

  modelLoadPromise = (async () => {
    const faceapi = await loadFaceApiScript();
    let lastError: unknown = null;

    for (const modelUrl of FACE_API_MODEL_URLS) {
      try {
        await Promise.all([
          faceapi.nets.tinyFaceDetector.isLoaded
            ? Promise.resolve()
            : faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
          faceapi.nets.faceExpressionNet.isLoaded
            ? Promise.resolve()
            : faceapi.nets.faceExpressionNet.loadFromUri(modelUrl),
        ]);
        return faceapi;
      } catch (err) {
        lastError = err;
        console.warn(`Failed loading face-api models from ${modelUrl}:`, err);
      }
    }

    modelLoadPromise = null;
    throw lastError || new Error('Failed to load facial expression models.');
  })();

  return modelLoadPromise;
}

function buildScoresFromExpressions(
  expressions: FaceApiExpressions
): Record<EmotionType, number> {
  const raw: Record<EmotionType, number> = {
    happy: 0,
    sad: 0,
    angry: 0,
    fear: 0,
    surprise: 0,
    disgust: 0,
    neutral: 0,
  };

  let sum = 0;
  for (const [srcKey, targetKey] of EXPRESSION_TO_EMOTION) {
    const value = Math.max(0, Number(expressions[srcKey] ?? 0));
    raw[targetKey] = value;
    sum += value;
  }

  if (sum <= 0) {
    raw.neutral = 1;
    return raw;
  }

  for (const [, targetKey] of EXPRESSION_TO_EMOTION) {
    raw[targetKey] = raw[targetKey] / sum;
  }
  return raw;
}

export function scoresToResult(
  scores: Record<EmotionType, number>,
  detectionScore = 1
): FaceEmotionResult {
  const entries = (Object.entries(scores) as [EmotionType, number][]).sort(
    (a, b) => b[1] - a[1]
  );

  const [primaryEmotion, primaryScore] = entries[0];
  const [secondaryEmotion, secondaryScore] = entries[1];

  // Build rounded integer percentages summing to 100
  const topScores = entries
    .map(([emotion, score]) => ({
      emotion,
      percentage: Math.round(score * 100),
    }))
    .filter((item) => item.percentage > 0);

  if (topScores.length > 0) {
    const pctSum = topScores.reduce((acc, item) => acc + item.percentage, 0);
    if (pctSum !== 100) {
      topScores[0].percentage = Math.max(0, topScores[0].percentage + (100 - pctSum));
    }
  }

  const normalizedScores: Record<EmotionType, number> = {
    happy: parseFloat(scores.happy.toFixed(3)),
    sad: parseFloat(scores.sad.toFixed(3)),
    angry: parseFloat(scores.angry.toFixed(3)),
    fear: parseFloat(scores.fear.toFixed(3)),
    surprise: parseFloat(scores.surprise.toFixed(3)),
    disgust: parseFloat(scores.disgust.toFixed(3)),
    neutral: parseFloat(scores.neutral.toFixed(3)),
  };

  const secondaryNote =
    secondaryScore >= 0.15
      ? ` with secondary ${EMOTION_CONFIG[secondaryEmotion].label.toLowerCase()} cues (${Math.round(
          secondaryScore * 100
        )}%)`
      : '';

  return {
    signal: {
      modality: 'face',
      primaryEmotion,
      confidence: parseFloat(primaryScore.toFixed(3)),
      scores: normalizedScores,
      explanationCue: `Facial expression analysis detects ${EMOTION_CONFIG[
        primaryEmotion
      ].label.toLowerCase()} (${Math.round(primaryScore * 100)}%)${secondaryNote}.`,
    },
    detectionScore,
    topScores,
  };
}

/**
 * Exponential moving average smoother to prevent frame-to-frame jitter on live video
 */
export class ExpressionSmoother {
  private smoothed: Record<EmotionType, number> | null = null;
  private readonly alpha: number;

  constructor(alpha = 0.38) {
    this.alpha = alpha;
  }

  update(rawScores: Record<EmotionType, number>): Record<EmotionType, number> {
    if (!this.smoothed) {
      this.smoothed = { ...rawScores };
      return { ...this.smoothed };
    }

    const next: Record<EmotionType, number> = {
      happy: 0,
      sad: 0,
      angry: 0,
      fear: 0,
      surprise: 0,
      disgust: 0,
      neutral: 0,
    };

    let sum = 0;
    for (const emotion of Object.keys(next) as EmotionType[]) {
      const value = this.alpha * rawScores[emotion] + (1 - this.alpha) * this.smoothed[emotion];
      next[emotion] = value;
      sum += value;
    }

    if (sum > 0) {
      for (const emotion of Object.keys(next) as EmotionType[]) {
        next[emotion] /= sum;
      }
    }

    this.smoothed = next;
    return { ...next };
  }

  reset(): void {
    this.smoothed = null;
  }
}

export async function detectFaceEmotion(
  input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  options?: {
    inputSize?: number;
    scoreThreshold?: number;
    smoother?: ExpressionSmoother;
  }
): Promise<FaceEmotionResult | null> {
  if (input instanceof HTMLVideoElement) {
    if (input.readyState < 2 || input.videoWidth === 0 || input.videoHeight === 0) {
      return null;
    }
  }
  if (input instanceof HTMLImageElement) {
    if (!input.complete || input.naturalWidth === 0) {
      return null;
    }
  }

  const faceapi = await loadFaceEmotionModels();
  const detectorOptions = new faceapi.TinyFaceDetectorOptions({
    inputSize: options?.inputSize ?? 320,
    scoreThreshold: options?.scoreThreshold ?? 0.4,
  });

  const detection = await faceapi
    .detectSingleFace(input, detectorOptions)
    .withFaceExpressions();

  if (!detection) {
    return null;
  }

  const rawScores = buildScoresFromExpressions(detection.expressions);
  const finalScores = options?.smoother ? options.smoother.update(rawScores) : rawScores;
  return scoresToResult(finalScores, detection.detection.score);
}
