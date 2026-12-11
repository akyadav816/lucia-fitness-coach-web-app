/**
 * Starter exercise library.
 *
 * DRAFT CONTENT: to be reviewed (and demo videos recorded) by a certified
 * trainer before public release.
 *
 * Demo videos come from the media host, one clip per move:
 * `<EXPO_PUBLIC_MEDIA_BASE_URL>/exercises/<id>.mp4` (spec: docs/demo-videos.md).
 * Development builds default to the dev API's /media folder; release builds
 * without a media host show the written cues instead.
 */
import { mediaBaseUrl } from '../services/env';
import type { Equipment } from '../models/profile';

export type Category = 'warmup' | 'lower' | 'upper' | 'core' | 'cardio' | 'mobility';
export const CATEGORIES: Category[] = ['warmup', 'lower', 'upper', 'core', 'cardio', 'mobility'];
export type Stress = 'knee' | 'back' | 'wrist';

export type Exercise = {
  id: string;
  name: string;
  nameHi: string; // Hindi name shown alongside English
  category: Category;
  equipment: Equipment;
  cues: string[];
  /** Joints this move loads heavily; avoided when the user reports an injury. */
  stresses: Stress[];
  /** Easier variation for gentle plans or injuries. */
  easierId?: string;
};

/** Trainer-recorded demo clip, or null when no media host is configured. */
export function videoUrl(e: Exercise): string | null {
  const base = mediaBaseUrl();
  return base ? `${base}/exercises/${e.id}.mp4` : null;
}

const ex = (e: Omit<Exercise, 'equipment' | 'stresses'> & Partial<Pick<Exercise, 'equipment' | 'stresses'>>): Exercise => ({
  equipment: 'none',
  stresses: [],
  ...e,
});

