import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";
import App from "../../src/App";

beforeEach(() => {
  localStorage.setItem("vikokoro.onboarding.v1", "complete");
  localStorage.setItem("vikokoro.language", "ja");
});
afterEach(cleanup);

it("centers the initial input, creates a child on Tab and cancels only the child", async () => {
  const user = userEvent.setup();
  const width = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!;
  const height = Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight")!;
  try {
    Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 720 });
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 380 });
    render(<App />);
    const input = await screen.findByRole("textbox");
    const tree = screen.getByRole("tree");
    await waitFor(() => expect(tree.scrollLeft).toBeGreaterThan(0));
    expect(tree.scrollTop).toBeGreaterThan(0);
    fireEvent.change(input, { target: { value: "開発計画" } });
    fireEvent.keyDown(input, { key: "Tab", isComposing: true });
    expect(input).toHaveValue("開発計画");
    fireEvent.keyDown(input, { key: "Tab" });
    expect(screen.getByRole("textbox")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getAllByRole("treeitem")).toHaveLength(1);
    expect(screen.getByRole("treeitem")).toHaveTextContent("開発計画");
  } finally {
    Object.defineProperty(Element.prototype, "clientWidth", width);
    Object.defineProperty(Element.prototype, "clientHeight", height);
  }
});

it("keeps edits across tabs and dismisses the contextual menu with Escape", async () => {
  const user = userEvent.setup();
  render(<App />);
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "最初のマップ" } });
  await user.click(screen.getByRole("button", { name: "新規マップを作成" }));
  expect(screen.getAllByRole("tab")).toHaveLength(2);
  expect(document.querySelector(".nodeExiting")).toBeNull();
  await user.click(screen.getByRole("tab", { name: "最初のマップ" }));
  expect(screen.getByRole("treeitem")).toHaveTextContent("最初のマップ");
  await user.click(screen.getByRole("button", { name: "その他の操作" }));
  expect(screen.getByRole("menu")).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});
