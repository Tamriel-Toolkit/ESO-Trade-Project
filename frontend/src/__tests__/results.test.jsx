import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BuildExplorer from "../pages/BuildExplorer";
import { Pager } from "../components/Pager";
import { fetchBuilds } from "../api/api";

vi.mock("../api/api", () => ({ fetchBuilds: vi.fn(), fetchBuildCosts: async () => ({ success: false }) }));
vi.mock("@/components/ui/navbar", () => ({ default: () => null }));

const build = (id, title) => ({ id, title, class: "Templar", role: "Tank", tradeable_items: 1, bop_items: 1, sets: [], pieces: [] });
let answers;
beforeEach(() => { answers = []; fetchBuilds.mockReset().mockImplementation(() => new Promise(resolve => answers.push(resolve))); });
const answer = (index, builds, total = builds.length) => act(async () => answers[index]({ success: true, builds, total }));

it("shows placeholders first, then keeps old builds on screen until the new ones arrive", async () => {
  const { container } = render(<MemoryRouter><BuildExplorer /></MemoryRouter>);
  expect(container.querySelector(".placeholder-rows")).toHaveAttribute("aria-hidden", "true");
  await answer(0, [build(1, "First")], 60);
  expect(container.querySelector(".placeholder-rows")).toBeNull();
  expect(container.querySelector(".results")).toHaveAttribute("aria-busy", "false");

  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(screen.getByText("First")).toBeInTheDocument();
  expect(container.querySelector(".results")).toHaveAttribute("aria-busy", "true");
  expect(container.querySelector(".results")).toHaveAttribute("inert");
  expect(screen.getByRole("status")).toHaveTextContent("Loading builds…");
  await answer(1, [build(2, "Second")], 60);
  expect(screen.queryByText("First")).toBeNull();
  expect(screen.getByText("Second")).toBeInTheDocument();
  expect(container.querySelector(".results")).not.toHaveAttribute("inert");
});

it("drops the old builds when loading fails", async () => {
  render(<MemoryRouter><BuildExplorer /></MemoryRouter>);
  await answer(0, [build(1, "First")], 60);
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  await act(async () => answers[1]({ success: false }));
  expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t load builds");
  expect(screen.queryByText("First")).toBeNull();
});

it("turning a page goes back to the top of the list", () => {
  const scroll = vi.fn(), onPage = vi.fn();
  render(<main><div className="market-bar" ref={node => { if (node) node.scrollIntoView = scroll; }} /><Pager label="Pages" page={1} pages={3} onPage={onPage} /></main>);
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(onPage).toHaveBeenCalledWith(2);
  expect(scroll).toHaveBeenCalledOnce();
});
