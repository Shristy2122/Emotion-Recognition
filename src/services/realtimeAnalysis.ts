import { EmotionType, ModalitySignal, DetailedAnalysisResult } from '../types/emotion';
import { evaluateSignalAlignment, generateExplainableInsight } from '../utils/analysisHelpers';
import { EMOTION_CONFIG } from '../utils/emotionColors';

// Emotion keyword lexicon supporting English and Hindi/Hinglish
const EMOTION_LEXICON: Record<EmotionType, string[]> = {
  happy: [
    'happy', 'happiness', 'smile', 'smiling', 'smiled', 'great', 'awesome', 'good',
    'love', 'loved', 'loving', 'glad', 'excited', 'exciting', 'excitement', 'joy',
    'joyful', 'wonderful', 'best', 'fantastic', 'amazing', 'laugh', 'laughing',
    'laughed', 'cheerful', 'delighted', 'pleased', 'positive', 'grateful', 'thankful',
    'proud', 'blessed', 'fun', 'enjoy', 'enjoyed', 'enjoying', 'yay', 'brilliant',
    'sweet', 'nice', 'lovely', 'superb', 'thrilled', 'ecstatic', 'content', 'hopeful',
    'khush', 'khushi', 'badhiya', 'acha', 'achha', 'mast', 'shandar', 'sukoon', 'muskaan',
    'maza', 'pyar', 'pyaar',
  ],
  sad: [
    'sad', 'sadness', 'unhappy', 'cry', 'crying', 'cried', 'down', 'depressed',
    'depression', 'grief', 'sorrow', 'miss', 'missing', 'missed', 'lonely', 'alone',
    'bad', 'hurt', 'hurting', 'pain', 'painful', 'broken', 'heartbroken', 'lost',
    'tears', 'melancholy', 'regret', 'gloomy', 'miserable', 'hopeless', 'empty',
    'tired', 'exhausted', 'disappointed', 'disappointing', 'upset', 'sorry', 'grieving',
    'terrible', 'awful', 'worst', 'failing', 'failed', 'helpless', 'sigh',
    'udaas', 'dukh', 'dukhi', 'dard', 'rona', 'chinta', 'afsos', 'tanha', 'pareshan',
    'bura', 'toota',
  ],
  angry: [
    'angry', 'anger', 'mad', 'furious', 'hate', 'hated', 'hating', 'annoyed',
    'annoying', 'irritated', 'irritating', 'rage', 'frustrated', 'frustrating',
    'shouting', 'scream', 'screaming', 'temper', 'unfair', 'stupid', 'idiot',
    'ridiculous', 'outraged', 'livid', 'pissed', 'bitter', 'resent', 'hostile',
    'gussa', 'krodh', 'irritate', 'bakwas', 'naraz', 'chidh',
  ],
  fear: [
    'fear', 'afraid', 'scared', 'terrified', 'nervous', 'anxious', 'anxiety',
    'panic', 'panicking', 'horrified', 'threatened', 'frightened', 'worried', 'worry',
    'dread', 'stress', 'stressed', 'stressful', 'uneasy', 'tense', 'paranoid',
    'phobia', 'shaky', 'trembling', 'darr', 'dar', 'ghabrahat', 'ghabra', 'khauf',
  ],
  surprise: [
    'surprise', 'surprised', 'surprising', 'wow', 'omg', 'shock', 'shocked',
    'shocking', 'amazed', 'astonished', 'unbelievable', 'incredible', 'whoa',
    'unexpected', 'suddenly', 'speechless', 'stunned', 'startled', 'really',
    'arrey', 'arre', 'hairan', 'chaunk',
  ],
  disgust: [
    'disgust', 'disgusted', 'disgusting', 'gross', 'nasty', 'sick', 'sickening',
    'revolting', 'repulsive', 'yuck', 'ew', 'eww', 'filthy', 'vile', 'pathetic',
    'awful', 'horrible', 'rotten', 'cheeh', 'ghin', 'ganda',
  ],
  neutral: [
    'okay', 'ok', 'fine', 'normal', 'calm', 'regular', 'standard', 'average',
    'routine', 'neutral', 'usual', 'ordinary', 'meh', 'alright', 'whatever',
    'thik', 'theek', 'sahi', 'shant',
  ],
};

