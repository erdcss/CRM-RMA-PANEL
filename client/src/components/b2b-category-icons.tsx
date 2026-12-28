import { createLucideIcon } from "lucide-react";

/** Lucide'de karşılığı olmayan ürün grupları için aynı çizgi stilinde simgeler. */
export const TeaMakerIcon = createLucideIcon("TeaMaker", [
  ["path", { d: "M12 2v1.5", key: "knob" }],
  ["path", { d: "M8.5 3.5h7L17 10H7z", key: "teapot" }],
  ["path", { d: "M7 10h10l1.5 9a2 2 0 0 1-2 2.5h-9a2 2 0 0 1-2-2.5z", key: "kettle" }],
  ["path", { d: "M6 15.5 2.5 12", key: "spout" }],
  ["path", { d: "M17.5 12.5H20a1.5 1.5 0 0 1 1.5 1.5v2a2 2 0 0 1-2 2h-1", key: "handle" }],
]);

export const OvenIcon = createLucideIcon("Oven", [
  ["rect", { x: "3", y: "3", width: "18", height: "18", rx: "2", key: "body" }],
  ["path", { d: "M3 8.5h18", key: "panel" }],
  ["path", { d: "M7 5.8h.01", key: "knob1" }],
  ["path", { d: "M11 5.8h.01", key: "knob2" }],
  ["path", { d: "M15 5.8h2", key: "display" }],
  ["rect", { x: "7", y: "12", width: "10", height: "5.5", rx: "1", key: "window" }],
]);

export const DryingRackIcon = createLucideIcon("DryingRack", [
  ["path", { d: "M2 5h20", key: "rail" }],
  ["path", { d: "M5 5 3 21", key: "leg1" }],
  ["path", { d: "m19 5 2 16", key: "leg2" }],
  ["path", { d: "M8.5 5v8.5h7V5", key: "towel" }],
  ["path", { d: "M3.6 17.5h16.8", key: "bar" }],
]);

export const CezveIcon = createLucideIcon("Cezve", [
  ["path", { d: "M3 9h12l-1.5 4 1.8 5.2A2 2 0 0 1 13.4 21H4.6a2 2 0 0 1-1.9-2.8L4.5 13z", key: "body" }],
  ["path", { d: "m14.3 11 7.7-4", key: "handle" }],
  ["path", { d: "M7 3v2.5", key: "steam1" }],
  ["path", { d: "M11 3v2.5", key: "steam2" }],
]);

export const VacuumIcon = createLucideIcon("Vacuum", [
  ["path", { d: "M17 2h4", key: "grip" }],
  ["path", { d: "m18.5 2-2.7 5", key: "stick" }],
  ["path", { d: "m13.6 6 4.4 2.3-3.7 7-4.4-2.3z", key: "canister" }],
  ["path", { d: "M12 14.2 10.5 17", key: "neck" }],
  ["path", { d: "M3 21v-2a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2z", key: "head" }],
]);
