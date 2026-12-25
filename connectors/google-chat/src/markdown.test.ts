import assert from "node:assert/strict";
import test from "node:test";
import { normalizeGoogleChatMarkdown } from "./markdown.ts";

test("converts leading Unicode bullets to Markdown list items with blank line separation", () => {
  const input = [
    "Test update: EngDash",
    "• Security fix",
    "• Encrypted sync",
    "• UI polish",
  ].join("\n");

  const result = normalizeGoogleChatMarkdown(input);
  assert.equal(
    result,
    [
      "Test update: EngDash",
      "",
      "- Security fix",
      "- Encrypted sync",
      "- UI polish",
    ].join("\n")
  );
});

test("splits run-on inline Unicode bullets onto separate list lines", () => {
  const input =
    "Test update: EngDash\n\n• First item • Second item • Third item";
  const result = normalizeGoogleChatMarkdown(input);
  assert.equal(
    result,
    [
      "Test update: EngDash",
      "",
      "- First item",
      "- Second item",
      "- Third item",
    ].join("\n")
  );
});

test("preserves single middot metadata separator in normal prose", () => {
  const input = "Posted by Sirshak • Dec 24, 2026";
  assert.equal(normalizeGoogleChatMarkdown(input), input);
});

test("clamps headings H4-H6 to H3 and separates headings with blank lines", () => {
  const input = "#### Release Summary\nAll checks passed.\n### Next Steps\n- Ship it";
  const result = normalizeGoogleChatMarkdown(input);
  assert.equal(
    result,
    [
      "### Release Summary",
      "",
      "All checks passed.",
      "",
      "### Next Steps",
      "- Ship it",
    ].join("\n")
  );
});

test("keeps a list tight under its heading and removes an authored blank line", () => {
  const expected = "### ai-bridge — Update\n- **Area:** outcome\n- **Area:** outcome";
  assert.equal(
    normalizeGoogleChatMarkdown("### ai-bridge — Update\n\n- **Area:** outcome\n- **Area:** outcome"),
    expected
  );
  assert.equal(normalizeGoogleChatMarkdown(expected), expected);
});

test("normalizes double-tilde strikethrough, legacy links, and inline images", () => {
  const input =
    "Check ~~old~~ [docs](https://example.com) and <https://github.com/org/repo|Repo> plus ![Shot](https://img.example.com/a.png)";
  const result = normalizeGoogleChatMarkdown(input);
  assert.equal(
    result,
    "Check ~old~ [docs](https://example.com) and [Repo](https://github.com/org/repo) plus [Shot](https://img.example.com/a.png)"
  );
});

test("converts GFM task checkboxes and clamps deep list nesting to 5 levels", () => {
  const input = [
    "- [x] Done",
    "- [ ] Pending",
    "            - Too deep",
  ].join("\n");
  const result = normalizeGoogleChatMarkdown(input);
  assert.equal(
    result,
    [
      "- ☑ Done",
      "- ☐ Pending",
      "        - Too deep",
    ].join("\n")
  );
});

test("preserves fenced code blocks and inline code spans verbatim", () => {
  const input = [
    "Run `~~not-strike~~ • <https://x|y>`:",
    "```md",
    "• keep bullet",
    "#### keep heading",
    "~~keep~~",
    "```",
    "Done.",
  ].join("\n");

  const result = normalizeGoogleChatMarkdown(input);
  assert.equal(
    result,
    [
      "Run `~~not-strike~~ • <https://x|y>`:",
      "",
      "```md",
      "• keep bullet",
      "#### keep heading",
      "~~keep~~",
      "```",
      "",
      "Done.",
    ].join("\n")
  );
});

test("keeps Markdown tables separated with blank lines", () => {
  const input = [
    "Status:",
    "| Area | State |",
    "| --- | --- |",
    "| Auth | Done |",
    "All green.",
  ].join("\n");

  const result = normalizeGoogleChatMarkdown(input);
  assert.equal(
    result,
    [
      "Status:",
      "",
      "| Area | State |",
      "| --- | --- |",
      "| Auth | Done |",
      "",
      "All green.",
    ].join("\n")
  );
});

test("preserves intentional two-space CommonMark hard line breaks", () => {
  const input = "Line 1  \nLine 2";
  assert.equal(normalizeGoogleChatMarkdown(input), "Line 1  \nLine 2");
});
