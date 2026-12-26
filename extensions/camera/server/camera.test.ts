import schema from '../schemas/camera.params.json';
import { describe, expect, it } from 'bun:test';
import { getCameraGeometryConstraints, getCameraZones } from '../shared/cameraAngles';
import { camera, cameraHostParams, createCameraRecipeParams } from '../shared/camera';

describe('camera recipe', () => {
  it('translates camera controls into provider-independent recipe params', () => {
    expect(
      createCameraRecipeParams({
        azimuth: 88.8,
        elevation: -42.2,
        distance: 174.7,
      }),
    ).toMatchObject({
      azimuth: 89,
      elevation: -42,
      distance: 175,
      hPos: "SIDE VIEW (camera to the viewer's right of the subject; the subject's left side faces the camera)",
      vPos: 'LOW ANGLE (camera below the subject, looking up)',
      framing: 'EXTREME CLOSE-UP (zoomed far in; one detail of the subject fills the frame)',
    });
    expect(() =>
      createCameraRecipeParams({
        azimuth: Number.NaN,
        elevation: 0,
        distance: 100,
      }),
    ).toThrow('Invalid camera azimuth');
  });

  it('preserves half-degree steps across host updates while rounding the instructions', async () => {
    const first = cameraHostParams({ azimuth: 0.5, elevation: -0.5, distance: 100.25 });
    expect(first).toMatchObject({ azimuth: 0.5, elevation: -0.5, distance: 100.25 });
    const next = cameraHostParams({ ...first, azimuth: first.azimuth + 0.5 });
    expect(next.azimuth).toBe(1);
    const spec = await camera.buildSpec({
      recipeId: 'camera', task: null, prompt: 'A vase', negativePrompt: '', references: [], params: first,
    });
    expect(spec.directives.sections[1].directives[0].value).toContain('1 degrees');
  });

  it('keeps camera position and geometry wording on the same zone', () => {
    const at15 = createCameraRecipeParams({
      azimuth: 15,
      elevation: 0,
      distance: 100,
    });
    expect(at15.hPos).toContain('FRONT VIEW');
    expect(at15.geometryConstraints).toContain('Front view');
    const at115 = createCameraRecipeParams({
      azimuth: -115,
      elevation: 70,
      distance: 100,
    });
    expect(at115.hPos).toContain("3/4 REAR VIEW (camera behind the subject, to the viewer's left");
    expect(at115.geometryConstraints).toContain(
      "Three-quarter rear view: show the back and the subject's right side",
    );
    expect(getCameraZones(at115.azimuth, at115.elevation, at115.distance)).toEqual({
      orbit: 'rearThreeQuarter', height: 'overhead', framing: 'medium',
    });
    expect(at115.geometryConstraints).not.toMatch(/\b(face|chin|jaw|head)\b/i);
    expect(getCameraGeometryConstraints(170, 45)).toContain('Rear view');
  });

  it('builds one frame from the prompt alone, with the requested orbit, pitch and zoom', async () => {
    expect(schema.properties.azimuth).toMatchObject({ minimum: -180, maximum: 180, default: 0 });
    const input = {
      recipeId: 'camera', task: null, prompt: 'A ceramic bird', negativePrompt: 'Labels',
      references: [],
      params: { azimuth: 80, elevation: 30, distance: 140 },
    };
    const spec = await camera.buildSpec(input);
    expect(spec).toMatchObject({
      task: 'image_generate', prompt: input.prompt, negativePrompt: input.negativePrompt,
      directives: { protocol: 'recipe-provider-directives/v1', recipeId: 'camera', title: 'Camera View' },
    });
    const [objective, transform, guidance] = spec.directives.sections;
    expect(objective.directives[0].value).toContain('Render the subject from the prompt');
    expect(transform.directives[0].value).toContain('80 degrees (SIDE VIEW');
    expect(transform.directives[1].value).toContain('30 degrees (HIGH ANGLE');
    expect(transform.directives[2].value).toContain('140%');
    expect(guidance.directives[0].value).toBe(getCameraGeometryConstraints(80, 30));
    const saved = cameraHostParams({ azimuth: 0, elevation: 0, distance: 100 });
    const edited = await camera.buildSpec({ ...input, params: { ...saved, ...input.params } });
    expect(edited.directives).toEqual(spec.directives);
    expect(() => camera.buildSpec({ ...input, prompt: '' })).toThrow('Describe the subject');
    expect(() => camera.buildSpec({ ...input, references: [{ id: 'example.source' }] })).toThrow('takes no images');
  });
});
