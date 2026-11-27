import { useId } from 'react';

export function TrendChart({ data = [] }) {
  const gradId = useId();

  if (!data.length) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Complete a quiz to see your score trend over time.
      </div>
    );
  }

  const width = 560;
  const height = 190;
  const padX = 38;
  const padY = 20;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = data.map((d, i) => {
    const score = Math.min(100, Math.max(0, Number(d.score) || 0));
    const x = data.length === 1 ? padX + innerW / 2 : padX + (i / (data.length - 1)) * innerW;
    const y = padY + innerH - (score / 100) * innerH;
    return { ...d, score, x, y };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padY + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-52 w-full min-w-[340px]"
        role="img"
        aria-label="Quiz performance trend chart"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0, 25, 50, 75, 100].map((tick) => {
          const y = padY + innerH - (tick / 100) * innerH;
          return (
            <g key={tick}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeDasharray="3 3"
              />
              <text x={6} y={y + 4} className="fill-slate-500 text-[10px] dark:fill-slate-400">
                {tick}%
              </text>
            </g>
          );
        })}

        {points.length > 1 && <path d={areaPath} fill={`url(#${gradId})`} />}
        {points.length > 1 && (
          <path d={linePath} fill="none" stroke="#4f46e5" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}

        {points.map((p, idx) => (
          <g key={idx}>
            {points.length === 1 && (
              <text x={p.x} y={Math.max(12, p.y - 10)} textAnchor="middle" className="fill-indigo-600 text-[11px] font-semibold dark:fill-indigo-400">
                {p.score}%
              </text>
            )}
            <circle cx={p.x} cy={p.y} r="5" className="fill-teal-500 stroke-white dark:stroke-slate-900" strokeWidth="2">
              <title>{`${p.topic || 'Quiz'}: ${p.score}% (${p.date || ''})${p.isSyntheticDemo ? ' [Demo Seed]' : ''}`}</title>
            </circle>
            <text x={p.x} y={height - 3} textAnchor="middle" className="fill-slate-500 text-[9px] dark:fill-slate-400">
              {(p.date || '').slice(5)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

