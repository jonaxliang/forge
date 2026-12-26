const paths = {
  trash: "M3 6h18 M9 6V3h6v3 M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14 M10 10v7 M14 10v7",
  terminal: "M4 5h16v14H4z M7 9l3 3-3 3 M13 15h4",
  pen: "m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1z M14 6l4 4 M13 20h8",
  bug: "M6 13a6 6 0 1 1 12 0v2a6 6 0 1 1-12 0z M9 8V6a3 3 0 0 1 6 0v2 M3 8l3 3 M21 8l-3 3 M2 14h4 M22 14h-4 M3 20l4-3 M21 20l-4-3 M12 14v7",
  preview: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M3 12h18 M12 3c-5 5-5 13 0 18 5-5 5-13 0-18Z",
  analytics: "M3 3v16a2 2 0 0 0 2 2h16 M8 16v-5 M13 16V5 M18 16V8",
  tokens: "M3 7a9 4 0 1 0 18 0 9 4 0 1 0-18 0 M3 7v10a9 4 0 0 0 18 0V7 M3 12a9 4 0 0 0 18 0",
  checklist: "m3 6 1.6 1.6L8 4 M12 6h9 M3 13l1.6 1.6L8 11 M12 13h9 M4 20h3 M12 20h9",
  done: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l3 3 5-6",
  sliders: "M3 7h4m5 0h9M3 17h9m5 0h4 M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0 M12 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  books: "M3 4h4v16H3z M10 4v16 M13 5l4-1 4 15-4 1z",
  plug: "M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0z M12 18v3",
  trend: "M3 18l6-7 4 4 8-10 M15 5h6v6",
  quick: "M14 2 4 14h7l-1 8 10-12h-7z",
  plan: "M4 5h2v2H4z M10 6h10 M4 11h2v2H4z M10 12h10 M4 17h2v2H4z M10 18h10",
  loop: "M4 9a8 8 0 0 1 14-3l2 3 M20 4v5h-5 M20 15a8 8 0 0 1-14 3l-2-3 M4 20v-5h5 M9 12l2 2 4-4",
  pair: "M3 4h12v10H7l-4 3z M18 8h3v12l-4-3h-7 M7 9l1.5 1.5L12 7",
  analysis: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6",
  folder: "M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z M3 10h18",
  fork: "M6 3v12 M6 15c0-6 12-2 12-9 M3.5 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0 M15.5 4a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  history: "M3 4v6h6 M3 10a9 9 0 1 1 2 8 M12 7v5l3 2",
  tasks: "M3 5h18v14H3z M7 9l3 3-3 3 M13 15h4",
  workflow: "M3 3h7v6H3z M14 15h7v6h-7z M6.5 9v6a3 3 0 0 0 3 3H14 M14 6h4v4",
  requirements: "M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6 M9 16h4",
  "workflow-templates": "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 17.5h7 M17.5 14v7",
  board: "M3 4h18v16H3z M9 4v16 M15 4v16",
  artifacts: "M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M8 4.3l9 5",
  plus: "M5 12h14 M12 5v14",
  arrow: "m9 6 6 6-6 6",
  image: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z M21 15l-5-5L6 19",
  sidebar: "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z M9 4v16",
  refresh: "M20 12a8 8 0 1 1-2.3-5.6L20 8.5 M20 4v4.5h-4.5",
  layers: "M12 3 3 8l9 5 9-5-9-5Z M3 13l9 5 9-5 M3 18l9 5 9-5",
  file: "M6 3h8l4 4v14H6z M14 3v4h4",
  expand: "M15 3h6v6 M9 21H3v-6 M21 3l-7 7 M3 21l7-7"
};

export function WorkspaceIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden="true" className="workspace-icon" width="18" height="18"
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
