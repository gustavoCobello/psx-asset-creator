import { EasingType, Slide, SlideMotionSettings } from '../types/studio';

export interface TransformState {
  rotX: number;
  rotY: number;
  rotZ: number;
  posY: number;
  scaleMul: number;
}

export function applyEasing(t: number, easing: EasingType): number {
  const u = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'linear':
      return u;
    case 'smooth':
      return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    case 'elastic': {
      // Smooth expo-style snap per turn
      return u < 0.5
        ? 4 * u * u * u
        : 1 - Math.pow(-2 * u + 2, 3) / 2;
    }
    case 'pulse':
      return u + Math.sin(u * Math.PI * 2) * 0.08;
  }
}

export function evaluateMotionTransform(
  motion: SlideMotionSettings,
  normalizedTime: number, // 0..1 within slide
  transitionType: Slide['transition'],
  baseScale: number
): TransformState {
  const dir = motion.direction;
  const turns = motion.rotations;
  const e = applyEasing(normalizedTime, motion.easing);
  const fullAngle = e * Math.PI * 2 * turns * dir;
  const linearAngle = normalizedTime * Math.PI * 2 * turns * dir;

  const tiltXRad = (motion.tiltX * Math.PI) / 180;
  const tiltZRad = (motion.tiltZ * Math.PI) / 180;

  let rotX = tiltXRad;
  let rotY = 0;
  let rotZ = tiltZRad;
  let posY = 0;
  let scaleMul = baseScale;

  switch (motion.type) {
    case 'turntable':
      rotY = fullAngle;
      break;
    case 'coin_float':
      rotY = fullAngle;
      posY = Math.sin(normalizedTime * Math.PI * 2) * motion.floatAmplitude;
      break;
    case 'orbit_tilt':
      rotY = fullAngle;
      rotX = tiltXRad + Math.sin(linearAngle) * 0.22;
      rotZ = tiltZRad + Math.cos(linearAngle) * 0.18;
      posY = Math.sin(normalizedTime * Math.PI * 2) * motion.floatAmplitude * 0.5;
      break;
    case 'tumble':
      rotY = fullAngle;
      rotX = tiltXRad + fullAngle * 0.5;
      rotZ = tiltZRad + Math.sin(linearAngle * 0.5) * 0.35;
      break;
    case 'flip_x':
      rotX = tiltXRad + fullAngle;
      rotY = Math.sin(normalizedTime * Math.PI * 2) * 0.18 * dir;
      break;
    case 'pendulum': {
      const swing = Math.sin(normalizedTime * Math.PI * 2 * Math.max(1, Math.round(turns))) * 0.85 * dir;
      rotY = swing;
      rotZ = tiltZRad + Math.cos(normalizedTime * Math.PI * 2) * 0.08;
      posY = Math.abs(Math.sin(normalizedTime * Math.PI * 2)) * motion.floatAmplitude * 0.4;
      break;
    }
    case 'snap_spin': {
      // Snappy ease-in-out per rotation
      const perTurn = (normalizedTime * turns) % 1;
      const turnIdx = Math.floor(normalizedTime * turns);
      const snap = perTurn < 0.5
        ? 8 * Math.pow(perTurn, 4)
        : 1 - Math.pow(-2 * perTurn + 2, 4) / 2;
      rotY = (turnIdx + snap) * Math.PI * 2 * dir;
      posY = Math.sin(perTurn * Math.PI) * motion.floatAmplitude * 0.6;
      break;
    }
  }

  // Slide entry/exit transition accents
  if (transitionType === 'scale_pop') {
    const edgeIn = Math.min(1, normalizedTime / 0.12);
    const edgeOut = Math.min(1, (1 - normalizedTime) / 0.12);
    const pop = Math.min(edgeIn, edgeOut);
    const smoothPop = 1 - Math.pow(1 - pop, 3);
    scaleMul *= 0.68 + 0.32 * smoothPop;
  } else if (transitionType === 'spin_whip') {
    const edgeIn = Math.max(0, 1 - normalizedTime / 0.15);
    const edgeOut = Math.max(0, 1 - (1 - normalizedTime) / 0.15);
    rotY += (edgeOut * edgeOut - edgeIn * edgeIn) * 1.4 * dir;
  }

  return { rotX, rotY, rotZ, posY, scaleMul };
}

export interface TimelineFrameResult {
  slide: Slide;
  slideIndex: number;
  slideLocalTimeSec: number;
  normalizedTime: number;
}

export function resolveTimelineAtTime(
  slides: Slide[],
  timeSec: number,
  loopSingleSlideIndex: number | null
): TimelineFrameResult | null {
  if (slides.length === 0) return null;

  if (loopSingleSlideIndex !== null && slides[loopSingleSlideIndex]) {
    const s = slides[loopSingleSlideIndex];
    const dur = Math.max(0.2, s.motion.duration);
    const local = ((timeSec % dur) + dur) % dur;
    return {
      slide: s,
      slideIndex: loopSingleSlideIndex,
      slideLocalTimeSec: local,
      normalizedTime: local / dur,
    };
  }

  const totalDur = slides.reduce((acc, s) => acc + Math.max(0.2, s.motion.duration), 0);
  const t = ((timeSec % totalDur) + totalDur) % totalDur;

  let acc = 0;
  for (let i = 0; i < slides.length; i++) {
    const dur = Math.max(0.2, slides[i].motion.duration);
    if (t < acc + dur || i === slides.length - 1) {
      const local = Math.max(0, Math.min(dur, t - acc));
      return {
        slide: slides[i],
        slideIndex: i,
        slideLocalTimeSec: local,
        normalizedTime: local / dur,
      };
    }
    acc += dur;
  }

  const last = slides[slides.length - 1];
  return {
    slide: last,
    slideIndex: slides.length - 1,
    slideLocalTimeSec: 0,
    normalizedTime: 0,
  };
}

export function getTotalProjectDuration(slides: Slide[]): number {
  return slides.reduce((acc, s) => acc + Math.max(0.2, s.motion.duration), 0);
}