// Multi-word phrase patterns for stronger accuracy
const EMOTION_PHRASES: Array<{ phrase: string; emotion: EmotionType; weight: number }> = [
  { phrase: 'not happy', emotion: 'sad', weight: 0.75 },
  { phrase: 'not good', emotion: 'sad', weight: 0.65 },
  { phrase: 'not okay', emotion: 'sad', weight: 0.7 },
  { phrase: 'not ok', emotion: 'sad', weight: 0.7 },
  { phrase: 'not fine', emotion: 'sad', weight: 0.7 },
  { phrase: 'not great', emotion: 'sad', weight: 0.6 },
  { phrase: 'feel down', emotion: 'sad', weight: 0.7 },
  { phrase: 'feeling down', emotion: 'sad', weight: 0.7 },
  { phrase: 'fed up', emotion: 'angry', weight: 0.8 },
  { phrase: 'pissed off', emotion: 'angry', weight: 0.85 },
  { phrase: 'give up', emotion: 'sad', weight: 0.75 },
  { phrase: 'cant wait', emotion: 'happy', weight: 0.7 },
  { phrase: 'so proud', emotion: 'happy', weight: 0.75 },
  { phrase: 'thank you', emotion: 'happy', weight: 0.55 },
  { phrase: 'no way', emotion: 'surprise', weight: 0.65 },
  { phrase: 'oh my god', emotion: 'surprise', weight: 0.75 },
  { phrase: 'freaked out', emotion: 'fear', weight: 0.75 },
  { phrase: 'scared to death', emotion: 'fear', weight: 0.85 },
  { phrase: 'broke up', emotion: 'sad', weight: 0.75 },
  { phrase: 'not bad', emotion: 'happy', weight: 0.45 },
  { phrase: 'not sad', emotion: 'neutral', weight: 0.55 },
  { phrase: 'not angry', emotion: 'neutral', weight: 0.55 },
  { phrase: 'not afraid', emotion: 'neutral', weight: 0.55 },
  { phrase: 'not scared', emotion: 'neutral', weight: 0.55 },
];

const NEGATORS = new Set([
  'not', 'no', 'never', 'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt',
  'werent', 'cant', 'cannot', 'wont', 'wouldnt', 'shouldnt', 'hardly', 'barely',
  'without', 'nahi', 'nhi', 'mat',
]);

const INTENSIFIERS = new Set([
  'very', 'really', 'so', 'super', 'extremely', 'deeply', 'totally', 'completely',
  'absolutely', 'too', 'incredibly', 'truly', 'utterly', 'bahut', 'bohot', 'zyada',
]);

const CONTRAST_WORDS = new Set(['but', 'however', 'though', 'although', 'yet', 'lekin', 'par']);

const NEGATED_FLIP: Partial<Record<EmotionType, EmotionType>> = {
  happy: 'sad',
  sad: 'neutral',
  angry: 'neutral',
  fear: 'neutral',
  disgust: 'neutral',
  surprise: 'neutral',
  neutral: 'sad',
};

const ALL_EMOTIONS: EmotionType[] = [
  'happy',
  'sad',
  'angry',
  'fear',
  'surprise',
  'disgust',
  'neutral',
];

function createEmptyScores(base = 0): Record<EmotionType, number> {
  return {
    happy: base,
    sad: base,
    angry: base,
    fear: base,
    surprise: base,
    disgust: base,
    neutral: base,
  };
}

function normalizePercentages(scores: Record<EmotionType, number>): Array<{ emotion: EmotionType; percentage: number }> {
  const entries = (Object.entries(scores) as [EmotionType, number][])
    .filter(([, val]) => val > 0)
    .sort((a, b) => b[1] - a[1]);

  const sum = entries.reduce((acc, [, val]) => acc + val, 0);
  if (sum <= 0 || entries.length === 0) {
    return [{ emotion: 'neutral', percentage: 100 }];
  }

  const pcts = entries
    .map(([emotion, val]) => ({
      emotion,
      percentage: Math.round((val / sum) * 100),
    }))
    .filter((item) => item.percentage > 0);

  if (pcts.length > 0) {
    const pctSum = pcts.reduce((acc, item) => acc + item.percentage, 0);
    if (pctSum !== 100) {
      pcts[0].percentage = Math.max(0, pcts[0].percentage + (100 - pctSum));
    }
  }

  return pcts;
}

