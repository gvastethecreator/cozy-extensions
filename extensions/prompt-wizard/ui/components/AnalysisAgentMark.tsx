import {
  IconBrandClaude,
  IconClipboardText,
  IconCpu,
  IconPlugConnected,
  IconServer,
  IconTerminal2,
} from '@tabler/icons-react';
import { useId } from 'react';
function TerminalMark({ size }: { size: number }) {
  const mask = useId();
  return (
    <svg viewBox="0 0 24 24" width={size} height={size}>
      <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="#fff" />
        <path
          d="M7 8.4 10.6 12 7 15.6M12.6 15.6h4.4"
          fill="none"
          stroke="#000"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </mask>
      <rect
        x="2.25"
        y="3.5"
        width="19.5"
        height="17"
        rx="4"
        fill="currentColor"
        mask={'url(#' + mask + ')'}
      />
    </svg>
  );
}
const SIZE = {
  sm: { box: 'size-6', glyph: 14 },
  md: { box: 'size-9', glyph: 20 },
} as const;

/**
 * The mark of an analysis agent, in the same well as Studio's provider marks.
 * Brand glyphs come only from sources the repo may ship: Claude from Tabler's MIT icon set,
 * Codex from the Studio terminal mark. Agents without
 * such a mark keep a plain icon.
 */
export function AnalysisAgentMark({
  id,
  size = 'md',
  className = '',
}: {
  id: string;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  const metric = SIZE[size];
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] text-[color:var(--wb-ink)] ${metric.box} ${className}`}
    >
      <AgentGlyph id={id} size={metric.glyph} />
    </span>
  );
}

function AgentGlyph({ id, size }: { id: string; size: number }) {
  switch (id) {
    case 'claude-code':
      return <IconBrandClaude size={size} stroke={1.75} className="text-[#d97757]" />;
    case 'codex':
      return <TerminalMark size={size} />;
    case 'opencode':
      return <IconTerminal2 size={size} />;
    case 'ollama':
      return <IconServer size={size} />;
    case 'local-model':
      return <IconCpu size={size} />;
    case 'manual':
      return <IconClipboardText size={size} />;
    default:
      return <IconPlugConnected size={size} />;
  }
}
