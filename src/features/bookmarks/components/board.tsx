"use client";

import { useOptimistic, useState, useTransition } from "react";
import { ConfirmAction } from "@/components/primitives/confirm-action";
import { BookmarkItem } from "@/features/bookmarks/components/bookmark-item";
import { deleteGroup, moveBookmark, moveGroup, renameGroup } from "@/features/bookmarks/lib/actions";
import type { Bookmark, Group } from "@/features/bookmarks/types";

type Move = { id: string; groupId: string | null; index: number };

/** Where a bookmark lands: same ordering rule the server applies in moveBookmark. */
function applyMove(items: Bookmark[], { id, groupId, index }: Move): Bookmark[] {
  const moving = items.find((b) => b.id === id);
  if (!moving) return items;
  const rest = items.filter((b) => b.id !== id);
  const target = rest.filter((b) => b.group_id === groupId);
  target.splice(Math.max(0, Math.min(index, target.length)), 0, { ...moving, group_id: groupId });
  return [...rest.filter((b) => b.group_id !== groupId), ...target];
}

const inGroup = (items: Bookmark[], groupId: string | null) => items.filter((b) => b.group_id === groupId);

type Over = { groupId: string | null; index: number } | null;

export function Board({
  groups,
  bookmarks,
  siteUrl,
  filtered,
}: {
  groups: Group[];
  bookmarks: Bookmark[];
  siteUrl: string;
  /** Reordering a search result would be confusing, so dragging is off while filtering. */
  filtered: boolean;
}) {
  const [items, move] = useOptimistic(bookmarks, applyMove);
  const [, start] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Over>(null);
  const [draggingGroup, setDraggingGroup] = useState<string | null>(null);
  const favorites = items.filter((b) => b.is_favorite);

  const drop = () => {
    if (!dragging || !over) return;
    const m = { id: dragging, groupId: over.groupId, index: over.index };
    setDragging(null);
    setOver(null);
    start(async () => {
      move(m);
      await moveBookmark(m.id, m.groupId, m.index);
    });
  };

  const section = (group: Group | null, index: number) => {
    const list = inGroup(items, group?.id ?? null);
    const key = group?.id ?? "ungrouped";
    if (!group && list.length === 0 && groups.length > 0 && !dragging) return null;
    return (
      <section
        key={key}
        aria-label={group?.name ?? "Ungrouped"}
        className={`space-y-3 ${draggingGroup === key ? "opacity-50" : ""}`}
        onDragOver={(e) => {
          if (draggingGroup && group && draggingGroup !== group.id) e.preventDefault();
          else if (dragging) {
            e.preventDefault();
            setOver((o) => (o?.groupId === (group?.id ?? null) ? o : { groupId: group?.id ?? null, index: list.length }));
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (draggingGroup && group) {
            const id = draggingGroup;
            setDraggingGroup(null);
            start(() => moveGroup(id, index));
          } else drop();
        }}
      >
        <div className="flex items-center gap-2">
          {group ? (
            <GroupHeader group={group} index={index} first={index === 0} last={index === groups.length - 1} count={list.length} filtered={filtered} setDraggingGroup={setDraggingGroup} />
          ) : (
            <h2 className="text-sm font-semibold text-muted">Ungrouped</h2>
          )}
        </div>
        {list.length === 0 ? (
          <p className={`rounded-lg border border-dashed p-4 text-sm text-muted ${over?.groupId === (group?.id ?? null) && dragging ? "border-accent" : "border-border"}`}>
            {filtered ? "No matches in this group." : "Drag bookmarks here."}
          </p>
        ) : (
          <ul className="space-y-2">
            {list.map((b, i) => (
              <BookmarkItem
                key={b.id}
                bookmark={b}
                groups={groups}
                siteUrl={siteUrl}
                dragProps={
                  filtered
                    ? undefined
                    : {
                        draggable: true,
                        onDragStart: (e) => {
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", b.id);
                          setDragging(b.id);
                        },
                        onDragEnd: () => {
                          setDragging(null);
                          setOver(null);
                        },
                        onDragOver: (e) => {
                          if (!dragging) return;
                          e.preventDefault();
                          e.stopPropagation();
                          const r = e.currentTarget.getBoundingClientRect();
                          const after = e.clientY > r.top + r.height / 2;
                          setOver({ groupId: group?.id ?? null, index: i + (after ? 1 : 0) });
                        },
                        onDrop: (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          drop();
                        },
                        style: {
                          boxShadow:
                            dragging && over?.groupId === (group?.id ?? null) && over.index === i ? "0 -2px 0 0 var(--color-accent)" : undefined,
                          opacity: dragging === b.id ? 0.4 : undefined,
                        },
                      }
                }
              />
            ))}
          </ul>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-8">
      {favorites.length > 0 && (
        <section aria-label="Favorites" className="space-y-3">
          <h2 className="text-sm font-semibold text-muted">★ Favorites</h2>
          <ul className="space-y-2">
            {favorites.map((b) => (
              <BookmarkItem key={b.id} bookmark={b} groups={groups} siteUrl={siteUrl} />
            ))}
          </ul>
        </section>
      )}
      {groups.map((g, i) => section(g, i))}
      {section(null, groups.length)}
    </div>
  );
}

function GroupHeader({
  group,
  index,
  first,
  last,
  count,
  filtered,
  setDraggingGroup,
}: {
  group: Group;
  index: number;
  first: boolean;
  last: boolean;
  count: number;
  filtered: boolean;
  setDraggingGroup: (id: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  if (editing) {
    return (
      <form
        className="flex flex-wrap items-center gap-2"
        action={(form) =>
          start(async () => {
            const result = await renameGroup(group.id, String(form.get("name") ?? ""));
            if (result.error) setError(result.error);
            else setEditing(false);
          })
        }
      >
        <input name="name" defaultValue={group.name} className="input" aria-label="Group name" autoFocus required />
        <button type="submit" className="btn-primary" disabled={pending}>
          Save
        </button>
        <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
          Cancel
        </button>
        {error && (
          <span role="alert" className="text-sm text-danger">
            {error}
          </span>
        )}
      </form>
    );
  }
  return (
    <>
      {!filtered && (
        <span
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", group.id);
            setDraggingGroup(group.id);
          }}
          onDragEnd={() => setDraggingGroup(null)}
          className="cursor-grab select-none text-muted"
          title="Drag to reorder"
          aria-hidden
        >
          ⠿
        </span>
      )}
      <h2 className="text-lg font-semibold">{group.name}</h2>
      <span className="text-xs text-muted">{count}</span>
      <span className="ml-auto flex items-center gap-1">
        {!filtered && (
          <>
            <button type="button" className="btn-ghost" disabled={first || pending} aria-label={`Move ${group.name} up`} onClick={() => start(() => moveGroup(group.id, index - 1))}>
              ↑
            </button>
            <button type="button" className="btn-ghost" disabled={last || pending} aria-label={`Move ${group.name} down`} onClick={() => start(() => moveGroup(group.id, index + 1))}>
              ↓
            </button>
          </>
        )}
        <button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
          Rename
        </button>
        <ConfirmAction action={() => deleteGroup(group.id)} label="Delete group" confirmLabel="Delete group (keeps bookmarks)" className="btn-ghost" />
      </span>
    </>
  );
}