export const exercises: Exercise[] = [
  // Warm-up / mobility
  ex({ id: 'march', name: 'March in place', nameHi: 'Ek jagah march', category: 'warmup',
    cues: ['Lift knees to hip height', 'Swing arms naturally', 'Breathe steadily'] }),
  ex({ id: 'arm_circles', name: 'Arm circles', nameHi: 'Haath ghumana', category: 'warmup',
    cues: ['Arms straight out to the sides', 'Small circles, then bigger', 'Switch direction halfway'] }),
  ex({ id: 'hip_circles', name: 'Hip circles', nameHi: 'Kamar ghumana', category: 'mobility',
    cues: ['Hands on hips, feet shoulder-width', 'Slow, big circles', 'Switch direction halfway'] }),
  ex({ id: 'cat_cow', name: 'Cat–cow', nameHi: 'Billi–gaay stretch', category: 'mobility', stresses: ['wrist'],
    cues: ['On hands and knees', 'Round the back as you breathe out', 'Arch gently as you breathe in'] }),
  ex({ id: 'child_pose', name: "Child's pose", nameHi: 'Balasana', category: 'mobility',
    cues: ['Knees wide, sit back on heels', 'Reach arms forward', 'Relax and breathe slowly'] }),
  // Lower body
  ex({ id: 'chair_squat', name: 'Chair squat', nameHi: 'Kursi squat', category: 'lower', stresses: ['knee'],
    cues: ['Stand in front of a chair', 'Sit back until you just touch it', 'Push through heels to stand'] }),
  ex({ id: 'squat', name: 'Bodyweight squat', nameHi: 'Squat', category: 'lower', stresses: ['knee'], easierId: 'chair_squat',
    cues: ['Feet shoulder-width', 'Hips back, chest up', 'Knees follow toes'] }),
  ex({ id: 'jump_squat', name: 'Jump squat', nameHi: 'Jump squat', category: 'lower', stresses: ['knee'], easierId: 'squat',
    cues: ['Squat down', 'Jump up explosively', 'Land softly, knees bent'] }),
  ex({ id: 'glute_bridge', name: 'Glute bridge', nameHi: 'Glute bridge', category: 'lower',
    cues: ['Lie on back, knees bent', 'Squeeze glutes, lift hips', 'Pause at top, lower slowly'] }),
  ex({ id: 'reverse_lunge', name: 'Reverse lunge', nameHi: 'Peeche lunge', category: 'lower', stresses: ['knee'], easierId: 'glute_bridge',
    cues: ['Step one foot back', 'Lower until both knees ~90°', 'Push through front heel'] }),
  ex({ id: 'calf_raise', name: 'Calf raise', nameHi: 'Edi uthana', category: 'lower',
    cues: ['Hold a wall for balance', 'Rise onto toes', 'Lower slowly'] }),
  ex({ id: 'db_goblet_squat', name: 'Dumbbell goblet squat', nameHi: 'Dumbbell squat', category: 'lower', equipment: 'dumbbells',
    stresses: ['knee'], easierId: 'squat', cues: ['Hold dumbbell at chest', 'Sit between your heels', 'Elbows inside knees'] }),
  // Upper body
  ex({ id: 'wall_pushup', name: 'Wall push-up', nameHi: 'Deewar push-up', category: 'upper',
    cues: ['Hands on wall, shoulder-width', 'Body straight', 'Chest to wall, push back'] }),
  ex({ id: 'knee_pushup', name: 'Knee push-up', nameHi: 'Ghutne push-up', category: 'upper', stresses: ['wrist'], easierId: 'wall_pushup',
    cues: ['Knees down, body straight from knees', 'Lower chest to floor', 'Push back up'] }),
  ex({ id: 'pushup', name: 'Push-up', nameHi: 'Push-up', category: 'upper', stresses: ['wrist'], easierId: 'knee_pushup',
    cues: ['Hands under shoulders', 'Body in one straight line', 'Chest close to floor'] }),
  ex({ id: 'chair_dip', name: 'Chair dip', nameHi: 'Kursi dip', category: 'upper', stresses: ['wrist'], easierId: 'wall_pushup',
    cues: ['Hands on a sturdy chair edge', 'Bend elbows back', 'Push up without locking'] }),
  ex({ id: 'db_row', name: 'Dumbbell row', nameHi: 'Dumbbell row', category: 'upper', equipment: 'dumbbells', stresses: ['back'],
    cues: ['Hinge forward, flat back', 'Pull dumbbell to hip', 'Lower with control'] }),
  ex({ id: 'db_press', name: 'Dumbbell shoulder press', nameHi: 'Dumbbell press', category: 'upper', equipment: 'dumbbells',
    cues: ['Dumbbells at shoulders', 'Press overhead', "Don't arch your back"] }),
  // Core
  ex({ id: 'dead_bug', name: 'Dead bug', nameHi: 'Dead bug', category: 'core',
    cues: ['Lie on back, arms up, knees 90°', 'Lower opposite arm and leg', 'Keep lower back on floor'] }),
  ex({ id: 'knee_plank', name: 'Knee plank', nameHi: 'Ghutne plank', category: 'core',
    cues: ['Forearms and knees down', 'Straight line knees to head', 'Squeeze tummy'] }),
  ex({ id: 'plank', name: 'Plank', nameHi: 'Plank', category: 'core', stresses: ['back'], easierId: 'knee_plank',
    cues: ['Forearms under shoulders', 'Body straight, hips level', "Breathe, don't hold breath"] }),
  ex({ id: 'bird_dog', name: 'Bird dog', nameHi: 'Bird dog', category: 'core', stresses: ['wrist'],
    cues: ['On hands and knees', 'Extend opposite arm and leg', 'Keep hips level'] }),
  // Cardio
  ex({ id: 'step_jack', name: 'Step jacks', nameHi: 'Step jack', category: 'cardio',
    cues: ['Step one foot out, arms up', 'Return and switch sides', 'Low impact, keep moving'] }),
  ex({ id: 'jumping_jack', name: 'Jumping jacks', nameHi: 'Jumping jack', category: 'cardio', stresses: ['knee'], easierId: 'step_jack',
    cues: ['Jump feet out, arms overhead', 'Jump back in', 'Land softly'] }),
  ex({ id: 'high_knees', name: 'High knees', nameHi: 'Oonche ghutne', category: 'cardio', stresses: ['knee'], easierId: 'march',
    cues: ['Run in place', 'Drive knees up', 'Stay on balls of feet'] }),
  ex({ id: 'mountain_climber', name: 'Mountain climbers', nameHi: 'Mountain climber', category: 'cardio', stresses: ['wrist'],
    easierId: 'march', cues: ['Push-up position', 'Drive knees to chest alternately', 'Keep hips low'] }),
];

export const exerciseById: Record<string, Exercise> = Object.fromEntries(exercises.map((e) => [e.id, e]));