export function getDistributionFromScores(
  scores: Record<EmotionType, number>
): Array<{ emotion: EmotionType; percentage: number }> {
  return normalizePercentages(scores);
}

/**
 * Real-time negation-, intensifier-, and phrase-aware text emotion analyzer
 */
export function analyzeTextInRealTime(text: string): ModalitySignal {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      modality: 'text',
      primaryEmotion: 'neutral',
      confidence: 0.5,
      scores: {
        happy: 0.04,
        sad: 0.04,
        angry: 0.02,
        fear: 0.02,
        surprise: 0.02,
        disgust: 0.01,
        neutral: 0.85,
      },
      explanationCue: 'Speak into your microphone or type a message to analyze emotional tone.',
    };
  }

  // Normalize contractions so negators like "don't", "can't", "isn't" stay intact as single tokens
  const clean = trimmed
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = clean.split(' ').filter(Boolean);
  const scores = createEmptyScores(0.02);
  scores.neutral = 0.08;

  const matchedCues: string[] = [];
  const consumedIndices = new Set<number>();

  // 1. Check multi-word phrases first
  for (const { phrase, emotion, weight } of EMOTION_PHRASES) {
    const pTokens = phrase.split(' ');
    for (let i = 0; i <= words.length - pTokens.length; i++) {
      let match = true;
      for (let j = 0; j < pTokens.length; j++) {
        if (words[i + j] !== pTokens[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        scores[emotion] += weight;
        matchedCues.push(`"${phrase}"`);
        for (let j = 0; j < pTokens.length; j++) {
          consumedIndices.add(i + j);
        }
      }
    }
  }

  // 2. Check individual words with negation, intensifier, and contrast weighting
  let contrastBoost = 1.0;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (CONTRAST_WORDS.has(word)) {
      contrastBoost = 1.25;
      continue;
    }
    if (consumedIndices.has(i)) continue;

    // Look back up to 2 words for negator or intensifier
    const prev1 = i >= 1 ? words[i - 1] : '';
    const prev2 = i >= 2 ? words[i - 2] : '';
    const isNegated = NEGATORS.has(prev1) || NEGATORS.has(prev2);
    const isIntensified = INTENSIFIERS.has(prev1) || INTENSIFIERS.has(prev2);

    // Avoid counting standalone "really" as surprise when used as an intensifier before another word
    if (word === 'really' && i + 1 < words.length) {
      continue;
    }

    for (const emotion of ALL_EMOTIONS) {
      if (EMOTION_LEXICON[emotion].includes(word)) {
        const baseWeight = (emotion === 'neutral' ? 0.35 : 0.5) * contrastBoost;
        const weight = isIntensified ? baseWeight * 1.45 : baseWeight;

        if (isNegated) {
          const flipped = NEGATED_FLIP[emotion] ?? 'neutral';
          scores[flipped] += weight * 0.9;
          matchedCues.push(`"not ${word}"`);
        } else {
          scores[emotion] += weight;
          matchedCues.push(`"${word}"`);
        }
        break;
      }
    }
  }

  // 3. Punctuation signals
  const exclamations = (trimmed.match(/!/g) || []).length;
  if (exclamations >= 1 && matchedCues.length > 0) {
    // Boost top non-neutral emotion slightly
    const topNonNeutral = ALL_EMOTIONS.filter((e) => e !== 'neutral').sort(
      (a, b) => scores[b] - scores[a]
    )[0];
    if (scores[topNonNeutral] > 0.1) {
      scores[topNonNeutral] += Math.min(0.25, exclamations * 0.1);
    }
  }

  // If no emotion keywords matched at all, classify honestly as neutral
  const hasCue = matchedCues.length > 0;
  if (!hasCue) {
    return {
      modality: 'text',
      primaryEmotion: 'neutral',
      confidence: 0.72,
      scores: {
        happy: 0.06,
        sad: 0.06,
        angry: 0.03,
        fear: 0.03,
        surprise: 0.04,
        disgust: 0.02,
        neutral: 0.76,
      },
      explanationCue: 'No strong emotional keywords were found, so the wording reads as neutral.',
    };
  }

  // Normalize probability scores
  const sum = ALL_EMOTIONS.reduce((acc, e) => acc + scores[e], 0) || 1;
  const normalized = createEmptyScores(0);
  let primaryEmotion: EmotionType = 'neutral';
  let maxVal = -1;

  for (const emotion of ALL_EMOTIONS) {
    const prob = scores[emotion] / sum;
    normalized[emotion] = parseFloat(prob.toFixed(3));
    if (prob > maxVal) {
      maxVal = prob;
      primaryEmotion = emotion;
    }
  }

  const confidence = parseFloat(Math.min(0.96, Math.max(0.45, maxVal)).toFixed(3));
  const cueSample = Array.from(new Set(matchedCues)).slice(0, 3).join(', ');

  return {
    modality: 'text',
    primaryEmotion,
    confidence,
    scores: normalized,
    explanationCue: `Key cues (${cueSample}) point most strongly to ${EMOTION_CONFIG[
      primaryEmotion
    ].label.toLowerCase()}.`,
  };
}

