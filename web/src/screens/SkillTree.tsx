import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, type SkillNode, type SkillTree as Tree } from '../api.ts';

const NODE_W = 150;
const NODE_H = 40;
const COL_W = 200;
const ROW_H = 54;
const BAND_GAP = 36;
const LABEL_H = 28;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;

type Look = 'mastered' | 'available' | 'locked';

const LOOKS: { look: Look; label: string }[] = [
  { look: 'mastered', label: 'Освоен' },
  { look: 'available', label: 'Доступен' },
  { look: 'locked', label: 'Закрыт или выше цели' },
];

function lookOf(node: SkillNode): Look {
  switch (node.state.kind) {
    case 'closed':
      return 'mastered';
    case 'available':
    case 'in_progress':
      return 'available';
    default:
      return 'locked';
  }
}

interface Placed {
  node: SkillNode;
  x: number;
  y: number;
}

interface Band {
  title: string;
  y: number;
  height: number;
}

/** One band per category, columns by prerequisite depth so foundations sit on the left. */
function layout(nodes: SkillNode[]) {
  const connected = nodes.filter((n) => !n.isolated);
  const categories = [...new Set(connected.map((n) => n.category))];
  const placed = new Map<string, Placed>();
  const bands: Band[] = [];
  let y = 0;
  const place = (title: string, members: SkillNode[], column: (n: SkillNode) => number) => {
    const rows = new Map<number, number>();
    for (const node of members) {
      const col = column(node);
      const row = rows.get(col) ?? 0;
      rows.set(col, row + 1);
      placed.set(node.id, { node, x: col * COL_W, y: y + LABEL_H + row * ROW_H });
    }
    const height = LABEL_H + Math.max(1, ...rows.values()) * ROW_H;
    bands.push({ title, y, height });
    y += height + BAND_GAP;
  };
  for (const category of categories) {
    place(
      category,
      connected.filter((n) => n.category === category),
      (n) => n.depth,
    );
  }
  const isolated = nodes.filter((n) => n.isolated);
  if (isolated.length > 0) {
    let i = 0;
    place('Отдельные навыки, без связей', isolated, () => i++ % 4);
  }
  const width = Math.max(...[...placed.values()].map((p) => p.x)) + NODE_W;
  return { placed, bands, width, height: y - BAND_GAP };
}

interface View {
  x: number;
  y: number;
  k: number;
}

function usePanZoom() {
  const [view, setView] = useState<View>({ x: 8, y: 8, k: 0.6 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const moved = useRef(false);

  const zoomAt = (cx: number, cy: number, factor: number) =>
    setView((v) => {
      const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * factor));
      const f = k / v.k;
      return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    });

  const dist = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const handlers = {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved.current = false;
      pinch.current = pointers.current.size === 2 ? dist() : null;
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const prev = pointers.current.get(e.pointerId);
      if (!prev) return;
      const next = { x: e.clientX, y: e.clientY };
      pointers.current.set(e.pointerId, next);
      const rect = e.currentTarget.getBoundingClientRect();
      if (pointers.current.size === 2 && pinch.current) {
        const d = dist();
        const [a, b] = [...pointers.current.values()] as [typeof next, typeof next];
        zoomAt((a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, d / pinch.current);
        pinch.current = d;
        moved.current = true;
      } else if (pointers.current.size === 1) {
        if (!moved.current && Math.hypot(next.x - prev.x, next.y - prev.y) < 1) return;
        moved.current = true;
        setView((v) => ({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }));
      }
    },
    onPointerUp(e: PointerEvent<HTMLDivElement>) {
      pointers.current.delete(e.pointerId);
      pinch.current = null;
    },
    onPointerCancel(e: PointerEvent<HTMLDivElement>) {
      pointers.current.delete(e.pointerId);
      pinch.current = null;
    },
    // A drag that panned must not also follow the link under the finger.
    onClickCapture(e: React.MouseEvent) {
      if (moved.current) {
        e.preventDefault();
        e.stopPropagation();
        moved.current = false;
      }
    },
  };
  return { view, setView, zoomAt, handlers };
}

