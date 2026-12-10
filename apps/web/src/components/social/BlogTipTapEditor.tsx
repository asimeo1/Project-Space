"use client";

import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import LinkExt from "@tiptap/extension-link";
import ImageExt from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";

interface BlogTipTapEditorProps {
  initialHtml: string;
  onChangeHtml: (html: string, plainText: string) => void;
}

/**
 * Genuine TipTap rich-text editor for Blogs (`docs/BLOGS_SPECIFICATION.md` §10).
 * - Strictly zero raw HTML mode (`REQ-BLOG-003`).
 * - Server-side `parse5` sanitizer remains the ultimate security boundary on submission.
 */
export function BlogTipTapEditor({ initialHtml, onChangeHtml }: BlogTipTapEditorProps) {
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
      }),
      Underline,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      LinkExt.configure({
        openOnClick: false,
        autolink: true,
        protocols: ["https"],
      }),
      ImageExt.configure({
        allowBase64: false,
      }),
      Placeholder.configure({
        placeholder: "Write your blog entry here using the rich-text toolbar above...",
      }),
    ],
    content: initialHtml,
    onUpdate: ({ editor: ed }) => {
      onChangeHtml(ed.getHTML(), ed.getText());
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (initialHtml && editor.getHTML() === "<p></p>") {
      editor.commands.setContent(initialHtml);
    }
  }, [editor, initialHtml]);

  if (!editor) {
    return (
      <div className="retro-tiptap-surface" role="status">
        Loading rich-text blog editor...
      </div>
    );
  }

  const plainText = editor.getText();
  const wordCount = (plainText.match(/[\p{L}\p{N}]+/gu) ?? []).length;
  const readMins = Math.max(1, Math.ceil(wordCount / 200));

  function handleInsertLink() {
    if (!editor) return;
    const url = window.prompt("Enter HTTPS URL (checked against platform link allowlist):");
    if (!url) return;
    if (!url.startsWith("https://")) {
      window.alert("Only https:// links are allowed.");
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
  }

  return (
    <div data-testid="blog-tiptap-editor">
      <div className="retro-tiptap-toolbar" role="toolbar" aria-label="Blog formatting controls">
        <button
          type="button"
          className={editor.isActive("bold") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className={editor.isActive("italic") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className={editor.isActive("underline") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <u>U</u>
        </button>
        <button
          type="button"
          className={editor.isActive("strike") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleStrike().run()}
        >
          <s>S</s>
        </button>
        <button
          type="button"
          className={editor.isActive("heading", { level: 2 }) ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          H2
        </button>
        <button
          type="button"
          className={editor.isActive("heading", { level: 3 }) ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        >
          H3
        </button>
        <button
          type="button"
          className={editor.isActive("bulletList") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          &bull; List
        </button>
        <button
          type="button"
          className={editor.isActive("orderedList") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          1. List
        </button>
        <button
          type="button"
          className={editor.isActive("blockquote") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        >
          Quote
        </button>
        <button
          type="button"
          className={editor.isActive("codeBlock") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
        >
          Code
        </button>
        <button
          type="button"
          onClick={() =>
            editor.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run()
          }
        >
          Table
        </button>
        <button
          type="button"
          className={editor.isActive("link") ? "is-active" : ""}
          onClick={handleInsertLink}
        >
          Link
        </button>
        <button type="button" onClick={() => editor.chain().focus().undo().run()}>
          Undo
        </button>
        <button type="button" onClick={() => editor.chain().focus().redo().run()}>
          Redo
        </button>
      </div>

      <div className="retro-tiptap-surface">
        <EditorContent editor={editor} />
      </div>

      <div
        className="retro-help"
        style={{ display: "flex", justifyContent: "space-between", marginTop: "4px" }}
      >
        <span>
          Rich-text mode only (server-side HTML sanitizer &amp; moderation pipeline enforced on
          publish)
        </span>
        <span>
          <strong>{wordCount}</strong> words &middot; ~{readMins} min read
        </span>
      </div>
    </div>
  );
}
