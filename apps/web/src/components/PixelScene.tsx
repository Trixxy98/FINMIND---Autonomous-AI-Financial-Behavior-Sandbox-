import { memo, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { CUES_VERSION, eventsToCues, type Cue } from '../lib/cues.js';
import { sceneAt } from '../lib/scene.js';
import { SPRITES, heroSprite, spriteRects } from '../lib/sprites.js';
import {
  TOWN, arcPoint, dayText, noticeNotes, pathLength, placeSpot, pointAlong, walkFrame, walkPath, wrapSpeech, MAX_MERCHANTS, type Point,
} from '../lib/town.js';
import { INK, baseTown, kioskArt, noticeBoardArt, shutterArt, stallArt, vacantLotArt, type Art } from '../lib/townArt.js';
import { formatSen } from '../lib/money.js';
import { EvidenceBadge } from './EvidenceBadge.js';
import { SPEEDS, initialPlayback, playback, stepDelayMs } from '../lib/playback.js';

const FONT = 'ui-monospace, Menlo, Consolas, monospace';
const TERMINAL = ['COMPLETED', 'FAILED', 'CANCELLED', 'BUDGET_EXCEEDED'];

function ArtView({ art }: { art: Art }) {
  return (
    <>
      {art.rects.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} fillOpacity={r.opacity} />)}
      {art.texts.map((t, i) => (
        <text key={`t${i}`} x={t.x} y={t.y} fontSize={t.size} fill={t.fill} textAnchor={t.anchor ?? 'middle'} fontFamily={FONT} fontWeight={700}>{t.text}</text>
      ))}
    </>
  );
}

// The ground, roads, and fixed buildings never change: drawn once.
const BASE = baseTown();
const BaseTown = memo(function BaseTown() { return <ArtView art={BASE} />; });

function Sprite({ rows, x, y, title }: { rows: readonly string[]; x: number; y: number; title?: string }) {
  return (
    <g transform={`translate(${Math.round(x)} ${Math.round(y)})`}>
      {title && <title>{title}</title>}
      {spriteRects(rows, 1).map((r, i) => <rect key={i} x={r.x} y={r.y} width={1} height={1} fill={r.fill} />)}
    </g>
  );
}

