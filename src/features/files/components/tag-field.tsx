"use client";

import { useState } from "react";
import { TagInput } from "@/features/files/components/tag-input";

/** TagInput for a plain form: submits the pills as a comma-separated `name` field. */
export function TagField({ name, defaultValue, suggestions }: { name: string; defaultValue: string[]; suggestions: string[] }) {
  const [tags, setTags] = useState(defaultValue);
  return (
    <>
      <TagInput id={name} value={tags} onChange={setTags} suggestions={suggestions} />
      <input type="hidden" name={name} value={tags.join(",")} />
    </>
  );
}