function clip(title: string): string {
  return title.length > 24 ? `${title.slice(0, 23)}…` : title;
}

export function SkillTree() {
  const [tree, setTree] = useState<Tree | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { view, setView, zoomAt, handlers } = usePanZoom();
  const viewport = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<Tree>('/skill-tree')
      .then(setTree)
      .catch((err: Error) => setError(err.message));
  }, []);

  // Wheel zoom needs a non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const laid = useMemo(() => (tree ? layout(tree.nodes) : null), [tree]);

  const zoomButton = (factor: number) => {
    const rect = viewport.current?.getBoundingClientRect();
    zoomAt((rect?.width ?? 0) / 2, (rect?.height ?? 0) / 2, factor);
  };

  return (
    <>
      <h1>Дерево навыков</h1>
      <Link to="/topics">К темам</Link>
      {error && <p role="alert">{error}</p>}
      <ul className="legend" aria-label="Легенда">
        {LOOKS.map(({ look, label }) => (
          <li key={look}>
            <span className={`swatch skill-${look}`} /> {label}
          </li>
        ))}
      </ul>
      {laid && tree && (
        <>
          <div className="zoom-controls">
            <button type="button" aria-label="Приблизить" onClick={() => zoomButton(1.25)}>
              +
            </button>
            <button type="button" aria-label="Отдалить" onClick={() => zoomButton(0.8)}>
              −
            </button>
            <button
              type="button"
              aria-label="Сбросить масштаб"
              onClick={() => setView({ x: 8, y: 8, k: 0.6 })}
            >
              ⟲
            </button>
          </div>
          <div className="tree-viewport" ref={viewport} {...handlers}>
            <svg
              role="img"
              aria-label="Дерево навыков"
              width="100%"
              height="100%"
              data-zoom={view.k.toFixed(2)}
            >
              <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
                {laid.bands.map((b) => (
                  <g key={b.title}>
                    <rect
                      className="band"
                      x={-8}
                      y={b.y}
                      width={laid.width + 16}
                      height={b.height}
                      rx={10}
                    />
                    <text className="band-title" x={4} y={b.y + 18}>
                      {b.title}
                    </text>
                  </g>
                ))}
                {tree.nodes.flatMap((n) =>
                  n.prerequisites.map((p) => {
                    const from = laid.placed.get(p);
                    const to = laid.placed.get(n.id);
                    if (!from || !to) return null;
                    const x1 = from.x + NODE_W;
                    const y1 = from.y + NODE_H / 2;
                    const x2 = to.x;
                    const y2 = to.y + NODE_H / 2;
                    const mid = (x1 + x2) / 2;
                    return (
                      <path
                        key={`${p}>${n.id}`}
                        className="edge"
                        d={`M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`}
                      />
                    );
                  }),
                )}
                {[...laid.placed.values()].map(({ node, x, y }) => {
                  const look = lookOf(node);
                  const body = (
                    <>
                      <title>{`${node.title} · ${node.level}`}</title>
                      <rect
                        className={`node skill-${look}`}
                        x={x}
                        y={y}
                        width={NODE_W}
                        height={NODE_H}
                        rx={8}
                      />
                      <text className="node-title" x={x + 8} y={y + 17}>
                        {clip(node.title)}
                      </text>
                      <text className="node-level" x={x + 8} y={y + 32}>
                        {node.level}
                      </text>
                    </>
                  );
                  return look === 'available' ? (
                    <Link key={node.id} to={`/exercise/${node.id}`} aria-label={node.title}>
                      {body}
                    </Link>
                  ) : (
                    <g key={node.id} data-testid={`skill-${node.id}`}>
                      {body}
                    </g>
                  );
                })}
              </g>
            </svg>
          </div>
        </>
      )}
    </>
  );
}
