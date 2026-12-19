import { useEffect, useRef, useState } from 'react';
import { defineUi, type ExtensionViewProps } from '@cozy-extensions/sdk';
import { EmptyState, Notice, Row, Segments, ViewHeader, viewCss } from '../../shared/view';
import { match, presets, type Picture, type Preset, type Recipe } from '../presets';
import { useOffer } from './connection';
import { Player, type Take } from './player';
import { start, type Edit, type Job } from './worker';
import { en, es } from './messages';
import css from './sound.css' with { type: 'text' };

const initial: Recipe = {
  preset: 'coin', pitch: 0, seconds: 0.8, intensity: 70, seed: 1, bpm: 120, bars: 2,
  notes: [12, 19, 16, 24, 21, 16, 14, 19],
};
const selection = (end: number): Edit => ({
  start: 0, end, join: 0, fade: 0, normalize: false, silence: false,
});
const wave = <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none"
  stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
  <path d="M3 10v4M7.5 6v12M12 3v18M16.5 8v8M21 10v4" />
</svg>;

export default defineUi(host => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { t } = host;

  function Main({ active, handoff }: ExtensionViewProps) {
    const [mode, setMode] = useState<'effect' | 'edit'>('effect');
    const [words, setWords] = useState('');
    const [picked, setPicked] = useState(false);
    const [recipe, setRecipe] = useState(initial);
    const [picture, setPicture] = useState<Picture>();
    const [spaces, setSpaces] = useState<{id: string; name: string}[]>([]);
    const [workspace, setWorkspace] = useState('');
    const [edit, setEdit] = useState(selection(0));
    const [edge, setEdge] = useState('none');
    const [ms, setMs] = useState(12);
    const [take, setTake] = useState<Take>();
    const [previous, setPrevious] = useState<Take>();
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [changed, setChanged] = useState(false);
    const file = useRef<HTMLInputElement>(null);
    const thumbnail = useRef<HTMLImageElement>(null);
    const task = useRef<() => void>(() => {});
    const last = useRef<number | undefined>(undefined);
    const { offer, review, offline } = useOffer(host, active);
    const editing = mode === 'edit';
    const ambience = recipe.preset === 'wind' || recipe.preset === 'rain';
    const music = recipe.preset === 'notes';
    const found = match(words || picture?.tags.join(' ') || '');
    const update = (change: Partial<Recipe>) => setRecipe(old => ({ ...old, ...change }));

    function dirty() { setChanged(true); setError(''); }
    function choose(preset?: Preset, pitch = 0, seconds = 0.8) {
      dirty();
      setPicked(!!preset);
      setMode('effect');
      update({ preset: preset ?? 'coin', pitch, seconds: preset === 'wind' || preset === 'rain' ? 6 : seconds });
    }
    function reset(frames: number) {
      setEdit(selection(frames));
      setEdge('none');
      setMs(12);
      setError('');
      setChanged(false);
    }
    function cancel() {
      task.current();
      task.current = () => {};
      setBusy('');
    }
    useEffect(() => {
      if (!active) cancel();
      return () => { task.current(); };
    }, [active]);
    useEffect(() => {
      if (!take || take.saved) return;
      const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
      window.addEventListener('beforeunload', warn);
      return () => window.removeEventListener('beforeunload', warn);
    }, [take]);
    function clearPicture() {
      setPicture(undefined);
      setSpaces([]);
      setWorkspace('');
      setError('');
    }
    async function openPicture(id: string, space?: string) {
      let stopped = false;
      task.current = () => { stopped = true; last.current = undefined; };
      setBusy('loading');
      try {
        if (!space) {
          const list = await host.api.json<typeof spaces>('workspaces');
          if (stopped) return;
          if (!list.length) throw Error();
          if (list.length > 1) { setSpaces(list); return; }
          space = list[0].id;
        }
        const query = new URLSearchParams({ id, workspace: space });
        const result = await host.api.json<Picture>('picture?' + query);
        if (stopped) return;
        setWorkspace(space);
        setPicture(result);
        const tags = match(result.tags.join(' '));
        choose(tags.preset, tags.pitch, tags.seconds);
      } catch {
        if (!stopped) { setPicture(undefined); setError('missing'); }
      } finally {
        if (!stopped) { task.current = () => {}; setBusy(''); }
      }
    }
    useEffect(() => {
      if (!active || !handoff || handoff.action !== 'sound' || handoff.id === last.current) return;
      cancel();
      last.current = handoff.id;
      clearPicture();
      setWords('');
      choose();
      if (handoff.imageIds?.length !== 1) { setError('missing'); return; }
      void openPicture(handoff.imageIds[0], handoff.workspaceId);

    }, [active, handoff?.id]);

    function run(job: Job) {
      if (take && !take.saved && !('edit' in job) && !window.confirm(t('discard'))) return;
      setError('');
      setBusy('file' in job ? 'loading' : 'working');
      try {
        task.current = start(job, result => {
          task.current = () => {};
          setBusy('');
          if ('error' in result) {
            setError(Object.hasOwn(en, result.error) ? result.error : 'worker');
            return;
          }
          const original = 'edit' in job ? take : undefined;
          const settings = 'recipe' in job ? job.recipe : original?.recipe;
          const name = 'file' in job ? job.file.name : (settings?.preset ?? 'audio') + (original ? '-cut' : '') + '.wav';
          setPrevious(original);
          setTake({ ...result, name, recipe: settings, saved: 'file' in job,
            imageId: 'recipe' in job ? picture?.id : original?.imageId });
          reset(result.frames);
        });
      } catch { setBusy(''); setError('worker'); }
    }
    function preview(confirmed = false) {
      if (!editing) { if (picked) run({ recipe }); return; }
      if (!take) return;
      const length = Math.round(ms * take.rate / 1000);
      run({ bytes: take.bytes, edit: { ...edit, confirmed,
        join: !edit.silence && edge === 'join' ? length : 0,
        fade: !edit.silence && edge === 'fade' ? length : 0 } });
    }
    function suggestPitch() {
      const image = thumbnail.current;
      if (!image?.naturalWidth) { setError('brightnessError'); return; }
      const pixel = document.createElement('canvas');
      pixel.width = pixel.height = 1;
      const context = pixel.getContext('2d')!;
      try {
        context.drawImage(image, 0, 0, 1, 1);
        const [r,g,b] = context.getImageData(0, 0, 1, 1).data;
        dirty();
        update({ pitch: Math.round((0.213*r + 0.715*g + 0.072*b) / 255 * 12 - 6) });
      } catch { setError('brightnessError'); }
    }
    function number(key: string, value: number, min: number, max: number, change: (value: number) => void, step = 1) {
      return <Row label={t(key)}>
        <input type="number" aria-label={t(key)} value={Number.isNaN(value) ? '' : value}
          min={min} max={max} step={step} required onChange={e => { dirty(); change(e.target.valueAsNumber); }} />
      </Row>;
    }
    const state = busy || (error ? 'failed' : changed && !editing && !picked ? 'empty' : changed && take ? 'pending' : take ? 'ready' : 'empty');
    const ready = take && !changed && !busy;
    const chooseFile = () => file.current?.click();
    return <section className="cv sound" aria-label={t('title')}>
      <style>{viewCss + css}</style>
      <div className="sound-body">
        <ViewHeader icon={wave} title={t('title')} tone={busy ? 'busy' : error ? 'bad' : ready ? 'good' : 'off'}
          state={t(state)} />
        {offline && <Notice tone="warning">{t('offline')}</Notice>}
        {offer && <Notice tone="note" action={<div className="sound-line">
          <button className="sound-button" disabled={!!busy} onClick={() => {
            clearPicture(); setWords(''); choose(offer.preset); review.current(offer.id);
          }}>{t('use')}</button>
          <button className="sound-button" onClick={() => review.current(offer.id)}>{t('dismiss')}</button>
        </div>}>{t('offer')} · {t(offer.preset)}</Notice>}
        <div className="sound-grid">
          <form className="cv-card" onSubmit={event => { event.preventDefault(); if (!busy) preview(); }}>
            <fieldset disabled={!!busy}>
              <Segments label={t('mode')} value={mode} options={[
                {value: 'effect', label: t('effect')}, {value: 'edit', label: t('edit')},
              ]} onChange={next => { setMode(next); reset(take?.frames ?? 0); }} />
              {!editing ? <>
                {spaces.length > 1 && <Row label={t('workspace')}>
                  <select value={workspace} aria-label={t('workspace')} onChange={e => {
                    setWorkspace(e.target.value); setPicture(undefined); setWords(''); choose();
                    void openPicture(handoff!.imageIds![0], e.target.value);
                  }}>
                    <option disabled value="">{t('chooseWorkspace')}</option>
                    {spaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </Row>}
                {picture && <div className="sound-line">
                  {picture.thumbnailUrl && <img ref={thumbnail} width="44" height="44" alt={t('picture')}
                    src={host.library.thumbnail(picture.thumbnailUrl, 96)} />}
                  <span>{words || (picked && found.preset !== recipe.preset) ? t('picture') : found.reason ? t('tag') + ' · ' + found.reason : t('noTag')}</span>
                  <button type="button" className="sound-button" onClick={() => { clearPicture(); dirty(); }}>{t('clear')}</button>
                </div>}
                <Row label={t('description')}>
                  <input aria-label={t('description')} maxLength={140} value={words} placeholder={t('sample')}
                    onChange={e => {
                      setWords(e.target.value);
                      const result = match(e.target.value || picture?.tags.join(' ') || '');
                      choose(result.preset, result.pitch, result.seconds);
                    }} />
                </Row>
                {words && !found.preset && !picked && <p role="alert">{t('unknown')}</p>}
                {words && found.ignored.length > 0 && <p className="cv-hint">{t('ignored')} · {found.ignored.join(', ')}</p>}
                <Row label={t('preset')}>
                  <select aria-label={t('preset')} value={picked ? recipe.preset : ''} onChange={e =>
                    { setWords(''); choose(e.target.value as Preset, found.pitch, found.seconds); }}>
                    <option disabled value="">{t('pick')}</option>
                    {presets.map(key => <option key={key} value={key}>{t(key)}</option>)}
                  </select>
                </Row>
                {picked && (music ? <>
                  {number('tempo', recipe.bpm, 40, 200, bpm => update({ bpm }))}
                  <Row label={t('bars')}><Segments label={t('bars')} value={String(recipe.bars)}
                    options={['2','4'].map(value => ({value, label: value}))}
                    onChange={value => { dirty(); update({ bars: Number(value) }); }} /></Row>
                  <h3>{t('pattern')}</h3>
                  <div className="sound-notes">{recipe.notes.map((note, i) =>
                    <select key={i} aria-label={t('pattern') + ' ' + (i + 1)} value={note} onChange={e => {
                      dirty(); update({ notes: recipe.notes.map((n,j) => i === j ? Number(e.target.value) : n) });
                    }}>
                      {[0,12,14,16,17,19,21,23,24].map((value, j) =>
                        <option key={value} value={value}>{[t('rest'),'C4','D4','E4','F4','G4','A4','B4','C5'][j]}</option>)}
                    </select>)}</div>
                </> : <>
                  {ambience ? number('intensity', recipe.intensity, 1, 100, intensity => update({ intensity }))
                    : number('pitch', recipe.pitch, -12, 12, pitch => update({ pitch }))}
                  {!ambience && picture?.thumbnailUrl && <button type="button" className="sound-button" onClick={suggestPitch}>
                    {t('brightness')}
                  </button>}
                  {number('duration', recipe.seconds, ambience ? 4 : 0.1, ambience ? 12 : 3, seconds => update({ seconds }), 0.01)}
                  {(ambience || recipe.preset === 'hit') && number('seed', recipe.seed, 1, 2147483646, seed => update({ seed }))}
                </>)}
              </> : <>
                <input hidden ref={file} type="file" accept=".wav,audio/wav" onChange={e => {
                  const chosen = e.target.files?.[0];
                  e.target.value = '';
                  if (chosen) run({ file: chosen });
                }} />
                <button type="button" className="sound-button" onClick={chooseFile}>{t('open')}</button>
                {take && <>
                  <Row label={t('source')}>{take.name}</Row>
                  <Row label={t('operation')}><Segments label={t('operation')} value={edit.silence ? 'silence' : 'trim'}
                    options={['trim','silence'].map(value => ({value,label:t(value)}))}
                    onChange={value => { dirty(); setEdit({...edit, silence:value === 'silence'}); }} /></Row>
                  {number('start',edit.start,0,take.frames-1,start => setEdit({...edit,start}))}
                  {number('end',edit.end,1,take.frames,end => setEdit({...edit,end}))}
                  {!edit.silence && <>
                    <Row label={t('edges')}><select aria-label={t('edges')} value={edge}
                      onChange={e => { dirty(); setEdge(e.target.value); }}>
                      {['none','fade','join'].map(value => <option key={value} value={value}>{t(value)}</option>)}
                    </select></Row>
                    {edge !== 'none' && number('fadeMs',ms,1,500,setMs)}
                  </>}
                  <Row label={t('normalize')}><label><input type="checkbox" aria-label={t('normalize')} checked={edit.normalize}
                    onChange={e => { dirty(); setEdit({...edit,normalize:e.target.checked}); }} /> −1 dBFS</label></Row>
                  {previous && !changed && <button type="button" className="sound-button" onClick={() => {
                    setTake(previous); setPrevious(undefined); reset(previous.frames);
                  }}>{t('undo')}</button>}
                </>}
              </>}
              {(editing ? take : picked) && <button className={'sound-button' + (ready ? '' : ' sound-primary')} type="submit">
                {t('preview')}
              </button>}
            </fieldset>
          </form>
          <div className="cv-card sound-preview">
            {error && <Notice action={error === 'boost'
              ? <button className="sound-button" onClick={() => preview(true)}>{t('confirm')}</button>
              : error === 'range' || error === 'overlap'
              ? <button className="sound-button" onClick={() => reset(take!.frames)}>{t('reset')}</button>
              : undefined}>{t(error)}</Notice>}
            {busy ? <EmptyState icon={wave} title={t(busy)}>
              <button className="sound-button" onClick={cancel}>{t('cancel')}</button>
            </EmptyState> : active && ready && take ? <>
              <Row label={t('result')}>{take.frames} {t('frames')}</Row>
              <Player take={take} t={t} editing={editing} edit={() => { setMode('edit'); reset(take.frames); }}
                save={() => setTake({...take, saved:true})} />
            </> : error && editing ? null : <EmptyState icon={wave} title={t(take && (picked || editing) ? 'pending' : 'empty')}
              text={take && (picked || editing) ? undefined : t(editing ? 'noAudio' : 'startHere')}>
              {take && <button className="sound-button" onClick={() => {
                if (!editing && take.recipe) {
                  clearPicture();
                  setRecipe(take.recipe);
                  setWords('');
                  setPicked(true);
                }
                setMode('edit');
                reset(take.frames);
              }}>{t('restore')}</button>}
            </EmptyState>}
          </div>
        </div>
      </div>
    </section>;
  }
  return { views: { main: Main } };
});
