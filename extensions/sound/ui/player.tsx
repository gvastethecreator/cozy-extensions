import { useEffect, useRef, useState } from 'react';
import { Icon, Range, Row } from '../../shared/view';
import type { Clip } from './worker';
import type { Recipe } from '../presets';

export type Take = Clip & { name: string; recipe?: Recipe; imageId?: string; saved: boolean };

export function Player({
  take,
  t,
  save,
  edit,
  editing,
}: {
  take: Take;
  t: (key: string) => string;
  save: () => void;
  edit: () => void;
  editing: boolean;
}) {
  const [url, setUrl] = useState('');
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);
  const [volume, setVolume] = useState(60);
  const [loop, setLoop] = useState(false);
  const [time, setTime] = useState(0);
  const audio = useRef<AudioContext | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const gain = useRef<GainNode | null>(null);
  const duration = take.frames / take.rate;
  const format = (n: number) => n.toFixed(3);
  useEffect(() => {
    const link = URL.createObjectURL(new Blob([take.bytes], { type: 'audio/wav' }));
    setUrl(link);
    setPlaying(false);
    setTime(0);
    setError(false);
    return () => {
      URL.revokeObjectURL(link);
      source.current?.stop();
      source.current = null;
      void audio.current?.close();
      audio.current = null;
    };
  }, [take.bytes]);
  useEffect(() => {
    if (!playing) return;
    const start = audio.current!.currentTime;
    const timer = window.setInterval(
      () => setTime((audio.current!.currentTime - start) % duration),
      40,
    );
    return () => window.clearInterval(timer);
  }, [playing, duration]);
  function stop() {
    source.current?.stop();
    source.current = null;
    setPlaying(false);
    setTime(0);
  }
  async function play() {
    setError(false);
    try {
      const context = (audio.current ??= new AudioContext());
      await context.resume();
      if (context !== audio.current || source.current) return;
      // Copy PCM from the exact download bytes. No second synthesis or codec conversion.
      const samples = new DataView(take.bytes, 44);
      const buffer = context.createBuffer(take.channels, take.frames, take.rate);
      for (let c = 0; c < take.channels; c++) {
        const channel = buffer.getChannelData(c);
        for (let i = 0; i < take.frames; i++)
          channel[i] = samples.getInt16((i * take.channels + c) * 2, true) / 32768;
      }
      const node = context.createBufferSource();
      const level = context.createGain();
      level.gain.value = volume / 100;
      gain.current = level;
      node.buffer = buffer;
      node.loop = loop;
      node.connect(level).connect(context.destination);
      node.onended = () => {
        node.disconnect();
        level.disconnect();
        if (node === source.current) {
          source.current = null;
          setPlaying(false);
          setTime(0);
        }
      };
      node.start();
      source.current = node;
      setPlaying(true);
    } catch {
      setError(true);
    }
  }
  return (
    <>
      <div className="sound-line">
        <h3>{take.name}</h3>
        <span className="cv-hint">
          {take.rate / 1000} kHz · {t(take.channels === 2 ? 'stereo' : 'mono')}
        </span>
      </div>
      <svg
        className="sound-wave"
        viewBox="0 0 480 120"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {Array.from(take.peaks, (peak, i) => {
          const h = Math.max(1, peak * 58);
          return (
            <path
              key={i}
              d={`M${i * 3 + 1} ${60 - h}v${h * 2}`}
              strokeWidth="2"
              stroke={i / take.peaks.length < time / duration ? 'var(--wb-ink)' : 'currentColor'}
            />
          );
        })}
      </svg>
      <div className="sound-line">
        <button className="sound-button" onClick={playing ? stop : play}>
          {playing ? <span aria-hidden="true">■</span> : <Icon name="play" />}
          {t(playing ? 'stop' : 'play')}
        </button>
        <output aria-live="off">
          {format(time)} / {format(duration)} s
        </output>
        <button
          className="sound-button"
          aria-pressed={loop}
          onClick={() => {
            if (source.current) source.current.loop = !loop;
            setLoop(!loop);
          }}
        >
          <Icon name="repeat" />
          {t('loop')}
        </button>
      </div>
      <Row label={t('volume')}>
        <Range
          aria-label={t('volume')}
          value={volume}
          onChange={(e) => {
            const next = e.target.valueAsNumber;
            setVolume(next);
            if (gain.current) gain.current.gain.value = next / 100;
          }}
        />
        <output>{volume}%</output>
      </Row>
      {error && <p role="alert">{t('playError')}</p>}
      <div className="sound-line">
        {!editing && (
          <button
            className="sound-button"
            onClick={() => {
              stop();
              edit();
            }}
          >
            {t('edit')}
          </button>
        )}
        {url && (
          <a className="sound-button sound-primary" href={url} download={take.name} onClick={save}>
            <Icon name="download" />
            {t('export')}
          </a>
        )}
      </div>
      {!take.saved && <p className="cv-hint">{t('unsaved')}</p>}
    </>
  );
}
