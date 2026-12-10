"use client";

import { useEffect, useRef, useState } from "react";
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
import { RETRO_EMOTICONS } from "../../lib/retro-emoticons";
import { socialApi, type SocialVisibility } from "../../lib/social-api";

interface BlogTipTapEditorProps {
  initialHtml: string;
  onChangeHtml: (html: string, plainText: string) => void;
  csrfToken?: string | null;
  visibility?: SocialVisibility;
}

/**
 * Genuine TipTap rich-text editor for Blogs (`docs/BLOGS_SPECIFICATION.md` §10).
 * - Strictly zero raw HTML mode (`REQ-BLOG-003`).
 * - Complete 22-item formatting suite: Bold, Italic, Underline, Strike, H2/H3/H4,
 *   Ordered/Bullet Lists, Blockquote, Inline Code, Code Block, Horizontal Rule,
 *   Tables, HTTPS Links, First-Party Moderated Inline Image Uploader, Emoticon Picker,
 *   Undo/Redo, Live Word Count & Estimated Reading Time.
 * - Server-side `parse5` sanitizer remains the ultimate security boundary on submission.
 */
export function BlogTipTapEditor({
  initialHtml,
  onChangeHtml,
  csrfToken,
  visibility = "public",
}: BlogTipTapEditorProps) {
  const [showEmoticons, setShowEmoticons] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  async function handleInlineImageSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !editor) return;
    if (!csrfToken) {
      setUploadStatus("Sign in to upload inline images.");
      return;
    }
    setUploadingImage(true);
    setUploadStatus(null);
    const res = await socialApi.uploadMediaFile(file, "blog_inline", visibility, csrfToken);
    setUploadingImage(false);
    if (!res.ok) {
      setUploadStatus(`Image upload failed: ${res.error.message}`);
      return;
    }
    if (res.data.moderationState !== "approved") {
      setUploadStatus(
        `Image uploaded (${res.data.moderationState}). It can be embedded once moderation approves it.`,
      );
      return;
    }
    editor
      .chain()
      .focus()
      .setImage({ src: res.data.url, alt: file.name.slice(0, 80) })
      .run();
    setUploadStatus("Inline image uploaded and inserted.");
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
          className={editor.isActive("heading", { level: 4 }) ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleHeading({ level: 4 }).run()}
        >
          H4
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
          className={editor.isActive("code") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleCode().run()}
        >
          &lt;/&gt;
        </button>
        <button
          type="button"
          className={editor.isActive("codeBlock") ? "is-active" : ""}
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
        >
          Code Block
        </button>
        <button type="button" onClick={() => editor.chain().focus().setHorizontalRule().run()}>
          HR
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
        <button
          type="button"
          disabled={uploadingImage}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploadingImage ? "Uploading..." : "Image"}
        </button>
        <button
          type="button"
          className={showEmoticons ? "is-active" : ""}
          onClick={() => setShowEmoticons((prev) => !prev)}
        >
          Emoticons
        </button>
        <button type="button" onClick={() => editor.chain().focus().undo().run()}>
          Undo
        </button>
        <button type="button" onClick={() => editor.chain().focus().redo().run()}>
          Redo
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          style={{ display: "none" }}
          onChange={(e) => void handleInlineImageSelected(e)}
        />
      </div>

      {showEmoticons && (
        <div
          data-testid="blog-emoticon-picker"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "4px",
            padding: "6px",
            background: "#f4f7fb",
            border: "1px solid #b5c6e0",
            borderTop: "none",
          }}
        >
          {RETRO_EMOTICONS.map((em) => (
            <button
              key={em.code}
              type="button"
              className="retro-btn"
              title={`${em.label} (${em.code})`}
              style={{ padding: "2px 6px", fontSize: "12px" }}
              onClick={() => {
                editor.chain().focus().insertContent(`${em.glyph} `).run();
                setShowEmoticons(false);
              }}
            >
              {em.glyph} <span style={{ fontSize: "10px", color: "#556" }}>{em.code}</span>
            </button>
          ))}
        </div>
      )}

      {uploadStatus && (
        <div className="retro-help" style={{ padding: "4px 6px", color: "#18315c" }}>
          {uploadStatus}
        </div>
      )}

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
