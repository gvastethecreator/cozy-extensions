import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ExtensionUiHost, ExtensionWorkflowViewProps as Props } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import css from './runDock.css' with { type: 'text' };

type Review = NonNullable<Props['reviewRun']>;
export function useOrderedRun(id: string) {
  const controller = useRef<AbortController | null>(null);
  const [step, show] = useState('');
  const [error, fail] = useState('');
  const [stopping, stop] = useState(false);
  useEffect(() => {
    show('');
    fail('');
    stop(false);
    return () => {
      controller.current?.abort();
      controller.current = null;
    };
  }, [id]);
  return {
    step,
    error,
    clearError: () => fail(''),
    stopping,
    stop: () => {
      controller.current?.abort();
      stop(true);
    },
    async start(
      build: () => Promise<Parameters<Review>[0]>,
      review: Review,
      prepare: Parameters<Review>[1],
      finish: () => Promise<void>,
      refresh: () => Promise<void>,
      fallback: string,
    ) {
      if (controller.current) return;
      const task = new AbortController();
      controller.current = task;
      show('…');
      fail('');
      stop(false);
      try {
        const list = await build();
        if (task.signal.aborted) return;
        const complete = await review(
          list,
          async (key) => {
            show(String(list.findIndex((item) => item.id === key) + 1) + ' / ' + list.length);
            return prepare(key);
          },
          task.signal,
        );
        if (complete && !task.signal.aborted) await finish();
      } catch (e) {
        if (!task.signal.aborted) fail(e instanceof Error && e.message ? e.message : fallback);
      } finally {
        if (controller.current === task) {
          await refresh();
          controller.current = null;
          show('');
          stop(false);
        }
      }
    },
  };
}

export function RunDock({
  host,
  props,
  title,
  rail,
  children,
  controls,
  queue,
  label,
  disabled,
  execute,
  hint,
}: {
  host: ExtensionUiHost;
  props: Props;
  title: string;
  rail: ReactNode;
  children: ReactNode;
  controls: ReactNode;
  queue: ReturnType<typeof useOrderedRun>;
  label: string;
  disabled: boolean;
  execute: () => void;
  hint?: string | null;
}) {
  const { t } = host;
  const { dock, ReferencePreview } = createComponents(host);
  const { Layout } = dock!;
  const { Button } = uiComponents(host);
  const input = useRef<HTMLInputElement>(null);
  const running = !!queue.step;
  const locked = running || props.isGenerating;
  const click = running ? queue.stop : execute;
  return (
    <Layout
      title={title}
      rail={
        <div className="cv run-rail">
          <style>{css}</style>
          {!props.params.runId && (
            <label>
              {t('runSubject')}
              <textarea
                rows={3}
                data-prompt-input
                disabled={locked}
                value={props.prompt}
                onChange={(event) => props.setPrompt(event.target.value)}
                placeholder={t('runHint')}
              />
            </label>
          )}
          {props.references > 0 && (
            <div className="run-reference">
              <ReferencePreview removeLabel={t('runRemove')} />
            </div>
          )}
          {props.addReferences && props.references < 4 && (
            <>
              <input
                type="file"
                accept="image/*"
                multiple
                hidden
                ref={input}
                onChange={(ev) => {
                  props.addReferences?.(Array.from(ev.currentTarget.files ?? []));
                  ev.currentTarget.value = '';
                }}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={locked}
                onClick={() => input.current?.click()}
              >
                {t('runAdd')}
              </Button>
            </>
          )}
          {rail}
        </div>
      }
      stage={children}
      controls={<div className="cv workflow-dock run-dock">{controls}</div>}
      action={{
        execute,
        disabled: disabled || running,
        content: (
          <div className="workflow-run">
            <Button
              className="create-generate-button workflow-run-button"
              type="button"
              disabled={running ? queue.stopping : disabled}
              onClick={click}
            >
              {running ? t(queue.stopping ? 'runStopping' : 'runStop') + ' · ' + queue.step : label}
            </Button>
            <span role={queue.error ? 'alert' : 'status'}>
              {running ? t('runProgress') : queue.error || hint}
            </span>
          </div>
        ),
      }}
    />
  );
}
