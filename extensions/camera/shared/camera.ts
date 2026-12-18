import { defineWorkflow } from '@cozy-extensions/sdk';
import {
  getCameraDirectorInstructions,
  getCameraGeometryConstraints,
  type CameraDirectorInstructions,
} from './cameraAngles';

export interface CameraRecipeInput {
  azimuth: number;
  elevation: number;
  distance: number;
}

export interface CameraRecipeParams extends CameraDirectorInstructions {
  [key: string]: unknown;
  azimuth: number;
  elevation: number;
  distance: number;
  geometryConstraints: string;
}

export function createCameraRecipeParams(input: CameraRecipeInput): CameraRecipeParams {
  const azimuth = Math.round(input.azimuth);
  const elevation = Math.round(input.elevation);
  const distance = Math.round(input.distance);
  const director = getCameraDirectorInstructions(azimuth, elevation, distance);

  return {
    azimuth,
    elevation,
    distance,
    ...director,
    geometryConstraints: getCameraGeometryConstraints(azimuth, elevation),
  };
}

// Host params round-trip through the viewport on every pointer move.
export function cameraHostParams(input: CameraRecipeInput): CameraRecipeParams {
  const { azimuth, elevation, distance } = input;
  return { ...createCameraRecipeParams(input), azimuth, elevation, distance };
}

const directive = (label: string, value: string) => ({ label, value });

export const camera = defineWorkflow({
  buildSpec({ prompt, negativePrompt, params, references }) {
    if (!prompt.trim()) throw new Error('Describe the subject to frame.');
    if (references.length) throw new Error('Camera View takes no images. Use New view instead.');
    const pose = createCameraRecipeParams({
      azimuth: Number(params.azimuth),
      elevation: Number(params.elevation),
      distance: Number(params.distance),
    });
    const { azimuth, elevation, distance } = pose;
    const hPos = params.hPos || pose.hPos;
    const vPos = params.vPos || pose.vPos;
    const framing = params.framing || pose.framing;
    const geometryConstraints = String(params.geometryConstraints || pose.geometryConstraints);
    const sections = [
      {
        title: 'Objective',
        directives: [
          directive(
            'Goal',
            'Render the subject from the prompt as seen from the camera position below.',
          ),
          directive('Rules', 'One image from one camera. No split views, grids, labels, or text.'),
        ],
      },
      {
        title: 'Camera Transform',
        directives: [
          directive('Orbit', `${azimuth} degrees (${hPos})`),
          directive('Pitch', `${elevation} degrees (${vPos})`),
          directive('Zoom', `${distance}% (${framing}). 100% is a medium shot; higher is closer.`),
        ],
      },
      {
        title: 'Visual Guidance',
        directives: [directive('Geometry Constraints', geometryConstraints)],
      },
    ];
    return {
      task: 'image_generate',
      prompt,
      negativePrompt,
      directives: { protocol: 'recipe-provider-directives/v1', recipeId: 'camera', title: 'Camera View', sections },
    };
  },
});
