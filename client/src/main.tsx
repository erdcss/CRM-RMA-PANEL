import { createRoot } from "react-dom/client";
import App from "./App";
import {installNavigationHistory} from "./lib/navigation-history";
import "./index.css";

const root=createRoot(document.getElementById("root")!);
// The Dükkan app opens this page off screen to draw its PDFs with the
// web panel templates; it needs none of the workspace UI or a session.
if(window.location.pathname==="/dukkan-belge")
  void import("./pages/dukkan-mobile-document").then(m=>root.render(<m.default/>));
else{
  installNavigationHistory();
  root.render(<App />);
}