/**
 * Estimate fundamental vocal pitch (F0) in Hz using normalized autocorrelation.
 * Much more accurate for human speech than picking a single FFT magnitude bin.
 */
export function estimatePitchHz(buffer: Float32Array, sampleRate: number): number {
  const size = buffer.length;
  const rms = computeRmsVolume(buffer);
  if (rms < 0.005) return 0; // silence / noise floor

  // Remove DC offset so laptop mic bias doesn't skew autocorrelation
  let mean = 0;
  for (let i = 0; i < size; i++) {
    mean += buffer[i];
  }
  mean /= size;

  // Human speech fundamental frequency range: 75 Hz to 400 Hz
  const minLag = Math.floor(sampleRate / 400);
  const maxLag = Math.min(Math.floor(sampleRate / 75), Math.floor(size / 2));
  const windowLen = size - maxLag;
  if (windowLen <= 0) return 0;

  let energy0 = 0;
  for (let i = 0; i < windowLen; i++) {
    const v = buffer[i] - mean;
    energy0 += v * v;
  }
  if (energy0 <= 0) return 0;

  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let energyLag = 0;
    for (let i = 0; i < windowLen; i++) {
      const a = buffer[i] - mean;
      const b = buffer[i + lag] - mean;
      corr += a * b;
      energyLag += b * b;
    }
    const denom = Math.sqrt(energy0 * energyLag);
    const normalizedCorr = denom > 0 ? corr / denom : 0;
    if (normalizedCorr > bestCorr) {
      bestCorr = normalizedCorr;
      bestLag = lag;
    }
  }

  // Accept periodic voiced frames while rejecting broadband noise
  if (bestLag > 0 && bestCorr > 0.28) {
    return sampleRate / bestLag;
  }
  return 0;
}

export function computeRmsVolume(buffer: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    sum += buffer[i] * buffer[i];
  }
  return Math.sqrt(sum / buffer.length);
}

export interface VoiceFrameSample {
  volume: number; // RMS 0..1
  pitchHz: number; // 0 if unvoiced
}

/**
 * Classifies emotion from acoustic features (RMS volume and pitch variability).
 * Uses pitch *variation* rather than absolute Hz thresholds so higher-pitched voices
 * (e.g., women or younger speakers) are not falsely classified as "Happy".
 */
