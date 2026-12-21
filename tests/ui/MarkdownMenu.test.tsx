import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { importMarkdown } from "../../src/editor/domain/markdown";
import { MarkdownMenu } from "../../src/ui/MarkdownMenu";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: vi.fn() }));
afterEach(cleanup);

it("exports the active map and imports a selected file", async () => {
  const user = userEvent.setup();
  const onImport = vi.fn();
  const onError = vi.fn();
  const doc = importMarkdown("# 計画\n- A", "fallback");
  const { container } = render(
    <MarkdownMenu doc={doc} language="ja" disabled={false} onImport={onImport} onError={onError} />
  );
  await user.click(screen.getByText("Markdown"));
  await user.click(screen.getByText(/書き出す/));
  expect(invoke).toHaveBeenCalledWith("export_markdown", {
    filename: "計画.md", contents: "# 計画\n\n- A\n",
  });
  await user.click(screen.getByText("Markdown"));
  await user.click(screen.getByText(/取り込む/));
  const file = new File(["# テスト"], "input.md");
  file.arrayBuffer = async () => new TextEncoder().encode("# テスト").buffer;
  await user.upload(container.querySelector("input")!, file);
  await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
  const imported = onImport.mock.calls[0][0];
  expect(imported.nodes[imported.rootId].text).toBe("テスト");
  expect(onError).not.toHaveBeenCalled();
});
