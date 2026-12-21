const paths = {
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  check: "M4 12l5 5L20 6",
  down: "M6 9l6 6 6-6",
  undo: "M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v3",
  redo: "M15 4l6 6-6 6M21 10H10a6 6 0 0 0-6 6v3",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  layout: "M3 9h5v6H3zM16 3h5v6h-5zM16 15h5v6h-5zM8 12h4m4-6h-4v12h4",
  target: "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 2v4m0 12v4M2 12h4m12 0h4M12 11v2",
  root: "M3 11 12 3l9 8M5 10v10h14V10M10 20v-6h4v6",
  fit: "M3 9V4h6m6 0h6v5m0 6v5h-6M9 20H3v-5M8 9h8v6H8z",
  sibling: "M5 4v10a2 2 0 0 0 2 2h12m-5-5 5 5-5 5",
  edit: "m4 16 12-12a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1zM14 6l4 4",
  duplicate: "M9 9h12v12H9zM5 15H3V3h12v2",
  delete: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  more: "M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2Zm7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2Zm7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2Z",
};

export function Icon({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
