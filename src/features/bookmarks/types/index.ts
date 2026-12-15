export type Group = { id: string; name: string; position: number };

export type Bookmark = {
  id: string;
  url: string;
  title: string | null;
  note: string | null;
  tags: string[];
  favicon: string | null;
  is_favorite: boolean;
  position: number;
  group_id: string | null;
  link_id: string | null;
  created_at: string;
  /** Short link slug, when the bookmark has one. */
  link: { slug: string } | null;
};
