import React from "react";
import { createRoot } from "react-dom/client";
import "../styles/global.css";
import { EditorApp } from "./EditorApp.jsx";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <EditorApp />
  </React.StrictMode>,
);
