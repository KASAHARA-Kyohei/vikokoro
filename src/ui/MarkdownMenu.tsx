import { isTauri, invoke } from "@tauri-apps/api/core";
import { Icon } from "./Icon";
import { useEffect, useRef } from "react";
import { exportMarkdown, importMarkdown } from "../editor/domain/markdown";
import type { Document } from "../editor/types";
import type { AppLanguage } from "../hooks/useAppPreferences";

async function saveMarkdown(doc: Document) {
  const title = doc.nodes[doc.rootId].text.replace(/[\\/:*?"<>|\s]+/g, " ").trim().slice(0, 60);
  const filename = (title || "vikokoro") + ".md";
  const contents = exportMarkdown(doc);
  if (isTauri()) return invoke("export_markdown", { filename, contents });

  const link = document.createElement("a");
  link.download = filename;
  link.href = URL.createObjectURL(new Blob([contents], { type: "text/markdown;charset=utf-8" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

type Props = {
  doc: Document;
  language: AppLanguage;
  disabled: boolean;
  onImport: (doc: Document) => void;
  onError: (message: string) => void;
};

export function MarkdownMenu({ doc, language, disabled, onImport, onError }: Props) {
  const menu = useRef<HTMLDetailsElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const ja = language === "ja";
  function close() {
    if (menu.current) menu.current.open = false;
  }

  useEffect(() => {
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) close();
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, []);

  async function readFile(file: File) {
    try {
      const title = file.name.replace(/\.(md|markdown)$/i, "") || "Markdown";
      const source = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      onImport(importMarkdown(source, title));
    } catch {
      onError(ja ? "取り込めませんでした。UTF-8のMarkdownを選んでください。" : "Choose a non-empty UTF-8 Markdown file.");
    }
  }

  return (
    <>
      <details className="viewMenu" ref={menu}
        onKeyDown={event => { if (event.key === "Escape") close(); }}>
        <summary>Markdown <Icon name="down" size={14} /></summary>
        <div className="viewMenuPanel">
          <button type="button" disabled={disabled} onClick={() => {
            close();
            void saveMarkdown(doc).catch(() => onError(ja ? "Markdownの保存に失敗しました" : "Could not save Markdown"));
          }}>{ja ? "マップを書き出す (.md)" : "Export map (.md)"}</button>
          <button type="button" disabled={disabled} onClick={() => {
            close();
            input.current?.click();
          }}>{ja ? "新しいタブに取り込む" : "Import in new tab"}</button>
        </div>
      </details>
      <input hidden type="file" accept=".md,.markdown" ref={input} onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void readFile(file);
      }} />
    </>
  );
}
