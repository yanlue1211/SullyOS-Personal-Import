import { shareOrDownloadBlob } from '../utils/shareExport';
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useOS } from "../context/OSContext";
import { useLocalBackHandler } from "../hooks/useLocalBackHandler";
import {
  emptyState,
  newNetwork,
  newPerson,
  newPair,
  newId,
  removePerson,
  unbind,
  fields,
  RELATION_FIELDS,
  fieldCategory,
  editableFields,
  isCurrentFanField,
  categories,
  type State,
  type Network,
  type Person,
  type Pair,
  type EntityRelation,
  type Access,
  type Field,
} from "../features/interweave/model";
import { useRelationshipDraft } from "../features/interweave/useDraft";
import {
  modeCategory,
  relationLabel,
  personAvatar,
  inCategory,
  fanSummary,
  type DisplayChar,
} from "../features/interweave/presentation";
import { useBlobRefUrl } from "../utils/blobRef";
import TokenImg from "../components/os/TokenImg";
import {
  exportPackage,
  parsePackage,
  importAsNew,
  mergePackage,
  type RelationshipPackage,
} from "../features/interweave/transfer";
import { buildRelationshipContext } from "../features/interweave/context";
import { defaultSharedField } from "../features/interweave/context";
import {
  fieldReaders,
  permissionLabel,
} from "../features/interweave/permissions";
import "./InterweaveApp.css";
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
function Text({
  label,
  value,
  onChange,
  large = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  large?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const changed = useRef(false);
  const handler = useRef(onChange);
  const commit = (el: HTMLTextAreaElement) => {
    if (!changed.current) return;
    changed.current = false;
    handler.current(el.value);
  };
  useLayoutEffect(() => { handler.current = onChange; });
  useLayoutEffect(() => {
    const el = ref.current!;
    return () => commit(el);
  }, []);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (!changed.current && el.value !== value) el.value = value;
    // Native content sizing avoids forced layout on every keystroke.
    if (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')) return;
    const fit = () => {
      el.style.height = "0px";
      el.style.height = el.scrollHeight + "px";
    };
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    fit();
    let width = el.clientWidth;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (el.clientWidth !== width) { width = el.clientWidth; schedule(); }
    });
    observer?.observe(el);
    el.addEventListener('input', schedule);
    return () => {
      el.removeEventListener('input', schedule);
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [value]);
  return (
    <label className={`iw-field iw-inline ${large ? "iw-long" : ""}`}>
      <span>{label}</span>
      <textarea
        ref={ref}
        aria-label={label}
        rows={1}
        defaultValue={value}
        placeholder="未填写"
        onInput={e => { changed.current = e.currentTarget.value !== value; }}
        onBlur={e => commit(e.currentTarget)}
      />
    </label>
  );
}
function Avatar({
  person,
  characters = [],
  charId,
}: {
  person?: Person;
  characters?: DisplayChar[];
  charId?: string;
}) {
  const value = charId
    ? characters.find((c) => c.id === charId)?.avatar
    : personAvatar(person, characters);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [value]);
  return (
    <span className="iw-avatar">
      {value && !failed ? (
        <TokenImg value={value} alt="" onError={() => setFailed(true)} />
      ) : (
        person?.name.slice(0, 2) || "人"
      )}
    </span>
  );
}
function GraphPortrait({ value, name }: { value: string; name: string }) {
  const src = useBlobRefUrl(value || undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [value]);
  return src && !failed ? (
    <image
      href={src}
      x="-24"
      y="-24"
      width="48"
      height="48"
      preserveAspectRatio="xMidYMid slice"
      clipPath="url(#iw-avatar-clip)"
      onError={() => setFailed(true)}
    />
  ) : (
    <text y="5">{name.slice(0, 2)}</text>
  );
}
function AccessEditor({
  value,
  onChange,
  characters,
}: {
  value: Access;
  onChange: (a: Access) => void;
  characters: Array<{ id: string; name: string }>;
}) {
  return (
    <div className="iw-access">
      <select
        aria-label="知情权限"
        value={value.scope}
        onChange={(e) =>
          onChange({
            scope: e.target.value as Access["scope"],
            charIds: value.charIds || [],
          })
        }
      >
        <option value="network">关系网绑定角色可知</option>
        <option value="participants">仅关系双方可知</option>
        <option value="selected">指定 Char 可知</option>
        <option value="user">仅 User 查看</option>
      </select>
      {value.scope === "selected" && (
        <div className="iw-checks">
          {characters.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={value.charIds?.includes(c.id) || false}
                onChange={(e) =>
                  onChange({
                    ...value,
                    charIds: e.target.checked
                      ? [...(value.charIds || []), c.id]
                      : (value.charIds || []).filter((id) => id !== c.id),
                  })
                }
              />
              {c.name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
function Graph({
  network,
  people,
  mode,
  selected,
  onSelect,
  onPair,
  onLayout,
  characters,
  selectedPair,
}: {
  network: Network;
  people: Person[];
  mode: number;
  selected: string;
  onSelect: (id: string) => void;
  onPair: (id: string) => void;
  onLayout: (layout: Network["layout"]) => void;
  characters: DisplayChar[];
  selectedPair: string;
}) {
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const svg = useRef<SVGSVGElement>(null),
    pointers = useRef(new Map<number, { x: number; y: number }>()),
    gesture = useRef<any>(null);
  const positions = Object.fromEntries(
    people.map((p, i) => [
      p.id,
      network.layout[p.id] || {
        x:
          250 +
          176 *
            Math.cos(
              -Math.PI / 2 + (i * Math.PI * 2) / Math.max(people.length, 1),
            ),
        y:
          255 +
          174 *
            Math.sin(
              -Math.PI / 2 + (i * Math.PI * 2) / Math.max(people.length, 1),
            ),
      },
    ]),
  );
  const [moving, setMoving] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);
  if (moving) positions[moving.id] = { x: moving.x, y: moving.y };
  const point = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * 500) / r.width,
      y: ((e.clientY - r.top) * 550) / r.height,
    };
  };
  const down = (e: React.PointerEvent, id?: string) => {
    const p = point(e);
    pointers.current.set(e.pointerId, p);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        pinch: Math.hypot(a.x - b.x, a.y - b.y),
        view: { ...view },
      };
    } else
      gesture.current = {
        id,
        p,
        view: { ...view },
        pos: id ? positions[id] : null,
        moved: false,
      };
  };
  const move = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    const p = point(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      setView({
        ...g.view,
        z: Math.max(
          0.45,
          Math.min(
            2.8,
            (g.view.z * Math.hypot(a.x - b.x, a.y - b.y)) / g.pinch,
          ),
        ),
      });
      return;
    }
    if (g.pinch) return;
    const dx = p.x - g.p.x,
      dy = p.y - g.p.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) g.moved = true;
    if (!g.moved) return;
    if (g.id)
      setMoving({
        id: g.id,
        x: g.pos.x + dx / view.z,
        y: g.pos.y + dy / view.z,
      });
    else setView({ ...view, x: g.view.x + dx, y: g.view.y + dy });
  };
  const up = (e: React.PointerEvent) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (g && !g.pinch) {
      if (moving) {
        onLayout({
          ...network.layout,
          [moving.id]: { x: moving.x, y: moving.y },
        });
        setMoving(null);
      }
      if (!g.moved) onSelect(g.id || "");
    }
    if (!pointers.current.size) gesture.current = null;
  };
  const person = (id: string) => people.find((p) => p.id === id);
  return (
    <div className="iw-canvas">
      <svg
        ref={svg}
        viewBox="0 0 500 550"
        aria-label="人物关系图谱"
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) down(e);
        }}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          pointers.current.clear();
          gesture.current = null;
          setMoving(null);
        }}
      >
        <defs>
          <clipPath id="iw-avatar-clip">
            <circle r="24" />
          </clipPath>
          <marker
            id="iw-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
          </marker>
        </defs>
        <g
          transform={`translate(${view.x} ${view.y}) translate(250 255) scale(${view.z}) translate(-250 -255)`}
        >
          {network.pairs
            .filter((p) => mode !== 2 || p.fields.cpNames?.trim())
            .filter((p) => mode !== 3 || fanSummary(p.fields))
            .map((p) => {
              const a = positions[p.a],
                b = positions[p.b];
              if (!a || !b) return null;
              const trim = (v: { x: number; y: number }) => {
                  const len = Math.hypot(250 - v.x, 255 - v.y) || 1;
                  return {
                    x: v.x + ((250 - v.x) * 32) / len,
                    y: v.y + ((255 - v.y) * 32) / len,
                  };
                },
                start = mode === 1 ? trim(a) : a,
                end = mode === 1 ? trim(b) : b;
              const mx = (start.x + end.x) / 2,
                my = (start.y + end.y) / 2,
                cx = mx + (250 - mx) * 0.28,
                cy = my + (255 - my) * 0.28;
              const d = `M${start.x} ${start.y} Q${cx} ${cy} ${end.x} ${end.y}`,
                active = selectedPair
                  ? selectedPair === p.id
                  : !selected || selected === p.a || selected === p.b;
              return (
                <g
                  key={p.id}
                  className={`${active ? "iw-edge" : "iw-edge iw-dim"} ${selectedPair === p.id ? "iw-edge-selected" : ""}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  role="button"
                  tabIndex={0}
                  aria-label={`${person(p.a)?.name}与${person(p.b)?.name}的关系`}
                  onClick={() => onPair(p.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onPair(p.id);
                  }}
                >
                  <path className="iw-hit" d={d} />
                  <path
                    d={d}
                    markerEnd={mode === 1 ? "url(#iw-arrow)" : undefined}
                    markerStart={mode === 1 ? "url(#iw-arrow)" : undefined}
                  />
                  {(mode === 2 || mode === 3) &&
                    (!selected || selected === p.a || selected === p.b) && (
                      <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 5}>
                        {(mode === 2
                          ? p.fields.cpNames
                          : p.fields.fanRelation
                        )?.slice(0, 12)}
                      </text>
                    )}
                </g>
              );
            })}
          {people.map((p) => {
            const pos = positions[p.id];
            return (
              <g
                key={p.id}
                transform={`translate(${pos.x} ${pos.y})`}
                role="button"
                tabIndex={0}
                aria-label={p.name}
                className={`iw-node ${selected === p.id || network.pairs.some((r) => r.id === selectedPair && (r.a === p.id || r.b === p.id)) ? "iw-selected" : ""} ${selectedPair && !network.pairs.some((r) => r.id === selectedPair && (r.a === p.id || r.b === p.id)) ? "iw-dim" : ""}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  down(e, p.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onSelect(p.id);
                }}
              >
                <circle r="27" />
                <GraphPortrait
                  value={personAvatar(p, characters)}
                  name={p.name}
                />
                <text className="iw-node-name" y="47">
                  {p.name}
                </text>
                {mode === 3 && (
                  <text className="iw-fan-name" y="63">
                    {(p.fans || "粉丝名未填写").slice(0, 13)}
                  </text>
                )}
                {p.charIds.length > 1 && (
                  <g
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      onSelect(p.id);
                    }}
                  >
                    <rect x="13" y="-32" width="30" height="21" rx="10" />
                    <text x="28" y="-17">
                      ×{p.charIds.length}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="iw-zoom">
        <button
          aria-label="放大"
          onClick={() => setView({ ...view, z: Math.min(2.8, view.z + 0.2) })}
        >
          ＋
        </button>
        <button
          aria-label="缩小"
          onClick={() => setView({ ...view, z: Math.max(0.45, view.z - 0.2) })}
        >
          －
        </button>
        <button
          onClick={() => {
            setView({ x: 0, y: 0, z: 1 });
            onLayout({});
          }}
        >
          复位
        </button>
      </div>
    </div>
  );
}
export default function InterweaveApp() {
  const { characters, closeApp, addToast } = useOS();
  const {
    state,
    loaded,
    dirty,
    saving,
    error,
    setError,
    edit,
    replace,
    save,
    load,
  } = useRelationshipDraft();
  const [networkId, setNetworkId] = useState(""),
    [page, setPage] = useState<
      | "graph"
      | "manage"
      | "person"
      | "pairs"
      | "detail"
      | "entities"
      | "preview"
    >("graph"),
    [personId, setPersonId] = useState(""),
    [pairId, setPairId] = useState(""),
    [entityId, setEntityId] = useState(""),
    [selected, setSelected] = useState(""),
    [mode, setMode] = useState(0),
    [category, setCategory] = useState(0),
    [filter, setFilter] = useState(""),
    [missing, setMissing] = useState(false),
    [confirm, setConfirm] = useState<null | { text: string; run: () => void }>(
      null,
    ),
    [imported, setImported] = useState<RelationshipPackage | null>(null),
    [mapping, setMapping] = useState<Record<string, string>>({}),
    [previewChar, setPreviewChar] = useState(""),
    [importTarget, setImportTarget] = useState(""),
    [personMapping, setPersonMapping] = useState<Record<string, string>>({}),
    [overwrite, setOverwrite] = useState<Record<string, boolean>>({}),
    [exportPairs, setExportPairs] = useState<string[]>([]),
    [previewPairId, setPreviewPairId] = useState(""),
    [search, setSearch] = useState(""),
    [filledOnly, setFilledOnly] = useState(false),
    [batch, setBatch] = useState(false),
    [detailFrom, setDetailFrom] = useState<"graph" | "pairs" | "person">(
      "pairs",
    ),
    [globalTab, setGlobalTab] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const network = state.networks.find((n) => n.id === networkId),
    person = state.people.find((p) => p.id === personId),
    pair = network?.pairs.find((p) => p.id === pairId),
    entity = network?.entities.find((e) => e.id === entityId),
    record = entityId ? entity : pair;
  const people = state.people.filter((p) => network?.personIds.includes(p.id));
  const name = (id: string) =>
    state.people.find((p) => p.id === id)?.name || "未知人物";
  const endpointLabel = (e: { personId: string; charId?: string }) =>
    name(e.personId) +
    (e.charId
      ? " · " +
        (characters.find((c) => c.id === e.charId)?.name ||
          e.charId.slice(0, 8))
      : "");
  const editNetwork = (fn: (n: Network) => void) =>
    edit((s) => fn(s.networks.find((n) => n.id === networkId)!));
  const editRecord = (fn: (r: Pair | EntityRelation) => void) =>
    editNetwork((n) => {
      const r = entityId
        ? n.entities.find((e) => e.id === entityId)
        : n.pairs.find((p) => p.id === pairId);
      if (r) fn(r);
    });
  const mainRef = useRef<HTMLElement>(null),
    scrollPositions = useRef(new Map<string, number>());
  const scrollKey = [
    networkId,
    page,
    page === "person" ? personId : page === "detail" ? record?.id : "",
    page === "detail" ? category : page === "pairs" ? globalTab : "",
  ].join(":");
  useLayoutEffect(() => {
    if (mainRef.current)
      mainRef.current.scrollTop = scrollPositions.current.get(scrollKey) || 0;
  }, [scrollKey, loaded]);
  const [personFrom, setPersonFrom] = useState<"graph" | "pairs">("graph");
  const menuFrom = useRef<typeof page>("graph");
  const back = () => {
    const field = document.activeElement;
    if (field instanceof HTMLElement && mainRef.current?.contains(field)) field.blur();
    const menu = mainRef.current?.parentElement?.querySelector("details.iw-menu[open]");
    if (menu) { menu.removeAttribute("open"); return true; }
    if (confirm) {
      setConfirm(null);
      return true;
    }
    if (imported) {
      setImported(null);
      return true;
    }
    if (page === "manage" || page === "preview") {
      setPage(menuFrom.current);
      menuFrom.current = "graph";
      return true;
    }
    if (page === "detail") {
      setPage(entityId ? "entities" : detailFrom);
      setEntityId("");
      return true;
    }
    if (page === "entities" && selected && personId === selected) {
      setPage("person");
      return true;
    }
    if (page === "person") {
      setPage(personFrom);
      if (personFrom === "pairs") setSelected("");
      return true;
    }
    if (page !== "graph") {
      setPage("graph");
      return true;
    }
    if (networkId) {
      setNetworkId("");
      return true;
    }
    if (dirty) {
      void save().then((ok) => {
        if (ok) closeApp();
      });
      return true;
    }
    closeApp();
    return true;
  };
  useEffect(() => {
    if (!loaded) return;
    if (networkId && !network) {
      setNetworkId("");
      setPage("graph");
    }
    if (selected && !people.some((p) => p.id === selected)) setSelected("");
    if (previewPairId && !network?.pairs.some((p) => p.id === previewPairId))
      setPreviewPairId("");
    if (page === "person" && !person) setPage("graph");
    if (page === "detail" && !record) {
      setPage("pairs");
      setEntityId("");
    }
  }, [
    loaded,
    state,
    networkId,
    page,
    selected,
    previewPairId,
    personId,
    pairId,
    entityId,
  ]);
  useLocalBackHandler(back, 20, true);
  const download = (kind: "portable" | "personal", pairIds?: string[]) => {
    const pkg = exportPackage(
      state,
      networkId ? [networkId] : state.networks.map((n) => n.id),
      kind,
      pairIds,
    );
    void shareOrDownloadBlob({
      blob: new Blob([JSON.stringify(pkg, null, 2)], { type: "application/json" }),
      fileName: `交织-${kind}.json`, nativeChunked: true, preferDownloadOnWeb: true,
    }).catch(() => addToast("交织导出失败，请重试", "error"));
  };
  const enterEditor = () => {
    setCategory(modeCategory(mode));
    setEntityId("");
    if (previewPairId) {
      setPairId(previewPairId);
      setDetailFrom("graph");
      setPage("detail");
    } else if (selected) {
      setPersonFrom("graph");
      setPersonId(selected);
      setPage("person");
    } else {
      setFilter("");
      setGlobalTab(0);
      setPage("pairs");
    }
  };
  const openPair = (id: string) => {
    setDetailFrom(
      page === "graph" ? "graph" : page === "person" ? "person" : "pairs",
    );
    setPairId(id);
    setEntityId("");
    setPage("detail");
    setCategory(page === "graph" ? modeCategory(mode) : category);
  };
  const addAll = () =>
    editNetwork((n) => {
      for (let i = 0; i < n.personIds.length; i++)
        for (let j = i + 1; j < n.personIds.length; j++) {
          const a = n.personIds[i],
            b = n.personIds[j];
          if (
            !n.pairs.some(
              (p) => (p.a === a && p.b === b) || (p.a === b && p.b === a),
            )
          )
            n.pairs.push(newPair(a, b));
        }
    });
  if (!loaded)
    return (
      <div className="iw-app iw-popcorn">
        <p>{error || "正在展开关系网…"}</p>
        {error && <button onClick={load}>重新载入</button>}
      </div>
    );
  return (
    <div className="iw-app iw-popcorn">
      <header>
        <button onClick={back} aria-label="返回">
          ‹
        </button>
        <div>
          <strong>{network?.name || "交织"}</strong>
          <small className="iw-save-state">
            {!loaded
              ? "载入中"
              : error
                ? "保存未完成"
                : saving || dirty
                  ? "保存中…"
                  : "已保存 ✓"}
          </small>
        </div>
        {network && (
          <details className="iw-menu">
            <summary aria-label="关系网菜单">···</summary>
            <div>
              {[
                ["manage", "关系网管理"],
                ["preview", "读取预览"],
              ].map(([target, title]) => (
                <button
                  key={target}
                  onClick={(e) => {
                    if (page !== 'manage' && page !== 'preview') menuFrom.current = page;
                    setPage(target as typeof page);
                    e.currentTarget.closest("details")?.removeAttribute("open");
                  }}
                >
                  {title}
                </button>
              ))}
            </div>
          </details>
        )}
      </header>
      {error && (
        <div className="iw-error" role="alert">
          {error}
          {dirty && <button onClick={() => void save()}>重试保存</button>}
          <button
            onClick={() =>
              setConfirm({
                text: "重新载入会丢弃尚未保存的草稿，继续吗？",
                run: () => void load(),
              })
            }
          >
            重新载入
          </button>
        </div>
      )}
      {network && ["graph", "pairs", "person", "detail"].includes(page) && (
        <nav className="iw-primary-tabs">
          <button
            className={page === "graph" ? "active" : ""}
            onClick={() => setPage("graph")}
          >
            图谱
          </button>
          <button
            className={page !== "graph" ? "active" : ""}
            onClick={() => {
              if (page === "graph") enterEditor();
            }}
          >
            编辑
          </button>
        </nav>
      )}
      <div className="iw-banner">
        <span>INTERWEAVE · 把相处的细节好好收藏</span>
        <span className="iw-banner-popcorn" aria-hidden="true">✦ · ✦</span>
      </div>
      <main
        ref={mainRef}
        onScroll={(e) =>
          scrollPositions.current.set(scrollKey, e.currentTarget.scrollTop)
        }
        onBlur={(e) => {
          if (e.target instanceof HTMLTextAreaElement) void save();
        }}
      >
        {!network && (
          <>
            <section className="iw-intro">
              <svg className="iw-popcorn-art" viewBox="0 0 116 112" aria-hidden="true" focusable="false">
                <g fill="#fff0b5" stroke="#b58a37" strokeWidth="1.1" strokeLinejoin="round">
                  <path d="M22 47q-9-8-2-15 1-10 12-9 6-11 16-4 11-10 19 0 12-4 16 7 14-3 17 10 8 7-2 16Z"/>
                  <path d="M37 39q-4-8 5-11 5-7 12-1M65 40q-4-8 5-13 8-4 13 5" fill="none"/>
                  <path d="M13 16q-4-6 2-9 6-6 10 1 8 1 4 8-3 6-11 5Z"/>
                  <path d="M89 11q-4-6 3-8 6-3 9 3 8 2 3 9-6 5-11 1Z"/>
                </g>
                <path d="M24 49h69l-11 49H35Z" fill="#f4cf55" stroke="#dcae44" strokeWidth="2"/>
                <path d="M35 49h10l5 49H40ZM59 49h12l-3 49H56ZM83 49h8l-10 49h-8Z" fill="#25231e"/>
                <rect x="21" y="44" width="75" height="9" rx="4" fill="#ffe28b"/>
                <path d="M5 61h8m-4-4v8m92 9h8m-4-4v8" stroke="#f4cf55" strokeWidth="2" strokeLinecap="round"/>
              </svg>
              <small>INTERWEAVE</small>
              <h2>关系在这里交织</h2>
              <p>一个人物，多种呈现。留住相处里的细节。</p>
            </section>
            <div className="iw-tools">
              <button
                className="iw-primary"
                onClick={() => {
                  const n = newNetwork("新的关系网");
                  edit((s) => s.networks.push(n));
                  setNetworkId(n.id);
                  menuFrom.current = "graph";
                  setPage("manage");
                }}
              >
                ＋ 新建关系网
              </button>
              <button onClick={() => file.current?.click()}>导入</button>
              <details>
                <summary>导出</summary>
                <button onClick={() => download("portable")}>通用关系包</button>
                <button onClick={() => download("personal")}>完整个人包</button>
              </details>
            </div>
            <div className="iw-networks">
              {state.networks.map((n) => (
                <button
                  className="iw-network"
                  key={n.id}
                  onClick={() => {
                    setNetworkId(n.id);
                    setPage("graph");
                    setSelected("");
                    setPersonId("");
                    setPairId("");
                    setEntityId("");
                    setPreviewPairId("");
                    setFilter("");
                  }}
                >
                  <svg viewBox="0 0 80 80" aria-hidden="true">
                    {Array.from(
                      { length: Math.min(n.personIds.length, 8) },
                      (_, i) => {
                        const x =
                            40 +
                            26 *
                              Math.cos(
                                (i * Math.PI * 2) /
                                  Math.min(n.personIds.length, 8),
                              ),
                          y =
                            40 +
                            26 *
                              Math.sin(
                                (i * Math.PI * 2) /
                                  Math.min(n.personIds.length, 8),
                              );
                        return (
                          <g key={i}>
                            <path d={`M40 40 L${x} ${y}`} />
                            <circle cx={x} cy={y} r="4" />
                          </g>
                        );
                      },
                    )}
                    <circle cx="40" cy="40" r="5" />
                  </svg>
                  <span>
                    <strong>{n.name}</strong>
                    <small>
                      {n.personIds.length} 人物 · {n.pairs.length} 关系
                    </small>
                    <p>{n.description}</p>
                  </span>
                  <span>›</span>
                </button>
              ))}
              {!state.networks.length && (
                <div className="iw-empty">
                  从一张空白关系网开始。可以添加 NPC，也可以绑定已有 Char。
                </div>
              )}
            </div>
          </>
        )}
        {network && page === "graph" && (
          <>
            <nav className="iw-tabs">
              {["人物关系", "CP 图谱", "粉圈图谱"].map((title, index) => {
                const i = [0, 2, 3][index];
                return (
                  <button
                    key={title}
                    className={mode === i ? "active" : ""}
                    onClick={() => {
                      setMode(i);
                      setSelected("");
                      setPreviewPairId("");
                    }}
                  >
                    {title}
                  </button>
                );
              })}
            </nav>
            <Graph
              network={network}
              people={people}
              mode={mode}
              selected={selected}
              onSelect={(id) => {
                setSelected(id);
                setPreviewPairId("");
              }}
              selectedPair={previewPairId}
              onPair={(id) => {
                setSelected("");
                setPreviewPairId(id);
              }}
              characters={characters}
              onLayout={(layout) =>
                editNetwork((n) => {
                  n.layout = layout;
                })
              }
            />
            {mode === 3 &&
              !network.pairs.some((p) => fanSummary(p.fields)) && (
                <p className="iw-hint">尚未填写粉圈关系</p>
              )}
            {mode === 1 && (
              <p className="iw-hint">
                箭头表示两个方向，点选人物或连线查看各自态度。
              </p>
            )}
            {people.length === 0 && (
              <div className="iw-empty">
                先在关系网设置添加人物，再建立关系。
              </div>
            )}
            <section className="iw-overview iw-card">
              <h3>
                {previewPairId
                  ? "这段关系"
                  : selected
                    ? `${name(selected)}的关系`
                    : network.name}
              </h3>
              {selected &&
                (people.find((p) => p.id === selected)?.charIds.length || 0) >
                  1 && (
                  <small>
                    共享身份，各自独立生活：
                    {people
                      .find((p) => p.id === selected)!
                      .charIds.map(
                        (id) =>
                          characters.find((c) => c.id === id)?.name ||
                          "已移除的 Char",
                      )
                      .join("、")}
                  </small>
                )}
              {selected || previewPairId ? (
                <>
                  {network.pairs
                    .filter((p) =>
                      previewPairId
                        ? p.id === previewPairId
                        : p.a === selected || p.b === selected,
                    )
                    .map((p) => (
                      <button
                        className="iw-summary-row"
                        key={p.id}
                        onClick={() => {
                          setSelected("");
                          setPreviewPairId(p.id);
                        }}
                      >
                        <Avatar
                          person={state.people.find(
                            (x) => x.id === (p.a === selected ? p.b : p.a),
                          )}
                          characters={characters}
                        />
                        <span className="iw-summary-copy">
                          <strong>
                            {name(p.a)} ↔ {name(p.b)}
                          </strong>
                          <small>
                            {(mode === 2
                              ? p.fields.cpNames
                              : mode === 3
                                ? fanSummary(p.fields)
                                : [
                                    p.fields.relation,
                                    p.fields.tags,
                                    p.fields.summary || p.fields.habits,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")) || "未填写"}
                          </small>
                        </span>
                      </button>
                    ))}
                </>
              ) : (
                <p>
                  {network.description ||
                    network.background ||
                    `${people.length} 位人物，在这里收藏彼此的联系。`}
                </p>
              )}
              <button className="iw-text-button" onClick={enterEditor}>
                {previewPairId
                  ? "编辑这段关系"
                  : selected
                    ? "编辑这位人物"
                    : "管理完整资料"}{" "}
                ›
              </button>
            </section>
          </>
        )}

        {network && page === "manage" && (
          <div className="iw-stack">
            <h2>关系网管理</h2>
            <details className="iw-card">
              <summary>知情权限与读取设置</summary>
              <AccessEditor
                value={network.access}
                onChange={(a) =>
                  editNetwork((n) => {
                    n.access = a;
                  })
                }
                characters={characters}
              />
              <label>
                <input
                  type="checkbox"
                  checked={network.enabled}
                  onChange={(e) =>
                    editNetwork((n) => {
                      n.enabled = e.target.checked;
                    })
                  }
                />
                启用此关系网的模型读取
              </label>
            </details>
            <div className="iw-tools">
              <button onClick={() => file.current?.click()}>导入关系包</button>
              <button onClick={() => download("portable")}>导出通用包</button>
              <button onClick={() => download("personal")}>
                导出完整个人包
              </button>
            </div>
            <button
              className="iw-danger"
              onClick={() =>
                setConfirm({
                  text: `删除「${network.name}」及其关系？不会删除角色、聊天或记忆。共享于其他关系网的人物仍会保留。`,
                  run: () => {
                    edit((s) => {
                      s.networks = s.networks.filter((n) => n.id !== networkId);
                      s.people = s.people.filter((p) =>
                        s.networks.some((n) => n.personIds.includes(p.id)),
                      );
                    });
                    setNetworkId("");
                  },
                })
              }
            >
              删除关系网
            </button>
          </div>
        )}
        {network && page === "person" && person && (
          <div className="iw-stack">
            <h2>
              <Avatar person={person} characters={characters} />
              {person.name}
            </h2>
            <small>
              人物共享资料 · 继承所在关系网权限 ·{" "}
              {
                (
                  [
                    "name",
                    "aliases",
                    "avatar",
                    "bio",
                    "fans",
                    "color",
                    "notes",
                  ] as const
                ).filter((k) => person[k]?.trim()).length
              }
              /7 项已填写
            </small>
            {(
              [
                "name",
                "aliases",
                "avatar",
                "bio",
                "fans",
                "color",
                "notes",
              ] as const
            ).map((key, i) => (
              <Text
                key={key}
                label={
                  [
                    "姓名",
                    "昵称及别名",
                    "头像地址（可留空）",
                    "简要身份",
                    "粉丝名称",
                    "应援色",
                    "补充资料",
                  ][i]
                }
                value={person[key]}
                onChange={(v) =>
                  edit((s) => {
                    s.people.find((p) => p.id === person.id)![key] = v;
                  })
                }
              />
            ))}
            <details className="iw-card iw-char-binding" key={person.id}>
              <summary>绑定实际 Char · {person.charIds.length ? `已绑定 ${person.charIds.length} 个` : "未绑定"}</summary>
              <p>
                绑定只继承基础资料，不让不同 Char 互相认识。留空即可作为 NPC。
              </p>
              {person.charIds.length > 1 && (
                <label className="iw-field">
                  <span>默认头像来源（自设头像留空时生效）</span>
                  <select
                    aria-label="默认头像来源"
                    value={person.charIds[0]}
                    onChange={(e) => {
                      const id = e.target.value;
                      edit((s) => {
                        const p = s.people.find((p) => p.id === person.id)!;
                        p.charIds = [id, ...p.charIds.filter((x) => x !== id)];
                      });
                    }}
                  >
                    {person.charIds.map((id) => (
                      <option key={id} value={id}>
                        {characters.find((c) => c.id === id)?.name ||
                          "已删除的角色"}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="iw-checks">
                {characters.map((c) => (
                  <label key={c.id}>
                    <input
                      type="checkbox"
                      checked={person.charIds.includes(c.id)}
                      disabled={
                        !person.charIds.includes(c.id) &&
                        people.some(
                          (p) => p.id !== person.id && p.charIds.includes(c.id),
                        )
                      }
                      onChange={(e) => {
                        if (e.target.checked)
                          edit((s) => {
                            s.people
                              .find((p) => p.id === person.id)!
                              .charIds.push(c.id);
                          });
                        else
                          setConfirm({
                            text: "解绑此 Char 并移除它的实体专属关系？其他共享资料和聊天不会删除。",
                            run: () => edit((s) => unbind(s, person.id, c.id)),
                          });
                      }}
                    />
                    {c.name}
                  </label>
                ))}
              </div>
            </details>
            <div className="iw-card">
              <h3>相关关系</h3>
              <nav className="iw-tabs">
                {categories.map((c, i) => (
                  <button
                    key={c}
                    className={category === i ? "active" : ""}
                    onClick={() => setCategory(i)}
                  >
                    {c}
                  </button>
                ))}
              </nav>
              {network.pairs
                .filter((p) => p.a === person.id || p.b === person.id)
                .map((p) => (
                  <button
                    className="iw-row iw-relation-row"
                    key={p.id}
                    onClick={() => openPair(p.id)}
                  >
                    <strong>{name(p.a)} × {name(p.b)} <span aria-hidden="true">›</span></strong>
                    <small>
                      {(category === 2 ? fanSummary(p.fields) : p.fields[category === 1 ? "cpNames" : "relation"]) || "未填写"}
                    </small>
                  </button>
                ))}
            </div>
            <button onClick={() => setPage("entities")}>
              管理独立实体关系 ›
            </button>
            <button
              className="iw-danger"
              onClick={() =>
                setConfirm({
                  text: "从本关系网移除此人物及相关关系？其他关系网和实际角色数据保留。",
                  run: () => {
                    edit((s) => removePerson(s, networkId, person.id));
                    menuFrom.current = "graph";
                    setPage("manage");
                  },
                })
              }
            >
              从关系网移除人物
            </button>
          </div>
        )}
        {network && page === "pairs" && (
          <div className="iw-stack">
            <nav className="iw-tabs">
              {["团体资料", "人物档案", "人物关系", "CP 文化", "粉圈关系"].map(
                (title, i) => (
                  <button
                    key={title}
                    className={globalTab === i ? "active" : ""}
                    onClick={() => {
                      setGlobalTab(i);
                      if (i > 1) setCategory(i - 2);
                    }}
                  >
                    {title}
                  </button>
                ),
              )}
            </nav>
            {globalTab === 0 ? (
              <section className="iw-card">
                <small>
                  继承关系网知情权限 ·{" "}
                  {
                    [
                      network.name,
                      network.description,
                      network.background,
                      network.atmosphere,
                      network.knowledge,
                    ].filter((v) => v.trim()).length
                  }
                  /5 项已填写
                </small>
                <Text
                  label="名称"
                  value={network.name}
                  onChange={(v) =>
                    editNetwork((n) => {
                      n.name = v;
                    })
                  }
                />
                {(
                  [
                    "description",
                    "background",
                    "atmosphere",
                    "knowledge",
                  ] as const
                ).map((key, i) => (
                  <Text
                    key={key}
                    label={
                      [
                        "简介",
                        "团体共同背景",
                        "整体相处氛围",
                        "共同熟知的资料",
                      ][i]
                    }
                    value={network[key]}
                    onChange={(v) =>
                      editNetwork((n) => {
                        n[key] = v;
                      })
                    }
                  />
                ))}
              </section>
            ) : globalTab === 1 ? (
              <>
                <div className="iw-card">
                  <h3>人物</h3>
                  {people.map((p) => (
                    <div className="iw-person-row" key={p.id}>
                      <Avatar person={p} characters={characters} />
                      <button
                        onClick={() => {
                          setPersonFrom("pairs");
                          setPersonId(p.id);
                          setSelected(p.id);
                          setPreviewPairId("");
                          setPage("person");
                        }}
                      >
                        {p.name}{" "}
                        {mode === 3 && (
                          <small>
                            {(p.fans || "粉丝名未填写").slice(0, 13)}
                          </small>
                        )}
                        {p.charIds.length > 1 && `×${p.charIds.length}`} ›
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={() => {
                      const p = newPerson("新人物");
                      edit((s) => {
                        s.people.push(p);
                        s.networks
                          .find((n) => n.id === networkId)!
                          .personIds.push(p.id);
                      });
                      setPersonFrom("pairs");
                      setPersonId(p.id);
                      setSelected(p.id);
                      setPreviewPairId("");
                      setPage("person");
                    }}
                  >
                    ＋ 新增人物 / NPC
                  </button>
                  {state.people.some(
                    (p) => !network.personIds.includes(p.id),
                  ) && (
                    <select
                      aria-label="关联已有身份"
                      value=""
                      onChange={(e) => {
                        if (e.target.value)
                          editNetwork((n) => n.personIds.push(e.target.value));
                      }}
                    >
                      <option value="">关联其他关系网的已有身份…</option>
                      {state.people
                        .filter((p) => !network.personIds.includes(p.id))
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </>
            ) : (
              <>
                <input
                  className="iw-search"
                  aria-label="搜索关系资料"
                  placeholder="搜索人物或正文"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <div className="iw-list-options">
                  <label>
                    <input
                      type="checkbox"
                      checked={filledOnly}
                      onChange={(e) => setFilledOnly(e.target.checked)}
                    />
                    仅看已填写
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={missing}
                      onChange={(e) => setMissing(e.target.checked)}
                    />
                    未填写优先
                  </label>
                  <button onClick={() => setBatch(!batch)}>
                    {batch ? "收起批量操作" : "批量操作"}
                  </button>
                </div>
                {batch && (
                  <div className="iw-tools">
                    <button onClick={addAll}>
                      补齐双人档案（{(people.length * (people.length - 1)) / 2}{" "}
                      组）
                    </button>
                    <button
                      disabled={!exportPairs.length}
                      onClick={() => download("portable", exportPairs)}
                    >
                      导出已选（{exportPairs.length}）
                    </button>
                  </div>
                )}
                <section className="iw-relations">
                  {network.pairs
                    .filter(
                      (p) =>
                        (!filter || p.a === filter || p.b === filter) &&
                        (!filledOnly || inCategory(p, category)) &&
                        (!search ||
                          [
                            name(p.a),
                            name(p.b),
                            ...Object.values(p.fields),
                          ].some((v) =>
                            v?.toLowerCase().includes(search.toLowerCase()),
                          )),
                    )
                    .sort((a, b) =>
                      missing
                        ? editableFields.filter(
                            (f) =>
                              fieldCategory(f) === category &&
                              a.fields[f]?.trim(),
                          ).length -
                          editableFields.filter(
                            (f) =>
                              fieldCategory(f) === category &&
                              b.fields[f]?.trim(),
                          ).length
                        : 0,
                    )
                    .map((p) => (
                      <div className="iw-summary-row" key={p.id}>
                        {batch && (
                          <input
                            aria-label={
                              "选择导出 " + name(p.a) + "与" + name(p.b)
                            }
                            type="checkbox"
                            checked={exportPairs.includes(p.id)}
                            onChange={(e) =>
                              setExportPairs(
                                e.target.checked
                                  ? [...exportPairs, p.id]
                                  : exportPairs.filter((id) => id !== p.id),
                              )
                            }
                          />
                        )}
                        <button
                          className="iw-row iw-relation-row"
                          onClick={() => openPair(p.id)}
                        >
                          <strong>{name(p.a)} ↔ {name(p.b)} <span aria-hidden="true">›</span></strong>
                          <small>
                            {(category === 2 ? fanSummary(p.fields) : p.fields[category === 1 ? "cpNames" : "relation"]) || "未填写"}
                          </small>
                        </button>
                      </div>
                    ))}
                </section>
                <button onClick={() => setPage("entities")}>
                  独立实体关系 ›
                </button>
              </>
            )}
          </div>
        )}
        {network && page === "detail" && record && (
          <div className="iw-stack">
            <div className="iw-relation-title">
              <button
                aria-label="编辑左侧人物"
                onClick={() => {
                  const id = entity ? entity.a.personId : pair!.a;
                  setPersonFrom("graph");
                  setPersonId(id);
                  setSelected(id);
                  setPreviewPairId("");
                  setEntityId("");
                  setPage("person");
                }}
              >
                <Avatar
                  person={state.people.find(
                    (p) => p.id === (entity ? entity.a.personId : pair!.a),
                  )}
                  charId={entity?.a.charId}
                  characters={characters}
                />
              </button>
              <strong>
                {entity ? endpointLabel(entity.a) : name(pair!.a)} ↔{" "}
                {entity ? endpointLabel(entity.b) : name(pair!.b)}
              </strong>
              <button
                aria-label="编辑右侧人物"
                onClick={() => {
                  const id = entity ? entity.b.personId : pair!.b;
                  setPersonFrom("graph");
                  setPersonId(id);
                  setSelected(id);
                  setPreviewPairId("");
                  setEntityId("");
                  setPage("person");
                }}
              >
                <Avatar
                  person={state.people.find(
                    (p) => p.id === (entity ? entity.b.personId : pair!.b),
                  )}
                  charId={entity?.b.charId}
                  characters={characters}
                />
              </button>
            </div>
            <nav className="iw-tabs">
              {categories.map((c, i) => (
                <button
                  className={category === i ? "active" : ""}
                  key={c}
                  onClick={() => setCategory(i)}
                >
                  {c}
                </button>
              ))}
            </nav>
            {entity?.override && (
              <p className="iw-notice">
                未独立填写的字段继承共享关系；独立字段留空表示主动清空。
              </p>
            )}
            <RelationFields
              key={record.id + ":" + category}
              record={record}
              inherited={
                entity?.override
                  ? (() => {
                      const base = network.pairs.find(
                        (p) =>
                          (p.a === entity.a.personId &&
                            p.b === entity.b.personId) ||
                          (p.b === entity.a.personId &&
                            p.a === entity.b.personId),
                      );
                      if (!base) return {};
                      const reverse = base.a !== entity.a.personId;
                      return Object.fromEntries(
                        fields.map((f) => [
                          f,
                          base.fields[
                            reverse
                              ? (
                                  {
                                    aToB: "bToA",
                                    bToA: "aToB",
                                    aCallsB: "bCallsA",
                                    bCallsA: "aCallsB",
                                  } as Partial<Record<Field, Field>>
                                )[f] || f
                              : f
                          ] || "",
                        ]),
                      );
                    })()
                  : undefined
              }
              category={category}
              a={entity ? endpointLabel(entity.a) : name(pair!.a)}
              b={entity ? endpointLabel(entity.b) : name(pair!.b)}
              onChange={(f, v) =>
                editRecord((r) => {
                  r.fields[f] = v;
                  if (!entity && isCurrentFanField(f)) r.fieldAccess[f] = { scope: "network" };
                })
              }
              permission={(f) =>
                !entity && isCurrentFanField(f) ? (
                  <small className="iw-fan-public">
                    {network.access.scope === "network" &&
                    record.access.scope === "network" &&
                    (!record.fieldAccess[f] || record.fieldAccess[f]?.scope === "network")
                      ? "全员可知"
                      : "受现有知情权限限制"}
                  </small>
                ) :
                entity?.override && !Object.hasOwn(entity.fields, f) ? (
                  <small>继承共享资料的知情权限</small>
                ) : (
                  <details className="iw-permission">
                    <summary>
                      {permissionLabel(
                        fieldReaders(state, network.id, record.id, f),
                        [
                          ...new Set(
                            people
                              .flatMap((p) => p.charIds)
                              .concat(
                                network.access.scope === "selected"
                                  ? network.access.charIds || []
                                  : [],
                              ),
                          ),
                        ],
                        entity
                          ? [entity.a, entity.b].flatMap((ep) =>
                              ep.charId
                                ? [ep.charId]
                                : people.find((p) => p.id === ep.personId)
                                    ?.charIds || [],
                            )
                          : people
                              .filter(
                                (p) => p.id === pair!.a || p.id === pair!.b,
                              )
                              .flatMap((p) => p.charIds),
                      )}
                    </summary>
                    <p>最终范围受关系网、关系与实体边界共同限制。</p>
                    <AccessEditor
                      value={
                        record.fieldAccess[f] ||
                        (!entity && !defaultSharedField(f)
                          ? { scope: "participants" }
                          : record.access)
                      }
                      onChange={(a) =>
                        editRecord((r) => {
                          r.fieldAccess[f] = a;
                        })
                      }
                      characters={characters}
                    />
                    {record.fieldAccess[f] && (
                      <button
                        onClick={() =>
                          editRecord((r) => {
                            delete r.fieldAccess[f];
                          })
                        }
                      >
                        恢复默认权限
                      </button>
                    )}
                    <small>
                      实际可读：
                      {fieldReaders(state, network.id, record.id, f)
                        .map(
                          (id) =>
                            characters.find((c) => c.id === id)?.name || id,
                        )
                        .join("、") || "仅 User"}
                    </small>
                  </details>
                )
              }
              onInherit={
                entity?.override
                  ? (f) =>
                      editRecord((r) => {
                        delete r.fields[f];
                        delete r.fieldAccess[f];
                      })
                  : undefined
              }
            />
            <details className="iw-card">
              <summary>权限与关系管理</summary>
              <AccessEditor
                value={record.access}
                onChange={(a) =>
                  editRecord((r) => {
                    r.access = a;
                  })
                }
                characters={characters}
              />
              <button
                className="iw-danger"
                onClick={() =>
                  setConfirm({
                    text: "删除这份关系档案？",
                    run: () => {
                      editNetwork((n) => {
                        if (entityId)
                          n.entities = n.entities.filter(
                            (e) => e.id !== entityId,
                          );
                        else n.pairs = n.pairs.filter((p) => p.id !== pairId);
                      });
                      setPage(entityId ? "entities" : "pairs");
                      setEntityId("");
                    },
                  })
                }
              >
                删除关系档案
              </button>
            </details>
          </div>
        )}
        {network && page === "entities" && (
          <EntityList
            network={network}
            scope={personId && selected === personId ? personId : ""}
            people={people}
            characters={characters}
            onAdd={(e) => editNetwork((n) => n.entities.push(e))}
            onOpen={(id) => {
              setEntityId(id);
              setPage("detail");
              setCategory(0);
            }}
          />
        )}
        {network && page === "preview" && (
          <div className="iw-stack">
            <h2>角色读取预览</h2>
            <p>
              展示解析结果，不发送 API
              请求。管理信息、绑定数量、主题和坐标不会进入正文。
            </p>
            <select
              aria-label="预览角色"
              value={previewChar}
              onChange={(e) => setPreviewChar(e.target.value)}
            >
              <option value="">选择角色</option>
              {characters
                .filter(
                  (c) =>
                    people.some((p) => p.charIds.includes(c.id)) ||
                    (network.access.scope === "selected" &&
                      network.access.charIds?.includes(c.id)),
                )
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            {previewChar && (
              <pre className="iw-prose iw-card">
                {buildRelationshipContext(state, previewChar, {
                  networkIds: [network.id],
                }) || "此角色没有可以读取的已填写资料。"}
              </pre>
            )}
          </div>
        )}
      </main>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            setImported(parsePackage(JSON.parse(await f.text())));
            setMapping({});
            setImportTarget("");
            setPersonMapping({});
            setOverwrite({});
          } catch (err) {
            setError(String(err));
          }
        }}
      />
      {imported && (
        <div className="iw-modal">
          <section>
            <h2>导入预览</h2>
            <p>
              {imported.data.networks.length} 个关系网 ·{" "}
              {imported.data.people.length} 位人物 ·{" "}
              {imported.data.networks.reduce((v, n) => v + n.pairs.length, 0)}{" "}
              组关系
            </p>
            <select
              aria-label="导入方式"
              value={importTarget}
              onChange={(e) => setImportTarget(e.target.value)}
            >
              <option value="">导入为新关系网</option>
              {state.networks.map((n) => (
                <option key={n.id} value={n.id}>
                  合并到：{n.name}
                </option>
              ))}
            </select>
            {importTarget ? (
              <>
                <p>
                  逐一选择人物映射。已有人物资料和知情权限保留；新关系默认仅
                  User 查看，审核后再启用。
                </p>
                {imported.data.people.map((p) => (
                  <label className="iw-field" key={p.id}>
                    <span>{p.name}</span>
                    <select
                      value={personMapping[p.id] || ""}
                      onChange={(e) =>
                        setPersonMapping({
                          ...personMapping,
                          [p.id]: e.target.value,
                        })
                      }
                    >
                      <option value="">请选择映射…</option>
                      <option value="new">创建独立的新人物</option>
                      {state.people
                        .filter((p) =>
                          state.networks
                            .find((n) => n.id === importTarget)
                            ?.personIds.includes(p.id),
                        )
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </label>
                ))}
                <details>
                  <summary>人物基础资料覆盖（默认保留）</summary>
                  {imported.data.people.map((p) => (
                    <details className="iw-card" key={p.id}>
                      <summary>{p.name}</summary>
                      {(
                        [
                          "name",
                          "aliases",
                          "avatar",
                          "bio",
                          "fans",
                          "color",
                          "notes",
                        ] as const
                      ).map((key, i) => (
                        <label className="iw-field" key={key}>
                          <span>
                            <input
                              type="checkbox"
                              checked={overwrite[p.id + ":" + key] || false}
                              onChange={(e) =>
                                setOverwrite({
                                  ...overwrite,
                                  [p.id + ":" + key]: e.target.checked,
                                })
                              }
                            />
                            覆盖
                            {
                              [
                                "姓名",
                                "别名",
                                "头像",
                                "身份简介",
                                "粉丝名",
                                "应援色",
                                "补充资料",
                              ][i]
                            }
                          </span>
                          <p className="iw-prose">{p[key]}</p>
                        </label>
                      ))}
                    </details>
                  ))}
                </details>
                <details>
                  <summary>逐字段选择覆盖（默认保留已有内容）</summary>
                  {[
                    "name",
                    "description",
                    "background",
                    "atmosphere",
                    "knowledge",
                  ].map((key, i) => (
                    <label className="iw-field" key={key}>
                      <span>
                        <input
                          type="checkbox"
                          checked={overwrite["network:" + key] || false}
                          onChange={(e) =>
                            setOverwrite({
                              ...overwrite,
                              ["network:" + key]: e.target.checked,
                            })
                          }
                        />
                        覆盖关系网
                        {
                          ["名称", "简介", "共同背景", "相处氛围", "共同知识"][
                            i
                          ]
                        }
                      </span>
                    </label>
                  ))}
                  {imported.data.networks
                    .flatMap((n) => [
                      ...n.pairs,
                      ...n.entities.map((e) => ({
                        ...e,
                        a: e.a.personId,
                        b: e.b.personId,
                      })),
                    ])
                    .map((p) => (
                      <details className="iw-card" key={p.id}>
                        <summary>
                          {imported.data.people.find((x) => x.id === p.a)?.name}{" "}
                          ×{" "}
                          {imported.data.people.find((x) => x.id === p.b)?.name}
                        </summary>
                        {fields
                          .filter((f) => Object.hasOwn(p.fields, f))
                          .map((f) => (
                            <label className="iw-field" key={f}>
                              <span>
                                <input
                                  type="checkbox"
                                  checked={overwrite[p.id + ":" + f] || false}
                                  onChange={(e) =>
                                    setOverwrite({
                                      ...overwrite,
                                      [p.id + ":" + f]: e.target.checked,
                                    })
                                  }
                                />
                                使用导入内容覆盖：{RELATION_FIELDS[f]}
                              </span>
                              <p className="iw-prose">{p.fields[f]}</p>
                            </label>
                          ))}
                      </details>
                    ))}
                </details>
              </>
            ) : (
              <p>
                以下绑定需要重新确认，未映射的实体关系不会导入。新导入的个人包权限也会按选择重新映射。
              </p>
            )}
            {[...new Set(imported.data.people.flatMap((p) => p.charIds))].map(
              (id) => (
                <label className="iw-field" key={id}>
                  <span>
                    {
                      imported.data.people.find((p) => p.charIds.includes(id))
                        ?.name
                    }{" "}
                    · {id}
                  </span>
                  <select
                    value={mapping[id] || ""}
                    onChange={(e) =>
                      setMapping({ ...mapping, [id]: e.target.value })
                    }
                  >
                    <option value="">不绑定</option>
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              ),
            )}
            <div className="iw-tools">
              <button onClick={() => setImported(null)}>取消</button>
              <button
                className="iw-primary"
                onClick={() => {
                  try {
                    const next = importTarget
                      ? mergePackage(state, imported, {
                          targetNetworkId: importTarget,
                          people: personMapping,
                          overwrite,
                          chars: mapping,
                        })
                      : importAsNew(state, imported, mapping);
                    replace(next);
                    setImported(null);
                    setNetworkId("");
                  } catch (e) {
                    setError(String(e));
                  }
                }}
              >
                确认导入
              </button>
            </div>
          </section>
        </div>
      )}
      {confirm && (
        <div className="iw-modal" role="alertdialog" aria-modal="true">
          <section>
            <h2>确认操作</h2>
            <p>{confirm.text}</p>
            <div className="iw-tools">
              <button onClick={() => setConfirm(null)}>取消</button>
              <button
                className="iw-primary"
                onClick={() => {
                  confirm.run();
                  setConfirm(null);
                }}
              >
                确认
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function EntityList({
  network,
  people,
  characters,
  onAdd,
  onOpen,
  scope,
}: {
  network: Network;
  scope: string;
  people: Person[];
  characters: Array<{ id: string; name: string }>;
  onAdd: (e: EntityRelation) => void;
  onOpen: (id: string) => void;
}) {
  const [a, setA] = useState(""),
    [b, setB] = useState(""),
    [override, setOverride] = useState(false),
    [error, setError] = useState("");
  const endpoints = people.flatMap((p) => [
    {
      value: JSON.stringify({ personId: p.id }),
      label: p.name + "（共享身份）",
    },
    ...p.charIds
      .filter((id) => characters.some((c) => c.id === id))
      .map((id) => ({
        value: JSON.stringify({ personId: p.id, charId: id }),
        label: p.name + " · " + characters.find((c) => c.id === id)!.name,
      })),
  ]);
  return (
    <div className="iw-stack">
      <h2>独立实体关系</h2>
      <p>这里只管理已认识的实体或独立覆盖。共享身份绑定本身不建立认识关系。</p>
      {network.entities
        .filter(
          (e) => !scope || e.a.personId === scope || e.b.personId === scope,
        )
        .map((e) => (
          <button
            className="iw-card iw-row"
            key={e.id}
            onClick={() => onOpen(e.id)}
          >
            {people.find((p) => p.id === e.a.personId)?.name}
            {e.a.charId
              ? " · " + characters.find((c) => c.id === e.a.charId)?.name
              : ""}{" "}
            ↔ {people.find((p) => p.id === e.b.personId)?.name}
            {e.b.charId
              ? " · " + characters.find((c) => c.id === e.b.charId)?.name
              : ""}
            <small>{e.override ? "字段覆盖" : "独立关系"}</small>
          </button>
        ))}
      <div className="iw-card">
        <h3>新建</h3>
        {[a, b].map((v, i) => (
          <select
            key={i}
            aria-label={i ? "关系另一方" : "关系一方"}
            value={v}
            onChange={(e) => (i ? setB : setA)(e.target.value)}
          >
            <option value="">
              选择{i ? "另一方" : "一方"}（至少一方为实际 Char）
            </option>
            {endpoints.map((ep) => (
              <option key={ep.value} value={ep.value}>
                {ep.label}
              </option>
            ))}
          </select>
        ))}
        <label>
          <input
            type="checkbox"
            checked={override}
            onChange={(e) => setOverride(e.target.checked)}
          />
          覆盖对应共享关系的部分字段
        </label>
        {error && <p role="alert">{error}</p>}
        <button
          onClick={() => {
            try {
              if (!a || !b || a === b) throw Error("请选择不同的关系双方");
              const ae = JSON.parse(a),
                be = JSON.parse(b);
              if (!ae.charId && !be.charId)
                throw Error("至少选择一个实际 Char");
              if (scope && ae.personId !== scope && be.personId !== scope)
                throw Error("请选择当前人物的相关关系");
              const endpointKey = (ep: { personId: string; charId?: string }) =>
                JSON.stringify([ep.personId, ep.charId || ""]);
              const key = [endpointKey(ae), endpointKey(be)].sort().join("|");
              if (
                network.entities.some(
                  (e) =>
                    e.override === override &&
                    [endpointKey(e.a), endpointKey(e.b)].sort().join("|") ===
                      key,
                )
              )
                throw Error("这份实体关系已存在，请打开原档案编辑");
              if (override && ae.personId === be.personId)
                throw Error("同身份实体请建立独立关系");
              const e: EntityRelation = {
                id: newId(),
                a: ae,
                b: be,
                fields: {},
                override,
                access: { scope: "participants" },
                fieldAccess: {},
              };
              onAdd(e);
              onOpen(e.id);
            } catch (e) {
              setError(String(e));
            }
          }}
        >
          创建关系
        </button>
      </div>
    </div>
  );
}

function RelationFields({
  record,
  category,
  a,
  b,
  onChange,
  onInherit,
  permission,
  inherited,
}: {
  inherited?: Partial<Record<Field, string>>;
  record: Pair | EntityRelation;
  category: number;
  a: string;
  b: string;
  onChange: (f: Field, v: string) => void;
  onInherit?: (f: Field) => void;
  permission?: (f: Field) => React.ReactNode;
}) {
  const relevant = editableFields.filter((f) => fieldCategory(f) === category);
  const label = (f: Field) => f === "fanRelation" ? "粉圈关系（简略介绍）" : f === "fanInteraction" ? "粉圈具体描述" : relationLabel(f, a, b);
  const renderField = (f: Field) => (
        <div className="iw-field-row" key={f}>
          <div className="iw-field-head">
            <span>{label(f)}</span>
            {permission?.(f)}
          </div>
          <Text
            label={label(f)}
            value={
              onInherit && !Object.hasOwn(record.fields, f)
                ? inherited?.[f] || ""
                : record.fields[f] || ""
            }
            onChange={(v) => onChange(f, v)}
          />
          {onInherit && (
            <div className="iw-inheritance">
              <small>
                {!Object.hasOwn(record.fields, f)
                  ? "继承共享资料"
                  : record.fields[f]
                    ? "独立填写"
                    : "主动清空"}
              </small>
              {Object.hasOwn(record.fields, f) ? (
                <button className="iw-text-button" onClick={() => onInherit(f)}>
                  恢复继承
                </button>
              ) : (
                <button
                  className="iw-text-button"
                  onClick={() => onChange(f, "")}
                >
                  主动清空
                </button>
              )}
            </div>
          )}
        </div>
  );
  return (
    <div className="iw-fields">
      {category === 2 && <p className="iw-hint">简略介绍可填写不熟、关系差、极差等；背景、互动、矛盾与合作写在具体描述中。</p>}
      <small>{relevant.filter((f) => record.fields[f]?.trim()).length}/{relevant.length} 项已填写</small>
      {relevant.map(renderField)}
    </div>
  );
}
