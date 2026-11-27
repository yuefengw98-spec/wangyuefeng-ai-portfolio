const elements = Object.fromEntries(
  [
    "toast",
    "companyInput",
    "roleInput",
    "jdInput",
    "privacyToggle",
    "templateSelect",
    "resumeSheet",
    "factList",
    "suggestionList",
    "sourceText",
    "parseReport",
    "parsedEntries",
    "confirmSource",
    "uploadStatus",
    "agentResponse",
  ].map((id) => [id, document.getElementById(id)]),
);
const getElementById = (elementId) =>
  elements[elementId] || document.getElementById(elementId);
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
let pendingConfirmationAction = null;
let toastHideTimer;
function toast(message) {
  getElementById("toast").textContent = message;
  getElementById("toast").classList.add("show");
  clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(
    () => getElementById("toast").classList.remove("show"),
    3800,
  );
}
const runUserAction = (actionCallback) => {
  try {
    const result = actionCallback();
    if (result && typeof result.then === "function") return result.catch((error) => { toast(error.message || "操作失败，请重试。"); return null; });
    return result;
  } catch (error) {
    toast(error.message || "操作失败，请重试。");
    return null;
  }
};
function requestConfirm(title, message, actionCallback) {
  getElementById("confirmTitle").textContent = title;
  getElementById("confirmMessage").textContent = message;
  pendingConfirmationAction = actionCallback;
  getElementById("confirmDialog").showModal();
}
function download(name, content, type) {
  const downloadUrl = URL.createObjectURL(
      new Blob([content], {
        type,
      }),
    ),
    downloadLink = document.createElement("a");
  downloadLink.href = downloadUrl;
  downloadLink.download = name;
  downloadLink.click();
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
}
export {
  elements,
  getElementById,
  escape,
  toast,
  runUserAction,
  requestConfirm,
  download,
};
export function confirmPendingAction() {
  getElementById("confirmDialog").close();
  const confirmedAction = pendingConfirmationAction;
  pendingConfirmationAction = null;
  if (confirmedAction) runUserAction(confirmedAction);
}
