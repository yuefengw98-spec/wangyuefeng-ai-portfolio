import {
  resumeState,
  savedVersions,
  emptyProfile,
  replaceResumeState,
  blank,
  replaceSavedVersions,
  isValidSnapshot,
} from "./state.js";
import { toast } from "./ui.js";
const RESUME_STORAGE_KEY = "lvzheng-workspace-v1";
function persist() {
  try {
    localStorage.setItem(
      RESUME_STORAGE_KEY,
      JSON.stringify({
        state: resumeState,
        versions: savedVersions,
      }),
    );
  } catch {
    toast("浏览器保存失败，请导出备份；当前页面仍可继续编辑。");
  }
}
export function restoreWorkspace() {
  try {
    const raw = localStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return {found:false,restored:false,reason:"missing"};
    const storedWorkspace = JSON.parse(raw);
    if (!isValidSnapshot(storedWorkspace?.state)) {
      return {found:true,restored:false,reason:"invalid"};
    }
    const migratedState = {...storedWorkspace.state};
    // Older builds hid phone/email by default. From V3 onward contact details are
    // visible unless the user explicitly enables presentation privacy again.
    if (migratedState.privacyUiVersion !== 2) {
      migratedState.privacy = false;
      migratedState.privacyUiVersion = 2;
    }
    replaceResumeState({
      ...blank(),
      ...migratedState,
      profile: {
        ...emptyProfile(),
        ...migratedState.profile,
      },
    });
    replaceSavedVersions(
      Array.isArray(storedWorkspace.versions)
        ? storedWorkspace.versions
            .filter((savedVersion) => isValidSnapshot(savedVersion.snapshot))
            .slice(0, 20)
        : [],
    );
    return {found:true,restored:true,reason:"ok"};
  } catch {
    return {found:true,restored:false,reason:"unreadable"};
  }
}
export { RESUME_STORAGE_KEY, persist };
