import { createRoot } from "react-dom/client";
import App from "./App";
import {installNavigationHistory} from "./lib/navigation-history";
import "./index.css";

installNavigationHistory();
createRoot(document.getElementById("root")!).render(<App />);
