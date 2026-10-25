// Compatibility only: old bookmarks and browser records must survive the rename.
// Current UI, training code, and newly written records use “transfer”.
export const LEGACY_TRAINING_ROUTE = "/control/yolo/:path*";

export function legacyTransferStorageKey(key: string): string | null {
  if (key.startsWith("dg_transfer_task:")) return key.replace("dg_transfer_task:", "dg_yolo_task:");
  if (key.startsWith("dg_wizard:transfer:")) return key.replace("dg_wizard:transfer:", "dg_wizard:yolo:");
  return null;
}

const LEGACY_FIELDS = {
  yolo_runs: "transfer_runs",
  yolo_tests: "transfer_tests",
  yolo_quality: "transfer_quality",
  yolo_loss_runs: "transfer_loss_runs",
} as const;

export function upgradeTransferState(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const state = { ...value } as Record<string, unknown>;
  for (const [oldKey, newKey] of Object.entries(LEGACY_FIELDS)) {
    if (!(newKey in state) && oldKey in state) state[newKey] = state[oldKey];
    delete state[oldKey];
  }
  if (state.stations && typeof state.stations === "object" && !Array.isArray(state.stations)) {
    const stations = { ...state.stations } as Record<string, unknown>;
    if (!("transfer" in stations) && "yolo" in stations) stations.transfer = stations.yolo;
    delete stations.yolo;
    state.stations = stations;
  }
  return state;
}
