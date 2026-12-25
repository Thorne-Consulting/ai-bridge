/**
 * Normalizes LLM/human-authored Markdown into clean Google Chat
 * `MARKUP_SYNTAX_MARKDOWN` (CommonMark + Google Chat extensions).
 *
 * Preserves fenced code blocks and inline code spans verbatim so code examples
 * are never altered.
 *
 * Key Google Chat Markdown facts handled here:
 * - Supported: # / ## / ### headings, **bold**, __bold__, *italic*, _italic_,
 *   ~strikethrough~, [links](url), `inline code`, ```code blocks```,
 *   > blockquotes, - / * / 1. lists (nested up to 5 levels), | tables |
 * - Normalized:
 *   - Leading Unicode bullets (`•`, `◦`, `▪`, `▸`, `‣`, `–`, `—`) -> `- `
 *   - Inline run-on `• item 1 • item 2` lists -> separate `- ` lines
 *   - Heading levels ####–###### -> ### (max level supported by Google Chat)
 *   - GFM double-tilde `~~text~~` -> single-tilde `~text~`
 *   - Legacy Chat links `<https://url|label>` -> `[label](https://url)`
 *   - Markdown images `![alt](url)` -> clickable link `[alt](url)` (use `images` for real uploads)
 *   - GFM task checkboxes `- [x]` / `- [ ]` -> `- ☑` / `- ☐`
 *   - Missing blank lines before headings, lists, blockquotes, tables, and code fences
 *     (prevents CommonMark from collapsing bullets onto one line!)
 *   - Exception: no blank line between a heading and the list right below it.
 *     Google Chat shows that blank line as an empty row.
 */

const FENCE_OPEN_REGEX = /^([ \t]*)(`{3,}|~{3,})/;
const HEADING_REGEX = /^([ \t]*)(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const UNICODE_BULLET_LINE_REGEX = /^([ \t]*)[•◦▪▸‣–—][ \t]+(.*)$/;
const LIST_ITEM_REGEX = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+/;
const BLOCKQUOTE_REGEX = /^([ \t]*)>[ \t]?/;
const TABLE_ROW_REGEX = /^([ \t]*)\|.*\|[ \t]*$/;
const HR_REGEX = /^[ \t]*(?:[-*_][ \t]*){3,}$/;
const TASK_LIST_REGEX = /^([ \t]*[-*+])[ \t]+\[([ xX])\][ \t]+(.*)$/;

/** Maximum nested list depth supported by Google Chat (levels 1–5). */
const MAX_LIST_INDENT_SPACES = 8; // 0, 2, 4, 6, 8

/**
 * Splits a line into alternating prose and inline-code segments so regex
 * transforms only touch prose outside backtick spans.
 */
function transformOutsideInlineCode(
  line: string,
  transform: (segment: string) => string
): string {
  const parts = line.split(/(`+[^`]*?`+)/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : transform(part)))
    .join("");
}

function normalizeInlineProse(segment: string): string {
  let out = segment;

  // Legacy Google Chat link syntax: <https://example.com|Label> -> [Label](https://example.com)
  out = out.replace(/<(https?:\/\/[^|>\s]+)\|([^>]+)>/g, "[$2]($1)");

  // Markdown image syntax inside text -> clickable link (real uploads use the `images` tool field)
  out = out.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (_, alt: string, url: string) => {
    const label = alt.trim() || "Image";
    return `[${label}](${url})`;
  });

  // GFM double-tilde strikethrough ~~text~~ -> Google Chat single-tilde ~text~
  out = out.replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "~$1~");

  return out;
}

function clampListIndent(indent: string): string {
  const expanded = indent.replace(/\t/g, "  ");
  if (expanded.length <= MAX_LIST_INDENT_SPACES) {
    return expanded;
  }
  return " ".repeat(MAX_LIST_INDENT_SPACES);
}

/**
 * Splits accidental single-line run-on bullet strings like:
 * "• Item A • Item B • Item C" or "Header\n• Item A • Item B"
 * Only splits when the line starts with a bullet marker OR contains 2+ ` • ` delimiters
 * so benign metadata like "Sirshak • Dec 24" is preserved untouched.
 */
function splitRunOnUnicodeBullets(line: string): string[] {
  const trimmedStart = line.trimStart();
  const indent = line.slice(0, line.length - trimmedStart.length);
  const bulletSplitCount = (line.match(/[ \t]+[•◦▪▸‣][ \t]+/g) ?? []).length;

  const startsWithBullet = /^[•◦▪▸‣][ \t]+/.test(trimmedStart);
  if ((startsWithBullet && bulletSplitCount >= 1) || bulletSplitCount >= 2) {
    const stripped = trimmedStart.replace(/^[•◦▪▸‣][ \t]+/, "");
    const parts = stripped
      .split(/[ \t]+[•◦▪▸‣][ \t]+/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      return parts.map((part) => `${indent}- ${part}`);
    }
  }

  return [line];
}

function lineKind(
  line: string
): "blank" | "heading" | "list" | "blockquote" | "table" | "hr" | "text" {
  if (line.trim() === "") return "blank";
  if (HEADING_REGEX.test(line)) return "heading";
  if (TASK_LIST_REGEX.test(line) || LIST_ITEM_REGEX.test(line)) return "list";
  if (BLOCKQUOTE_REGEX.test(line)) return "blockquote";
  if (TABLE_ROW_REGEX.test(line)) return "table";
  if (HR_REGEX.test(line)) return "hr";
  return "text";
}