export function analyzeAcousticsInRealTime(
  volume: number,
  pitchHz: number,
  pitchStdHz = 0
): ModalitySignal {
  const scores = createEmptyScores(0.04);

  if (volume < 0.005) {
    scores.neutral = 0.76;
    scores.sad = 0.07;
    scores.happy = 0.04;
    scores.angry = 0.03;
    scores.fear = 0.03;
    scores.surprise = 0.03;
    scores.disgust = 0.02;
  } else if (volume > 0.16) {
    // Very loud vocal energy -> Angry / Intense
    scores.angry = 0.58;
    scores.surprise = 0.12;
    scores.disgust = 0.08;
    scores.fear = 0.07;
    scores.neutral = 0.07;
    scores.happy = 0.05;
    scores.sad = 0.03;
  } else if (pitchHz > 290 && pitchStdHz > 40 && volume >= 0.03) {
    // Sudden sharp pitch spike + high variation -> Surprise
    scores.surprise = 0.46;
    scores.fear = 0.2;
    scores.happy = 0.14;
    scores.angry = 0.07;
    scores.neutral = 0.07;
    scores.sad = 0.04;
    scores.disgust = 0.02;
  } else if (volume >= 0.04 && pitchStdHz > 30) {
    // Genuinely expressive, lively energy & pitch movement -> Happy / Excited
    scores.happy = 0.46;
    scores.surprise = 0.14;
    scores.neutral = 0.2;
    scores.fear = 0.06;
    scores.angry = 0.06;
    scores.sad = 0.05;
    scores.disgust = 0.03;
  } else if (volume < 0.032 && pitchStdHz < 22) {
    // Quiet, soft energy with flat prosody -> Sad / Subdued (gender-neutral)
    scores.sad = 0.46;
    scores.neutral = 0.32;
    scores.fear = 0.07;
    scores.happy = 0.04;
    scores.angry = 0.04;
    scores.disgust = 0.04;
    scores.surprise = 0.03;
  } else if (pitchStdHz > 45 && volume >= 0.02 && volume <= 0.12) {
    // Tremulous/high variability at moderate volume -> Fear / Tense
    scores.fear = 0.38;
    scores.surprise = 0.2;
    scores.neutral = 0.16;
    scores.sad = 0.1;
    scores.happy = 0.07;
    scores.angry = 0.06;
    scores.disgust = 0.03;
  } else {
    // Calm, steady speaking voice -> Neutral (avoid guessing Happy on normal pitch)
    scores.neutral = 0.56;
    scores.sad = 0.14;
    scores.happy = 0.1;
    scores.surprise = 0.05;
    scores.fear = 0.05;
    scores.angry = 0.05;
    scores.disgust = 0.05;
  }

  const sum = ALL_EMOTIONS.reduce((acc, e) => acc + scores[e], 0) || 1;
  let primaryEmotion: EmotionType = 'neutral';
  let maxVal = -1;
  for (const emotion of ALL_EMOTIONS) {
    scores[emotion] = parseFloat((scores[emotion] / sum).toFixed(3));
    if (scores[emotion] > maxVal) {
      maxVal = scores[emotion];
      primaryEmotion = emotion;
    }
  }

  const pitchLabel = pitchHz > 0 ? `${Math.round(pitchHz)} Hz` : 'low/unvoiced';
  const variationNote = pitchStdHz > 0 ? `, variation ±${Math.round(pitchStdHz)} Hz` : '';

  return {
    modality: 'voice',
    primaryEmotion,
    confidence: parseFloat(Math.min(0.9, Math.max(0.4, maxVal)).toFixed(3)),
    scores,
    explanationCue: `Estimated vocal pitch (${pitchLabel}${variationNote}) and energy (${Math.round(
      Math.min(100, volume * 600)
    )}%) reflect a ${EMOTION_CONFIG[primaryEmotion].label.toLowerCase()} tone.`,
  };
}

export interface VoiceSummaryResult {
  signal: ModalitySignal;
  avgVolume: number;
  avgPitchHz: number;
  pitchStdHz: number;
  voicedFrameCount: number;
  transcript?: string;
}

/**
 * Summarizes an array of live or decoded audio frames into a single voice emotion prediction.
 * Uses adaptive thresholding so quieter laptop microphones are still analyzed accurately.
 */
