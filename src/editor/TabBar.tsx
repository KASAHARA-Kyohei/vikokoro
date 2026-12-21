import { useLayoutEffect, useRef } from "react";
import type { DocId, Document, Tab } from "./types";
import type { AppLanguage } from "../hooks/useAppPreferences";
import { APP_TEXT } from "../i18n/uiText";
import { Icon } from "../ui/Icon";
import "./TabBar.scss";

type Props = {
  tabs: Tab[];
  activeDocId: DocId;
  documents: Record<DocId, Document>;
  disabled: boolean;
  onSelect: (docId: DocId) => void;
  onNew: () => void;
  onRequestClose: (docId: DocId) => void;
  language: AppLanguage;
};

export function TabBar({
  tabs, activeDocId, documents, disabled, onSelect, onNew, onRequestClose, language,
}: Props) {
  const activeTab = useRef<HTMLDivElement>(null);
  const labels = APP_TEXT[language].tabs;
  useLayoutEffect(() => {
    activeTab.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeDocId]);

  return (
    <div className="tabBar">
      <div className="tabList" role="tablist" aria-label={language === "ja" ? "マインドマップのタブ" : "Mind map tabs"}>
        {tabs.map(({ docId }) => {
          const isActive = docId === activeDocId;
          const doc = documents[docId];
          const title = doc ? doc.nodes[doc.rootId]?.text.trim() || labels.untitled : labels.missing;
          return (
            <div key={docId} ref={isActive ? activeTab : null} className={"tabItem" + (isActive ? " tabActive" : "")}>
              <button type="button" role="tab" className="tab" title={title}
                aria-selected={isActive} disabled={disabled} onClick={() => onSelect(docId)}>
                {title}
              </button>
              {tabs.length > 1 && (
                <button type="button" className="tabClose" title={labels.close}
                  aria-label={labels.close} disabled={disabled} onClick={() => onRequestClose(docId)}>
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button className="tabNew" aria-label={labels.new} title={labels.new}
        onClick={onNew} type="button" disabled={disabled}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