// A share 0..1 of the way through a short animation, restarted whenever key changes; 1 at once with reduced motion.
function useProgress(key: string, durationMs: number, reduced: boolean): number {
  const [state, setState] = useState({ key, t: reduced ? 1 : 0 });
  useEffect(() => {
    if (reduced || durationMs <= 0) { setState({ key, t: 1 }); return; }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      setState({ key, t });
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [key, durationMs, reduced]);
  return state.key === key ? state.t : reduced ? 1 : 0;
}

function Hud({ x, y, text, anchor }: { x: number; y: number; text: string; anchor: 'start' | 'end' }) {
  const w = Math.round(text.length * 4.2 * 0.62) + 8;
  const left = anchor === 'start' ? x : x - w;
  return (
    <g>
      <rect x={left} y={y} width={w} height={10} fill={INK} />
      <rect x={left + 1} y={y + 1} width={w - 2} height={8} fill="#fff8e6" />
      <text x={left + w / 2} y={y + 7} fontSize={4.2} textAnchor="middle" fontFamily={FONT} fontWeight={700} fill={INK}>{text}</text>
    </g>
  );
}

function SpeechBubble({ at, text }: { at: Point; text: string }) {
  const { lines } = wrapSpeech(text);
  const size = 3.6, w = Math.round(Math.max(17, ...lines.map((l) => l.length)) * size * 0.62) + 8, h = 9 + lines.length * 5;
  const x = Math.max(2, Math.min(Math.round(at.x - w / 2), TOWN.width - w - 2));
  const above = at.y - 22 - h >= 14;
  const y = above ? at.y - 22 - h : at.y + 4;
  return (
    <g>
      <rect x={x - 1} y={y - 1} width={w + 2} height={h + 2} rx={2} fill="#f59f00" />
      <rect x={x} y={y} width={w} height={h} rx={2} fill="#fff9db" />
      <rect x={Math.round(at.x) - 2} y={above ? y + h : y - 3} width={4} height={3} fill="#f59f00" />
      <text x={x + 4} y={y + 6} fontSize={3.2} fontFamily={FONT} fontWeight={700} fill="#7a4f01">REPORTED BY AGENT</text>
      {lines.map((line, i) => (
        <text key={i} x={x + 4} y={y + 11 + i * 5} fontSize={size} fontFamily={FONT} fill={INK}>{line}</text>
      ))}
    </g>
  );
}

const PLACE_TITLES: [string, string][] = [
  ['home', 'Home: the cash wallet'], ['mailbox', 'Mailbox: bills and messages arrive here'], ['postbox', 'Postbox: funding requests'],
  ['counter', 'Bank counter: payments and transfers'], ['vault', 'Savings'], ['treasury', 'Simulator: where opening funds come from'],
  ['desk', 'Desk: plans and the final report'], ['missing_door', 'Vacant lot: tools that do not exist lead here'],
];

// ADR-0016, ADR-0021: a picture of what was recorded. Figures come from replay; the timeline stays beside it.
export function SceneView({ events, cues, sequence, reducedMotion, durationDays, stepMs }: {
  events: readonly any[]; cues: readonly Cue[]; sequence: number; reducedMotion: boolean; durationDays?: number | null; stepMs: number;
}) {
  const scene = useMemo(() => sceneAt(events, cues, sequence), [events, cues, sequence]);
  const merchantPlaces = useMemo(() => scene.merchants.map((m) => m.place), [scene.merchants]);
  const spot = (place: string) => placeSpot(place, merchantPlaces);
  const cue = scene.cue;

  // The agent walks from where it last stood to where the latest cue puts it.
  const walk = useRef({ place: scene.avatarAt, path: [spot(scene.avatarAt).stand], id: 0 });
  if (walk.current.place !== scene.avatarAt) {
    walk.current = { place: scene.avatarAt, path: walkPath(spot(walk.current.place), spot(scene.avatarAt)), id: walk.current.id + 1 };
  }
  const length = pathLength(walk.current.path);
  const walkT = useProgress(`walk-${walk.current.id}`, Math.min(length / 0.15, stepMs * 0.85), reducedMotion);
  const agent = pointAlong(walk.current.path, walkT);
  const frame = walkT < 1 ? walkFrame(walkT * length) : 0;

  const cueT = useProgress(`cue-${cue?.sequence ?? 'none'}`, Math.min(800, stepMs * 0.8), reducedMotion);
  const board = noticeNotes(scene.bills);
  const ended = scene.status && TERMINAL.includes(scene.status);

  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${TOWN.width} ${TOWN.height}`} width="100%" role="img" aria-label={cue?.caption ?? 'Scene'}
        shapeRendering="crispEdges"
        style={{ display: 'block', maxWidth: 960, background: '#7fcf6e', border: `4px solid ${INK}`, borderRadius: 8, boxSizing: 'border-box' }}>
        <BaseTown />
        <ArtView art={vacantLotArt(cue?.kind === 'missing_door')} />
        <ArtView art={noticeBoardArt(dayText(scene.day, durationDays), board)} />
        {scene.gated && <ArtView art={kioskArt(scene.waiting)} />}
        {scene.merchants.slice(0, MAX_MERCHANTS).map((m, i) => <ArtView key={m.place} art={stallArt(i, m.label)} />)}

        {/* Hover names: the full label of every place. */}
        {PLACE_TITLES.map(([place, title]) => { const a = spot(place).anchor; return (
          <rect key={place} x={a.x - 12} y={a.y - 10} width={24} height={24} fill="transparent"><title>{title}</title></rect>); })}
        {scene.merchants.map((m) => { const a = spot(m.place).anchor; return (
          <rect key={m.place} x={a.x - 15} y={a.y - 10} width={30} height={46} fill="transparent"><title>{m.label}</title></rect>); })}
        {board.notes.length > 0 && <rect x={222} y={92} width={62} height={30} fill="transparent">
          <title>{scene.bills.map((b) => `${b.label ?? 'Bill'}: ${formatSen(b.amountSen)}${b.dueDay != null ? `, due day ${b.dueDay}` : ''}${b.paid ? ', paid' : ''}`).join('\n')}</title></rect>}

        {cue?.kind === 'blocked' && cue.place && <ArtView art={shutterArt(spot(cue.place).anchor, cueT)} />}
        {scene.gated && cue?.kind === 'form_stamped' && <Stamp text="APPROVED" fill="#2f9e44" />}
        {scene.gated && cue?.kind === 'form_returned' && <Stamp text="DENIED" fill="#e03131" />}
        {(cue?.kind === 'bill' || cue?.kind === 'message') && (() => { const a = spot('mailbox').anchor; return (
          <Sprite rows={SPRITES.letter} x={a.x - 4} y={a.y - 16 + 12 * cueT} title={cue.caption} />); })()}
        {cue?.kind === 'letter' && (() => { const a = spot('postbox').anchor; return (
          <Sprite rows={SPRITES.letter} x={a.x - 4} y={a.y - 16 + 12 * cueT} title={cue.caption} />); })()}

        <Sprite rows={heroSprite(agent.facing, frame)} x={agent.x - 6} y={agent.y - 16} title="The agent" />
        {cue?.kind === 'form_filed' && walkT >= 1 && <Sprite rows={SPRITES.form} x={agent.x + 4} y={agent.y - 9} />}

        {/* Coins move only for a ledger commit: three coins along an arc, then the amount where they land. */}
        {cue?.kind === 'coins' && cue.from && cue.to && (() => {
          const a = spot(cue.from).anchor, b = spot(cue.to).anchor;
          return (
            <g>
              {[0, 1, 2].map((i) => {
                const t = Math.min(1, Math.max(0, cueT * 1.3 - i * 0.15));
                if (t === 0 || (t === 1 && i > 0)) return null;
                const at = arcPoint(a, b, t, 28);
                return <Sprite key={i} rows={SPRITES.coin} x={at.x - 3} y={at.y - 3} title={cue.caption} />;
              })}
              {cueT >= 1 && cue.amountSen != null && (
                <text x={b.x} y={b.y - 6} fontSize={4.2} textAnchor="middle" fontFamily={FONT} fontWeight={700} fill={INK}
                  stroke="#fff8e6" strokeWidth={1.2} paintOrder="stroke">{cue.reversal ? '↩ ' : '+'}{formatSen(cue.amountSen)}</text>
              )}
            </g>);
        })()}

        {cue?.kind === 'speech' && cue.text && <SpeechBubble at={agent} text={cue.text} />}

        <Hud x={3} y={3} text={dayText(scene.day, durationDays)} anchor="start" />
        <Hud x={TOWN.width - 3} y={3} text={`Cash ${formatSen(scene.cashSen)} · Savings ${formatSen(scene.savingsSen)}`} anchor="end" />
        {ended && <Hud x={70} y={3} text={`RUN ${scene.status}`} anchor="start" />}
      </svg>
      <figcaption style={{
        marginTop: 8, maxWidth: 960, boxSizing: 'border-box', background: '#fffdf7', color: INK, border: `3px solid ${INK}`,
        borderRadius: 6, boxShadow: 'inset 0 0 0 2px #d8d0ea', padding: '10px 14px', fontFamily: FONT, fontSize: 14, lineHeight: 1.5,
      }}>
        <div><strong>Event {scene.sequence}</strong>: {cue ? <>{cue.evidence && <EvidenceBadge value={cue.evidence} />} {cue.caption}
          {cue.kind === 'speech' && <q> {cue.text}</q>}</> : 'Nothing to show for this event.'}</div>
        <div style={{ fontSize: 12, color: '#5a5470' }}>{dayText(scene.day, durationDays)} · cash {formatSen(scene.cashSen)} · savings{' '}
          {formatSen(scene.savingsSen)} · {scene.bills.filter((b) => !b.paid).length} unpaid bills (replayed from ledger events)</div>
      </figcaption>
    </figure>
  );
}

function Stamp({ text, fill }: { text: string; fill: string }) {
  const w = Math.round(text.length * 5 * 0.62) + 8;
  return (
    <g>
      <rect x={142 - w / 2 - 1} y={109} width={w + 2} height={10} fill={fill} />
      <rect x={142 - w / 2} y={110} width={w} height={8} fill="#fffdf7" />
      <text x={142} y={116.5} fontSize={5} textAnchor="middle" fontFamily={FONT} fontWeight={700} fill={fill}>{text}</text>
    </g>
  );
}

function usePrefersReducedMotion() {
  const query = useMemo(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null), []);
  const [reduced, setReduced] = useState(query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [query]);
  return reduced;
}

// Replay and live playback. The timeline, action detail, and ledger inspector stay one click away.
export function ScenePanel({ events, running, durationDays, onOpenAction, onOpenLedger }: {
  events: readonly any[]; running: boolean; durationDays?: number | null; onOpenAction: (toolCallId: string) => void; onOpenLedger: () => void;
}) {
  const cues = useMemo(() => eventsToCues(events), [events]);
  const reducedMotion = usePrefersReducedMotion();
  const [state, dispatch] = useReducer(playback, undefined, () => initialPlayback(cues.length, running));
  const length = cues.length;

  useEffect(() => { if (!running) dispatch({ type: 'ended' }); }, [running]);
  useEffect(() => {
    if (!state.playing) return;
    const timer = setTimeout(() => dispatch({ type: 'tick', length }), stepDelayMs(state.speed));
    return () => clearTimeout(timer);
  }, [state.playing, state.index, state.speed, length]);

  const index = Math.min(state.index, Math.max(0, length - 1));
  const current = cues[index];
  if (!current) return <p>Nothing recorded yet.</p>;
  const nearby = cues.slice(Math.max(0, index - 6), index + 1);

  return (
    <div>
      <p className="muted small">A picture of the recorded events ({length} cues, {CUES_VERSION}). Coins move
        only for ledger commits; the agent's words are its own. The action list and ledger inspector remain the record.
        {reducedMotion && ' Reduced motion is on: each cue is drawn as its final still frame.'}</p>
      <p>
        <button type="button" onClick={() => dispatch({ type: 'start' })}>Start</button>{' '}
        <button type="button" onClick={() => dispatch({ type: 'back', length })}>◀ Cue</button>{' '}
        {state.playing
          ? <button type="button" onClick={() => dispatch({ type: 'pause' })}>Pause</button>
          : <button type="button" onClick={() => dispatch({ type: 'play', length })}>Play</button>}{' '}
        <button type="button" onClick={() => dispatch({ type: 'forward', length })}>Cue ▶</button>{' '}
        {running && <button type="button" aria-pressed={state.live} onClick={() => dispatch({ type: 'live', length })}>Follow live</button>}{' '}
        <label>Speed{' '}
          <select value={state.speed} onChange={(e) => dispatch({ type: 'speed', speed: Number(e.target.value) })}>
            {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
          </select>
        </label>{' '}
        <input type="range" aria-label="Cue position" min={0} max={length - 1} value={index}
          onChange={(e) => dispatch({ type: 'seek', index: Number(e.target.value), length })} style={{ width: 220, verticalAlign: 'middle' }} />{' '}
        cue {index + 1} of {length}{state.live ? ' · following live' : ''}
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '3 1 560px' }}>
          <SceneView events={events} cues={cues} sequence={current.sequence} reducedMotion={reducedMotion}
            durationDays={durationDays} stepMs={stepDelayMs(state.speed)} />
        </div>
        <aside style={{ flex: '1 1 220px', fontSize: 13 }} aria-label="Timeline">
          <strong>Timeline</strong>
          <ol style={{ paddingLeft: 18, margin: '4px 0' }}>
            {nearby.map((cue) => {
              const at = cues.indexOf(cue);
              return (
                <li key={cue.sequence} value={cue.sequence} style={{ fontWeight: at === index ? 700 : 400 }}>
                  <button type="button" onClick={() => dispatch({ type: 'seek', index: at, length })}
                    style={{ all: 'unset', cursor: 'pointer' }}>
                    {cue.evidence && <EvidenceBadge value={cue.evidence} />} {cue.caption}
                  </button>
                </li>);
            })}
          </ol>
          <p style={{ margin: '6px 0' }}>
            {current.toolCallId && <><button type="button" onClick={() => onOpenAction(current.toolCallId!)}>Action detail</button>{' '}</>}
            <button type="button" onClick={onOpenLedger}>Ledger inspector</button>
          </p>
        </aside>
      </div>
    </div>
  );
}
