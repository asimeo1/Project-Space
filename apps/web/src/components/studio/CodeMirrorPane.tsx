"use client";

import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  syntaxHighlighting,
} from "@codemirror/language";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { autocompletion } from "@codemirror/autocomplete";
import { searchKeymap } from "@codemirror/search";

export interface CodeMirrorPaneProps {
  language: "html" | "css";
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  height?: string;
}

const retroCourierTheme = EditorView.theme({
  "&": {
    fontFamily: '"Courier New", Courier, "Liberation Mono", monospace',
    fontSize: "13px",
    backgroundColor: "#fbfcfe",
    color: "#1a1a1a",
    border: "1px solid #8b9bb4",
  },
  ".cm-content": {
    fontFamily: '"Courier New", Courier, "Liberation Mono", monospace',
    padding: "8px 0",
  },
  ".cm-gutters": {
    backgroundColor: "#eef2f7",
    color: "#525c6b",
    borderRight: "1px solid #c5d0df",
    fontFamily: '"Courier New", Courier, "Liberation Mono", monospace',
  },
  ".cm-activeLine": {
    backgroundColor: "#edf3fc",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "#dce6f5",
    color: "#003399",
  },
});

export function CodeMirrorPane({
  language,
  value,
  onChange,
  ariaLabel,
  height = "380px",
}: CodeMirrorPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        foldGutter(),
        bracketMatching(),
        autocompletion(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        language === "html" ? html() : css(),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        retroCourierTheme,
        EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [language, ariaLabel]);

  // Synchronize external value updates (Visual -> Code sync, Undo/Redo, Reset) without breaking cursor
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return (
    <div
      ref={containerRef}
      data-testid={`codemirror-${language}`}
      style={{ height, overflow: "auto", width: "100%" }}
    />
  );
}
