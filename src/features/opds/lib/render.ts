import { SITE_URL } from "@/lib/env";
import { hasThumbnail, typeOfMime, type FileRow } from "@/features/files";
import type { Feed, FeedPage } from "@/features/opds/lib/feed";

const base = (token: string) => `${SITE_URL}/feeds/opds/${token}`;
const asset = (token: string, file: FileRow, name: "download" | "cover" | "thumbnail") =>
  `${base(token)}/files/${file.id}/${name}`;
const pageHref = (href: string, page: number) => (page > 1 ? `${href}?page=${page}` : href);

const ATOM = "application/atom+xml;profile=opds-catalog;kind=acquisition";
export const OPDS_JSON = "application/opds+json";

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** OPDS 1.2: an Atom acquisition feed. */
export function atomFeed(token: string, feed: Feed, { files, page, pages }: FeedPage): string {
  const self = base(token);
  const updated = files.reduce((latest, f) => (f.created_at > latest ? f.created_at : latest), "1970-01-01T00:00:00Z");
  const link = (rel: string, href: string, type = ATOM) => `  <link rel="${rel}" href="${escape(href)}" type="${type}"/>`;

  const entries = files.map((f) => {
    const type = typeOfMime(f.mime_type);
    return [
      "  <entry>",
      `    <id>urn:uuid:${f.id}</id>`,
      `    <title>${escape(f.title)}</title>`,
      `    <updated>${new Date(f.created_at).toISOString()}</updated>`,
      ...f.tags.map((t) => `    <category term="${escape(t)}" label="${escape(t)}"/>`),
      ...(typeof f.metadata.Author === "string" ? [`    <author><name>${escape(f.metadata.Author)}</name></author>`] : []),
      `    <dc:format>${escape(type?.label ?? f.mime_type)}</dc:format>`,
      `    <link rel="http://opds-spec.org/acquisition" href="${escape(asset(token, f, "download"))}" type="${escape(f.mime_type)}" length="${f.size_bytes}"/>`,
      ...(hasThumbnail(f)
        ? [
            `    <link rel="http://opds-spec.org/image" href="${escape(asset(token, f, "cover"))}" type="image/webp"/>`,
            `    <link rel="http://opds-spec.org/image/thumbnail" href="${escape(asset(token, f, "thumbnail"))}" type="image/webp"/>`,
          ]
        : []),
      "  </entry>",
    ].join("\n");
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog">',
    `  <id>urn:uuid:${feed.id}</id>`,
    `  <title>${escape(feed.name)}</title>`,
    `  <updated>${new Date(updated).toISOString()}</updated>`,
    "  <author><name>seanw.me</name></author>",
    link("self", pageHref(self, page)),
    link("start", self),
    link("alternate", `${self}/v2`, OPDS_JSON),
    ...(page > 1 ? [link("previous", pageHref(self, page - 1))] : []),
    ...(page < pages ? [link("next", pageHref(self, page + 1))] : []),
    ...entries,
    "</feed>",
    "",
  ].join("\n");
}

/** OPDS 2.0: a JSON feed. */
export function jsonFeed(token: string, feed: Feed, { files, total, page, pages }: FeedPage) {
  const self = `${base(token)}/v2`;
  return {
    metadata: { title: feed.name, numberOfItems: total, itemsPerPage: files.length || 0, currentPage: page },
    links: [
      { rel: "self", href: pageHref(self, page), type: OPDS_JSON },
      { rel: "start", href: self, type: OPDS_JSON },
      { rel: "alternate", href: base(token), type: ATOM },
      ...(page > 1 ? [{ rel: "previous", href: pageHref(self, page - 1), type: OPDS_JSON }] : []),
      ...(page < pages ? [{ rel: "next", href: pageHref(self, page + 1), type: OPDS_JSON }] : []),
    ],
    publications: files.map((f) => ({
      metadata: {
        "@type": "http://schema.org/Book",
        identifier: `urn:uuid:${f.id}`,
        title: f.title,
        ...(typeof f.metadata.Author === "string" ? { author: f.metadata.Author } : {}),
        modified: new Date(f.created_at).toISOString(),
        ...(f.tags.length ? { subject: f.tags } : {}),
      },
      links: [
        {
          rel: "http://opds-spec.org/acquisition",
          href: asset(token, f, "download"),
          type: f.mime_type,
          properties: { size: f.size_bytes },
        },
      ],
      ...(hasThumbnail(f)
        ? {
            images: [
              { href: asset(token, f, "cover"), type: "image/webp" },
              { href: asset(token, f, "thumbnail"), type: "image/webp", width: 160, height: 160 },
            ],
          }
        : {}),
    })),
  };
}
