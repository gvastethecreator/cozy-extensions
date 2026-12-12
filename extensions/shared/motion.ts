// Playback is chronological. Order and the number of keys describe how to draw it.
function text(en: string, es: string) {
  return { en, es };
}
export const motionViews = {
  'side-right': text('Right profile', 'Perfil hacia la derecha'),
  front: text('Front', 'De frente'),
  back: text('Back', 'De espaldas'),
  overhead: text('Top down', 'Vista cenital'),
  screen: text('Screen space', 'En pantalla'),
  world: text('World space', 'En el mundo'),
};

type Localized = ReturnType<typeof text>;
export type MotionView = keyof typeof motionViews;
export interface MotionPreset {
  id: string;
  name: Localized;
  views: MotionView[];
  fps: number;
  loop: boolean;
  order: number[];
  keys: number;
  poses: Localized[];
  checks: Localized[];
}
const registration = text(
  'Keep the root fixed and the scale constant.',
  'Mantén el eje fijo y la escala constante.',
);
const seam = text(
  'Check the last-to-first transition at full speed.',
  'Revisa el paso del último al primero a velocidad normal.',
);
const contacts = text(
  'Switch support legs on 1 and 4. Swing the opposite arm forward.',
  'Alterna el apoyo en 1 y 4. Adelanta el brazo opuesto.',
);
export const motionPresets: readonly MotionPreset[] = [
  {
    id: 'sideview-walk',
    name: text('Walk', 'Caminar'),
    views: ['side-right'],
    fps: 6,
    loop: true,
    order: [1, 6, 4, 2, 3, 5],
    keys: 3,
    poses: [
      text('Left heel ahead, right arm forward', 'Talón izquierdo delante, brazo derecho al frente'),
      text('Load the left foot and lower the hips', 'Apoya el peso en el pie izquierdo y baja la cadera'),
      text(
        'Lift the right foot past the planted left foot',
        'Eleva el pie derecho al pasar junto al izquierdo',
      ),
      text('Right heel ahead, left arm forward', 'Talón derecho delante, brazo izquierdo al frente'),
      text('Load the right foot and lower the hips', 'Apoya el peso en el pie derecho y baja la cadera'),
      text(
        'Lift the left foot past the right foot into the next step',
        'Eleva el pie izquierdo al pasar junto al derecho para el siguiente paso',
      ),
    ],
    checks: [
      contacts,
      text(
        'Clear the ground on each passing step without sliding.',
        'Separa el pie del suelo al pasar sin deslizar el apoyo.',
      ),
      registration,
      seam,
    ],
  },
  {
    id: 'sideview-run',
    name: text('Run', 'Correr'),
    views: ['side-right'],
    fps: 12,
    loop: true,
    order: [1, 4, 2, 3, 5, 6],
    keys: 2,
    poses: [
      text(
        'Left landing, right arm forward, torso leaning',
        'Apoyo izquierdo, brazo derecho adelante, torso inclinado',
      ),
      text(
        'Push off the left foot and drive the right knee up',
        'Impulsa con el pie izquierdo y eleva la rodilla derecha',
      ),
      text('Flight with both feet clear, right leg reaching', 'Vuelo sin apoyos, pierna derecha adelantada'),
      text(
        'Right landing, left arm forward, torso leaning',
        'Apoyo derecho, brazo izquierdo adelante, torso inclinado',
      ),
      text(
        'Push off the right foot and drive the left knee up',
        'Impulsa con el pie derecho y eleva la rodilla izquierda',
      ),
      text('Flight with both feet clear, left leg reaching', 'Vuelo sin apoyos, pierna izquierda adelantada'),
    ],
    checks: [
      contacts,
      text(
        'Show a forward lean and two airborne poses on 3 and 6.',
        'Inclina el torso y muestra los dos vuelos en 3 y 6.',
      ),
      registration,
      seam,
    ],
  },
  {
    id: 'idle-breath',
    name: text('Idle', 'Respirar en reposo'),
    views: ['side-right', 'front', 'back'],
    fps: 2,
    loop: true,
    order: [1, 3, 2, 4],
    keys: 2,
    poses: [
      text('Rest with both feet planted', 'Reposo con ambos pies firmes'),
      text('Inhale, raising the chest slightly', 'Inhala y eleva un poco el pecho'),
      text('Hold the breath high, shoulders follow', 'Mantén el pecho elevado y deja que suban los hombros'),
      text('Exhale, settling the shoulders last', 'Exhala y baja los hombros al final'),
    ],
    checks: [
      text(
        'Keep the feet planted and the outer bounds stable.',
        'Mantén los pies fijos y el contorno estable.',
      ),
      text(
        'Lead with the chest and delay the shoulders.',
        'El pecho inicia el movimiento y los hombros lo siguen.',
      ),
      registration,
      seam,
    ],
  },
  {
    id: 'responsive-jump',
    name: text('Jump', 'Saltar'),
    views: ['side-right'],
    fps: 8,
    loop: false,
    order: [1, 3, 6, 2, 4, 5],
    keys: 3,
    poses: [
      text('Bend knees on the baseline', 'Flexiona las rodillas sobre la línea de suelo'),
      text(
        'Stretch into takeoff, toes leaving the ground',
        'Estira el cuerpo al despegar las puntas de los pies',
      ),
      text('Reach the apex with knees tucked', 'Alcanza el punto más alto con las rodillas recogidas'),
      text('Descend along the arc, unfolding legs', 'Desciende en arco y extiende las piernas'),
      text(
        'Land and absorb the impact with bent knees',
        'Aterriza y amortigua la caída con las rodillas flexionadas',
      ),
      text('Recover balance at the original baseline', 'Recupera el equilibrio en la línea de suelo inicial'),
    ],
    checks: [
      text(
        'Use the same ground line at takeoff and landing.',
        'Usa la misma línea de suelo al despegar y aterrizar.',
      ),
      text(
        'Keep body scale and camera fixed through the arc.',
        'Mantén escala y cámara fijas durante el arco.',
      ),
      text(
        'Read the apex and the landing compression at speed.',
        'Comprueba el punto más alto y la flexión al caer a velocidad normal.',
      ),
    ],
  },
  {
    id: 'combat-strike',
    name: text('Strike', 'Golpe'),
    views: ['side-right', 'overhead'],
    fps: 12,
    loop: false,
    order: [1, 3, 6, 2, 4, 5],
    keys: 3,
    poses: [
      text('Set the guard and plant the feet', 'Adopta la guardia con los pies firmes'),
      text('Draw back and turn the torso', 'Toma impulso y gira el torso'),
      text('Extend to the clearest contact silhouette', 'Extiende el gesto hasta el contacto más claro'),
      text('Follow the arc just past contact', 'Continúa el arco tras el contacto'),
      text('Slow the gesture and draw back', 'Frena el gesto y comienza el regreso'),
      text('Settle into guard without snapping back', 'Recupera la guardia sin saltos bruscos'),
    ],
    checks: [
      text('Keep the leading hand and direction consistent.', 'Conserva la mano adelantada y la dirección.'),
      text(
        'Read the reach and contact on frame 3 at thumbnail size.',
        'Revisa el alcance y el contacto del 3 en miniatura.',
      ),
      text(
        'Check the windup, follow-through and recovery.',
        'Revisa la preparación, la continuación y el regreso.',
      ),
      registration,
    ],
  },
  {
    id: 'vfx-sequence',
    name: text('Visual effect', 'Efecto visual'),
    views: ['screen', 'world'],
    fps: 12,
    loop: false,
    order: [1, 4, 8, 2, 3, 5, 6, 7],
    keys: 3,
    poses: [
      text('First spark at the emitter', 'Primera chispa en el emisor'),
      text('Concentrate the light near its source', 'Concentra la luz junto al origen'),
      text('Expand the leading edge', 'Expande el borde frontal'),
      text('Peak with a clear bright core', 'Máxima intensidad con un núcleo definido'),
      text('Break the outer edge into fragments', 'Divide el borde exterior en fragmentos'),
      text('Let fragments spread as the core fades', 'Dispersa los fragmentos mientras se apaga el núcleo'),
      text('Fade to a few dim particles', 'Reduce el brillo hasta dejar unas partículas'),
      text('Show the last faint trace before extinction', 'Muestra el último rastro antes de apagarse'),
    ],
    checks: [
      text('Keep the emitter in place.', 'Mantén el emisor en su sitio.'),
      text('The peak on 4 should read at game size.', 'El máximo del 4 debe distinguirse a tamaño de juego.'),
      text('Check gradual decay and a clean ending.', 'Revisa que se apague poco a poco sin dejar residuos.'),
      text(
        'Check alpha on light and dark backgrounds for halos and key color spill.',
        'Revisa el alfa sobre claro y oscuro para detectar halos y restos del color de recorte.',
      ),
    ],
  },
];
export function getMotionPreset(id: unknown) {
  return motionPresets.find((motion) => motion.id === id);
}
