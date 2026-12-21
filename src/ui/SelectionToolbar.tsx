import { useEffect, useRef } from "react";
import { Icon } from "./Icon";
import type { AppLanguage } from "../hooks/useAppPreferences";
import "./SelectionToolbar.scss";

type Props = {
  language: AppLanguage;
  multiCount: number;
  isRoot: boolean;
  menuOpen: boolean;
  kind?: "nodes" | "sticky" | "link" | "edge";
  onAddChild: () => void;
  onAddSibling: () => void;
  onEdit: () => void;
  onToggleMenu: () => void;
  onMemo: () => void;
  onColor: () => void;
  onDuplicate: () => void;
  onToggleCollapse: () => void;
  onFocus: () => void;
  onDelete: () => void;
  onEditAuxiliary?: () => void;
  onAutoAnchor?: () => void;
};

export function SelectionToolbar({
  language,
  multiCount,
  isRoot,
  menuOpen,
  kind = "nodes",
  onAddChild,
  onAddSibling,
  onEdit,
  onToggleMenu,
  onMemo,
  onColor,
  onDuplicate,
  onToggleCollapse,
  onFocus,
  onDelete,
  onEditAuxiliary,
  onAutoAnchor,
}: Props) {
  const ja = language === "ja";
  const toolbar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    function outside(event: Event) {
      if (event.target instanceof Node && !toolbar.current?.contains(event.target)) onToggleMenu();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onToggleMenu();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, [menuOpen, onToggleMenu]);
  return (
    <div className="selectionToolbar" ref={toolbar} role="toolbar" aria-label={ja ? "選択ノードの操作" : "Selected node actions"}>
      {kind !== "nodes" ? (
        <>
          <span className="selectionToolbarCount">
            {kind === "sticky" ? (ja ? "付箋" : "Sticky") : kind === "edge" ? (ja ? "接続線" : "Connector") : (ja ? "補助線" : "Related link")}
          </span>
          {onEditAuxiliary ? <button type="button" title={ja ? "編集" : "Edit"} aria-label={ja ? "編集" : "Edit"} onClick={onEditAuxiliary}><Icon name="edit" /><span className="actionLabel">{ja ? "編集" : "Edit"}</span></button> : null}
          {onAutoAnchor ? <button type="button" title={ja ? "アンカーを自動化" : "Reset anchors to auto"} aria-label={ja ? "アンカーを自動化" : "Reset anchors to auto"} onClick={onAutoAnchor}>Auto</button> : null}
          {kind !== "edge" ? <button type="button" title={ja ? "削除" : "Delete"} aria-label={ja ? "削除" : "Delete"} onClick={onDelete}><Icon name="delete" />{ja ? "削除" : "Delete"}</button> : null}
        </>
      ) : multiCount > 1 ? (
        <>
          <span className="selectionToolbarCount">{multiCount}{ja ? "件" : " selected"}</span>
          <button type="button" title={ja ? "複製" : "Duplicate"} aria-label={ja ? "複製" : "Duplicate"} onClick={onDuplicate}><Icon name="duplicate" />{ja ? "複製" : "Duplicate"}</button>
          <button type="button" title={ja ? "削除" : "Delete"} aria-label={ja ? "削除" : "Delete"} onClick={onDelete}><Icon name="delete" />{ja ? "削除" : "Delete"}</button>
        </>
      ) : (
        <>
          <button type="button" title={ja ? "8方向へ子を追加" : "Add child in 8 directions"} aria-label={ja ? "8方向へ子を追加" : "Add child in 8 directions"} onClick={onAddChild} className="accentAction"><Icon name="plus" />{ja ? "枝を追加" : "Add branch"}</button>
          {!isRoot ? <button type="button" title={ja ? "兄弟を追加" : "Add sibling"} aria-label={ja ? "兄弟を追加" : "Add sibling"} onClick={onAddSibling}><Icon name="sibling" /><span className="actionLabel">{ja ? "兄弟を追加" : "Add sibling"}</span></button> : null}
          <button type="button" title={ja ? "編集" : "Edit"} aria-label={ja ? "編集" : "Edit"} onClick={onEdit}><Icon name="edit" /><span className="actionLabel">{ja ? "編集" : "Edit"}</span></button>
          <button type="button" title={ja ? "その他" : "More actions"} aria-expanded={menuOpen} aria-label={ja ? "その他の操作" : "More actions"} onClick={onToggleMenu}><Icon name="more" /></button>
          {menuOpen ? (
            <div className="selectionToolbarMenu" role="menu" onClick={onToggleMenu}>
              <button type="button" role="menuitem" onClick={onMemo}>{ja ? "メモ" : "Memo"}</button>
              <button type="button" role="menuitem" onClick={onColor}>{ja ? "色" : "Color"}</button>
              <button type="button" role="menuitem" onClick={onDuplicate}>{ja ? "複製" : "Duplicate"}</button>
              <button type="button" role="menuitem" onClick={onToggleCollapse}>{ja ? "枝を開閉" : "Toggle branch"}</button>
              <button type="button" role="menuitem" onClick={onFocus}>{ja ? "枝にフォーカス" : "Focus branch"}</button>
              {!isRoot ? <button type="button" role="menuitem" className="selectionToolbarDanger" onClick={onDelete}>{ja ? "削除" : "Delete"}</button> : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
