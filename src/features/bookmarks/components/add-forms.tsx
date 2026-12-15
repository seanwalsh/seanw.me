"use client";

import { useActionState, useRef } from "react";
import { addBookmark, createGroup, type FormState } from "@/features/bookmarks/lib/actions";
import type { Group } from "@/features/bookmarks/types";

const idle: FormState = {};

export function AddBookmark({ groups }: { groups: Group[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: FormState, form: FormData) => {
    const result = await addBookmark(prev, form);
    if (!result.error) ref.current?.reset();
    return result;
  }, idle);
  return (
    <form ref={ref} action={action} className="card grid gap-3 p-4 sm:grid-cols-[2fr_1.5fr_1fr_auto] sm:items-end">
      <label>
        <span className="label">Add a bookmark</span>
        <input name="url" className="input" placeholder="https://example.com" required />
      </label>
      <label>
        <span className="label">Title (optional)</span>
        <input name="title" className="input" />
      </label>
      <label>
        <span className="label">Group</span>
        <select name="group_id" className="input" defaultValue="">
          <option value="">Ungrouped</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn-primary" disabled={pending}>
        {pending ? "Adding…" : "Add"}
      </button>
      {state.error && (
        <p role="alert" className="text-sm text-danger sm:col-span-4">
          {state.error}
        </p>
      )}
    </form>
  );
}

export function AddGroup() {
  const ref = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: FormState, form: FormData) => {
    const result = await createGroup(prev, form);
    if (!result.error) ref.current?.reset();
    return result;
  }, idle);
  return (
    <form ref={ref} action={action} className="flex flex-wrap items-end gap-2">
      <label>
        <span className="label">New group</span>
        <input name="name" className="input" placeholder="Reading list" required />
      </label>
      <button type="submit" className="btn-secondary" disabled={pending}>
        Create group
      </button>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
