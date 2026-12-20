import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { ExtensionUiDefinition, ExtensionUiHost, ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import type { FC, ReactNode } from 'react';
import { resolveStudioDir } from './studio';
import board from '../extensions/cinematic/schemas/cinematic.params.json';
import sheet from '../extensions/sprite-sheet/schemas/spritesheet.params.json';
import timeline from '../extensions/timeline/schemas/timeline.params.json';

// Use Studio's installed React and DOM test dependencies. The extension supplies the real View.
const studio = createRequire(join(resolveStudioDir().dir, 'package.json'));
// jsdom needs the installed undici interceptors rather than Bun's built-in subset.
const undici = studio('undici/index.js');
mock.module('undici', () => undici);
const { JSDOM } = studio('jsdom');
const { window } = new JSDOM('<!doctype html><html><body></body></html>');
const globals = { window, document: window.document, Element: window.Element,
  HTMLElement: window.HTMLElement, matchMedia: () => ({ matches: true }) };
const previous = Object.getOwnPropertyDescriptors(globalThis);
Object.assign(globalThis, globals);
window.HTMLElement.prototype.scrollTo = () => {};
const { createElement: el } = studio('react') as typeof import('react');
for (const id of ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime']) {
  const runtime = studio(id);
  mock.module(id, () => runtime);
}
const { cleanup, fireEvent, render, screen, act } = studio('@testing-library/react/pure');
afterEach(cleanup);
afterAll(() => {
  window.close();
  for (const key of Object.keys(globals)) {
    if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const children = ({ children }: { children: ReactNode }) => children;
function choices({ choices, onChange }: { choices: { id: string; label: string }[]; onChange(id: string): void }) {
  return choices.map(({ id, label }) => el('button', { key: id, onClick: () => onChange(id) }, label));
}
function editor(define: ExtensionUiDefinition) {
  let messages: Record<string, string> = {};
  const host = {
    language: () => 'en',
    registerMessages(language: string, text: typeof messages) { if (language === 'en') messages = text; },
    t: (key: string, values: Record<string, string> = {}) =>
      (messages[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => values[name]),
    api: { url: (path: string) => path },
    ui: { Button: 'button', ControlDropdown: () => null, Input: 'input' },
    create: {
      FrameImage: () => null,
      SourceImage: () => el('img', { src: 'blob:fixture' }),
      dock: {
        Layout: ({ stage, rail, primary, controls, advanced, stageActions, action }:
          Record<string, ReactNode> & { action?: { content: ReactNode } }) =>
          el('main', null, stage, rail, primary, controls, advanced, stageActions, action?.content),
        Group: children, AdvancedRow: children, AdvancedGroup: children,
        TextChoice: choices, ChoiceTiles: choices, OptionList: () => null,
        RangeField: ({ value, inputLabel }: { value: number; inputLabel: string }) =>
          el('input', { value, readOnly: true, 'aria-label': inputLabel }),
        StageUpload: () => null, SourceStage: () => null,
      },
    },
  };
  const { View } = Object.values(define(host as unknown as ExtensionUiHost).workflows!)[0];
  return View as unknown as FC<Record<string, unknown>>;
}

function defaults(schema: { properties: Record<string, { type: unknown; default?: unknown }> }) {
  return Object.fromEntries(Object.entries(schema.properties).map(([key, entry]) => [key, entry.default]));
}

test('a board keeps parked shots across resizing and follows a loaded board while mounted', async () => {
  const View = editor((await import('../extensions/cinematic/ui')).default);
  const props = { aspectRatio: '16:9', prompt: 'A courier', references: 0 };
  let params = { ...defaults(board), frames: 9, rows: 3, cols: 3, aspectRatio: '16:9', frameShots: {} };
  function setParams(next: typeof params) { params = next; }
  const draw = () => el(View, { ...props, params, setParams });
  const view = render(draw());
  fireEvent.click(screen.getByLabelText('Scene 9 · Auto'));
  fireEvent.click(screen.getByText('Close-up', { selector: 'button' }));
  view.rerender(draw());
  fireEvent.click(screen.getByText('3', { selector: 'button' }));
  view.rerender(draw());
  expect(screen.getByLabelText('Scene 3 · Auto').getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByLabelText('Scene 9 · Close-up')).toBeNull();
  fireEvent.click(screen.getByText('9', { selector: 'button' }));
  view.rerender(draw());
  expect(screen.getByLabelText('Scene 9 · Close-up').getAttribute('aria-pressed')).toBe('true');
  params = { ...params, frameShots: { 8: 'Wide' } };
  view.rerender(draw());
  expect(screen.getByLabelText('Scene 9 · Wide')).toBeTruthy();
});

test('Reinterpret changes the restored settings while keeping the requested text policy', async () => {
  const View = editor((await import('../extensions/remaster/ui')).default);
  const setParams = mock();
  render(el(View, { references: 1, params: { style: 'Analog Film', text: 'Remove Text', fidelity: 60 }, setParams }));
  expect(screen.getByLabelText('Fidelity value').value).toBe('60');
  fireEvent.click(screen.getByText('Reinterpret'));
  expect(setParams).toHaveBeenCalledWith({
    style: 'Realistic Reconstruction', lighting: 'Lighting Correction', camera: 'Texture Enhancement',
    anatomy: 'Fix Anatomy', text: 'Remove Text', color: 'Color Correction', fidelity: 35,
  });
});

test('cell editing restores focus and only transparent output locks the background', async () => {
  const View = editor((await import('../extensions/sprite-sheet/ui')).default);
  const props = { params: defaults(sheet), aspectRatio: '1:1', setParams: mock(), references: 0 };
  const view = render(el(View, props));
  fireEvent.click(screen.getByLabelText('Edit cell 1 prompt'));
  const input = screen.getByLabelText('Cell 1 prompt');
  expect(input.closest('button')).toBeNull();
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByLabelText('Cell 1 prompt')).toBeNull();
  expect(document.activeElement).toBe(screen.getByLabelText('Edit cell 1 prompt'));
  const background = screen.getByLabelText('Background');
  expect(background.disabled).toBe(false);
  view.rerender(el(View, { ...props, outputBackground: 'transparent' }));
  expect(background.disabled).toBe(true);
  view.rerender(el(View, { ...props, references: 1, outputBackground: 'workflow' }));
  expect(background.disabled).toBe(false);
  const source = screen.getByText('Use source');
  expect(source.querySelector('img').getAttribute('src')).toBe('blob:fixture');
  fireEvent.click(source);
  expect(props.setParams).toHaveBeenCalledWith(expect.objectContaining({ view: 'Match Source', style: 'Preserve Style' }));
});

test('the sequence view retries, pages, respects keyboard focus and uploads the first frame', async () => {
  const View = editor((await import('../extensions/timeline/ui')).default);
  const sequence = {
    frames: [{ id: 'start', isOrigin: true, index: 0 }, { id: 'one', index: 1 }],
    sequenceId: 'start', sourceFrameId: 'one', currentRefIndex: 1, hasMore: true, hasError: true,
    retry: mock(), loadMore: mock(), select: mock(), upload: mock(), focusPrompt: mock(),
  };
  const props = { params: { ...defaults(timeline), direction: 'forward' }, aspectRatio: '1:1',
    setParams: mock(), sequence, references: 2 };
  const view = render(el(View, props));
  fireEvent.click(screen.getByText('Retry'));
  expect(sequence.retry).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Load more frames'));
  expect(sequence.loadMore).toHaveBeenCalledTimes(1);
  const frames = [...sequence.frames, { id: 'two', index: 2 }];
  await act(async () => view.rerender(el(View, { ...props,
    sequence: { ...sequence, frames, hasMore: false, hasError: false } })));
  expect(props.setParams).toHaveBeenLastCalledWith(expect.objectContaining({
    nextIndex: 3, sequenceId: 'start', sourceFrameId: 'one', isAnchored: true,
  }));
  expect(screen.queryByText('Load more frames')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  const other = document.body.appendChild(document.createElement('button'));
  fireEvent.keyDown(other, { key: 'ArrowLeft' });
  other.remove();
  expect(sequence.select).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: 'ArrowLeft' });
  expect(sequence.select).toHaveBeenLastCalledWith('start');
  fireEvent.click(screen.getByText('Frame 2'));
  expect(sequence.select).toHaveBeenLastCalledWith('two');
  view.rerender(el(View, { ...props, references: 0, sequence: { ...sequence, frames: [] } }));
  const upload = screen.getByLabelText('Upload file');
  expect(upload.closest('button')).toBeNull();
  fireEvent.click(screen.getByText('Create from prompt'));
  expect(sequence.focusPrompt).toHaveBeenCalledTimes(1);
  const file = new File(['image'], 'example.png', { type: 'image/png' });
  fireEvent.change(upload, { target: { files: [file] } });
  expect(sequence.upload).toHaveBeenCalledWith(file);
});

test('unavailable actions, missing sources and provider blocks prevent review, then a batch sends one request per pose', async () => {
  const View = editor((await import('../extensions/character-lab/ui')).default);
  type Requests = Parameters<NonNullable<ExtensionWorkflowViewProps['reviewActions']>>[0];
  const reviewActions = mock(async (_requests: Requests) => true);
  const props = { prompt: 'A courier', references: 0, reviewActions, setParams: mock() };
  const draw = (mode: string, options = {}) => el(View, { ...props, params: { mode }, ...options });
  const view = render(draw('motion'));
  const review = () => screen.getByRole('button', { name: /^Review/ });
  expect(review().disabled).toBe(true);
  expect(screen.getByRole('status').textContent).toContain('Video generation');
  view.rerender(draw('effects'));
  expect(review().disabled).toBe(true);
  expect(screen.getByRole('status').textContent).toContain('needs a source');
  view.rerender(draw('effects', { references: 1 }));
  expect(review().disabled).toBe(false);
  view.rerender(draw('poses', { generateBlock: 'Choose a model' }));
  expect(screen.getByRole('status').textContent).toBe('Choose a model');
  expect(review().disabled).toBe(true);
  fireEvent.click(review());
  view.rerender(draw('poses', { aliasView: 'poses', prompt: 'Pose instructions' }));
  const instructions = screen.getByDisplayValue('Pose instructions');
  fireEvent.change(instructions, { target: { value: 'Revised pose' } });
  expect(props.setParams).toHaveBeenLastCalledWith(expect.objectContaining({
    mode: 'poses', additionalPrompt: 'Revised pose',
  }));
  view.rerender(draw('scenes', { aliasView: 'scenes', prompt: 'Scene instructions' }));
  expect(screen.queryByDisplayValue('Revised pose')).toBeNull();
  expect(screen.getByDisplayValue('Scene instructions')).toBeTruthy();
  view.rerender(draw('poses'));
  fireEvent.click(screen.getByText(/^Browse ·/));
  fireEvent.click(screen.getByRole('button', { name: /^Batch · 5 ·/ }));
  expect(reviewActions).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(review()));
  expect(reviewActions).toHaveBeenCalledTimes(1);
  const requests = reviewActions.mock.calls[0][0];
  expect(requests.map(({ params }) => params.actionId)).toEqual([
    'poses:front', 'poses:back', 'poses:left', 'poses:right', 'poses:three_quarter',
  ]);
  for (const { prompt, params } of requests) {
    expect(prompt.split('\n')[0]).toContain(String(params.actionPrompt).replace(/\.$/, ''));
    expect(prompt).not.toContain('Batch request');
    expect(params.batchCount).toBeUndefined();
  }
});