export function summarizeVoiceSamples(
  samples: VoiceFrameSample[],
  transcript?: string
): VoiceSummaryResult | null {
  if (samples.length === 0) return null;

  const peakVolume = samples.reduce((m, s) => (s.volume > m ? s.volume : m), 0);
  if (peakVolume < 0.002 && !(transcript && transcript.trim())) {
    return null;
  }

  // Prefer frames above 0.006; for quiet microphones fall back to top active frames
  let active = samples.filter((s) => s.volume >= 0.006);
  if (active.length === 0 && peakVolume >= 0.002) {
    const adaptiveFloor = Math.max(0.0015, peakVolume * 0.35);
    active = samples.filter((s) => s.volume >= adaptiveFloor);
  }
  if (active.length === 0) {
    active = samples;
  }

  const avgVolume = active.reduce((acc, s) => acc + s.volume, 0) / active.length;
  const voiced = active.filter((s) => s.pitchHz > 0);
  const avgPitchHz =
    voiced.length > 0
      ? voiced.reduce((acc, s) => acc + s.pitchHz, 0) / voiced.length
      : 0;

  let pitchStdHz = 0;
  if (voiced.length > 1) {
    const variance =
      voiced.reduce((acc, s) => acc + (s.pitchHz - avgPitchHz) ** 2, 0) / voiced.length;
    pitchStdHz = Math.sqrt(variance);
  }

  const acousticSignal = analyzeAcousticsInRealTime(avgVolume, avgPitchHz, pitchStdHz);

  // Strongly prioritize clear spoken words when Speech-to-Text captures them
  let finalSignal = acousticSignal;
  const cleanTranscript = transcript?.trim() || '';
  if (cleanTranscript) {
    const textSignal = analyzeTextInRealTime(cleanTranscript);
    const hasEmotionalWords = textSignal.primaryEmotion !== 'neutral';
    const textWeight = hasEmotionalWords ? 0.82 : 0.3;
    const acousticWeight = 1 - textWeight;

    const blended = createEmptyScores(0);
    let sum = 0;
    for (const emotion of ALL_EMOTIONS) {
      blended[emotion] =
        acousticWeight * (acousticSignal.scores[emotion] ?? 0) +
        textWeight * (textSignal.scores[emotion] ?? 0);
      sum += blended[emotion];
    }

    let primaryEmotion: EmotionType = 'neutral';
    let maxVal = -1;
    for (const emotion of ALL_EMOTIONS) {
      blended[emotion] = parseFloat((blended[emotion] / (sum || 1)).toFixed(3));
      if (blended[emotion] > maxVal) {
        maxVal = blended[emotion];
        primaryEmotion = emotion;
      }
    }

    finalSignal = {
      modality: 'voice',
      primaryEmotion,
      confidence: parseFloat(Math.min(0.95, Math.max(0.45, maxVal)).toFixed(3)),
      scores: blended,
      explanationCue: `Combined vocal acoustics (${EMOTION_CONFIG[
        acousticSignal.primaryEmotion
      ].label.toLowerCase()}, ${
        avgPitchHz > 0 ? `${Math.round(avgPitchHz)} Hz` : 'unvoiced'
      }) with spoken words ("${cleanTranscript.slice(0, 60)}").`,
    };
  }

  return {
    signal: finalSignal,
    avgVolume,
    avgPitchHz,
    pitchStdHz,
    voicedFrameCount: voiced.length,
    transcript: cleanTranscript || undefined,
  };
}

/**
 * Decodes an uploaded audio file in the browser and analyzes its acoustic features.
 */
export async function analyzeAudioFile(file: File): Promise<VoiceSummaryResult | null> {
  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new AudioContextClass();
  try {
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const len = audioBuffer.length;
    if (len === 0) return null;

    // Mix down multi-channel audio to mono for accurate energy/pitch extraction
    const mono = new Float32Array(len);
    const numChannels = audioBuffer.numberOfChannels;
    for (let ch = 0; ch < numChannels; ch++) {
      const chData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        mono[i] += chData[i] / numChannels;
      }
    }

    const frameSize = Math.min(2048, len);
    const hopSize = Math.max(256, Math.min(frameSize, Math.floor(len / 120) || frameSize));
    const samples: VoiceFrameSample[] = [];

    for (let i = 0; i + frameSize <= len; i += hopSize) {
      const slice = mono.subarray(i, i + frameSize);
      const volume = computeRmsVolume(slice);
      const pitchHz = volume >= 0.005 ? estimatePitchHz(slice, audioBuffer.sampleRate) : 0;
      samples.push({ volume, pitchHz });
    }

    return summarizeVoiceSamples(samples);
  } finally {
    audioCtx.close().catch(() => {});
  }
}

/**
 * Dynamically synthesizes 3 live sensory modalities into an explainable result
 */
