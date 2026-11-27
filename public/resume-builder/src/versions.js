import { syncFields, commitState } from "./resume-render.js";
import {
  resumeState,
  savedVersions,
  snapshot,
  replaceSavedVersions,
  selectedFacts,
  replaceResumeState,
  resetSuggestions,
} from "./state.js";
import { toast, getElementById, escape, requestConfirm } from "./ui.js";
import { persist } from "./storage.js";
import { hasResumeContent } from "./resume-data.js";
function saveVersion() {
  if (!hasResumeContent()) {
    toast("请先填写主简历内容。");
    return;
  }
  const name =
    [resumeState.company, resumeState.role].filter(Boolean).join(" · ") ||
    "未指定岗位";
  savedVersions.unshift({
    id: crypto.randomUUID(),
    name,
    created: new Date().toISOString(),
    status: "待投递",
    snapshot: snapshot(),
  });
  replaceSavedVersions(savedVersions.slice(0, 20));
  persist();
  toast("岗位版本已保存到当前浏览器（最多保留 20 个）。");
}
function openWorkspaceListDialog(kind) {
  getElementById("listTitle").textContent =
    kind === "applications"
      ? "求职记录"
      : kind === "interview"
        ? "面试准备"
        : "我的简历";
  getElementById("listNote").textContent =
    kind === "interview"
      ? "基于当前选中经历生成的自查问题（本地规则，非 AI 面试预测）。"
      : "岗位版本独立保存，仅在当前浏览器可见。清除浏览器数据前请导出备份。";
  if (kind === "interview") {
    getElementById("listContent").innerHTML = selectedFacts().length
      ? selectedFacts()
          .map(
            (fact) =>
              `<article class="version-card"><h3>${escape(fact.title)}</h3><ol><li>你在这段经历中的具体职责是什么？哪些是团队成果？</li><li>原文提到的工作如何开展？请准备一个具体过程和例子。</li><li>有哪些可核实的结果与资料？没有量化结果时如何说明贡献？</li><li>这段经历与“${escape(resumeState.role || "目标岗位")}"的关联在哪里？</li></ol></article>`,
          )
          .join("")
      : '<div class="empty-card">导入并选中经历后，这里会生成自查问题。</div>';
  } else {
    getElementById("listContent").innerHTML = savedVersions.length
      ? savedVersions
          .map(
            (savedVersion) =>
              `<article class="version-card"><h3>${escape(savedVersion.name)}${savedVersion.snapshot.demo ? " · 虚构演示" : ""}</h3><p>${escape(new Date(savedVersion.created).toLocaleString("zh-CN"))} · 岗位独立版本</p><div class="version-actions"><button class="mini-button" data-load="${escape(savedVersion.id)}">打开版本</button><select data-status="${escape(savedVersion.id)}" aria-label="${escape(savedVersion.name)}投递状态">${["待投递", "已投递", "面试中", "已录用", "未通过"].map((applicationStatus) => `<option ${savedVersion.status === applicationStatus ? "selected" : ""}>${applicationStatus}</option>`).join("")}</select><button class="text-button" data-delete="${escape(savedVersion.id)}">删除版本</button></div></article>`,
          )
          .join("")
      : '<div class="empty-card">还没有保存的岗位版本。整理简历后点击右上角“保存版本”。</div>';
  }
  getElementById("listDialog").showModal();
}
export { saveVersion, openWorkspaceListDialog };
function updateVersionStatus(versionId, status) {
  const savedVersion = savedVersions.find(
    (savedVersion) => savedVersion.id === versionId,
  );
  if (
    savedVersion &&
    ["待投递", "已投递", "面试中", "已录用", "未通过"].includes(status)
  ) {
    savedVersion.status = status;
    persist();
  }
}
function openSavedVersion(versionId) {
  const savedVersion = savedVersions.find(
    (savedVersion) => savedVersion.id === versionId,
  );
  if (savedVersion)
    requestConfirm(
      "打开保存的岗位版本",
      "会替换当前尚未保存的编辑。保存版本仍然保留。",
      () => {
        replaceResumeState(JSON.parse(JSON.stringify(savedVersion.snapshot)));
        resetSuggestions({});
        syncFields();
        commitState();
        getElementById("listDialog").close();
        toast("已打开岗位版本。");
      },
    );
}
function requestDeleteVersion(versionId) {
  requestConfirm(
    "删除这个岗位版本？",
    "只删除本机保存的该版本，不修改当前简历。此操作不能撤销。",
    () => {
      replaceSavedVersions(
        savedVersions.filter((savedVersion) => savedVersion.id !== versionId),
      );
      persist();
      getElementById("listDialog").close();
      openWorkspaceListDialog("resumes");
    },
  );
}
export { openSavedVersion, requestDeleteVersion, updateVersionStatus };