function needsBlankLineBefore(
  prevKind: ReturnType<typeof lineKind> | "fence" | null,
  currKind: ReturnType<typeof lineKind> | "fence"
): boolean {
  if (prevKind === null || prevKind === "blank") return false;
  if (currKind === "blank") return false;

  // Google Chat shows a blank line between a heading and its list as an empty row
  if (prevKind === "heading" && currKind === "list") return false;

  // Always separate structural blocks cleanly from preceding prose/other block types
  if (currKind === "heading" || prevKind === "heading") return true;
  if (currKind === "fence" || prevKind === "fence") return true;
  if (currKind === "hr" || prevKind === "hr") return true;
  if (currKind === "list" && prevKind !== "list") return true;
  if (currKind === "table" && prevKind !== "table") return true;
  if (currKind === "blockquote" && prevKind !== "blockquote") return true;
  if (prevKind === "list" && currKind === "text") return true;
  if (prevKind === "table" && currKind === "text") return true;
  if (prevKind === "blockquote" && currKind === "text") return true;

  return false;
}

export function normalizeGoogleChatMarkdown(input: string): string {
  const normalizedNewlines = input.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalizedNewlines.split("\n");

  const output: string[] = [];
  let prevKind: ReturnType<typeof lineKind> | "fence" | null = null;
  let inFence = false;
  let fenceMarkerChar = "";
  let fenceMarkerLen = 0;

  const pushBlankIfNeeded = (nextKind: ReturnType<typeof lineKind> | "fence") => {
    if (needsBlankLineBefore(prevKind, nextKind)) {
      output.push("");
      prevKind = "blank";
    }
  };

  for (const rawLine of rawLines) {
    if (inFence) {
      output.push(rawLine);
      const closeMatch = rawLine.match(/^[ \t]*(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1]![0] === fenceMarkerChar &&
        closeMatch[1]!.length >= fenceMarkerLen
      ) {
        inFence = false;
        fenceMarkerChar = "";
        fenceMarkerLen = 0;
        prevKind = "fence";
      }
      continue;
    }

    const fenceMatch = rawLine.match(FENCE_OPEN_REGEX);
    if (fenceMatch) {
      pushBlankIfNeeded("fence");
      inFence = true;
      fenceMarkerChar = fenceMatch[2]![0]!;
      fenceMarkerLen = fenceMatch[2]!.length;
      output.push(rawLine.trimEnd());
      prevKind = "fence";
      continue;
    }

    // Split accidental inline Unicode bullet chains outside code fences
    const expandedLines = splitRunOnUnicodeBullets(rawLine);

    for (const expanded of expandedLines) {
      // Preserve intentional CommonMark two-space hard line breaks
      const hasHardBreak = /  $/.test(expanded);
      let line = hasHardBreak ? `${expanded.trimEnd()}  ` : expanded.trimEnd();

      if (line.trim() === "") {
        if (prevKind !== "blank" && prevKind !== null) {
          output.push("");
          prevKind = "blank";
        }
        continue;
      }

      // Convert leading Unicode bullet glyphs to Markdown `- `
      const unicodeBullet = line.match(UNICODE_BULLET_LINE_REGEX);
      if (unicodeBullet) {
        line = `${clampListIndent(unicodeBullet[1]!)}- ${unicodeBullet[2]!}`;
      }

      // Convert GFM task list items to clean visual checkboxes
      const taskMatch = line.match(TASK_LIST_REGEX);
      if (taskMatch) {
        const marker = taskMatch[1]!.replace(/^[ \t]+/, (m) => clampListIndent(m));
        const checked = taskMatch[2]!.toLowerCase() === "x";
        line = `${marker} ${checked ? "☑" : "☐"} ${taskMatch[3]!}`;
      } else {
        // Clamp indentation of deep nested lists to Google Chat's max depth (5 levels)
        const listMatch = line.match(/^([ \t]+)((?:[-*+]|\d+[.)])[ \t]+.*)$/);
        if (listMatch) {
          line = `${clampListIndent(listMatch[1]!)}${listMatch[2]!}`;
        }
      }

      // Clamp heading levels ####–###### down to ### (Google Chat supports H1–H3)
      const headingMatch = line.match(HEADING_REGEX);
      if (headingMatch) {
        const clampedHashes = "#".repeat(Math.min(headingMatch[2]!.length, 3));
        const headingText = transformOutsideInlineCode(headingMatch[3]!, normalizeInlineProse);
        line = `${clampedHashes} ${headingText}`;
      } else {
        line = transformOutsideInlineCode(line, normalizeInlineProse);
      }

      const kind = lineKind(line);
      // Remove a blank line the author put between a heading and its list (same reason as above)
      if (
        kind === "list" &&
        prevKind === "blank" &&
        HEADING_REGEX.test(output[output.length - 2] ?? "")
      ) {
        output.pop();
        prevKind = "heading";
      }
      pushBlankIfNeeded(kind);
      output.push(line);
      prevKind = kind;
    }
  }

  // Trim trailing blank lines
  while (output.length > 0 && output[output.length - 1] === "") {
    output.pop();
  }

  return output.join("\n");
}