export function synthesizeLiveMultimodalSession(
  face: ModalitySignal,
  voice: ModalitySignal,
  text: ModalitySignal,
  transcript: string,
  timelineSnapshots?: DetailedAnalysisResult['timeline']
): DetailedAnalysisResult {
  const alignment = evaluateSignalAlignment(face, voice, text);
  const whyExplanation = generateExplainableInsight(face, voice, text);

  const isAgreement =
    face.primaryEmotion === voice.primaryEmotion &&
    voice.primaryEmotion === text.primaryEmotion;

  let primaryEmotion: EmotionType = face.primaryEmotion;
  let secondaryEmotion: EmotionType | undefined = undefined;
  let isCompound = false;
  let compoundName = EMOTION_CONFIG[primaryEmotion].label;

  if (isAgreement) {
    isCompound = false;
    compoundName = EMOTION_CONFIG[primaryEmotion].label;
  } else {
    isCompound = true;
    if (face.primaryEmotion === text.primaryEmotion) {
      primaryEmotion = face.primaryEmotion;
      secondaryEmotion = voice.primaryEmotion;
    } else if (voice.primaryEmotion === text.primaryEmotion) {
      primaryEmotion = voice.primaryEmotion;
      secondaryEmotion = face.primaryEmotion;
    } else if (face.primaryEmotion === voice.primaryEmotion) {
      primaryEmotion = face.primaryEmotion;
      secondaryEmotion = text.primaryEmotion;
    } else {
      const sorted = [face, voice, text].sort((a, b) => b.confidence - a.confidence);
      primaryEmotion = sorted[0].primaryEmotion;
      secondaryEmotion = sorted[1].primaryEmotion;
    }
    compoundName = `${EMOTION_CONFIG[primaryEmotion].label} · ${EMOTION_CONFIG[secondaryEmotion].label}`;
  }

  // Weighted fusion of full 7-emotion distributions (boost text when spoken words are clear)
  const hasClearTextEmotion =
    transcript.trim().length > 0 && text.primaryEmotion !== 'neutral';
  const faceWeight = hasClearTextEmotion ? 0.35 : 0.45;
  const voiceWeight = hasClearTextEmotion ? 0.2 : 0.25;
  const textWeight = hasClearTextEmotion ? 0.45 : 0.3;

  const fusedScores = createEmptyScores(0);
  for (const emotion of ALL_EMOTIONS) {
    fusedScores[emotion] =
      faceWeight * (face.scores[emotion] ?? 0) +
      voiceWeight * (voice.scores[emotion] ?? 0) +
      textWeight * (text.scores[emotion] ?? 0);
  }
  const distribution = normalizePercentages(fusedScores);

  const avgConfidence = parseFloat(
    Math.min(
      0.98,
      Math.max(
        0.35,
        (face.confidence * faceWeight +
          voice.confidence * voiceWeight +
          text.confidence * textWeight) *
          (isAgreement ? 1.12 : 1)
      )
    ).toFixed(2)
  );

  const defaultTimeline: DetailedAnalysisResult['timeline'] = [
    {
      timestamp: 'Start',
      seconds: 0,
      overallEmotionLabel: 'Neutral',
      primaryEmotion: 'neutral',
      isCompound: false,
      signals: {
        face: { emotion: 'neutral', confidence: 0.7 },
        voice: { emotion: 'neutral', confidence: 0.7 },
        text: { emotion: 'neutral', confidence: 0.7 },
      },
    },
    {
      timestamp: 'Final',
      seconds: 1,
      overallEmotionLabel: compoundName,
      primaryEmotion,
      secondaryEmotion,
      isCompound,
      signals: {
        face: { emotion: face.primaryEmotion, confidence: face.confidence },
        voice: { emotion: voice.primaryEmotion, confidence: voice.confidence },
        text: { emotion: text.primaryEmotion, confidence: text.confidence },
      },
    },
  ];

  return {
    id: `rec_live_${Date.now()}`,
    timestamp: 'Just now',
    createdAt: new Date().toISOString(),
    modality: 'combined',
    primaryEmotion,
    secondaryEmotion,
    isCompound,
    compoundName,
    confidence: avgConfidence,
    transcript: transcript.trim() || 'No spoken transcript captured.',
    distribution,
    signals: {
      face,
      voice,
      text,
    },
    alignment,
    whyExplanation,
    timeline:
      timelineSnapshots && timelineSnapshots.length > 0
        ? timelineSnapshots
        : defaultTimeline,
  };
}
